using System.Net;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using PGPM.Auth.Rights;
using PGPM.Config;
using PGPM.Items;
using PGPM.Lib.Helper;
using PGPM.Sharing;
using PGPM.Tests.Mcp;
using static PGPM.Tests.Content.ContentKit;
using static PGPM.Tests.Content.ReportKit;
using static PGPM.Tests.Sync.SyncKit;

namespace PGPM.Tests.Sync;

/// <summary>
/// Recent changes (doc 31): the right; one line per readable object, placed by its newest change by someone else, with who and
/// how (created, updated, reported on); never the viewer's own changes, hidden sections, reports above their clearance, map
/// templates, the Trash or what is older than 14 days; the History link with <i>History: View</i> only; MCP's
/// <c>list_recent_changes</c>. Every viewer reads only groups of their own, so their lines are this class's alone.
/// </summary>
[TestClass]
public sealed class RecentChangesTests
{
    private const string Feed = "RecentChanges:View";
    private const string Writer = "Notes:Create,Ideas:Create,Projects:Create,Maps:Create";

    private static TestApp app = null!;

    [ClassInitialize]
    public static void Start(TestContext _) => app = new TestApp();

    [ClassCleanup]
    public static void Stop() => app.Dispose();

    private static async Task<JsonObject> FeedAsync(HttpClient http, int take = 20)
    {
        using var response = await http.GetAsync($"/api/v1/recent-changes?take={take}");
        return await response.JsonAsync();
    }

    private static JsonNode? Line(JsonObject feed, Guid id) => feed.Arr("items").FirstOrDefault(i => i!["object"].Str("id") == id.ToString());

    private static List<string> Names(JsonNode line) => [.. line.Arr("users").Select(u => u.Str("name")!)];

    private static async Task Accepted(SyncClient client, params JsonObject[] mutations)
    {
        var answer = await client.SyncAllAsync(mutations);
        Assert.IsTrue(answer.Arr("results").All(r => r.Str("status") == "accepted"), answer["results"]!.ToJsonString());
    }

    private static JsonObject InBatch(JsonObject mutation, Guid batch)
    {
        mutation["batch"] = batch.ToString();
        return mutation;
    }

    private static int Rev(SyncClient client, string table, Guid id) => client.Row(table, id).Int("rev");

    /// <summary>A new item shared with a group: both in one batch, as shares are only created with their item.</summary>
    private static JsonObject[] Shared(Guid id, JsonObject item, Guid group, Guid? batch = null)
    {
        var b = batch ?? Ids.New();
        return [Insert("items", id, item, b), Insert("item_shares", Ids.New(), Share(id, group, "edit"), b)];
    }

    [TestMethod]
    public async Task TheRightIsNeededAndTakeIsBounded()
    {
        var user = await UserAsync(app, "rc-right");
        using (var without = await app.ClientFor(user, "History:View").GetAsync("/api/v1/recent-changes"))
        {
            Assert.AreEqual(HttpStatusCode.Forbidden, without.StatusCode);
            StringAssert.Contains(await without.Content.ReadAsStringAsync(), "missing_right");
        }
        var http = app.ClientFor(user, Feed);
        var empty = await FeedAsync(http, 5);
        Assert.AreEqual(0, empty.Int("total"), "nothing shared with a user without groups");
        Assert.IsTrue(DateTime.Parse(empty.Str("since")!).ToUniversalTime() < Clock.UtcNow.AddDays(-13), "the period is 14 days");
        foreach (var take in new[] { 0, 21 })
        {
            using var refused = await http.GetAsync($"/api/v1/recent-changes?take={take}");
            Assert.AreEqual(HttpStatusCode.BadRequest, refused.StatusCode, $"take={take}");
        }
        using var admin = await app.ClientWithRights("admin").GetAsync("/api/v1/recent-changes");
        Assert.AreEqual(HttpStatusCode.OK, admin.StatusCode, "admins hold every right");
    }

