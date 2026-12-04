using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using PGPM.Apps;
using PGPM.Lib.Helper;
using PGPM.Tests.Sync;
using static PGPM.Tests.Mcp.McpKit;
using static PGPM.Tests.Mcp.McpToolKit;

namespace PGPM.Tests.Mcp;

/// <summary>
/// The app tools for a user's own assistant (docs/25 P38): apps as their sharing shows them; the code with line numbers; an
/// edit as the chat's (one match, the version read, a syntax break refused) made as the token's user and versioned; and the
/// code of an app that writes never an assistant's to change. The mode and settings shown, the API reference on request, the mode
/// set by an edit and the lint of the app's mode (docs/30 §8.2, §8.8).
/// </summary>
[TestClass]
public sealed class McpAppToolTests
{
    private static TestApp app = null!;

    [ClassInitialize]
    public static void Start(TestContext _) => app = new TestApp();

    [ClassCleanup]
    public static void Stop() => app.Dispose();

    private static async Task<Guid> AppAsync(Guid owner, string code, bool write = false, params Guid[] groups)
    {
        var id = Ids.New();
        var batch = Ids.New();
        var mutations = new List<JsonObject>
        {
            SyncKit.Insert("apps", id, new JsonObject
            {
                ["name"] = $"App {Guid.NewGuid():N}"[..14], ["code"] = code, ["datasets"] = new JsonArray("items"), ["settings"] = new JsonObject(),
                ["write"] = write,
            }, batch),
        };
        mutations.AddRange(groups.Select(g => SyncKit.Insert("app_shares", Ids.New(), new JsonObject
        {
            ["appId"] = id.ToString(), ["groupId"] = g.ToString(), ["access"] = "edit",
        }, batch)));
        var device = new SyncClient(app.ClientFor(owner, "Apps:Create,AppWrites:Create"));
        var answer = await device.SyncAllAsync(mutations);
        Assert.IsTrue(answer.Arr("results").All(r => r.Str("status") == "accepted"), answer.ToJsonString());
        return id;
    }

    [TestMethod]
    public async Task AnAssistantReadsAndEditsTheAppsItMayEdit()
    {
        var group = await SyncKit.GroupAsync(app, "mcp-apps");
        var owner = await MemberAsync(app, "app-owner");
        var (_, _, write) = await WriterAsync(app, "app-editor", group);
        var id = await AppAsync(owner, "const n = 1\npgpm.ui([pgpm.text(n)])", groups: group);

        await using var client = await ClientAsync(app, write);
        var listed = await OkAsync(client, "list_apps");
        Assert.IsTrue(listed.Each("items").Any(a => a.S("id") == id.ToString()));
        var detail = await OkAsync(client, "get_app", new { id = id.ToString() });
        StringAssert.Contains(detail.S("code"), "1\tconst n = 1");
        Assert.AreEqual(1, detail.GetProperty("version").GetInt32());

        var changed = await OkAsync(client, "edit_app_code", new
        {
            id = id.ToString(), expectedVersion = 1, edits = new[] { new { old_string = "const n = 1", new_string = "const n = 2" } }, summary = "Two",
        });
        Assert.AreEqual(2, changed.GetProperty("version").GetInt32());
        Assert.AreEqual("changed_meanwhile", (await ErrorAsync(client, "edit_app_code", new
        {
            id = id.ToString(), expectedVersion = 1, edits = new[] { new { old_string = "const n = 2", new_string = "const n = 3" } },
        })).Code());
        Assert.AreEqual("invalid_argument", (await ErrorAsync(client, "edit_app_code", new
        {
            id = id.ToString(), expectedVersion = 2, edits = new[] { new { old_string = "const n = 2", new_string = "const n = (2" } },
        })).Code(), "a syntax break is refused");

        await using var db = app.NewDb();
        var version = await db.AppVersions.SingleAsync(v => v.AppId == id && v.N == 2);
        Assert.AreEqual("Two", version.Summary);
        Assert.AreEqual(AppChangeVia.Mcp, version.Source, "an assistant's version says so");
        Assert.AreEqual("const n = 2\npgpm.ui([pgpm.text(n)])", version.Code);
    }

    [TestMethod]
    public async Task AnAssistantSeesAndSetsTheMode()
    {
        var group = await SyncKit.GroupAsync(app, "mcp-live");
        var owner = await MemberAsync(app, "live-owner");
        var (_, _, write) = await WriterAsync(app, "live-editor", group);
        var id = await AppAsync(owner, "pgpm.ui([])", groups: group);
        await using var client = await ClientAsync(app, write);

        var detail = await OkAsync(client, "get_app", new { id = id.ToString() });
        Assert.AreEqual("run", detail.S("mode"));
        Assert.AreEqual(10, detail.GetProperty("settings").GetProperty("timeLimit").GetInt32());
        Assert.IsFalse(detail.GetProperty("settings").GetProperty("background").GetBoolean());
        Assert.IsFalse(detail.TryGetProperty("reference", out _), "the reference only when asked");
        var withReference = await OkAsync(client, "get_app", new { id = id.ToString(), reference = true });
        StringAssert.Contains(withReference.S("reference"), "pgpm.ui(");

        Assert.AreEqual("invalid_argument", (await ErrorAsync(client, "write_app_code", new
        {
            id = id.ToString(), expectedVersion = 1, code = "pgpm.ui([])", mode = "fast",
        })).Code());
        var changed = await OkAsync(client, "write_app_code", new
        {
            id = id.ToString(), expectedVersion = 1, code = "let n = 0\npgpm.every(500, () => { n++ })\npgpm.render(() => [pgpm.text(String(n))])",
            mode = "live", background = true, summary = "Ticks",
        });
        Assert.AreEqual(2, changed.GetProperty("version").GetInt32());
        Assert.AreEqual("live", changed.S("mode"));
        var warnings = changed.GetProperty("warnings").EnumerateArray().Select(w => w.GetString()!).ToList();
        Assert.IsTrue(warnings.Any(w => w.Contains("at least 1,000 ms")), "linted as a live app: " + string.Join("\n", warnings));
        Assert.IsFalse(warnings.Any(w => w.Contains("never calls")), "pgpm.render draws a live app");

        await using var db = app.NewDb();
        var saved = await db.Apps.SingleAsync(a => a.Id == id);
        Assert.AreEqual(AppModes.Live, saved.Mode);
        Assert.IsTrue(JsonNode.Parse(saved.Settings)!["background"]!.GetValue<bool>());
        Assert.AreEqual(AppModes.Live, (await db.AppVersions.SingleAsync(v => v.AppId == id && v.N == 2)).Mode);
    }

    [TestMethod]
    public async Task TheCodeOfAnAppThatWritesIsNeverAnAssistants()
    {
        var group = await SyncKit.GroupAsync(app, "mcp-writing");
        var owner = await MemberAsync(app, "writing-owner");
        var (_, _, write) = await WriterAsync(app, "writing-editor", group);
        var id = await AppAsync(owner, "pgpm.ui([])", write: true, groups: group);
        await using var client = await ClientAsync(app, write);
        var refused = await ErrorAsync(client, "write_app_code", new { id = id.ToString(), expectedVersion = 1, code = "pgpm.ui([pgpm.text('x')])" });
        Assert.AreEqual("missing_right", refused.Code());
    }
}
