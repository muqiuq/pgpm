using System.Net;
using Microsoft.Extensions.Options;

namespace PGPM.Ai;

/// <summary>
/// One OpenAI-compatible server (docs/25 §4.1): its id, what it is called, its base URL (<c>…/v1</c>: <c>chat/completions</c>
/// and <c>responses</c> go below it) and its key (empty for a local server that needs none).
/// </summary>
public sealed record AiProvider(string Id, string Label, string BaseUrl, string Key)
{
    public bool IsOpenRouter => Uri.TryCreate(BaseUrl, UriKind.Absolute, out var uri) && uri.Host.EndsWith("openrouter.ai", StringComparison.OrdinalIgnoreCase);

    public string ChatUrl => $"{BaseUrl.TrimEnd('/')}/chat/completions";

    public string ResponsesUrl => $"{BaseUrl.TrimEnd('/')}/responses";

    public bool KeySet => Key.Length > 0;
}

/// <summary>
/// The providers of <c>.env</c>, read and checked once at the start (PLM's <c>AiProviders.Parse</c>): a bad URL, a duplicate
/// id, or a key sent over plain http to a host outside a private network stops the start with one line. <c>default</c> is
/// PNMTD's <c>Ai__BaseUrl</c> with <c>Ai__ApiKey</c>.
/// </summary>
public sealed class AiProviderList
{
    public const string DefaultId = "default";

    public IReadOnlyList<AiProvider> All { get; }

    public AiProviderList(IOptions<AiOptions> options)
    {
        All = Parse(options.Value);
    }

    public AiProvider? Find(string id) => All.FirstOrDefault(p => string.Equals(p.Id, id, StringComparison.Ordinal));

    public static IReadOnlyList<AiProvider> Parse(AiOptions o)
    {
        var list = new List<AiProvider>();
        if (!string.IsNullOrWhiteSpace(o.BaseUrl))
        {
            list.Add(Make(DefaultId, null, o.BaseUrl, o.ApiKey, "Ai__BaseUrl"));
        }
        for (var i = 0; i < o.Providers.Count; i++)
        {
            var p = o.Providers[i];
            var at = $"Ai__Providers__{i}";
            if (string.IsNullOrWhiteSpace(p.Id) || !System.Text.RegularExpressions.Regex.IsMatch(p.Id, "^[a-z0-9][a-z0-9_-]{0,39}$"))
            {
                throw new InvalidOperationException($"{at}__Id: lower-case letters, digits, - and _, at most 40 (docs/25 §4.1).");
            }
            if (list.Any(x => x.Id == p.Id))
            {
                throw new InvalidOperationException($"{at}__Id: \"{p.Id}\" is there twice (docs/25 §4.1).");
            }
            list.Add(Make(p.Id, p.Label, p.Url, p.Key, $"{at}__Url"));
        }
        return list;
    }

    private static AiProvider Make(string id, string? label, string url, string? key, string setting)
    {
        if (!Uri.TryCreate(url?.Trim(), UriKind.Absolute, out var uri) || uri.Scheme is not ("http" or "https") || !string.IsNullOrEmpty(uri.Query))
        {
            throw new InvalidOperationException($"{setting}: an http(s) base URL such as https://openrouter.ai/api/v1 (docs/25 §4.1).");
        }
        key = key?.Trim() ?? "";
        if (uri.Scheme == "http" && key.Length > 0 && !IsPrivate(uri))
        {
            throw new InvalidOperationException($"{setting}: a key goes over https only, unless the server is in a private network (docs/25 §4.1).");
        }
        var name = label?.Trim() is { Length: > 0 } given ? given
            : uri.Host.EndsWith("openrouter.ai", StringComparison.OrdinalIgnoreCase) ? "OpenRouter" : uri.Host;
        return new AiProvider(id, name, uri.ToString().TrimEnd('/'), key);
    }

    /// <summary>localhost, a private or link-local address, or a name without a dot (a container's).</summary>
    internal static bool IsPrivate(Uri uri)
    {
        if (uri.IsLoopback || !uri.Host.Contains('.'))
        {
            return true;
        }
        if (!IPAddress.TryParse(uri.Host, out var ip))
        {
            return uri.Host.EndsWith(".local", StringComparison.OrdinalIgnoreCase) || uri.Host.EndsWith(".internal", StringComparison.OrdinalIgnoreCase);
        }
        var b = ip.MapToIPv4().GetAddressBytes();
        return ip.AddressFamily == System.Net.Sockets.AddressFamily.InterNetwork && (b[0] == 10 || (b[0] == 172 && b[1] is >= 16 and <= 31)
            || (b[0] == 192 && b[1] == 168) || (b[0] == 169 && b[1] == 254)) || ip.IsIPv6LinkLocal || ip.IsIPv6UniqueLocal;
    }
}
