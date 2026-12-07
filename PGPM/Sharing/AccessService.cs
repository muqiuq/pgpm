using Microsoft.EntityFrameworkCore;
using Npgsql;
using PGPM.Api;
using PGPM.Auth;
using PGPM.Auth.Rights;
using PGPM.Config;
using PGPM.Data;
using PGPM.Items;
using PGPM.Lib.Helper;
using PGPM.Maps;
using PGPM.Sync;

namespace PGPM.Sharing;

/// <summary>
/// Who reads and writes: the user, the admin flag and the rights of the session, and the user's groups (from
/// <see cref="SessionCache"/>, so a membership change applies at the next request). <see cref="MaxAccess"/> caps the
/// access to every item: an MCP token's (docs/03 §7.3) – read for the read token, edit for the write token.
/// </summary>
public sealed record Viewer(Guid UserId, bool IsAdmin, IReadOnlyList<Guid> GroupIds, UserRights Rights)
{
    public ItemAccess MaxAccess { get; init; } = ItemAccess.Manage;

    /// <summary>The user's person, with the groups from <see cref="SessionCache"/>: its assignments' roles grant access (doc 15 §2.2).</summary>
    public Guid? PersonId { get; init; }

    /// <summary>
    /// The confidentiality level the user is cleared for (docs/14 §2.2), from <see cref="SessionCache"/>: their groups' highest,
    /// every level for admins; an MCP token acts with its user's (decision #8, no cap).
    /// </summary>
    public short Clearance { get; init; } = Confidentiality.Normal;

    /// <summary>
    /// The request's user; 401 when signed out. An MCP token's principal never carries the admin flag (its rights are
    /// capped), but sees what its user sees – an admin's everything –, capped at its kind's access.
    /// </summary>
    public static async Task<Viewer> OfAsync(HttpContext http, CancellationToken ct)
    {
        var id = http.User.UserId() ?? throw ApiException.Unauthorized();
        var services = http.RequestServices;
        var entry = await services.GetRequiredService<SessionCache>().GetAsync(id,
            () => SessionCache.LoadAsync(services.GetRequiredService<PgpmDbContext>(), id, ct));
        var rights = http.User.Rights();
        if (Mcp.McpPrincipal.KindOf(http.User) is { } kind)
        {
            return new Viewer(id, entry?.Rights.IsAdmin == true, entry?.GroupIds ?? [], rights)
            {
                MaxAccess = Mcp.McpRights.AccessCap(kind), Clearance = entry?.Clearance ?? Confidentiality.Normal, PersonId = entry?.PersonId,
            };
        }
        return new Viewer(id, rights.IsAdmin, entry?.GroupIds ?? [], rights)
        {
            Clearance = rights.IsAdmin ? Confidentiality.StrictlyConfidential : entry?.Clearance ?? Confidentiality.Normal,
            PersonId = entry?.PersonId,
        };
    }
}

/// <summary>
/// Resolves ownership, shares, roles, template access and type-wide rights. Sync uses the same grants to select
/// readable objects, refresh access levels and evict objects whose last grant has been removed.
/// </summary>
public sealed class AccessService(PgpmDbContext db)
{
    private sealed record RoleSnapshot(Guid PersonId, Guid[] Items, Dictionary<Guid, ItemAccess> Levels);
    private RoleSnapshot? roleSnapshot;

    /// <summary>Resolve a person's grants once in the pull's repeatable-read transaction. Larger sets stay in SQL.</summary>
    internal static async Task<AccessService> ForPullAsync(PgpmDbContext db, Viewer viewer, CancellationToken ct)
    {
        var access = new AccessService(db);
        if (!viewer.IsAdmin && viewer.PersonId is { } person)
        {
            const int maxSnapshot = 1024;
            var rows = await db.ObjectGrants.Where(g => g.Kind == "items" && g.PersonId == person)
                .Select(g => new { g.ObjectId, g.Access }).Take(maxSnapshot + 1).ToListAsync(ct);
            if (rows.Count <= maxSnapshot)
            {
                var levels = rows.GroupBy(g => g.ObjectId).ToDictionary(g => g.Key, g => g.Max(x => x.Access));
                access.roleSnapshot = new RoleSnapshot(person, [.. levels.Keys], levels);
            }
        }
        return access;
    }

