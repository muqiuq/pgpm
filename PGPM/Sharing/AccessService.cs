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
/// Object sharing (docs/03 §6.3, docs/02 §4): access of a user to an item (admins and the owner manage, everybody else the
/// highest level of their groups' shares and of the access-granting roles their person is assigned to the item with, doc 15
/// §2.2), the predicates the pull filters by, and what follows a change of access – the re-stamp of a subtree (new seqs,
/// same revs, so every client receives it again with its computed <c>access</c>), evictions for users who lost access, and
/// <c>access_epoch</c> bumps (a reset of the user's clients).
/// </summary>
public sealed class AccessService(PgpmDbContext db)
{
    /// <summary>The context the predicates query (for tables whose visibility joins another table).</summary>
    public PgpmDbContext Db => db;

    /// <summary>Items the user may read, tombstones included (a deleted item keeps its shares).</summary>
    public IQueryable<ItemEntity> ReadableItems(Viewer viewer) => Readable(db.Items, viewer);

    /// <summary>
    /// <paramref name="items"/> filtered to those the user may read (docs/03 §6.3): <c>is_admin OR owner_user_id = @me OR
    /// EXISTS (a live share with one of the user's groups) OR id IN (the items the user's person is assigned to with a role
    /// that grants access)</c> (doc 15 §4) – a set the database reads once per query, not per row (docs/07 §1.1). A deleted
    /// item keeps the assignments deleted with it, as it keeps its shares: they say who sees the tombstone.
    /// </summary>
    public IQueryable<ItemEntity> Readable(IQueryable<ItemEntity> items, Viewer viewer)
    {
        if (viewer.IsAdmin)
        {
            return items;
        }
        var me = viewer.UserId;
        var groups = viewer.GroupIds.ToList();
        if (viewer.PersonId is not { } person)
        {
            return items.Where(i => i.OwnerUserId == me || db.ItemShares.Any(s => s.ItemId == i.Id && !s.Deleted && groups.Contains(s.GroupId)));
        }
        var granting = GrantingRoles();
        var mine = db.Assignments.Where(a => a.PersonId == person && a.ItemId != null && granting.Any(r => r.Id == a.RoleId));
        var live = mine.Where(a => !a.Deleted).Select(a => a.ItemId);
        return items.Where(i => i.OwnerUserId == me || db.ItemShares.Any(s => s.ItemId == i.Id && !s.Deleted && groups.Contains(s.GroupId))
            || live.Contains(i.Id)
            || (i.Deleted && mine.Any(a => a.ItemId == i.Id && a.Deleted && a.DeleteBatchId == i.DeleteBatchId)));
    }

    /// <summary>The live roles that grant access (doc 15 §2.2): an item assignment with one of them is an access path.</summary>
    public IQueryable<AssignmentRoleEntity> GrantingRoles() => db.AssignmentRoles.Where(r => !r.Deleted && r.Grants != ItemAccess.None);

    /// <summary>The user's access to an item; <see cref="ItemAccess.None"/> for one that doesn't exist.</summary>
    public async Task<ItemAccess> ItemAccessAsync(Viewer viewer, Guid itemId, CancellationToken ct) =>
        (await ItemAccessAsync(viewer, [itemId], ct)).GetValueOrDefault(itemId, ItemAccess.None);

