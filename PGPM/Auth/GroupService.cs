using System.Globalization;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using PGPM.Api;
using PGPM.Api.V1.Contracts;
using PGPM.Audit;
using PGPM.Auth.Rights;
using PGPM.Data;
using PGPM.Items;

namespace PGPM.Auth;

/// <summary>
/// Groups and their rights (PNMTD, docs/03 §4.7), for admins only. A change drops its members' cached sessions, so it
/// applies from their next request; nobody is signed out. A group with an Entra app role has its members set at every
/// Microsoft sign-in (GGITSV): its membership can't be edited here (409 membership_managed_by_entra).
/// </summary>
public sealed partial class GroupService(PgpmDbContext db, SessionCache sessions, IHttpContextAccessor accessor)
{
    private static readonly string[] SortFields = ["name", "members", "created", "clearance"];

    /// <summary>
    /// A page of the groups (docs/12 §3.4): search in the name, description and Entra app role; sort by name (default),
    /// members, created or clearance (docs/14 §2.2).
    /// </summary>
    public async Task<Paged<GroupItem>> ListAsync(PageQuery query, CancellationToken ct)
    {
        var (field, descending) = Paging.Sort(query.Sort, "name", SortFields);
        var groups = db.Groups.AsNoTracking();
        if (SearchText.Pattern(query.Search) is { } pattern)
        {
            groups = groups.Where(g => EF.Functions.ILike(g.Name, pattern, @"\") || (g.Description != null && EF.Functions.ILike(g.Description, pattern, @"\"))
                || (g.EntraAppRole != null && EF.Functions.ILike(g.EntraAppRole, pattern, @"\")));
        }
        var rows = groups.Select(g => new { Group = g, Members = g.Members.Count });
        rows = (field, descending) switch
        {
            ("members", false) => rows.OrderBy(r => r.Members).ThenBy(r => r.Group.NormalizedName),
            ("members", true) => rows.OrderByDescending(r => r.Members).ThenBy(r => r.Group.NormalizedName),
            ("created", false) => rows.OrderBy(r => r.Group.CreatedAt).ThenBy(r => r.Group.Id),
            ("created", true) => rows.OrderByDescending(r => r.Group.CreatedAt).ThenBy(r => r.Group.Id),
            ("clearance", false) => rows.OrderBy(r => r.Group.Clearance).ThenBy(r => r.Group.NormalizedName),
            ("clearance", true) => rows.OrderByDescending(r => r.Group.Clearance).ThenBy(r => r.Group.NormalizedName),
            (_, true) => rows.OrderByDescending(r => r.Group.NormalizedName),
            _ => rows.OrderBy(r => r.Group.NormalizedName),
        };
        var page = await Paging.PageAsync(rows, query, ct);
        var ids = page.Items.Select(r => r.Group.Id).ToList();
        var rights = (await db.GroupRights.AsNoTracking().Where(r => ids.Contains(r.GroupId)).ToListAsync(ct)).ToLookup(r => r.GroupId);
        return new Paged<GroupItem>(page.Items.Select(r => new GroupItem(r.Group.Id, r.Group.Name, r.Group.Description, r.Group.EntraAppRole,
            r.Group.PreselectForNewItems, rights[r.Group.Id].ToDictionary(x => x.Area, x => x.Level), r.Members, r.Group.CreatedAt, r.Group.Clearance)).ToList(),
            page.Page, page.PageSize, page.TotalCount);
    }

    public async Task<GroupDetail> GetAsync(Guid id, CancellationToken ct)
    {
        var group = await db.Groups.AsNoTracking().Include(g => g.Rights).SingleOrDefaultAsync(g => g.Id == id, ct)
            ?? throw ApiException.NotFound("Group");
        var members = await db.UserGroups.CountAsync(m => m.GroupId == id, ct);
        var shared = await LiveShares(id).GroupBy(r => r.Item.Type).Select(g => new { g.Key, Count = g.Count() }).ToListAsync(ct);
        return new GroupDetail(group.Id, group.Name, group.Description, group.EntraAppRole, group.PreselectForNewItems, Levels(group), members,
            group.Clearance, shared.ToDictionary(x => Data.EnumText.Of(x.Key), x => x.Count));
    }

    /// <summary>A share and its item (an initializer, not a constructor: EF composes on it – grouping, filtering, ordering).</summary>
    private sealed class ShareRow
    {
        public required ItemShareEntity Share { get; init; }

        public required ItemEntity Item { get; init; }
    }

    /// <summary>The group's live shares of live items (one in the trash keeps its shares for its restore: left out).</summary>
    private IQueryable<ShareRow> LiveShares(Guid groupId) =>
        from s in db.ItemShares.AsNoTracking()
        where s.GroupId == groupId && !s.Deleted
        join i in db.Items.AsNoTracking() on s.ItemId equals i.Id
        where !i.Deleted
        select new ShareRow { Share = s, Item = i };

    private static readonly string[] ShareSortFields = ["key", "title", "access", "updated"];

    /// <summary><c>P-12</c>, <c>p-0012</c>, <c>12</c>: the number a search names, if it names one.</summary>
    [GeneratedRegex(@"^\s*(?:[a-z]{1,2}\s*-\s*)?0*(\d{1,9})\s*$", RegexOptions.IgnoreCase)]
    private static partial Regex KeyNumber();

    /// <summary>
    /// The live items of a type the group is shared with (doc 24 §7), with its access: searched by the key's number and the
    /// title, sorted by key (default), title, access (read → manage) or last change, paged. 404 for a group that isn't there.
    /// Admins only, who have manage on every item: no access filter; titles carry no level (doc 14's levels are on sections).
    /// </summary>
    public async Task<Paged<GroupShareItem>> SharesAsync(Guid id, GroupSharesQuery query, CancellationToken ct)
    {
        if (!await db.Groups.AnyAsync(g => g.Id == id, ct))
        {
            throw ApiException.NotFound("Group");
        }
        var (field, descending) = Paging.Sort(query.Sort, "key", ShareSortFields);
        var type = query.Type;
        var rows = LiveShares(id).Where(r => r.Item.Type == type);
        if (SearchText.Pattern(query.Search) is { } pattern)
        {
            int? number = KeyNumber().Match(query.Search!) is { Success: true } m ? int.Parse(m.Groups[1].Value, CultureInfo.InvariantCulture) : null;
            rows = rows.Where(r => EF.Functions.ILike(r.Item.Title, pattern, @"\") || (number != null && r.Item.Number == number));
        }
        rows = (field, descending) switch
        {
            ("title", false) => rows.OrderBy(r => r.Item.Title).ThenBy(r => r.Item.Number),
            ("title", true) => rows.OrderByDescending(r => r.Item.Title).ThenBy(r => r.Item.Number),
            ("access", false) => rows.OrderBy(r => r.Share.Access == ItemAccess.Read ? 1 : r.Share.Access == ItemAccess.Report ? 2 : r.Share.Access == ItemAccess.Edit ? 3 : 4)
                .ThenBy(r => r.Item.Number),
            ("access", true) => rows.OrderByDescending(r => r.Share.Access == ItemAccess.Read ? 1 : r.Share.Access == ItemAccess.Report ? 2 : r.Share.Access == ItemAccess.Edit ? 3 : 4)
                .ThenBy(r => r.Item.Number),
            ("updated", false) => rows.OrderBy(r => r.Item.UpdatedAt).ThenBy(r => r.Item.Number),
            ("updated", true) => rows.OrderByDescending(r => r.Item.UpdatedAt).ThenBy(r => r.Item.Number),
            (_, true) => rows.OrderByDescending(r => r.Item.Number).ThenBy(r => r.Item.Id),
            _ => rows.OrderBy(r => r.Item.Number).ThenBy(r => r.Item.Id),
        };
        var page = await Paging.PageAsync(rows, query, ct);
        var statusIds = page.Items.Where(r => r.Item.StatusId != null).Select(r => r.Item.StatusId!.Value).Distinct().ToList();
        var statuses = await db.Statuses.AsNoTracking().Where(s => statusIds.Contains(s.Id)).ToDictionaryAsync(s => s.Id, s => s.Name, ct);
        return new Paged<GroupShareItem>([.. page.Items.Select(r => new GroupShareItem(r.Item.Id, r.Item.Type,
                Sync.History.HistoryPresenter.ItemKey(r.Item.Type, r.Item.Number), r.Item.Title,
                r.Item.StatusId is { } s ? statuses.GetValueOrDefault(s) : null, r.Share.Access, r.Item.UpdatedAt))],
            page.Page, page.PageSize, page.TotalCount);
    }

    public async Task<GroupDetail> CreateAsync(GroupRequest request, CancellationToken ct)
    {
        var (name, description, role, validated) = await ValidateAsync(request, null, ct);
        var rights = validated ?? [];
        var group = new GroupEntity
        {
            Id = Lib.Helper.Ids.New(),
            Name = name,
            NormalizedName = GroupEntity.Normalize(name),
            Description = description,
            EntraAppRole = role,
            PreselectForNewItems = request.PreselectForNewItems ?? false,
            Clearance = request.Clearance ?? Sharing.Confidentiality.Normal,
            Rights = rights.Select(kv => new GroupRightEntity { Area = kv.Key, Level = kv.Value }).ToList(),
        };
        db.Groups.Add(group);
        AuditLog.Record(db, AuditEvents.GroupCreated,
            $"{name}: {Summary(rights)}{(role is null ? "" : $", Entra app role {role}")}{(group.PreselectForNewItems ? ", preselected for new items" : "")}"
            + (group.Clearance == Sharing.Confidentiality.Normal ? "" : $", cleared for {Sharing.Confidentiality.Name(group.Clearance)}"),
            AuditWho.From(accessor), Target(group));
        await db.SaveChangesAsync(ct);
        return await GetAsync(group.Id, ct);
    }

    public async Task<GroupDetail> UpdateAsync(Guid id, GroupRequest request, CancellationToken ct)
    {
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        await Sync.SyncCounter.LockAsync(db, ct);
        var group = await db.Groups.Include(g => g.Rights).SingleOrDefaultAsync(g => g.Id == id, ct) ?? throw ApiException.NotFound("Group");
        var (name, description, role, rights) = await ValidateAsync(request, id, ct);
        var who = AuditWho.From(accessor);
        var preselect = request.PreselectForNewItems ?? group.PreselectForNewItems;
        if (group.Name != name || group.Description != description || group.EntraAppRole != role || group.PreselectForNewItems != preselect)
        {
            var what = group.Name != name ? $"{group.Name} renamed {name}"
                : group.EntraAppRole != role ? $"{name}: Entra app role {group.EntraAppRole ?? "none"} → {role ?? "none"}"
                : group.Description != description ? $"{name}: description changed"
                : $"{name}: {(preselect ? "preselected" : "no longer preselected")} for new items";
            AuditLog.Record(db, AuditEvents.GroupUpdated, what, who, Target(group));
            group.Name = name;
            group.NormalizedName = GroupEntity.Normalize(name);
            group.Description = description;
            group.EntraAppRole = role;
            group.PreselectForNewItems = preselect;
        }
        var reset = rights is null ? [] : await ApplyRightsAsync(group, rights, who, ct);
        if (request.Clearance is { } clearance)
        {
            reset.AddRange(await SetClearanceAsync(group, clearance, who, ct));
        }
        await db.SaveChangesAsync(ct);
        await Sharing.AccessService.BumpAccessEpochAsync(db, reset, ct);
        await Requests.FormRequestEndings.CheckUsersAsync(db, reset, ct);
        await transaction.CommitAsync(ct);
        await ForgetMembersAsync(id, ct);
        return await GetAsync(id, ct);
    }

    /// <summary>
    /// The group's clearance (docs/14 §2.2), audited (<c>group.clearance_changed</c>). Answers the members whose own clearance
    /// changes with it (their other groups give less): what they may see changed, so their devices reset (docs/14 §2.5).
    /// </summary>
    private async Task<List<Guid>> SetClearanceAsync(GroupEntity group, short clearance, AuditWho who, CancellationToken ct)
    {
        if (group.Clearance == clearance)
        {
            return [];
        }
        AuditLog.Record(db, AuditEvents.GroupClearanceChanged,
            $"{group.Name}: clearance {Sharing.Confidentiality.Name(group.Clearance)} → {Sharing.Confidentiality.Name(clearance)}", who, Target(group));
        var affected = await Sharing.Confidentiality.MembersWhoseClearanceChangesAsync(db, group.Id, group.Clearance, clearance, ct);
        group.Clearance = clearance;
        return affected;
    }

    /// <summary><c>PUT /groups/{id}/rights</c>: the group's level per area, all of them.</summary>
    public async Task<GroupDetail> SetRightsAsync(Guid id, Dictionary<Area, Level>? request, CancellationToken ct)
    {
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        await Sync.SyncCounter.LockAsync(db, ct);
        var group = await db.Groups.Include(g => g.Rights).SingleOrDefaultAsync(g => g.Id == id, ct) ?? throw ApiException.NotFound("Group");
        var v = new ApiValidator();
        var rights = ValidateRights(request ?? [], v);
        v.ThrowIfInvalid();
        var reset = await ApplyRightsAsync(group, rights, AuditWho.From(accessor), ct);
        await db.SaveChangesAsync(ct);
        await Sharing.AccessService.BumpAccessEpochAsync(db, reset, ct);
        await Requests.FormRequestEndings.CheckUsersAsync(db, reset, ct);
        await transaction.CommitAsync(ct);
        await ForgetMembersAsync(id, ct);
        return await GetAsync(id, ct);
    }

    private async Task<List<Guid>> ApplyRightsAsync(GroupEntity group, Dictionary<Area, Level> rights, AuditWho who, CancellationToken ct)
    {
        var name = group.Name;
        var before = Levels(group);
        List<Guid> reset = [];
        var changes = RightsCatalog.Areas.Select(a => a.Area)
            .Where(a => before.GetValueOrDefault(a, Level.None) != rights.GetValueOrDefault(a, Level.None))
            .Select(a => $"{RightsCatalog.Of(a).Label}: {Show(before.GetValueOrDefault(a, Level.None))} → {Show(rights.GetValueOrDefault(a, Level.None))}")
            .ToList();
        if (changes.Count > 0)
        {
            AuditLog.Record(db, AuditEvents.GroupRightsChanged, $"{name}: {string.Join(", ", changes)}", who, Target(group));
            if (RightsCatalog.Areas.Any(a => (before.GetValueOrDefault(a.Area) == Level.ManageAll) != (rights.GetValueOrDefault(a.Area) == Level.ManageAll)))
            {
                reset = await db.UserGroups.Where(m => m.GroupId == group.Id).Select(m => m.UserId).ToListAsync(ct);
            }
            db.GroupRights.RemoveRange(group.Rights);
            await db.SaveChangesAsync(ct);
            group.Rights = rights.Select(kv => new GroupRightEntity { GroupId = group.Id, Area = kv.Key, Level = kv.Value }).ToList();
        }
        return reset;
    }

    /// <summary>
    /// Its members lose what it gave them; their accounts stay. The group stays as a tombstone for the clients (its name
    /// freed), its shares are removed with it, and its members' devices reset (their access changed).
    /// </summary>
    public async Task DeleteAsync(Guid id, CancellationToken ct)
    {
        var group = await db.Groups.SingleOrDefaultAsync(g => g.Id == id, ct) ?? throw ApiException.NotFound("Group");
        var members = await MemberNamesAsync(id, ct);
        var memberIds = await db.UserGroups.Where(m => m.GroupId == id).Select(m => m.UserId).ToListAsync(ct);
        var who = AuditWho.From(accessor);
        AuditLog.Record(db, AuditEvents.GroupDeleted, $"{group.Name} deleted; members then: {(members.Count == 0 ? "none" : string.Join(", ", members))}",
            who, Target(group));
        db.UserGroups.RemoveRange(await db.UserGroups.Where(m => m.GroupId == id).ToListAsync(ct));
        db.GroupRights.RemoveRange(await db.GroupRights.Where(r => r.GroupId == id).ToListAsync(ct));
        var batch = new Sync.DeleteBatchEntity
        {
            Id = Lib.Helper.Ids.New(), RootKind = Sync.DeleteRootKind.Other, RootTable = "groups", RootId = id, DeletedAt = Lib.Helper.Clock.UtcNow,
            DeletedBy = who.UserId,
        };
        db.DeleteBatches.Add(batch);
        group.Deleted = true;
        group.DeleteBatchId = batch.Id;
        group.EntraAppRole = null;
        foreach (var share in await db.ItemShares.Where(s => s.GroupId == id && !s.Deleted).ToListAsync(ct))
        {
            share.Deleted = true;
            share.DeleteBatchId = batch.Id;
        }
        foreach (var share in await db.MapShares.Where(s => s.GroupId == id && !s.Deleted).ToListAsync(ct))
        {
            share.Deleted = true;
            share.DeleteBatchId = batch.Id;
        }
        // Initiative forms (doc 20 §6.9) no longer go to it, nor are they available to it.
        await Initiatives.InitiativeForms.GroupDeletedAsync(db, id, batch.Id, ct);
        // Its section access goes too: who sees a section it restricted may change for everybody.
        var sectionRows = await db.SectionGroups.Where(g => g.GroupId == id).ToListAsync(ct);
        db.SectionGroups.RemoveRange(sectionRows);
        await db.SaveChangesAsync(ct);
        var affected = sectionRows.Any(r => r.Access == Config.SectionAccess.View)
            ? await db.Users.Where(u => !u.IsAdmin).Select(u => u.Id).ToListAsync(ct) : memberIds;
        await Sharing.AccessService.BumpAccessEpochAsync(db, affected, ct);
        await Requests.FormRequestEndings.CheckUsersAsync(db, affected, ct);
        affected.ForEach(sessions.Forget);
    }

    /// <summary><c>PUT /groups/{id}/members</c>: the group's members, all of them.</summary>
    public async Task<GroupDetail> SetMembersAsync(Guid id, GroupMembersRequest request, CancellationToken ct)
    {
        var group = await db.Groups.SingleOrDefaultAsync(g => g.Id == id, ct) ?? throw ApiException.NotFound("Group");
        var wanted = await KnownUsersAsync(request.UserIds, ct);
        var current = await db.UserGroups.Where(m => m.GroupId == id).ToListAsync(ct);
        var removed = current.Where(m => !wanted.Contains(m.UserId)).ToList();
        var added = wanted.Where(u => current.All(m => m.UserId != u)).ToList();
        await ChangeMembersAsync(group, added, removed, ct);
        return await GetAsync(id, ct);
    }

    /// <summary><c>POST /groups/{id}/members</c>: adds these users (members already stay as they are, docs/12 §3.4).</summary>
    public async Task<GroupDetail> AddMembersAsync(Guid id, GroupMembersRequest request, CancellationToken ct)
    {
        var group = await db.Groups.SingleOrDefaultAsync(g => g.Id == id, ct) ?? throw ApiException.NotFound("Group");
        var wanted = await KnownUsersAsync(request.UserIds, ct);
        var current = await db.UserGroups.Where(m => m.GroupId == id && wanted.Contains(m.UserId)).Select(m => m.UserId).ToListAsync(ct);
        await ChangeMembersAsync(group, wanted.Except(current).ToList(), [], ct);
        return await GetAsync(id, ct);
    }

    /// <summary><c>DELETE /groups/{id}/members/{userId}</c>: one member less (not a member: nothing to do).</summary>
    public async Task RemoveMemberAsync(Guid id, Guid userId, CancellationToken ct)
    {
        var group = await db.Groups.SingleOrDefaultAsync(g => g.Id == id, ct) ?? throw ApiException.NotFound("Group");
        var membership = await db.UserGroups.Where(m => m.GroupId == id && m.UserId == userId).ToListAsync(ct);
        await ChangeMembersAsync(group, [], membership, ct);
    }

    /// <summary>
    /// <c>POST /groups/{id}/members/resolve</c>: the users pasted lines name, by username or e-mail address (not
    /// case-sensitive; "Name &lt;address&gt;" and lists separated by commas or semicolons too), each once, and the lines that
    /// name nobody (docs/12 §3.4). Changes nothing.
    /// </summary>
    public async Task<GroupMembersResolved> ResolveAsync(Guid id, GroupMembersResolveRequest request, CancellationToken ct)
    {
        if (!await db.Groups.AnyAsync(g => g.Id == id, ct))
        {
            throw ApiException.NotFound("Group");
        }
        var lines = (request.Text ?? "").Split(['\n', '\r', ',', ';'], StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Select(l => l.LastIndexOf('<') is var open and >= 0 && l.EndsWith('>') ? l[(open + 1)..^1].Trim() : l)
            .Where(l => l.Length > 0).DistinctBy(l => l.ToLowerInvariant()).ToList();
        new ApiValidator().Check(lines.Count <= GroupMembersResolveRequest.MaxLines, "text", $"At most {GroupMembersResolveRequest.MaxLines} lines.")
            .ThrowIfInvalid();
        var keys = lines.Select(l => l.ToLowerInvariant()).ToList();
        var users = await db.Users.AsNoTracking().Where(u => keys.Contains(u.NormalizedUsername) || (u.Email != null && keys.Contains(u.Email.ToLower())))
            .Select(u => new { u.Id, u.Username, u.NormalizedUsername, u.DisplayName, u.Email, u.IsActive, IsMember = u.Groups.Any(m => m.GroupId == id) })
            .ToListAsync(ct);
        bool Names(string key, string normalized, string? email) => key == normalized || key == email?.ToLowerInvariant();
        var found = new List<GroupCandidate>();
        var notFound = new List<string>();
        foreach (var (line, key) in lines.Zip(keys))
        {
            // A username first: an address may be someone else's username.
            var user = users.FirstOrDefault(u => u.NormalizedUsername == key) ?? users.FirstOrDefault(u => Names(key, u.NormalizedUsername, u.Email));
            if (user is null)
            {
                notFound.Add(line);
            }
            else if (found.All(f => f.Id != user.Id))
            {
                found.Add(new GroupCandidate(user.Id, user.Username, user.DisplayName, user.Email, user.IsActive, user.IsMember));
            }
        }
        return new GroupMembersResolved(found, notFound);
    }

    /// <summary>The ids, each once; 400 userIds for one that is no user.</summary>
    private async Task<List<Guid>> KnownUsersAsync(List<Guid>? ids, CancellationToken ct)
    {
        var wanted = (ids ?? []).Distinct().ToList();
        var known = await db.Users.CountAsync(u => wanted.Contains(u.Id), ct);
        new ApiValidator().Check(known == wanted.Count, "userIds", "Unknown user.").ThrowIfInvalid();
        return wanted;
    }

    /// <summary>
    /// Adds and removes members, with one audit entry; their devices reset and their sessions are reloaded. 409
    /// membership_managed_by_entra for a group with an Entra app role (when anything would change).
    /// </summary>
    private async Task ChangeMembersAsync(GroupEntity group, IReadOnlyList<Guid> added, IReadOnlyList<UserGroupEntity> removed, CancellationToken ct)
    {
        if (removed.Count + added.Count == 0)
        {
            return;
        }
        if (group.EntraAppRole is not null)
        {
            throw UserAccounts.ManagedByEntra(group);
        }
        var ids = added.Concat(removed.Select(m => m.UserId)).ToList();
        var names = await db.Users.Where(u => ids.Contains(u.Id)).ToDictionaryAsync(u => u.Id, u => u.Username, ct);
        var parts = new List<string>();
        if (added.Count > 0)
        {
            parts.Add("added " + string.Join(", ", added.Select(u => names[u]).Order()));
        }
        if (removed.Count > 0)
        {
            parts.Add("removed " + string.Join(", ", removed.Select(m => names[m.UserId]).Order()));
        }
        AuditLog.Record(db, AuditEvents.GroupMembersChanged, $"{group.Name}: {string.Join("; ", parts)}", AuditWho.From(accessor), Target(group));
        db.UserGroups.RemoveRange(removed);
        db.UserGroups.AddRange(added.Select(u => new UserGroupEntity { UserId = u, GroupId = group.Id }));
        await db.SaveChangesAsync(ct);
        // What they may see changed: their devices reset (docs/02 §11.5), and requests they can't answer any more end (doc 17 §2.5).
        await Sharing.AccessService.BumpAccessEpochAsync(db, ids, ct);
        await Requests.FormRequestEndings.CheckUsersAsync(db, ids, ct);
        ids.ForEach(sessions.Forget);
    }

    /// <summary>A user's effective rights, and which groups give each level (docs/03 §4.7).</summary>
    public async Task<AccessItem> AccessAsync(Guid userId, CancellationToken ct)
    {
        var user = await db.Users.AsNoTracking().Where(u => u.Id == userId).Select(u => new { u.IsAdmin }).SingleOrDefaultAsync(ct)
            ?? throw ApiException.NotFound("User");
        var groups = await db.Groups.AsNoTracking().Include(g => g.Rights).Where(g => g.Members.Any(m => m.UserId == userId))
            .OrderBy(g => g.NormalizedName).ToListAsync(ct);
        var combined = UserRights.Combine(groups.SelectMany(g => g.Rights.Select(r => (r.Area, r.Level))));
        var rights = RightsCatalog.Areas.Where(a => combined.ContainsKey(a.Area)).Select(a => new AccessLevel(a.Area, combined[a.Area],
            groups.Where(g => g.Rights.Any(r => r.Area == a.Area && r.Level == combined[a.Area])).Select(g => g.Name).ToList())).ToList();
        return new AccessItem(user.IsAdmin, groups.Select(g => new Ref(g.Id, g.Name)).ToList(), rights);
    }

    public static IReadOnlyList<RightsAreaItem> Catalog() => RightsCatalog.Areas
        .Select(a => new RightsAreaItem(a.Area, a.Label, a.Levels.Select(l => new RightsLevelItem(l.Level, l.Allows)).ToList())).ToList();

    private async Task<(string Name, string? Description, string? Role, Dictionary<Area, Level>? Rights)> ValidateAsync(GroupRequest request, Guid? id,
        CancellationToken ct)
    {
        var name = request.Name?.Trim() ?? "";
        var description = string.IsNullOrWhiteSpace(request.Description) ? null : request.Description.Trim();
        var role = GroupEntity.NormalizeAppRole(request.EntraAppRole);
        var v = new ApiValidator()
            .Check(name.Length is >= 1 and <= 100, "name", "1 to 100 characters.")
            .Check(description is null || description.Length <= 500, "description", "At most 500 characters.")
            .Check(role is null || (role.Length <= 120 && role.All(c => c is > ' ' and < '\u007f')), "entraAppRole",
                "An app role's value: at most 120 characters, no spaces.")
            .Check(request.Clearance is null || Sharing.Confidentiality.IsLevel(request.Clearance), "clearance",
                "1 (Normal), 2 (Confidential) or 3 (Strictly confidential).");
        var rights = request.Rights is null ? null : ValidateRights(request.Rights, v);
        v.ThrowIfInvalid();
        var normalized = GroupEntity.Normalize(name);
        if (await db.Groups.AnyAsync(g => g.NormalizedName == normalized && g.Id != id, ct))
        {
            throw ApiException.Conflict(ApiErrorCodes.DuplicateKey, $"A group named {name} exists already.");
        }
        if (role is not null && await db.Groups.AnyAsync(g => g.EntraAppRole == role && g.Id != id, ct))
        {
            throw ApiException.Conflict(ApiErrorCodes.DuplicateKey, $"Another group follows the Entra app role {role}.");
        }
        return (name, description, role, rights);
    }

    /// <summary>The levels a request asks for: each one its area's (400 rights otherwise); None gives nothing.</summary>
    private static Dictionary<Area, Level> ValidateRights(Dictionary<Area, Level> requested, ApiValidator v)
    {
        var rights = new Dictionary<Area, Level>();
        foreach (var (area, level) in requested)
        {
            if (level == Level.None)
            {
                continue;
            }
            if (!Enum.IsDefined(area) || RightsCatalog.Of(area).Rank(level) == 0)
            {
                v.Add("rights", Enum.IsDefined(area)
                    ? $"{RightsCatalog.Of(area).Label} has no level {level}: {string.Join(", ", RightsCatalog.Of(area).Levels.Select(l => l.Level))}."
                    : $"No area {area}.");
                continue;
            }
            rights[area] = level;
        }
        return rights;
    }

    private async Task ForgetMembersAsync(Guid id, CancellationToken ct) =>
        (await db.UserGroups.Where(m => m.GroupId == id).Select(m => m.UserId).ToListAsync(ct)).ForEach(sessions.Forget);

    private Task<List<string>> MemberNamesAsync(Guid id, CancellationToken ct) =>
        db.UserGroups.Where(m => m.GroupId == id).Join(db.Users, m => m.UserId, u => u.Id, (m, u) => u.Username).OrderBy(n => n).ToListAsync(ct);

    private static IReadOnlyDictionary<Area, Level> Levels(GroupEntity group) => group.Rights.ToDictionary(r => r.Area, r => r.Level);

    private static string Summary(IReadOnlyDictionary<Area, Level> rights) => rights.Count == 0 ? "no rights"
        : string.Join(", ", RightsCatalog.Areas.Where(a => rights.ContainsKey(a.Area)).Select(a => $"{a.Label} {rights[a.Area]}"));

    private static string Show(Level level) => level == Level.None ? "none" : level.ToString();

    private static AuditTarget Target(GroupEntity group) => AuditTarget.Group(group.Id, group.Name);
}
