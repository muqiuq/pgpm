namespace PGPM.Api.V1.Contracts;

/// <summary>
/// What this server is: shown in the drawer's footer and the sign-in page (anonymous); what its maps play; its branding (doc 21
/// §3.4) – before any sign-in.
/// </summary>
public sealed record AppInfo(string Name, string Version, MapMediaInfo Maps, BrandingInfo Branding);

/// <summary>
/// The drawer's second line and the own logo's hash (doc 21 §3.4): the logo's bytes at <c>/api/v1/info/logo/{sha256}</c>; none: the
/// PGPM mark.
/// </summary>
public sealed record BrandingInfo(string? LogoText, string? Logo);

/// <summary>
/// What map videos may be (docs/13 §2.2): the players' origins of <c>Maps:VideoSites</c> (links come from their sites; none:
/// no links) and <c>Files:MaxVideoBytes</c>. The same the content security policy of every page says.
/// </summary>
public sealed record MapMediaInfo(IReadOnlyList<string> VideoSites, long MaxVideoBytes);
