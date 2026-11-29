using System.Net;
using System.Text;
using System.Text.Json.Nodes;
using Microsoft.Extensions.Logging.Abstractions;
using PGPM.Data;
using PGPM.Tests.Content;
using PGPM.Tests.Sync;
using static PGPM.Tests.Sync.SyncKit;

namespace PGPM.Tests.Config;

/// <summary>
/// <i>Administration → Settings</i> (doc 21 §2.7, §3.2), on a database of their own (the one row is everyone's): the Dashboard's
/// boxes and the drawer's logo and second line need <i>Configuration: Manage</i>, are checked, audited, and reach every device
/// through the sync; the anonymous <c>/api/v1/info</c> names the branding and serves the logo by its hash.
/// </summary>
[TestClass]
public sealed class AppSettingsTests
{
    private static TestApp app = null!;

    [ClassInitialize]
    public static void Start(TestContext _)
    {
        var connection = TestDefaults.CreateDatabase("pgpm_test_settings");
        using (var db = PgpmDbContext.Create(connection))
        {
            DatabaseMigrator.Migrate(db, NullLogger.Instance);
            TestUsers.Seed(db);
        }
        app = new TestApp(new Dictionary<string, string?> { ["Database:ConnectionString"] = connection });
    }

    [ClassCleanup]
    public static void Stop() => app.Dispose();

    private static async Task<JsonObject> SendAsync(HttpClient client, HttpMethod method, string url, JsonNode? body = null,
        HttpStatusCode expected = HttpStatusCode.OK)
    {
        using var request = new HttpRequestMessage(method, url);
        if (body is not null)
        {
            request.Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json");
        }
        using var response = await client.SendAsync(request);
        var text = await response.Content.ReadAsStringAsync();
        Assert.AreEqual(expected, response.StatusCode, text);
        return text.Length == 0 ? [] : JsonNode.Parse(text) as JsonObject ?? [];
    }

    private static JsonObject Settings(string? title = "Welcome to the hub", string? body = "Read **the playbook**.", string? logoText = null) => new()
    {
        ["welcomeShown"] = true, ["welcomeTitle"] = title, ["welcomeBody"] = body, ["initiativeTitle"] = "Got an idea?",
        ["initiativeText"] = "Tell us.", ["logoText"] = logoText,
    };

    [TestMethod]
    public async Task TheSettingsNeedConfigurationManageAndReachEveryDevice()
    {
        var manager = app.ClientWithRights("Configuration:Manage");
        await SendAsync(app.Client(TestUsers.Member), HttpMethod.Get, "/api/v1/config/settings", expected: HttpStatusCode.Forbidden);
        await SendAsync(app.Client(TestUsers.Member), HttpMethod.Put, "/api/v1/config/settings", Settings(), HttpStatusCode.Forbidden);

        var saved = await SendAsync(manager, HttpMethod.Put, "/api/v1/config/settings", Settings(logoText: "  Innovation Hub  "));
        Assert.IsTrue(saved.Bool("welcomeShown"));
        Assert.AreEqual("Innovation Hub", saved.Str("logoText"));
        var read = await SendAsync(manager, HttpMethod.Get, "/api/v1/config/settings");
        Assert.AreEqual("Welcome to the hub", read.Str("welcomeTitle"));

        // Every signed-in user's device has the row, and sees a change live on its next sync.
        var device = new SyncClient(app.Client(TestUsers.Member));
        await device.SyncAllAsync();
        var row = device.Rows("app_settings").Single();
        Assert.AreEqual("Read **the playbook**.", row.Str("welcomeBody"));
        Assert.AreEqual("Got an idea?", row.Str("initiativeTitle"));
        await SendAsync(manager, HttpMethod.Put, "/api/v1/config/settings", Settings(title: null, body: "  "));
        await device.SyncAllAsync();
        row = device.Rows("app_settings").Single();
        Assert.IsNull(row.Str("welcomeTitle"));
        Assert.IsNull(row.Str("welcomeBody"));
    }

