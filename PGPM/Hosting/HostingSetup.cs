using System.IO.Compression;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.ResponseCompression;
using PGPM.Api;

namespace PGPM.Hosting;

/// <summary>
/// The web host's plumbing (docs/03 §3.1, §11.1): the reverse proxy, the WebSocket keep-alive, the response headers, the
/// web UI's files at <c>/</c> with its SPA fallback, and the plain 404 for everything that matches no endpoint.
/// </summary>
public static partial class HostingSetup
{
    /// <summary>The live sync channel's keep-alive (docs/03 §3.1): below the 60 s a reverse proxy must allow idle.</summary>
    public static readonly WebSocketOptions WebSocketOptions = new() { KeepAliveInterval = TimeSpan.FromSeconds(25) };

    /// <summary>The MCP endpoint (phase 6): authenticates by its own token scheme, never by the session cookie.</summary>
    public static bool IsMcpPath(PathString path) => path.StartsWithSegments("/mcp", StringComparison.OrdinalIgnoreCase);

    public static IServiceCollection AddPgpmHosting(this IServiceCollection services, IConfiguration configuration)
    {
        // Proxy: docker, addresses and networks, comma-separated (PNMTD). Parsed here, so a bad entry stops the start instead
        // of trusting nothing.
        if (!string.IsNullOrWhiteSpace(configuration["Proxy"]))
        {
            var proxy = configuration["Proxy"]!;
            ProxySetting.Parse(proxy);
            services.Configure<ForwardedHeadersOptions>(options => ProxySetting.Configure(options, proxy));
        }
        // The sync's answers (docs/35 §3.1): JSON rows, 5–10× smaller compressed; at the fastest level, as they are made per request.
        services.AddResponseCompression(options =>
        {
            options.EnableForHttps = true;
            options.Providers.Add<BrotliCompressionProvider>();
            options.Providers.Add<GzipCompressionProvider>();
            options.MimeTypes = ["application/json"];
        });
        services.Configure<BrotliCompressionProviderOptions>(o => o.Level = CompressionLevel.Fastest);
        services.Configure<GzipCompressionProviderOptions>(o => o.Level = CompressionLevel.Fastest);
        return services;
    }

    /// <summary>The sync's HTTP answer (<c>POST /api/v1/sync</c>): the only compressed path.</summary>
    public static bool IsCompressedPath(HttpContext context) =>
        context.Request.Path.StartsWithSegments("/api/v1/sync", StringComparison.OrdinalIgnoreCase) && !context.WebSockets.IsWebSocketRequest;

    /// <summary>
    /// Compresses the sync's HTTP answers only (docs/35 §3.1, docs/06): they carry rows the viewer may read and the cursor, never
    /// a token, a CSRF value or a password, so compression can't leak a secret by the answer's size (BREACH). Every other answer,
    /// and the live channel, stays uncompressed.
    /// </summary>
    public static IApplicationBuilder UseSyncCompression(this IApplicationBuilder app) =>
        app.UseWhen(IsCompressedPath, b => b.UseResponseCompression());

    // --- response headers --------------------------------------------------------------------------------------------

    /// <summary>
    /// The web UI's policy. PNMTD's plus what a PWA needs: <c>worker-src 'self'</c> (the service worker),
    /// <c>manifest-src 'self'</c>, <c>img-src blob:</c> (images and thumbnails shown from IndexedDB via
    /// <c>URL.createObjectURL</c>), and the live channel's <c>ws(s)://</c> origin in <c>connect-src</c>: older Safari
    /// versions don't match a WebSocket against <c>'self'</c>. <c>style-src 'unsafe-inline'</c> is PrimeVue's styled
    /// mode, which writes its theme into &lt;style&gt; elements. No <c>data:</c> anywhere (assetsInlineLimit: 0). Map
    /// videos (docs/13 §4): <c>media-src 'self' blob:</c> (streamed uploads, and a file's local preview before its upload),
    /// <c>frame-src</c> the players of <c>Maps:VideoSites</c>. Apps (docs/25 §5.1): <c>'wasm-unsafe-eval'</c> lets the page and the app's
    /// worker compile the sandbox's engine (QuickJS as WebAssembly, from <c>'self'</c>); <c>eval</c> and <c>new Function</c> stay blocked.
    /// </summary>
    private const string UiCsp =
        "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' blob:; media-src 'self' blob:; " +
        "frame-src 'self'{1}; font-src 'self'; connect-src 'self'{0}; worker-src 'self'; manifest-src 'self'; object-src 'none'; " +
        "base-uri 'self'; form-action 'self'; frame-ancestors 'none'";

    private const string ApiCsp = "default-src 'none'; frame-ancestors 'none'";

