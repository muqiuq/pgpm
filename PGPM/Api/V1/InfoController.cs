using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Options;
using PGPM.Api.V1.Contracts;
using PGPM.Files;
using PGPM.Maps;

namespace PGPM.Api.V1;

/// <summary>
/// The application's name and version, for everyone: the shell shows it before any sign-in. With what map videos may be:
/// the video sites (public anyway, in every page's content security policy) and the upload limit.
/// </summary>
[Route("api/v1/info")]
public sealed class InfoController(VideoSiteList videoSites, IOptionsMonitor<FilesOptions> files) : V1ControllerBase
{
    [HttpGet]
    [AllowAnonymous]
    public AppInfo Get() => new(ServerInfo.Name, ServerInfo.Version, new MapMediaInfo(videoSites.Origins, files.CurrentValue.MaxVideoBytes));
}
