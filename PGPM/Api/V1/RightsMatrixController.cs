using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using PGPM.Api.V1.Contracts;
using PGPM.Audit;
using PGPM.Auth;
using PGPM.Auth.Rights;
using PGPM.Data;
using PGPM.Items;
using PGPM.Sharing;
using PGPM.Sync;

namespace PGPM.Api.V1;

public sealed record DefaultShareSetting(Area Area, ItemAccess Access, int Objects);

/// <summary><c>PUT /groups/{id}/default-shares</c>: the level per type to set (<c>none</c>: off); types not named stay.</summary>
public sealed class DefaultSharesRequest
{
    public Dictionary<Area, ItemAccess>? Levels { get; init; }
}
public sealed record MatrixGroup(Guid Id, string Name, bool ManagedByEntra);
public sealed record MatrixColumn(Guid Id, string Name, string? Key);
public sealed record MatrixCell(Guid GroupId, Guid ColumnId, string Source, ItemAccess? Access);
public sealed record RightsMatrix(Paged<MatrixGroup> Groups, Paged<MatrixColumn> Columns, IReadOnlyList<MatrixCell> Cells);

[Route("api/v1/groups")]
[RequireAdmin]
public sealed class RightsMatrixController(PgpmDbContext db, SyncWriter writer, SessionCache sessions) : V1ControllerBase
{
    private static readonly Area[] SharedAreas = [Area.Notes, Area.Ideas, Area.Leads, Area.Projects, Area.Initiatives, Area.Maps, Area.Apps];

    [HttpGet("{id:guid}/default-shares")]
    public async Task<IReadOnlyList<DefaultShareSetting>> Defaults(Guid id, CancellationToken ct)
    {
        if (!await db.Groups.AnyAsync(g => g.Id == id, ct))
        {
            throw ApiException.NotFound("Group");
        }
        var levels = await db.DefaultShares.Where(s => s.GroupId == id).ToDictionaryAsync(s => s.Area, s => s.Access, ct);
        var counts = await db.ShareObjects.Where(o => !o.Deleted).GroupBy(o => o.Area).Select(g => new { g.Key, Count = g.Count() })
            .ToDictionaryAsync(g => g.Key, g => g.Count, ct);
        return [.. SharedAreas.Select(a => new DefaultShareSetting(a, levels.GetValueOrDefault(a), counts.GetValueOrDefault(a)))];
    }

    /// <summary>
    /// The group's Default Share for the types named (doc 26 §2; types not named stay), as its page saves them: all at once,
    /// one audit entry and one access-epoch bump for the members, so their devices reset once per save, not once per type
    /// (docs/28 M12). <c>none</c> turns a type off; Report isn't a level of maps and apps.
    /// </summary>
    [HttpPut("{id:guid}/default-shares")]
    [Audit(AuditEvents.GroupRightsChanged)]
    public async Task<IActionResult> SetDefaults(Guid id, DefaultSharesRequest request, CancellationToken ct)
    {
        var wanted = request.Levels ?? throw ApiException.Invalid("levels", "Name the types to change.");
        if (wanted.Any(w => !SharedAreas.Contains(w.Key) || !Enum.IsDefined(w.Value) || (w.Key is Area.Maps or Area.Apps && w.Value == ItemAccess.Report)))
        {
            throw ApiException.Invalid("access", "Choose a supported type and access level.");
        }
        await using var write = await writer.BeginAsync(await Viewer.OfAsync(HttpContext, ct), ChangeSource.Ui, HttpContext.TraceIdentifier, ct);
        using var scope = ChangeContext.Use(write.Context());
        var group = await db.Groups.SingleOrDefaultAsync(g => g.Id == id, ct) ?? throw ApiException.NotFound("Group");
        var rules = await db.DefaultShares.Where(s => s.GroupId == id).ToDictionaryAsync(s => s.Area, ct);
        List<string> changes = [];
        foreach (var area in SharedAreas.Where(wanted.ContainsKey))
        {
            var (level, rule) = (wanted[area], rules.GetValueOrDefault(area));
            var before = rule?.Access ?? ItemAccess.None;
            if (level == before)
            {
                continue;
            }
            if (level == ItemAccess.None)
            {
                db.DefaultShares.Remove(rule!);
            }
            else if (rule is null)
            {
                db.DefaultShares.Add(new DefaultShare { GroupId = id, Area = area, Access = level });
            }
            else
            {
                rule.Access = level;
            }
            changes.Add($"{area} default share {before} → {level}");
        }
        if (changes.Count == 0)
        {
            return NoContent();
        }
        // Deliver the group's computed default shares even to creators outside the group.
        db.Entry(group).Property(g => g.Name).IsModified = true;
        AuditLog.Target(AuditTarget.Group(id, group.Name));
        AuditLog.Summary($"{group.Name}: {string.Join(", ", changes)}");
        await db.SaveChangesAsync(ct);
        var members = await db.UserGroups.Where(m => m.GroupId == id).Select(m => m.UserId).ToListAsync(ct);
        await AccessService.BumpAccessEpochAsync(db, members, ct);
        await Requests.FormRequestEndings.CheckUsersAsync(db, members, ct);
        await write.CommitAsync(ct);
        members.ForEach(sessions.Forget);
        return NoContent();
    }

