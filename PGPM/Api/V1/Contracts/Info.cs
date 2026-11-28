namespace PGPM.Api.V1.Contracts;

/// <summary>What this server is: shown in the drawer's footer and the sign-in page (anonymous); what its maps play.</summary>
public sealed record AppInfo(string Name, string Version, MapMediaInfo Maps);

/// <summary>
/// What map videos may be (docs/13 §2.2): the players' origins of <c>Maps:VideoSites</c> (links come from their sites; none:
/// no links) and <c>Files:MaxVideoBytes</c>. The same the content security policy of every page says.
/// </summary>
public sealed record MapMediaInfo(IReadOnlyList<string> VideoSites, long MaxVideoBytes);