    [TestMethod]
    public async Task TheTextsAreChecked()
    {
        var manager = app.ClientWithRights("Configuration:Manage");
        await SendAsync(manager, HttpMethod.Put, "/api/v1/config/settings", Settings(title: new string('t', 121)), HttpStatusCode.BadRequest);
        await SendAsync(manager, HttpMethod.Put, "/api/v1/config/settings", Settings(title: "Two\nlines"), HttpStatusCode.BadRequest);
        await SendAsync(manager, HttpMethod.Put, "/api/v1/config/settings", Settings(body: new string('b', 20_001)), HttpStatusCode.BadRequest);
        await SendAsync(manager, HttpMethod.Put, "/api/v1/config/settings", Settings(logoText: new string('l', 41)), HttpStatusCode.BadRequest);
        await SendAsync(manager, HttpMethod.Put, "/api/v1/config/settings", Settings(logoText: new string('l', 40)));
    }

    [TestMethod]
    public async Task TheLogoIsCheckedAndServedByItsHashBeforeTheSignIn()
    {
        var manager = app.ClientWithRights("Configuration:Manage");
        await SendAsync(manager, HttpMethod.Put, "/api/v1/config/settings", Settings(logoText: "Innovation Hub"));
        var png = FileTests.Png(200, 48);
        var saved = await SendAsync(manager, HttpMethod.Put, "/api/v1/config/settings/logo", new JsonObject { ["data"] = Convert.ToBase64String(png) });
        var sha = saved.Str("logoSha256")!;
        Assert.AreEqual(200, saved.Int("logoWidth"));
        Assert.AreEqual(48, saved.Int("logoHeight"));

        // Anonymous: the info names it, its address serves it – without its metadata –, an old address nothing.
        var anonymous = app.Client();
        var info = await SendAsync(anonymous, HttpMethod.Get, "/api/v1/info");
        Assert.AreEqual("Innovation Hub", info["branding"].Str("logoText"));
        Assert.AreEqual(sha, info["branding"].Str("logo"));
        using (var logo = await anonymous.GetAsync($"/api/v1/info/logo/{sha}"))
        {
            Assert.AreEqual(HttpStatusCode.OK, logo.StatusCode);
            Assert.AreEqual("image/png", logo.Content.Headers.ContentType?.MediaType);
            Assert.Contains("immutable", logo.Headers.CacheControl?.ToString() ?? "");
            var bytes = await logo.Content.ReadAsByteArrayAsync();
            Assert.DoesNotContain("Author", Encoding.Latin1.GetString(bytes));
        }
        using (var old = await anonymous.GetAsync($"/api/v1/info/logo/{new string('0', 64)}"))
        {
            Assert.AreEqual(HttpStatusCode.NotFound, old.StatusCode);
        }

        // Refused: too many pixels, too many bytes, not an image (SVG), not base64; a member may not.
        await SendAsync(manager, HttpMethod.Put, "/api/v1/config/settings/logo",
            new JsonObject { ["data"] = Convert.ToBase64String(FileTests.Png(465, 40)) }, HttpStatusCode.RequestEntityTooLarge);
        await SendAsync(manager, HttpMethod.Put, "/api/v1/config/settings/logo",
            new JsonObject { ["data"] = Convert.ToBase64String(FileTests.Png(100, 40, "Comment\0" + new string('x', 70_000))) },
            HttpStatusCode.RequestEntityTooLarge);
        await SendAsync(manager, HttpMethod.Put, "/api/v1/config/settings/logo",
            new JsonObject { ["data"] = Convert.ToBase64String(Encoding.UTF8.GetBytes("<svg xmlns='http://www.w3.org/2000/svg'/>")) },
            HttpStatusCode.UnsupportedMediaType);
        await SendAsync(manager, HttpMethod.Put, "/api/v1/config/settings/logo", new JsonObject { ["data"] = "not base64!" }, HttpStatusCode.BadRequest);
        await SendAsync(app.Client(TestUsers.Member), HttpMethod.Put, "/api/v1/config/settings/logo",
            new JsonObject { ["data"] = Convert.ToBase64String(png) }, HttpStatusCode.Forbidden);

        // The device has the bytes (offline); back to the PGPM mark.
        var device = new SyncClient(app.Client(TestUsers.Member));
        await device.SyncAllAsync();
        Assert.IsNotNull(device.Rows("app_settings").Single().Str("logo"));
        var cleared = await SendAsync(manager, HttpMethod.Delete, "/api/v1/config/settings/logo");
        Assert.IsNull(cleared.Str("logoSha256"));
        info = await SendAsync(anonymous, HttpMethod.Get, "/api/v1/info");
        Assert.IsNull(info["branding"].Str("logo"));
        await device.SyncAllAsync();
        Assert.IsNull(device.Rows("app_settings").Single().Str("logo"));
    }
}