    [TestMethod]
    public async Task OneLinePerReadableObjectWithWhoAndHow()
    {
        var team = await GroupAsync(app, "rc-team");
        var (anna, ben, carla) = (await UserAsync(app, "rc-anna", team), await UserAsync(app, "rc-ben", team), await UserAsync(app, "rc-carla", team));
        var (benName, carlaName) = (await DisplayNameAsync(app, ben), await DisplayNameAsync(app, carla));
        var annaHttp = app.ClientFor(anna, Feed);
        var annaClient = new SyncClient(app.ClientFor(anna, Writer));
        var benClient = new SyncClient(app.ClientFor(ben, Writer));
        var carlaClient = new SyncClient(app.ClientFor(carla, ""));
        var status = await StatusAsync(app, ItemType.Project);
        var reportType = await ReportTypeAsync(app, "project");
        var (project, other, hidden, mine) = (Ids.New(), Ids.New(), Ids.New(), Ids.New());
        await Accepted(benClient,
            [.. Shared(project, Item("project", "Invoice capture", status), team),
            .. Shared(other, Item("project", "Supplier portal", status), team),
            Insert("items", hidden, Note("Ben's private note"))]);

        var first = await FeedAsync(annaHttp);
        var line = Line(first, project)!;
        Assert.AreEqual("created", line.Str("kind"), "the newest operation created it, whatever row came last in it");
        Assert.AreEqual(("item", "project", "Invoice capture"), (line["object"].Str("kind"), line["object"].Str("type"), line["object"].Str("title")));
        Assert.IsGreaterThan(0, line["object"]!["number"]!.GetValue<int>());
        CollectionAssert.AreEqual(new[] { benName }, Names(line));
        Assert.AreEqual(1, line.Int("userCount"));
        Assert.IsNull(line.Str("operation"), "no History link without History: View");
        Assert.IsNull(Line(first, hidden), "an item Anna can't read");
        Assert.AreEqual(2, first.Int("total"));
        Assert.AreEqual(other.ToString(), first.Arr("items")[0]!["object"].Str("id"), "newest first");

        // Carla updates the project: one line, Carla first, both counted.
        await carlaClient.SyncAllAsync();
        await Accepted(carlaClient, Patch("items", project, Rev(carlaClient, "items", project), ("title", "Invoice capture", "Invoice capture v2")));
        var updated = Line(await FeedAsync(annaHttp), project)!;
        Assert.AreEqual("updated", updated.Str("kind"));
        Assert.AreEqual("Invoice capture v2", updated["object"].Str("title"), "the current title");
        CollectionAssert.AreEqual(new[] { carlaName, benName }, Names(updated));
        Assert.AreEqual(2, updated.Int("userCount"));

        // A status report.
        await Accepted(benClient, Insert("status_reports", Ids.New(), Report(project, reportType, "Week 49")));
        Assert.AreEqual("reported", Line(await FeedAsync(annaHttp), project).Str("kind"));

        // One batch over two items: a line for each.
        await benClient.SyncAllAsync();
        var both = Ids.New();
        await Accepted(benClient,
            InBatch(Patch("items", project, Rev(benClient, "items", project), ("tags", new JsonArray(), new JsonArray("a"))), both),
            InBatch(Patch("items", other, Rev(benClient, "items", other), ("tags", new JsonArray(), new JsonArray("a"))), both));
        var batch = await FeedAsync(annaHttp);
        Assert.AreEqual(("updated", "updated"), (Line(batch, project).Str("kind"), Line(batch, other).Str("kind")));
        Assert.AreEqual(2, batch.Int("total"));
        var benAt = Line(batch, other).Str("at");

        // Anna's own changes never count: her change leaves Ben's line as it was, her own note has none.
        await annaClient.SyncAllAsync();
        await Accepted(annaClient,
        [
            Patch("items", other, Rev(annaClient, "items", other), ("title", "Supplier portal", "Supplier portal v2")),
            .. Shared(mine, Note("Anna's note"), team),
        ]);
        var own = await FeedAsync(annaHttp);
        CollectionAssert.AreEqual(new[] { benName }, Names(Line(own, other)!));
        Assert.AreEqual(benAt, Line(own, other).Str("at"), "placed by the newest change of someone else");
        Assert.IsNull(Line(own, mine), "only Anna changed it");
        Assert.AreEqual(2, own.Int("total"));
        Assert.AreEqual(1, (await FeedAsync(annaHttp, 1)).Arr("items").Count, "take");

        // Losing access and the Trash take the lines away.
        using (var unshared = await benClient.Http.PutJsonAsync($"/api/v1/items/{other}/shares", new JsonArray()))
        {
            Assert.IsTrue(unshared.IsSuccessStatusCode, await unshared.Content.ReadAsStringAsync());
        }
        await benClient.SyncAllAsync();
        Assert.IsNull(Line(await FeedAsync(annaHttp), other), "the share is gone");
        await Accepted(benClient, Delete("items", project, Rev(benClient, "items", project)));
        var after = await FeedAsync(annaHttp);
        Assert.IsNull(Line(after, project), "in the Trash");
        Assert.AreEqual(0, after.Int("total"));
    }

