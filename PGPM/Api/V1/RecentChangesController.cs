using Microsoft.AspNetCore.Mvc;
using PGPM.Api.V1.Contracts;
using PGPM.Auth.Rights;
using PGPM.Data;
using PGPM.Sharing;
using PGPM.Sync.History;

namespace PGPM.Api.V1;

/// <summary>
/// The Dashboard's Recent changes (doc 31): which of the items and maps the user can read others changed in the last 14 days,
/// one line per object – who and when, never what. Online only. Needs <i>Recent changes: View</i>; <i>History: View</i> adds
/// each item's newest operation, for the link into its History. Not the History's controller, whose class needs that right.
/// </summary>
[Route("api/v1/recent-changes")]
[RequireRight(Area.RecentChanges, Level.View)]
public sealed class RecentChangesController(PgpmDbContext db) : V1ControllerBase
{
    /// <summary>The newest <c>take</c> (1–20, default 5) changed objects, newest first, and how many changed in the period.</summary>
    [HttpGet]
    public async Task<RecentChangesPage> List([FromQuery] RecentChangesQuery query, CancellationToken ct)
    {
        new ApiValidator()
            .Check(query.Take is null or >= 1 and <= RecentChangesReader.MaxTake, "take", $"From 1 to {RecentChangesReader.MaxTake}.")
            .ThrowIfInvalid();
        var viewer = await Viewer.OfAsync(HttpContext, ct);
        return await new RecentChangesReader(db, viewer).ListAsync(query.Take ?? RecentChangesReader.DefaultTake, ct);
    }
}
