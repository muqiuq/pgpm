using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Options;
using PGPM.Api.V1.Contracts;
using PGPM.Files;
using PGPM.Maps;
using PGPM.Settings;

namespace PGPM.Api.V1;

/// <summary>
/// The application's name and version, for everyone: the shell shows it before any sign-in. With what map videos may be:
/// the video sites (public anyway, in every page's content security policy) and the upload limit; and the branding (doc 21
/// §3.4): the drawer's second line and the own logo, which the sign-in page shows too.
/// </summary>
[Route("api/v1/info")]
public sealed class InfoController(VideoSiteList videoSites, IOptionsMonitor<FilesOptions> files, AppSettingsService settings) : V1ControllerBase
{
    [HttpGet]
    [AllowAnonymous]
    public async Task<AppInfo> Get(CancellationToken ct) =>
        new(ServerInfo.Name, ServerInfo.Version, new MapMediaInfo(videoSites.Origins, files.CurrentValue.MaxVideoBytes), await settings.BrandingAsync(ct));

    /// <summary>
    /// The own logo (doc 21 §3.4), anonymous: by its hash, so that an address never changes its image – cached for a year. 404 for
    /// another hash (an older logo, or none).
    /// </summary>
    [HttpGet("logo/{sha256}")]
    [AllowAnonymous]
    [BinaryResponse]
    public async Task<IActionResult> Logo(string sha256, CancellationToken ct)
    {
        var logo = await settings.LogoAsync(sha256, ct) ?? throw ApiException.NotFound("Logo");
        Response.Headers.CacheControl = "public, max-age=31536000, immutable";
        Response.Headers.ContentDisposition = "inline";
        return File(logo.Bytes, logo.ContentType);
    }
}