    /// <summary>
    /// The highest of owner (and admin), the groups' shares and the person's granting roles; capped at <see cref="Viewer.MaxAccess"/>.
    /// The shares and the roles come in one query (the pull computes this per page, docs/07 §1.1).
    /// </summary>
    public async Task<Dictionary<Guid, ItemAccess>> ItemAccessAsync(Viewer viewer, IReadOnlyCollection<Guid> itemIds, CancellationToken ct)
    {
        var ids = itemIds.Distinct().ToList();
        var owners = await db.Items.IgnoreQueryFilters().AsNoTracking().Where(i => ids.Contains(i.Id))
            .Select(i => new { i.Id, i.OwnerUserId, i.Deleted, i.DeleteBatchId }).ToListAsync(ct);
        var groups = viewer.GroupIds.ToList();
        var person = viewer.PersonId;
        List<Grant> grants = [];
        if (!viewer.IsAdmin && (groups.Count > 0 || person is not null))
        {
            var shares = db.ItemShares.AsNoTracking().Where(s => ids.Contains(s.ItemId) && !s.Deleted && groups.Contains(s.GroupId))
                .Select(s => new Grant { ItemId = s.ItemId, Access = s.Access, Deleted = false, BatchId = null });
            var roles = db.Assignments.AsNoTracking().Where(a => person != null && a.PersonId == person && a.ItemId != null && ids.Contains(a.ItemId.Value))
                .Join(GrantingRoles(), a => a.RoleId, r => (Guid?)r.Id,
                    (a, r) => new Grant { ItemId = a.ItemId!.Value, Access = r.Grants, Deleted = a.Deleted, BatchId = a.DeleteBatchId });
            grants = await shares.Concat(roles).ToListAsync(ct);
        }
        var byItem = grants.ToLookup(g => g.ItemId);
        return owners.ToDictionary(o => o.Id, o =>
        {
            // A role's assignment counts while live, and on a deleted item when deleted with it (as the item keeps its shares).
            var access = viewer.IsAdmin || o.OwnerUserId == viewer.UserId ? ItemAccess.Manage
                : byItem[o.Id].Where(g => !g.Deleted || (o.Deleted && g.BatchId == o.DeleteBatchId)).Select(g => g.Access)
                    .DefaultIfEmpty(ItemAccess.None).Max();
            return access > viewer.MaxAccess ? viewer.MaxAccess : access;
        });
    }

    /// <summary>A level an item's share or a role's assignment gives (<see cref="ItemAccessAsync(Viewer, IReadOnlyCollection{Guid}, CancellationToken)"/>).</summary>
    private sealed class Grant
    {
        public Guid ItemId { get; init; }

        public ItemAccess Access { get; init; }

        public bool Deleted { get; init; }

        public Guid? BatchId { get; init; }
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

    /// <summary>
    /// Every user who may read the item now (admins, the owner, the members of its shares' groups, the users of the persons
    /// assigned to it with a role that grants access).
    /// </summary>
    public async Task<HashSet<Guid>> UsersWithItemAccessAsync(Guid itemId, CancellationToken ct)
    {
        var item = await db.Items.IgnoreQueryFilters().Where(i => i.Id == itemId).Select(i => new { i.OwnerUserId, i.Deleted, i.DeleteBatchId })
            .FirstOrDefaultAsync(ct);
        if (item is null)
        {
            return [];
        }
        var owner = item.OwnerUserId;
        var groups = db.ItemShares.Where(s => s.ItemId == itemId && !s.Deleted).Select(s => s.GroupId);
        var persons = RolePersons(itemId, item.Deleted, item.DeleteBatchId);
        return [.. await db.Users.Where(u => u.IsAdmin || u.Id == owner || db.UserGroups.Any(m => m.UserId == u.Id && groups.Contains(m.GroupId))
                || db.Persons.Any(p => p.UserId == u.Id && persons.Contains(p.Id)))
            .Select(u => u.Id).ToListAsync(ct)];
    }

    /// <summary>The persons assigned to the item with a role that grants access (on a deleted item: those deleted with it).</summary>
    private IQueryable<Guid> RolePersons(Guid itemId, bool deleted, Guid? batch)
    {
        var granting = GrantingRoles();
        return db.Assignments.Where(a => a.ItemId == itemId && (!a.Deleted || (deleted && a.DeleteBatchId == batch)) && granting.Any(r => r.Id == a.RoleId))
            .Select(a => a.PersonId);
    }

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
        if (viewer.IsAdmin)
        {
            return maps;
        }
        var me = viewer.UserId;
        var groups = viewer.GroupIds.ToList();
        return maps.Where(m => m.IsTemplate || m.OwnerUserId == me || db.MapShares.Any(s => s.MapId == m.Id && !s.Deleted && groups.Contains(s.GroupId)));
    }

    public async Task<ItemAccess> MapAccessAsync(Viewer viewer, Guid mapId, CancellationToken ct) =>
        (await MapAccessAsync(viewer, [mapId], ct)).GetValueOrDefault(mapId, ItemAccess.None);