    /// <summary>The context the predicates query (for tables whose visibility joins another table).</summary>
    public PgpmDbContext Db => db;

    /// <summary>All grants from the signed-in account, its groups and its linked person.</summary>
    internal IQueryable<ObjectGrant> GrantsFor(Viewer viewer, string kind)
    {
        var groups = viewer.GroupIds.ToArray();
        var rows = db.ObjectGrants.Where(g => g.Kind == kind);
        var grants = rows.Where(g => g.UserId == viewer.UserId || (g.GroupId != null && groups.Contains(g.GroupId.Value)));
        if (kind == "items" && viewer.PersonId is { } person)
        {
            return grants.Concat(rows.Where(g => g.PersonId == person));
        }
        return kind == "maps" ? grants.Concat(rows.Where(g => g.Source == "template")) : grants;
    }

    public IQueryable<ItemEntity> ReadableItems(Viewer viewer) => Readable(db.Items, viewer);

    /// <summary>
    /// The items the viewer reads (docs/02 §4.1): their own, Manage All of the type, a group grant, a direct share, a role – an
    /// item below another (doc 32 §6) by its root's, which the <c>object_grants</c> view copies onto it.
    /// </summary>
    public IQueryable<ItemEntity> Readable(IQueryable<ItemEntity> items, Viewer viewer)
    {
        if (viewer.IsAdmin)
        {
            return items;
        }
        var groups = viewer.GroupIds.ToArray();
        var managed = Enum.GetValues<ItemType>().Where(t => viewer.Rights.Has(ItemsTable.AreaOf(t), Level.ManageAll)).ToArray();
        var groupGrants = db.ObjectGrants.Where(g => g.Kind == "items" && g.GroupId != null && groups.Contains(g.GroupId.Value)).Select(g => g.ObjectId);
        // A direct share, and (doc 32 §6) what an item below another has of its root – the root's owner, its direct shares.
        var direct = db.ObjectGrants.Where(g => g.Kind == "items" && g.UserId == viewer.UserId).Select(g => (Guid?)g.ObjectId);
        if (roleSnapshot is { } snapshot && viewer.PersonId == snapshot.PersonId)
        {
            var assigned = snapshot.Items;
            return items.Where(i => i.OwnerUserId == viewer.UserId || managed.Contains(i.Type)
                || groupGrants.Contains(i.Id) || direct.Contains(i.Id) || assigned.Contains(i.Id));
        }
        // Keep the person's assignments in their own subquery. A pull can reuse this small set across the item page.
        var roles = db.ObjectGrants.Where(g => g.Kind == "items" && viewer.PersonId != null && g.PersonId == viewer.PersonId).Select(g => g.ObjectId);
        return items.Where(i => i.OwnerUserId == viewer.UserId || managed.Contains(i.Type)
            || groupGrants.Contains(i.Id) || direct.Contains(i.Id) || roles.Contains(i.Id));
    }

    public IQueryable<AssignmentRoleEntity> GrantingRoles() => db.AssignmentRoles.Where(r => !r.Deleted && r.Grants != ItemAccess.None);

    public async Task<ItemAccess> ItemAccessAsync(Viewer viewer, Guid itemId, CancellationToken ct) =>
        (await ItemAccessAsync(viewer, [itemId], ct)).GetValueOrDefault(itemId);

    public Task<Dictionary<Guid, ItemAccess>> ItemAccessAsync(Viewer viewer, IReadOnlyCollection<Guid> ids, CancellationToken ct) =>
        EffectiveAsync(viewer, "items", ids, ct);

