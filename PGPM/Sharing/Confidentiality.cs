using Microsoft.EntityFrameworkCore;
using PGPM.Data;

namespace PGPM.Sharing;

/// <summary>
/// Confidentiality levels (docs/14 §2.1): every section has one, every group a clearance; a user sees a section only when one of
/// their groups is cleared for its level (and the section's groups allow, docs/02 §7.3). Three fixed levels, as smallints:
/// <see cref="Normal"/> (the default, today's behaviour), <see cref="Confidential"/>, <see cref="StrictlyConfidential"/>. A
/// user's clearance is the highest of their groups' (none: Normal); admins are cleared for every level (decision #3), an MCP
/// token acts with its user's (decision #8). Group clearances are never delivered: a user's own comes with <c>/auth/me</c>.
/// </summary>
public static class Confidentiality
{
    public const short Normal = 1;

    public const short Confidential = 2;

    public const short StrictlyConfidential = 3;

    public static readonly IReadOnlyList<short> Levels = [Normal, Confidential, StrictlyConfidential];

    public static bool IsLevel(short? level) => level is >= Normal and <= StrictlyConfidential;

    /// <summary>The level's name as the UI shows it (fixed, English only, decision #2).</summary>
    public static string Name(short level) => level switch
    {
        Confidential => "Confidential",
        StrictlyConfidential => "Strictly confidential",
        _ => "Normal",
    };

    /// <summary>The clearance of a user with these groups: the highest of the groups', Normal without; every level for admins.</summary>
    public static async Task<short> ClearanceAsync(PgpmDbContext db, IReadOnlyCollection<Guid> groupIds, bool isAdmin, CancellationToken ct = default)
    {
        if (isAdmin)
        {
            return StrictlyConfidential;
        }
        if (groupIds.Count == 0)
        {
            return Normal;
        }
        var ids = groupIds.ToList();
        return await db.Groups.AsNoTracking().Where(g => ids.Contains(g.Id)).MaxAsync(g => (short?)g.Clearance, ct) ?? Normal;
    }

    /// <summary>
    /// The users whose clearance is at least <paramref name="from"/> and below <paramref name="to"/> (admins never: they see
    /// every level): those whose view of a section changes when its level moves between the two.
    /// </summary>
    public static IQueryable<Guid> UsersClearedBetween(PgpmDbContext db, short from, short to) =>
        db.Users.Where(u => !u.IsAdmin)
            .Where(u => (db.UserGroups.Where(m => m.UserId == u.Id).Join(db.Groups, m => m.GroupId, g => g.Id, (m, g) => (short?)g.Clearance).Max() ?? Normal) >= from
                && (db.UserGroups.Where(m => m.UserId == u.Id).Join(db.Groups, m => m.GroupId, g => g.Id, (m, g) => (short?)g.Clearance).Max() ?? Normal) < to)
            .Select(u => u.Id);

    /// <summary>
    /// The members of a group whose clearance a change of the group's from <paramref name="before"/> to <paramref name="after"/>
    /// changes: their highest other group is below the higher of the two (admins never). Read before the change is saved or
    /// after – the group's own clearance is left out.
    /// </summary>
    public static async Task<List<Guid>> MembersWhoseClearanceChangesAsync(PgpmDbContext db, Guid groupId, short before, short after, CancellationToken ct)
    {
        if (before == after)
        {
            return [];
        }
        var higher = Math.Max(before, after);
        var members = await db.UserGroups.AsNoTracking().Where(m => m.GroupId == groupId && !m.User.IsAdmin)
            .Select(m => new
            {
                m.UserId,
                Others = db.UserGroups.Where(o => o.UserId == m.UserId && o.GroupId != groupId).Join(db.Groups, o => o.GroupId, g => g.Id, (o, g) => (short?)g.Clearance)
                    .Max() ?? Normal,
            }).ToListAsync(ct);
        return [.. members.Where(m => m.Others < higher).Select(m => m.UserId)];
    }
}