    /// <summary>
    /// As items: admins and the owner manage, everybody else the highest share of their groups. A template is read by
    /// everybody and managed with <i>Configuration: Manage</i>. Capped at <see cref="Viewer.MaxAccess"/> (an MCP token's).
    /// </summary>
    public async Task<Dictionary<Guid, ItemAccess>> MapAccessAsync(Viewer viewer, IReadOnlyCollection<Guid> mapIds, CancellationToken ct)
    {
        var ids = mapIds.Distinct().ToList();
        var maps = await db.Maps.IgnoreQueryFilters().AsNoTracking().Where(m => ids.Contains(m.Id)).Select(m => new { m.Id, m.OwnerUserId, m.IsTemplate })
            .ToListAsync(ct);
        var groups = viewer.GroupIds.ToList();
        var shares = viewer.IsAdmin || groups.Count == 0 ? []
            : await db.MapShares.AsNoTracking().Where(s => ids.Contains(s.MapId) && !s.Deleted && groups.Contains(s.GroupId))
                .Select(s => new { s.MapId, s.Access }).ToListAsync(ct);
        var byMap = shares.ToLookup(s => s.MapId, s => s.Access);
        var configures = viewer.Rights.Has(Area.Configuration, Level.Manage);
        return maps.ToDictionary(m => m.Id, m =>
        {
            var access = viewer.IsAdmin || m.OwnerUserId == viewer.UserId || (m.IsTemplate && configures) ? ItemAccess.Manage
                : byMap[m.Id].DefaultIfEmpty(ItemAccess.None).Max();
            if (m.IsTemplate && access < ItemAccess.Read)
            {
                access = ItemAccess.Read;
            }
            // As items: an MCP token's access is capped (read token read, write token edit).
            return access > viewer.MaxAccess ? viewer.MaxAccess : access;
        });
    }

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

    /// <summary>Every user who may read the map now; for a template everybody.</summary>
    public async Task<HashSet<Guid>> UsersWithMapAccessAsync(Guid mapId, CancellationToken ct)
    {
        var map = await db.Maps.IgnoreQueryFilters().Where(m => m.Id == mapId).Select(m => new { m.OwnerUserId, m.IsTemplate }).FirstOrDefaultAsync(ct);
        if (map is null)
        {
            return [];
        }
        if (map.IsTemplate)
        {
            return [.. await db.Users.Select(u => u.Id).ToListAsync(ct)];
        }
        var groups = db.MapShares.Where(s => s.MapId == mapId && !s.Deleted).Select(s => s.GroupId);
        return [.. await db.Users.Where(u => u.IsAdmin || u.Id == map.OwnerUserId || db.UserGroups.Any(m => m.UserId == u.Id && groups.Contains(m.GroupId)))
            .Select(u => u.Id).ToListAsync(ct)];
    }

    /// <summary>
    /// How many active users may read the item now (the Share dialog's reach, docs/12 §3.2): the admins, the owner, the
    /// members of its shares' groups and the users assigned with an access-granting role (doc 15 §2.2), each once.
    /// </summary>
    public async Task<int> ItemReachAsync(Guid itemId, CancellationToken ct)
    {
        var owner = await db.Items.IgnoreQueryFilters().Where(i => i.Id == itemId).Select(i => (Guid?)i.OwnerUserId).FirstOrDefaultAsync(ct);
        var groups = db.ItemShares.Where(s => s.ItemId == itemId && !s.Deleted).Select(s => s.GroupId);
        var persons = RolePersons(itemId, false, null);
        return await db.Users.CountAsync(u => u.IsActive && (u.IsAdmin || u.Id == owner || db.UserGroups.Any(m => m.UserId == u.Id && groups.Contains(m.GroupId))
            || db.Persons.Any(p => p.UserId == u.Id && persons.Contains(p.Id))), ct);
    }

    /// <summary>The same for a map; a template's reach is every active user.</summary>
    public async Task<int> MapReachAsync(Guid mapId, CancellationToken ct)
    {
        var map = await db.Maps.IgnoreQueryFilters().Where(m => m.Id == mapId).Select(m => new { m.OwnerUserId, m.IsTemplate }).FirstOrDefaultAsync(ct);
        if (map is null)
        {
            return 0;
        }
        var groups = db.MapShares.Where(s => s.MapId == mapId && !s.Deleted).Select(s => s.GroupId);
        return await db.Users.CountAsync(u => u.IsActive && (map.IsTemplate || u.IsAdmin || u.Id == map.OwnerUserId
            || db.UserGroups.Any(m => m.UserId == u.Id && groups.Contains(m.GroupId))), ct);
    }