    /// <summary>Security headers on every response (HSTS on https); the UI's CSP everywhere but /api, /mcp and /healthz.</summary>
    public static IApplicationBuilder UseSecurityHeaders(this IApplicationBuilder app)
    {
        var publicUrl = app.ApplicationServices.GetRequiredService<IConfiguration>()["PublicUrl"];
        var publicWebSocketOrigin = WebSocketOrigin(publicUrl);
        var videoSites = string.Concat(app.ApplicationServices.GetRequiredService<Maps.VideoSiteList>().Origins.Select(o => " " + o));
        var httpsPublicUrl = Uri.TryCreate(publicUrl, UriKind.Absolute, out var url) && url.Scheme == Uri.UriSchemeHttps;
        return app.Use((context, next) =>
        {
            var path = context.Request.Path;
            var isApi = ApiPaths.IsApi(path) || IsMcpPath(path) || path.StartsWithSegments("/healthz", StringComparison.OrdinalIgnoreCase);
            context.Response.OnStarting(() =>
            {
                var headers = context.Response.Headers;
                headers.XContentTypeOptions = "nosniff";
                headers.XFrameOptions = "DENY";
                headers["Referrer-Policy"] = "no-referrer";
                headers["Cross-Origin-Opener-Policy"] = "same-origin";
                headers["Cross-Origin-Resource-Policy"] = "same-origin";
                headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=(), payment=(), usb=()";
                // HSTS (docs/06 S-04): on https, and with an https PublicUrl (the proxy's https is what the browser saw). A
                // browser ignores it on plain http.
                if (context.Request.IsHttps || httpsPublicUrl)
                {
                    headers.StrictTransportSecurity = "max-age=31536000";
                }
                if (isApi)
                {
                    headers.ContentSecurityPolicy = ApiCsp;
                    if (!headers.ContainsKey("Cache-Control"))
                    {
                        headers.CacheControl = "no-store";
                    }
                }
                else
                {
                    var ws = publicWebSocketOrigin ?? WebSocketOrigin(context.Request);
                    headers.ContentSecurityPolicy = string.Format(System.Globalization.CultureInfo.InvariantCulture, UiCsp,
                        ws is null ? "" : " " + ws, videoSites);
                }
                return Task.CompletedTask;
            });
            return next(context);
        });
    }

    /// <summary><c>wss://host[:port]</c> of the configured PublicUrl, or null.</summary>
    internal static string? WebSocketOrigin(string? publicUrl)
    {
        if (string.IsNullOrWhiteSpace(publicUrl) || !Uri.TryCreate(publicUrl, UriKind.Absolute, out var uri)
            || (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps))
        {
            return null;
        }
        return $"{(uri.Scheme == Uri.UriSchemeHttps ? "wss" : "ws")}://{uri.Authority}";
    }

    /// <summary>The request's own origin as a WebSocket origin; nothing for a Host header that isn't a plain host[:port].</summary>
    internal static string? WebSocketOrigin(HttpRequest request)
    {
        var host = request.Host.Value;
        if (string.IsNullOrEmpty(host) || !PlainHost().IsMatch(host))
        {
            return null;
        }
        return $"{(request.IsHttps ? "wss" : "ws")}://{host}";
    }

    [GeneratedRegex(@"^(\[[0-9A-Fa-f:.]+\]|[A-Za-z0-9.-]+)(:[0-9]{1,5})?$")]
    private static partial Regex PlainHost();

    // --- the web UI ----------------------------------------------------------------------------------------------------

    /// <summary>
    /// Vite's hashed assets never change: cached for a year. Everything else (index.html, sw.js, the manifest, the icons)
    /// is revalidated, so a release is seen at once: the service worker's update check never comes from a cache.
    /// </summary>
    internal static readonly StaticFileOptions FileOptions = new()
    {
        ContentTypeProvider = ContentTypes(),
        OnPrepareResponse = context =>
        {
            context.Context.Response.Headers.CacheControl =
                context.Context.Request.Path.StartsWithSegments("/assets")
                    ? "public, max-age=31536000, immutable"
                    : "no-cache";
        },
    };

    /// <summary>The types of the build's files; <c>.mjs</c> (pdf.js' worker, doc 21 §5.3) as JavaScript, whatever the defaults say.</summary>
    private static Microsoft.AspNetCore.StaticFiles.FileExtensionContentTypeProvider ContentTypes()
    {
        var provider = new Microsoft.AspNetCore.StaticFiles.FileExtensionContentTypeProvider();
        provider.Mappings[".mjs"] = "text/javascript";
        return provider;
    }

    /// <summary>The files of the web UI's build in wwwroot (anonymous: the shell holds no data).</summary>
    public static IApplicationBuilder UseSpaFiles(this IApplicationBuilder app) => app.UseStaticFiles(FileOptions);

    /// <summary>
    /// Deep links (/projects/…) get index.html. Paths with a file extension do not, so a missing asset is a 404 rather
    /// than HTML. Unknown /api paths get a ProblemDetails 404 (401 when signed out), never the UI.
    /// </summary>
    public static void MapSpaFallback(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapFallbackToFile("{**path:nonfile}", "index.html", FileOptions)
            .AllowAnonymous();
        endpoints.MapFallback(ApiPaths.V1 + "/{**rest}", () => Results.Problem(statusCode: StatusCodes.Status404NotFound))
            .ExcludeFromDescription();
        endpoints.MapFallback("/api/{**rest}", () => Results.Problem(statusCode: StatusCodes.Status404NotFound))
            .ExcludeFromDescription();
    }

    /// <summary>
    /// Between routing and authentication: a request that matches no endpoint (a missing asset) is an empty 404, and
    /// routing's 405 stays a 405 – deny by default would answer both with 401.
    /// </summary>
    public static IApplicationBuilder UsePlainNotFound(this IApplicationBuilder app) =>
        app.Use((context, next) =>
        {
            var endpoint = context.GetEndpoint();
            if (endpoint is null)
            {
                context.Response.StatusCode = StatusCodes.Status404NotFound;
                return Task.CompletedTask;
            }
            if (endpoint.DisplayName == Http405EndpointDisplayName && endpoint.RequestDelegate is { } reject)
            {
                return reject(context);
            }
            return next(context);
        });

    /// <summary>
    /// The application property by which WebApplication knows the pipeline has its UseAuthentication (not public API:
    /// <c>WebApplicationBuilder.AuthenticationMiddlewareSetKey</c>); without it, it adds one before everything else.
    /// </summary>
    public const string AuthenticationMiddlewareSet = "__AuthenticationMiddlewareSet";

    /// <summary>The name of the endpoint HttpMethodMatcherPolicy creates for a 405 (not public API).</summary>
    public const string Http405EndpointDisplayName = "405 HTTP Method Not Supported";
}
