namespace PGPM.Api.V1.Contracts;

/// <summary><c>GET /api/v1/recent-changes?take=</c> (doc 31 §6.4): how many objects, 1–20 (5 when left out).</summary>
public sealed class RecentChangesQuery
{
    public int? Take { get; set; }
}

/// <summary>
/// The object of a line: <see cref="Kind"/> <c>item</c> (with its <see cref="Type"/> – <c>note</c>, <c>idea</c>, <c>lead</c>,
/// <c>project</c>, <c>initiative</c> – and <see cref="Number"/>) or <c>map</c> (with its <see cref="MapKind"/>); its current title.
/// </summary>
public sealed record RecentObject(string Kind, Guid Id, string? Type, int? Number, string Title, string? MapKind);

/// <summary>
/// One line of Recent changes (doc 31 §3.1): one object, placed by its newest change (<see cref="At"/>) by someone else.
/// <see cref="Kind"/>: <c>created</c>, <c>reported</c> or <c>updated</c>, from the newest change's operation. <see cref="Users"/>:
/// those who changed it, newest first, at most three; <see cref="UserCount"/> all of them. <see cref="Operation"/>: the newest
/// operation of an item, for its History (<c>?operation=</c>); null without <i>History: View</i> and for maps.
/// </summary>
public sealed record RecentChange(DateTime At, string Kind, RecentObject Object, IReadOnlyList<HistoryUser> Users, int UserCount, string? Operation);

/// <summary>
/// The lines, newest first; <see cref="Total"/>: how many objects changed in the period, <see cref="Since"/> its start (14 days
/// ago).
/// </summary>
public sealed record RecentChangesPage(IReadOnlyList<RecentChange> Items, int Total, DateTime Since);