    private async Task<Dictionary<Guid, ItemAccess>> EffectiveAsync(Viewer viewer, string kind, IReadOnlyCollection<Guid> ids, CancellationToken ct)
    {
        var wanted = ids.Distinct().ToList();
        var objects = await db.ShareObjects.Where(o => o.Kind == kind && wanted.Contains(o.Id)).Select(o => new { o.Id, o.Area }).ToListAsync(ct);
        var cachedRoles = kind == "items" && roleSnapshot is { } snapshot && viewer.PersonId == snapshot.PersonId ? snapshot.Levels : null;
        var principal = cachedRoles is null ? viewer : viewer with { PersonId = null };
        var grants = viewer.IsAdmin ? [] : await GrantsFor(principal, kind).Where(g => wanted.Contains(g.ObjectId))
            .Select(g => new { g.ObjectId, g.Access, g.Source }).ToListAsync(ct);
        var levels = grants.ToLookup(g => g.ObjectId, g => g.Source == "template" && viewer.Rights.Has(Area.Configuration, Level.Manage)
            ? ItemAccess.Manage : g.Access);
        return objects.ToDictionary(o => o.Id, o =>
        {
            var level = viewer.IsAdmin || viewer.Rights.Has(o.Area, Level.ManageAll)
                ? ItemAccess.Manage : levels[o.Id].Append(cachedRoles?.GetValueOrDefault(o.Id) ?? ItemAccess.None).Max();
            return level > viewer.MaxAccess ? viewer.MaxAccess : level;
        });
    }

    /// <summary>403 <c>missing_access</c> below <paramref name="needed"/>; 404 for an item that doesn't exist.</summary>
    public async Task RequireItemAsync(Viewer viewer, Guid itemId, ItemAccess needed, CancellationToken ct)
    {
        if (!await db.Items.IgnoreQueryFilters().AnyAsync(i => i.Id == itemId, ct))
        {
            throw ApiException.NotFound("Item");
        }
        if (await ItemAccessAsync(viewer, itemId, ct) < needed)
        {
            throw MissingAccess(needed);
        }
    }

    public static ApiException MissingAccess(ItemAccess needed) =>
        new(StatusCodes.Status403Forbidden, SyncCodes.MissingAccess, $"You need {needed.ToString().ToLowerInvariant()} access.",
            extensions: new Dictionary<string, object?> { ["level"] = needed.ToString().ToLowerInvariant() });

    /// <summary>The audience behind both reach and revocation. Resolve each grant to accounts in the database.</summary>
    internal IQueryable<UserEntity> Audience(string kind, Guid id)
    {
        var grants = db.ObjectGrants.Where(g => g.Kind == kind && g.ObjectId == id);
        var members = from g in grants join m in db.UserGroups on g.GroupId equals (Guid?)m.GroupId select m.UserId;
        var assigned = from g in grants join p in db.Persons on g.PersonId equals (Guid?)p.Id where !p.Deleted select p.UserId;
        return db.Users.Where(u => (u.IsAdmin && db.ShareObjects.Any(o => o.Kind == kind && o.Id == id)) || grants.Any(g => g.UserId == u.Id || g.Source == "template")
            || members.Contains(u.Id) || assigned.Contains(u.Id));
    }

    private async Task<HashSet<Guid>> AudienceIdsAsync(string kind, Guid id, CancellationToken ct) =>
        [.. await Audience(kind, id).Select(u => u.Id).ToListAsync(ct)];

    public Task<HashSet<Guid>> UsersWithItemAccessAsync(Guid id, CancellationToken ct) => AudienceIdsAsync("items", id, ct);

    /// <summary>
    /// Re-stamps an item (or a map, a section) and every live row below it (docs/02 §11.5): new seqs from the counter, in the
    /// locked transaction, revs unchanged. A client replaces rows of an equal rev, so it takes the new computed
    /// <c>access</c>; a user who just got access receives the whole subtree. A row below two of its parents (an element on a
    /// layer of the map) is stamped once.
    /// </summary>
    public async Task RestampAsync(string table, Guid rootId, CancellationToken ct)
    {
        var levels = new List<(SyncTable Table, List<Guid> Ids)> { (SyncTables.Get(table), [rootId]) };
        var seen = new Dictionary<string, HashSet<Guid>>(StringComparer.Ordinal) { [table] = [rootId] };
        for (var i = 0; i < levels.Count; i++)
        {
            var (parent, parentIds) = levels[i];
            foreach (var (child, link) in SyncTables.ChildrenOf(parent.Name))
            {
                // Table and column names from the model; the values are parameters.
                var sql = $"SELECT id AS \"Value\" FROM {child.SqlTable(db)} WHERE {child.Column(db, link.ForeignKey)!.ColumnName} = ANY(@ids) "
                    + "AND NOT deleted ORDER BY seq";
                var found = await db.Database.SqlQueryRaw<Guid>(sql, new NpgsqlParameter("ids", parentIds.ToArray())).ToListAsync(ct);
                var known = seen.TryGetValue(child.Name, out var set) ? set : seen[child.Name] = [];
                var ids = found.Where(known.Add).ToList();
                if (ids.Count > 0)
                {
                    levels.Add((child, ids));
                }
            }
        }
        var total = levels.Sum(l => l.Ids.Count);
        var next = await SyncCounter.NextAsync(db, total, ct) - total + 1;
        foreach (var (rows, ids) in levels)
        {
            var seqs = Enumerable.Range(0, ids.Count).Select(n => next + n).ToArray();
            next += ids.Count;
            var sql = $"UPDATE {rows.SqlTable(db)} AS t SET seq = d.seq FROM unnest(@ids, @seqs) AS d(id, seq) WHERE t.id = d.id";
            await db.Database.ExecuteSqlRawAsync(sql, [new NpgsqlParameter("ids", ids.ToArray()), new NpgsqlParameter("seqs", seqs)], ct);
        }
    }

