using PGPM.Auth.Rights;
using PGPM.Items;

namespace PGPM.Api.V1.Contracts;

/// <summary>An area of the catalogue (docs/03 §6.2), its levels in order and what each allows.</summary>
public sealed record RightsAreaItem(Area Area, string Label, IReadOnlyList<RightsLevelItem> Levels);

public sealed record RightsLevelItem(Level Level, string Allows);

/// <summary>
/// A group: its level per area (an area it gives nothing in is missing), how many members it has, whether a new item of a
/// member is shared with it (docs/12 §3.3), and the confidentiality level its members are cleared for (1–3, docs/14 §2.2).
/// </summary>
public sealed record GroupItem(Guid Id, string Name, string? Description, string? EntraAppRole, bool PreselectForNewItems,
    IReadOnlyDictionary<Area, Level> Rights, int Members, DateTime CreatedAt, short Clearance);

/// <summary>
/// A group as its page has it; the members themselves come from <c>GET /users?groupId=</c>, paged (docs/12 §5). <see cref="Shared"/>:
/// how many live items of each type (<c>project</c>, <c>idea</c>, …; a type with none is missing) it is shared with (doc 24 §7);
/// the items come from <c>GET /groups/{id}/items</c>.
/// </summary>
public sealed record GroupDetail(Guid Id, string Name, string? Description, string? EntraAppRole, bool PreselectForNewItems,
    IReadOnlyDictionary<Area, Level> Rights, int Members, short Clearance, IReadOnlyDictionary<string, int> Shared);

/// <summary>An item a group is shared with (doc 24 §7): its key (<c>P-0012</c>), title, status's name, and the group's access.</summary>
public sealed record GroupShareItem(Guid ItemId, ItemType Type, string Key, string Title, string? Status, ItemAccess Access, DateTime UpdatedAt);

/// <summary>
/// <c>GET /groups/{id}/items</c>: the items of one type (default projects). Search: the key's number (<c>P-12</c>, <c>12</c>) or the
/// title. Sort: key (default), title, access, updated.
/// </summary>
public sealed class GroupSharesQuery : PageQuery
{
    public ItemType Type { get; set; } = ItemType.Project;
}

/// <summary>
/// <c>POST /groups</c>, <c>PUT /groups/{id}</c>: a level per area (None or a missing area gives nothing; on PUT, no
/// rights: unchanged), the Entra app role whose holders are its members (upper-cased; none: members are managed here),
/// and whether new items of its members are shared with it (on PUT, none: unchanged), and its clearance (1 Normal, 2
/// Confidential, 3 Strictly confidential; none: Normal on POST, unchanged on PUT).
/// </summary>
public sealed class GroupRequest
{
    public string? Name { get; init; }

    public string? Description { get; init; }

    public string? EntraAppRole { get; init; }

    public bool? PreselectForNewItems { get; init; }

    public short? Clearance { get; init; }

    public Dictionary<Area, Level>? Rights { get; init; }
}

/// <summary><c>PUT /groups/{id}/rights</c>: a level per area, all of them.</summary>
public sealed class GroupRightsRequest
{
    public Dictionary<Area, Level>? Rights { get; init; }
}

/// <summary><c>PUT /groups/{id}/members</c>: the group's members, all of them; <c>POST</c>: members to add.</summary>
public sealed class GroupMembersRequest
{
    public List<Guid>? UserIds { get; init; }
}

/// <summary><c>POST /groups/{id}/members/resolve</c>: usernames or e-mail addresses, one per line (docs/12 §3.4).</summary>
public sealed class GroupMembersResolveRequest
{
    public const int MaxLines = 1000;

    public string? Text { get; init; }
}

/// <summary>The users the pasted lines name (each once), and the lines that name nobody.</summary>
public sealed record GroupMembersResolved(IReadOnlyList<GroupCandidate> Users, IReadOnlyList<string> NotFound);

/// <summary>A user found for a group, and whether they are a member already.</summary>
public sealed record GroupCandidate(Guid Id, string Username, string DisplayName, string? Email, bool IsActive, bool IsMember);

/// <summary>What a user may do: the admin flag, their groups, and each level with the groups that give it.</summary>
public sealed record AccessItem(bool IsAdmin, IReadOnlyList<Ref> Groups, IReadOnlyList<AccessLevel> Rights);

public sealed record AccessLevel(Area Area, Level Level, IReadOnlyList<string> From);
