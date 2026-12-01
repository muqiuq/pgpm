using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using PGPM.Api.V1.Contracts;
using PGPM.Apps;
using PGPM.Audit;
using PGPM.Sharing;

namespace PGPM.Api.V1;

/// <summary>
/// Apps online (docs/25 §7): their shares with groups and single users and their owner (manage), their versions (use) and a
/// version's restore (edit). The apps themselves are synced rows (<c>apps</c>), written through the sync.
/// </summary>
[Route("api/v1/apps")]
[Authorize]
public sealed class AppsController(AppService apps) : V1ControllerBase
{
    [HttpGet("{id:guid}/shares")]
    public async Task<IReadOnlyList<AppShareItem>> Shares(Guid id, CancellationToken ct) => await apps.SharesAsync(await Viewer.OfAsync(HttpContext, ct), id, ct);

    /// <summary>The full list replaces the app's shares: groups and users (docs/25 §7.1, D-N3).</summary>
    [HttpPut("{id:guid}/shares")]
    [Audit(AuditEvents.AppSharesChanged)]
    public async Task<IReadOnlyList<AppShareItem>> SetShares(Guid id, IReadOnlyList<AppShareRequest> shares, CancellationToken ct) =>
        await apps.SetSharesAsync(await Viewer.OfAsync(HttpContext, ct), id, shares, ct);

    [HttpGet("{id:guid}/shares/reach")]
    public async Task<ShareReachItem> Reach(Guid id, CancellationToken ct) => await apps.ReachAsync(await Viewer.OfAsync(HttpContext, ct), id, ct);

    [HttpPost("{id:guid}/owner")]
    [Audit(AuditEvents.AppOwnerChanged)]
    public async Task<IActionResult> Owner(Guid id, ItemOwnerRequest request, CancellationToken ct)
    {
        await apps.TransferOwnerAsync(await Viewer.OfAsync(HttpContext, ct), id, request.UserId, ct);
        return NoContent();
    }

    /// <summary>A dataset only the server has (docs/25 P37): online, with the right its page needs (403 <c>missing_right</c> without).</summary>
    [HttpGet("data/{dataset}")]
    public async Task<System.Text.Json.Nodes.JsonArray> Data(string dataset, [FromServices] AppServerData data, CancellationToken ct) =>
        await data.ReadAsync(await Viewer.OfAsync(HttpContext, ct), dataset, ct);

    [HttpGet("{id:guid}/versions")]
    public async Task<IReadOnlyList<AppVersionItem>> Versions(Guid id, CancellationToken ct) => await apps.VersionsAsync(await Viewer.OfAsync(HttpContext, ct), id, ct);

    [HttpGet("{id:guid}/versions/{n:int}")]
    public async Task<AppVersionDetail> Version(Guid id, int n, CancellationToken ct) => await apps.VersionAsync(await Viewer.OfAsync(HttpContext, ct), id, n, ct);

    /// <summary>A version's code and datasets back, as a new version.</summary>
    [HttpPost("{id:guid}/versions/{n:int}/restore")]
    [NotAudited("a change of a synced row: in the History and the app's versions")]
    public async Task<AppVersionItem> Restore(Guid id, int n, CancellationToken ct)
    {
        var viewer = await Viewer.OfAsync(HttpContext, ct);
        var result = await apps.RestoreAsync(viewer, id, n, ct);
        return (await apps.VersionsAsync(viewer, id, ct)).First(v => v.N == result.Version);
    }
}