    // --- maps (docs/02 §9: shared like items; templates are read by everybody) ----------------------------------------

    /// <summary>Maps the user may read, tombstones included: admins all, else owned, shared with a group of theirs, or templates.</summary>
    public IQueryable<MapEntity> ReadableMaps(Viewer viewer) => ReadableMaps(db.Maps, viewer);

    public IQueryable<MapEntity> ReadableMaps(IQueryable<MapEntity> maps, Viewer viewer)
    {
        if (viewer.IsAdmin || viewer.Rights.Has(Area.Maps, Level.ManageAll))
        {
            return maps;
        }
        var ids = GrantsFor(viewer, "maps").Select(g => g.ObjectId);
        return maps.Where(m => ids.Contains(m.Id));
    }

    public async Task<ItemAccess> MapAccessAsync(Viewer viewer, Guid id, CancellationToken ct) =>
        (await MapAccessAsync(viewer, [id], ct)).GetValueOrDefault(id);

    public Task<Dictionary<Guid, ItemAccess>> MapAccessAsync(Viewer viewer, IReadOnlyCollection<Guid> ids, CancellationToken ct) =>
        EffectiveAsync(viewer, "maps", ids, ct);

    /// <summary>403 <c>missing_access</c> below <paramref name="needed"/>; 404 for a map that doesn't exist.</summary>
    public async Task RequireMapAsync(Viewer viewer, Guid mapId, ItemAccess needed, CancellationToken ct)
    {
        if (!await db.Maps.IgnoreQueryFilters().AnyAsync(m => m.Id == mapId, ct))
        {
            throw ApiException.NotFound("Map");
        }
        if (await MapAccessAsync(viewer, mapId, ct) < needed)
        {
            throw MissingAccess(needed);
        }
    }

    public Task<HashSet<Guid>> UsersWithMapAccessAsync(Guid id, CancellationToken ct) => AudienceIdsAsync("maps", id, ct);

    public Task<int> ItemReachAsync(Guid id, CancellationToken ct) => Audience("items", id).CountAsync(u => u.IsActive, ct);

    public Task<int> MapReachAsync(Guid id, CancellationToken ct) => Audience("maps", id).CountAsync(u => u.IsActive, ct);

    // --- apps (docs/25 §7.1: personal, shared with groups or single users) -------------------------------------------

    /// <summary>Apps the user may use, tombstones included: admins all, else owned, shared with a group of theirs or with them.</summary>
    public IQueryable<Apps.AppEntity> ReadableApps(Viewer viewer) => ReadableApps(db.Apps, viewer);

    public IQueryable<Apps.AppEntity> ReadableApps(IQueryable<Apps.AppEntity> apps, Viewer viewer)
    {
        if (viewer.IsAdmin)
        {
            return apps;
        }
        var ids = GrantsFor(viewer, "apps").Select(g => g.ObjectId);
        return apps.Where(a => ids.Contains(a.Id));
    }

    public async Task<ItemAccess> AppAccessAsync(Viewer viewer, Guid id, CancellationToken ct) =>
        (await AppAccessAsync(viewer, [id], ct)).GetValueOrDefault(id);