    [TestMethod]
    public async Task MapsCountButTemplatesDont()
    {
        var team = await GroupAsync(app, "rc-maps");
        var anna = await UserAsync(app, "rc-maps-anna", team);
        var ben = await UserAsync(app, "rc-maps-ben", team);
        var annaHttp = app.ClientFor(anna, $"{Feed},History:View");
        var (map, layer) = await McpToolKit.MapAsync(app, ben, "Customer journey", groups: team);
        var line = Line(await FeedAsync(annaHttp), map)!;
        Assert.AreEqual(("map", "canvas", "Customer journey", "created"), (line["object"].Str("kind"), line["object"].Str("mapKind"), line["object"].Str("title"),
            line.Str("kind")));
        Assert.IsNull(line.Str("operation"), "maps have no History");

        await McpToolKit.SyncAsync(app, ben, Insert("map_elements", Ids.New(), McpToolKit.Element(map, layer, "rect", 10, 20)));
        Assert.AreEqual("updated", Line(await FeedAsync(annaHttp), map).Str("kind"), "an element belongs to its map");

        // A template is read by everybody, and left out.
        var template = Ids.New();
        var designer = new SyncClient(app.ClientFor(ben, "Maps:Create,Configuration:Manage"));
        await Accepted(designer, Insert("maps", template, new JsonObject
        {
            ["kind"] = "canvas", ["name"] = "Template", ["settings"] = new JsonObject(), ["matrix"] = null, ["isTemplate"] = true,
        }));
        var feed = await FeedAsync(annaHttp);
        Assert.IsNull(Line(feed, template));
        Assert.AreEqual(1, feed.Int("total"));
    }

    [TestMethod]
    public async Task HiddenSectionsAndConfidentialReportsDontCount()
    {
        var team = await GroupAsync(app, "rc-hid");
        var board = await GroupAsync(app, "rc-hid-board");
        var cleared = await GroupAsync(app, "rc-hid-cleared");
        await ClearanceAsync(app, cleared, Confidentiality.Confidential);
        var anna = await UserAsync(app, "rc-hid-anna", team);
        var member = await UserAsync(app, "rc-hid-member", team, board, cleared);
        var annaHttp = app.ClientFor(anna, $"{Feed},History:View");
        var hiddenSection = await SectionAsync(app, ["idea", "project"], (board, SectionAccess.View));
        var openSection = await SectionAsync(app, ["idea"]);
        var secret = await FieldAsync(app, hiddenSection, FieldType.Text);
        var visible = await FieldAsync(app, openSection, FieldType.Text);
        var (idea, project) = (Ids.New(), Ids.New());
        var annaClient = new SyncClient(app.ClientFor(anna, Writer));
        await Accepted(annaClient,
            [.. Shared(idea, Item("idea", "Assessed", await StatusAsync(app, ItemType.Idea)), team),
            .. Shared(project, Item("project", "Audited", await StatusAsync(app, ItemType.Project)), team)]);

        var memberClient = new SyncClient(app.ClientFor(member, ""));
        await Accepted(memberClient,
            Insert("item_sections", Ids.New(), Row(("itemId", idea), ("sectionId", hiddenSection), ("sortOrder", 10))),
            Insert("field_values", Ids.New(), Row(("itemId", idea), ("fieldId", secret.Id), ("value", "high risk"))),
            Insert("status_reports", Ids.New(), Report(project, await ReportTypeAsync(app, "project"), "Confidential", new JsonObject { ["level"] = 2 })));
        var feed = await FeedAsync(annaHttp);
        Assert.IsNull(Line(feed, idea), "a change Anna can't see in the History tells nothing");
        Assert.IsNull(Line(feed, project), "a report above Anna's clearance");
        Assert.AreEqual(0, feed.Int("total"));

        await Accepted(memberClient, Insert("field_values", Ids.New(), Row(("itemId", idea), ("fieldId", visible.Id), ("value", "fine"))));
        var line = Line(await FeedAsync(annaHttp), idea)!;
        Assert.AreEqual("updated", line.Str("kind"));
        CollectionAssert.AreEqual(new[] { await DisplayNameAsync(app, member) }, Names(line));
    }

