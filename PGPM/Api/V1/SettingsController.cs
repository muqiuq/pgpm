using Microsoft.AspNetCore.Mvc;
using PGPM.Api.V1.Contracts;
using PGPM.Audit;
using PGPM.Auth.Rights;
using PGPM.Settings;
using PGPM.Sharing;

namespace PGPM.Api.V1;

/// <summary>
/// <i>Administration → Settings</i> (doc 21 §2.7, §3.2): the Dashboard's boxes, the drawer's logo and second line;
/// <i>Configuration: Manage</i>. Every user reads them from the sync (<c>app_settings</c>), the sign-in page from
/// <c>/api/v1/info</c>.
/// </summary>
[Route("api/v1/config/settings")]
[RequireRight(Area.Configuration, Level.Manage)]
public sealed class SettingsController(AppSettingsService settings) : V1ControllerBase
{
    [HttpGet]
    public async Task<AppSettingsItem> Get(CancellationToken ct) => await settings.GetAsync(ct);

    [HttpPut]
    [Audit(AuditEvents.ConfigUpdated)]
    public async Task<AppSettingsItem> Update(AppSettingsRequest request, CancellationToken ct) =>
        await settings.UpdateAsync(await Viewer.OfAsync(HttpContext, ct), request, ct);

    /// <summary>The own logo (base64): 415 <c>not_an_image</c>, 413 <c>too_large</c> beyond 64 KB or 464 × 96 pixels.</summary>
    [HttpPut("logo")]
    [Audit(AuditEvents.ConfigUpdated)]
    public async Task<AppSettingsItem> SetLogo(AppLogoRequest request, CancellationToken ct) =>
        await settings.SetLogoAsync(await Viewer.OfAsync(HttpContext, ct), request, ct);

    /// <summary>Back to the PGPM mark.</summary>
    [HttpDelete("logo")]
    [Audit(AuditEvents.ConfigUpdated)]
    public async Task<AppSettingsItem> ClearLogo(CancellationToken ct) => await settings.ClearLogoAsync(await Viewer.OfAsync(HttpContext, ct), ct);
}