    public Task<Dictionary<Guid, ItemAccess>> AppAccessAsync(Viewer viewer, IReadOnlyCollection<Guid> ids, CancellationToken ct) =>
        EffectiveAsync(viewer, "apps", ids, ct);

    /// <summary>403 <c>missing_access</c> below <paramref name="needed"/>; 404 for an app that doesn't exist or that the user can't see.</summary>
    public async Task RequireAppAsync(Viewer viewer, Guid appId, ItemAccess needed, CancellationToken ct)
    {
        var access = await db.Apps.IgnoreQueryFilters().AnyAsync(a => a.Id == appId, ct) ? await AppAccessAsync(viewer, appId, ct) : ItemAccess.None;
        if (access == ItemAccess.None)
        {
            throw ApiException.NotFound("App");
        }
        if (access < needed)
        {
            throw MissingAccess(needed);
        }
    }

    public Task<HashSet<Guid>> UsersWithAppAccessAsync(Guid id, CancellationToken ct) => AudienceIdsAsync("apps", id, ct);

    public Task<int> AppReachAsync(Guid id, CancellationToken ct) => Audience("apps", id).CountAsync(u => u.IsActive, ct);

    // --- sections (docs/02 §7.3) ---------------------------------------------------------------------------------------

    /// <summary>
    /// The sections the user may view: those of a level they are cleared for (docs/14 §2.1), and of those, without
    /// <c>view</c> rows everybody, else the groups with a row (an <c>edit</c> row implies view); admins all.
    /// </summary>
    public IQueryable<SectionEntity> VisibleSections(IQueryable<SectionEntity> sections, Viewer viewer)
    {
        if (viewer.IsAdmin)
        {
            return sections;
        }
        var groups = viewer.GroupIds.ToList();
        var clearance = viewer.Clearance;
        return sections.Where(s => s.Level <= clearance && (!db.SectionGroups.Any(g => g.SectionId == s.Id && g.Access == SectionAccess.View)
            || db.SectionGroups.Any(g => g.SectionId == s.Id && groups.Contains(g.GroupId))));
    }

    /// <summary>The field definitions of sections the user may view.</summary>
    public IQueryable<FieldDefinitionEntity> VisibleFields(IQueryable<FieldDefinitionEntity> fields, Viewer viewer)
    {
        if (viewer.IsAdmin)
        {
            return fields;
        }
        var sections = VisibleSections(db.Sections, viewer);
        return fields.Where(f => sections.Any(s => s.Id == f.SectionId));
    }

    /// <summary>
    /// Of these sections, those the user may edit (given edit on the item): visible to them (their level and groups), and
    /// without <c>edit</c> rows all, else the groups with one. The section's own rule (its <c>canEdit</c>); a value's writer asks
    /// the item's question, <see cref="EditableSectionsAsync(Viewer, Guid, IReadOnlyCollection{Guid}, CancellationToken)"/>.
    /// </summary>
    public async Task<HashSet<Guid>> EditableSectionsAsync(Viewer viewer, IReadOnlyCollection<Guid> sectionIds, CancellationToken ct)
    {
        var ids = sectionIds.Distinct().ToList();
        if (viewer.IsAdmin)
        {
            return [.. ids];
        }
        var rows = await db.SectionGroups.AsNoTracking().Where(g => ids.Contains(g.SectionId)).ToListAsync(ct);
        var levels = await db.Sections.IgnoreQueryFilters().AsNoTracking().Where(s => ids.Contains(s.Id)).ToDictionaryAsync(s => s.Id, s => s.Level, ct);
        var groups = viewer.GroupIds.ToHashSet();
        return [.. ids.Where(id =>
        {
            var mine = rows.Where(r => r.SectionId == id).ToList();
            var visible = levels.GetValueOrDefault(id, Confidentiality.StrictlyConfidential) <= viewer.Clearance
                && (mine.All(r => r.Access != SectionAccess.View) || mine.Any(r => groups.Contains(r.GroupId)));
            var editRows = mine.Where(r => r.Access == SectionAccess.Edit).ToList();
            return visible && (editRows.Count == 0 || editRows.Any(r => groups.Contains(r.GroupId)));
        })];
    }