    [TestMethod]
    public async Task TheHistoryLinkNeedsItsRightAndTheWindowIsFourteenDays()
    {
        var team = await GroupAsync(app, "rc-link");
        var anna = await UserAsync(app, "rc-link-anna", team);
        var ben = await UserAsync(app, "rc-link-ben", team);
        var (recent, old) = (Ids.New(), Ids.New());
        await McpToolKit.SyncAsync(app, ben, [.. Shared(recent, Note("Recent"), team), .. Shared(old, Note("Old"), team)]);
        await using (var db = app.NewDb())
        {
            await db.ChangeLog.Where(c => c.ItemId == old).ExecuteUpdateAsync(c => c.SetProperty(x => x.At, Clock.UtcNow.AddDays(-15)));
        }

        var withHistory = app.ClientFor(anna, $"{Feed},History:View");
        var feed = await FeedAsync(withHistory);
        Assert.IsNull(Line(feed, old), "older than 14 days");
        Assert.AreEqual(1, feed.Int("total"));
        var operation = Line(feed, recent).Str("operation");
        Assert.IsNotNull(operation);
        using (var page = await withHistory.GetAsync($"/api/v1/history?itemId={recent}&operation={operation}"))
        {
            var ops = (await page.JsonAsync()).Arr("items");
            Assert.IsTrue(ops.Any(o => o.Str("id") == operation), "the History finds the operation");
        }
        Assert.IsNull(Line(await FeedAsync(app.ClientFor(anna, Feed)), recent).Str("operation"));
    }

    [TestMethod]
    public async Task McpListsTheSameLinesWithTheRight()
    {
        var team = await GroupAsync(app, "rc-mcp");
        var feedGroup = await McpKit.GroupWithRightsAsync(app, "rc-mcp-feed", (Area.RecentChanges, Level.View));
        var reader = await McpKit.MemberAsync(app, "rc-mcp-reader", team, feedGroup);
        var plain = await McpKit.MemberAsync(app, "rc-mcp-plain", team);
        var ben = await UserAsync(app, "rc-mcp-ben", team);
        var project = Ids.New();
        await McpToolKit.SyncAsync(app, ben, Shared(project, Item("project", "Data platform", await StatusAsync(app, ItemType.Project)), team));

        await using (var client = await McpKit.ClientAsync(app, (await McpKit.TurnOnAsync(app, reader, "read")).Value!))
        {
            Assert.IsTrue((await client.ListToolsAsync()).Any(t => t.Name == "list_recent_changes"));
            var answer = await McpKit.OkAsync(client, "list_recent_changes", new { limit = 50 });
            var lines = answer.GetProperty("lines").EnumerateArray().ToList();
            Assert.AreEqual(1, answer.GetProperty("total").GetInt32());
            var text = lines.Single().GetProperty("text").GetString()!;
            StringAssert.StartsWith(text, $"{await DisplayNameAsync(app, ben)} created project P-");
            StringAssert.Contains(text, "Data platform – ");
            Assert.AreEqual(project.ToString(), lines.Single().GetProperty("id").GetString());
            StringAssert.EndsWith(lines.Single().GetProperty("url").GetString(), $"/projects/{project}");
        }
        await using (var client = await McpKit.ClientAsync(app, (await McpKit.TurnOnAsync(app, plain, "read")).Value!))
        {
            Assert.IsFalse((await client.ListToolsAsync()).Any(t => t.Name == "list_recent_changes"), "not offered without the right");
        }
    }

    private static JsonObject Row(params (string Key, object Value)[] values)
    {
        var row = new JsonObject();
        foreach (var (key, value) in values)
        {
            row[key] = value switch
            {
                Guid g => g.ToString(),
                int i => i,
                _ => value.ToString(),
            };
        }
        return row;
    }
}