    [HttpGet("matrix")]
    public async Task<RightsMatrix> Matrix([FromQuery] string axis, [FromQuery] int groupPage = 1, [FromQuery] int columnPage = 1,
        [FromQuery] string? groupSearch = null, [FromQuery] string? columnSearch = null, CancellationToken ct = default)
    {
        var groupQuery = db.Groups.AsNoTracking();
        if (SearchText.Pattern(groupSearch) is { } pattern)
        {
            groupQuery = groupQuery.Where(g => EF.Functions.ILike(g.Name, pattern));
        }
        var groups = await Paging.PageAsync(groupQuery.OrderBy(g => g.NormalizedName).ThenBy(g => g.Id)
            .Select(g => new MatrixGroup(g.Id, g.Name, g.EntraAppRole != null)), new PageQuery { Page = groupPage, PageSize = 15 }, ct);
        var groupIds = groups.Items.Select(g => g.Id).ToList();
        var paging = new PageQuery { Page = columnPage, PageSize = 8 };
        var search = SearchText.Pattern(columnSearch);
        if (axis == "Users")
        {
            var users = db.Users.Where(u => search == null || EF.Functions.ILike(u.DisplayName, search) || EF.Functions.ILike(u.Username, search));
            var columns = await Paging.PageAsync(users.OrderBy(u => u.NormalizedUsername).ThenBy(u => u.Id)
                .Select(u => new MatrixColumn(u.Id, u.DisplayName, u.Username)), paging, ct);
            var ids = columns.Items.Select(c => c.Id).ToList();
            var cells = await db.UserGroups.Where(m => ids.Contains(m.UserId) && groupIds.Contains(m.GroupId))
                .Select(m => new MatrixCell(m.GroupId, m.UserId, "member", null)).ToListAsync(ct);
            return new RightsMatrix(groups, columns, cells);
        }
        if (!Enum.TryParse<Area>(axis, out var area) || !SharedAreas.Contains(area))
        {
            throw ApiException.Invalid("axis", "Choose Users or a shareable object type.");
        }
        var objects = db.ShareObjects.Where(o => !o.Deleted && o.Area == area &&
            (search == null || EF.Functions.ILike(o.Name, search) || (o.Key != null && EF.Functions.ILike(o.Key, search))));
        var objectsPage = await Paging.PageAsync(objects.OrderBy(o => o.Name).ThenBy(o => o.Id)
            .Select(o => new MatrixColumn(o.Id, o.Name, o.Key)), paging, ct);
        var objectIds = objectsPage.Items.Select(c => c.Id).ToList();
        var kind = area switch { Area.Maps => "maps", Area.Apps => "apps", _ => "items" };
        var grants = await db.ObjectGrants.Where(g => g.Kind == kind && objectIds.Contains(g.ObjectId) && g.GroupId != null && groupIds.Contains(g.GroupId.Value))
            .Select(g => new MatrixCell(g.GroupId!.Value, g.ObjectId, g.Source, g.Access)).ToListAsync(ct);
        return new RightsMatrix(groups, objectsPage, grants);
    }
}