    /// <summary>
    /// Of these sections, those whose values the user may change on this item – the one question every writer asks (sync, MCP,
    /// files, presence): with <i>edit</i> on the item those of <see cref="EditableSectionsAsync(Viewer, IReadOnlyCollection{Guid}, CancellationToken)"/>;
    /// with at least <i>report</i> also the sections an open form request names the user's person for (doc 17 §4), visible to
    /// them – the section's <i>editable for groups</i> doesn't apply then (decision #3), its visibility always does.
    /// </summary>
    public async Task<HashSet<Guid>> EditableSectionsAsync(Viewer viewer, Guid itemId, IReadOnlyCollection<Guid> sectionIds, CancellationToken ct)
    {
        var access = await ItemAccessAsync(viewer, itemId, ct);
        var editable = access >= ItemAccess.Edit ? await EditableSectionsAsync(viewer, sectionIds, ct) : [];
        var others = sectionIds.Where(id => !editable.Contains(id)).Distinct().ToList();
        if (access >= ItemAccess.Report && viewer.PersonId is { } person && others.Count > 0)
        {
            var requested = db.FormRequests.Where(r => r.ItemId == itemId && r.PersonId == person && r.State == Requests.FormRequestState.Open
                && !r.Deleted && others.Contains(r.SectionId)).Select(r => r.SectionId);
            editable.UnionWith(await VisibleSections(db.Sections.AsNoTracking(), viewer).Where(s => requested.Contains(s.Id)).Select(s => s.Id)
                .ToListAsync(ct));
        }
        return editable;
    }

    /// <summary>
    /// Which viewers see a field (docs/14 §2.6, gap 3: <i>… is editing</i> only to them), by its key: the rule of
    /// <see cref="VisibleSections"/> for the field's section, read once (a deleted field's too). A key no field ever had hides
    /// nothing: everybody.
    /// </summary>
    public async Task<Func<Viewer, bool>> FieldSeenByAsync(string fieldKey, CancellationToken ct)
    {
        var field = await db.FieldDefinitions.AsNoTracking().Where(f => f.Key == fieldKey)
            .Join(db.Sections, f => f.SectionId, s => s.Id, (f, s) => new { f.Deleted, f.Seq, s.Id, s.Level })
            .OrderBy(x => x.Deleted).ThenByDescending(x => x.Seq).FirstOrDefaultAsync(ct);
        if (field is null)
        {
            return _ => true;
        }
        var rows = await db.SectionGroups.AsNoTracking().Where(g => g.SectionId == field.Id).Select(g => new { g.GroupId, g.Access }).ToListAsync(ct);
        var open = rows.All(r => r.Access != SectionAccess.View);
        return viewer => viewer.IsAdmin
            || field.Level <= viewer.Clearance && (open || rows.Any(r => viewer.GroupIds.Contains(r.GroupId)));
    }

    /// <summary>Evictions (docs/02 §11.4) for users who lost access to a root, each with a seq of its own. Saved by the caller.</summary>
    public async Task EvictAsync(IReadOnlyCollection<Guid> userIds, DeleteRootKind kind, Guid rootId, CancellationToken ct)
    {
        if (userIds.Count == 0)
        {
            return;
        }
        var seq = await SyncCounter.NextAsync(db, userIds.Count, ct) - userIds.Count + 1;
        var now = Clock.UtcNow;
        foreach (var user in userIds)
        {
            db.SyncEvictions.Add(new SyncEvictionEntity { UserId = user, Seq = seq++, RootKind = kind, RootId = rootId, At = now });
        }
    }

    /// <summary>
    /// A structural change of what the users may see (group membership, the admin flag): their clients reset (docs/02
    /// §11.5). The caller forgets their sessions afterwards, which tells their live connections.
    /// </summary>
    public static async Task BumpAccessEpochAsync(PgpmDbContext db, IReadOnlyCollection<Guid> userIds, CancellationToken ct)
    {
        if (userIds.Count == 0)
        {
            return;
        }
        var ids = userIds.Distinct().ToList();
        await db.Users.Where(u => ids.Contains(u.Id)).ExecuteUpdateAsync(s => s.SetProperty(u => u.AccessEpoch, u => u.AccessEpoch + 1), ct);
    }
}