    // --- apps (docs/25 §7.1: personal, shared with groups or single users) -------------------------------------------

    /// <summary>Apps the user may use, tombstones included: admins all, else owned, shared with a group of theirs or with them.</summary>
    public IQueryable<Apps.AppEntity> ReadableApps(Viewer viewer) => ReadableApps(db.Apps, viewer);

    public IQueryable<Apps.AppEntity> ReadableApps(IQueryable<Apps.AppEntity> apps, Viewer viewer)
    {
        if (viewer.IsAdmin)
        {
            return apps;
        }
        var me = viewer.UserId;
        var groups = viewer.GroupIds.ToList();
        return apps.Where(a => a.OwnerUserId == me
            || db.AppShares.Any(s => s.AppId == a.Id && !s.Deleted && (s.UserId == me || (s.GroupId != null && groups.Contains(s.GroupId.Value)))));
    }

    public async Task<ItemAccess> AppAccessAsync(Viewer viewer, Guid appId, CancellationToken ct) =>
        (await AppAccessAsync(viewer, [appId], ct)).GetValueOrDefault(appId, ItemAccess.None);

    /// <summary>As maps: admins and the owner manage, everybody else the highest of their groups' and their own shares.</summary>
    public async Task<Dictionary<Guid, ItemAccess>> AppAccessAsync(Viewer viewer, IReadOnlyCollection<Guid> appIds, CancellationToken ct)
    {
        var ids = appIds.Distinct().ToList();
        var apps = await db.Apps.IgnoreQueryFilters().AsNoTracking().Where(a => ids.Contains(a.Id)).Select(a => new { a.Id, a.OwnerUserId }).ToListAsync(ct);
        var me = viewer.UserId;
        var groups = viewer.GroupIds.ToList();
        var shares = viewer.IsAdmin ? []
            : await db.AppShares.AsNoTracking()
                .Where(s => ids.Contains(s.AppId) && !s.Deleted && (s.UserId == me || (s.GroupId != null && groups.Contains(s.GroupId.Value))))
                .Select(s => new { s.AppId, s.Access }).ToListAsync(ct);
        var byApp = shares.ToLookup(s => s.AppId, s => s.Access);
        return apps.ToDictionary(a => a.Id, a =>
        {
            var access = viewer.IsAdmin || a.OwnerUserId == me ? ItemAccess.Manage : byApp[a.Id].DefaultIfEmpty(ItemAccess.None).Max();
            return access > viewer.MaxAccess ? viewer.MaxAccess : access;
        });
    }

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

    /// <summary>Every user who may use the app now.</summary>
    public async Task<HashSet<Guid>> UsersWithAppAccessAsync(Guid appId, CancellationToken ct)
    {
        var owner = await db.Apps.IgnoreQueryFilters().Where(a => a.Id == appId).Select(a => (Guid?)a.OwnerUserId).FirstOrDefaultAsync(ct);
        if (owner is null)
        {
            return [];
        }
        var groups = db.AppShares.Where(s => s.AppId == appId && !s.Deleted && s.GroupId != null).Select(s => s.GroupId!.Value);
        var users = db.AppShares.Where(s => s.AppId == appId && !s.Deleted && s.UserId != null).Select(s => s.UserId!.Value);
        return [.. await db.Users.Where(u => u.IsAdmin || u.Id == owner || users.Contains(u.Id) || db.UserGroups.Any(m => m.UserId == u.Id && groups.Contains(m.GroupId)))
            .Select(u => u.Id).ToListAsync(ct)];
    }

    /// <summary>How many active users may use the app now (the Share dialog's reach).</summary>
    public async Task<int> AppReachAsync(Guid appId, CancellationToken ct)
    {
        var users = await UsersWithAppAccessAsync(appId, ct);
        return await db.Users.CountAsync(u => u.IsActive && users.Contains(u.Id), ct);
    }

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
