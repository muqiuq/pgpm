namespace PGPM.Maps;

/// <summary>Maps:* (docs/03 §14, docs/13 §2.2).</summary>
public sealed class MapsOptions
{
    public const string Section = "Maps";

    /// <summary>
    /// The sites whose players video links play in: their origins, space separated (the content security policy's
    /// <c>frame-src</c>). Empty: no links. Stream and SharePoint are added per installation (<c>https://contoso.sharepoint.com</c>).
    /// </summary>
    public string VideoSites { get; set; } = VideoSiteList.Default;
}

/// <summary>
/// The video sites a link may come from (docs/13 §2.2, §4): <c>Maps:VideoSites</c> lists the origins of the players, which
/// the content security policy lets the web UI frame. Two are known by the links people paste: YouTube's privacy-enhanced
/// player (<c>https://www.youtube-nocookie.com</c>) takes links of <c>youtube.com</c> and <c>youtu.be</c>, Vimeo's
/// (<c>https://player.vimeo.com</c>) those of <c>vimeo.com</c>; any other origin (Stream on SharePoint) takes links of its
/// own host, played as they are. A link is <c>https</c>, at most 2,000 characters, from one of those hosts.
/// PGPM.WebUI/src/maps/videos.ts knows the same.
/// </summary>
public sealed class VideoSiteList
{
    public const string Default = "https://www.youtube-nocookie.com https://player.vimeo.com";

    public const int MaxUrl = 2000;

    private static readonly Dictionary<string, string[]> KnownLinkHosts = new(StringComparer.OrdinalIgnoreCase)
    {
        ["www.youtube-nocookie.com"] = ["www.youtube-nocookie.com", "youtube-nocookie.com", "www.youtube.com", "youtube.com", "m.youtube.com", "youtu.be"],
        ["player.vimeo.com"] = ["player.vimeo.com", "vimeo.com", "www.vimeo.com"],
    };

    private readonly HashSet<string> linkHosts = new(StringComparer.OrdinalIgnoreCase);

    private VideoSiteList(IReadOnlyList<string> origins)
    {
        Origins = origins;
        foreach (var origin in origins)
        {
            var host = new Uri(origin).Host;
            foreach (var linkHost in KnownLinkHosts.GetValueOrDefault(host) ?? [host])
            {
                linkHosts.Add(linkHost);
            }
        }
    }

    /// <summary>The players' origins (<c>https://host[:port]</c>), as configured: the policy's <c>frame-src</c>.</summary>
    public IReadOnlyList<string> Origins { get; }

    /// <summary>
    /// The configured list: origins separated by spaces, commas or semicolons, each https with a host and nothing after it
    /// (a trailing slash is dropped). An entry that isn't one stops the start, as a bad <c>Proxy</c> does.
    /// </summary>
    public static VideoSiteList Parse(string? configured)
    {
        var origins = new List<string>();
        foreach (var entry in (configured ?? "").Split([' ', ',', ';', '\n', '\t'], StringSplitOptions.RemoveEmptyEntries))
        {
            var text = entry.TrimEnd('/');
            if (!Uri.TryCreate(text, UriKind.Absolute, out var uri) || uri.Scheme != Uri.UriSchemeHttps || uri.PathAndQuery != "/"
                || uri.UserInfo.Length > 0 || uri.Fragment.Length > 0 || uri.Host.Length == 0)
            {
                throw new InvalidOperationException(
                    $"Maps:VideoSites: \"{entry}\" is no https origin (https://www.youtube-nocookie.com, https://contoso.sharepoint.com).");
            }
            var origin = uri.GetLeftPart(UriPartial.Authority).ToLowerInvariant();
            if (!origins.Contains(origin, StringComparer.Ordinal))
            {
                origins.Add(origin);
            }
        }
        return new VideoSiteList(origins);
    }

    /// <summary>Whether a video link may be stored: https, at most 2,000 characters, from a host of one of the sites.</summary>
    public bool Allows(string? url) =>
        url is { Length: > 0 and <= MaxUrl } && Uri.TryCreate(url, UriKind.Absolute, out var uri) && uri.Scheme == Uri.UriSchemeHttps
        && uri.UserInfo.Length == 0 && linkHosts.Contains(uri.Host);
}
