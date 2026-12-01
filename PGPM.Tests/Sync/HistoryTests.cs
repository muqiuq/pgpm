using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using PGPM.Auth;
using PGPM.Auth.Rights;
using PGPM.Config;
using PGPM.Data;
using PGPM.Items;
using PGPM.Lib.Helper;
using PGPM.Sync;
using PGPM.Sync.History;
using PGPM.Tests.Mcp;
using static PGPM.Tests.Content.ContentKit;
using static PGPM.Tests.Sync.SyncKit;

namespace PGPM.Tests.Sync;

/// <summary>
/// The readable History (docs/11): operations by outbox batch and by request, subjects and references in words for every
/// table, deleted and archived names, hidden columns, durations, the filters with paging, the right of its own and its
/// upgrade, and MCP's <c>get_history</c>. The visibility cases are <see cref="SyncSecurityTests"/>' (docs/06 S-01).
/// </summary>
[TestClass]
public sealed partial class HistoryTests
{
    private const string Rights = "Notes:Create,Ideas:Create,Projects:Create,History:View";

    private static TestApp app = null!;

    [ClassInitialize]
    public static void Start(TestContext _) => app = new TestApp();

    [ClassCleanup]
    public static void Stop() => app.Dispose();

    [GeneratedRegex("[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}")]
    private static partial Regex Uuid();

    private static JsonObject Row(params (string Key, JsonNode? Value)[] values)
    {
        var row = new JsonObject();
        foreach (var (key, value) in values)
        {
            row[key] = value;
        }
        return row;
    }

    private static async Task<JsonObject> HistoryAsync(HttpClient http, Guid item, string query = "")
    {
        using var response = await http.GetAsync($"/api/v1/history?itemId={item}&pageSize=100{query}");
        return await response.JsonAsync();
    }

    private static List<JsonNode> Operations(JsonObject page) => [.. page.Arr("items").Select(o => o!)];

    private static IEnumerable<JsonNode> Entries(JsonNode op) => op.Arr("entries").Select(e => e!);

    private static IEnumerable<JsonNode> Changes(JsonNode op) => Entries(op).SelectMany(e => e.Arr("changes").Select(c => c!));

    /// <summary>The one operation after the create that changed this key.</summary>
    private static JsonNode Changed(List<JsonNode> ops, string field) =>
        ops.Single(o => o.Str("kind") != "create" && Changes(o).Any(c => c.Str("field") == field));

    /// <summary>The words a page shows: headlines, summaries, subjects, labels, names – never an id.</summary>
    private static IEnumerable<string> Words(JsonObject page) =>
        Operations(page).SelectMany(o => new[] { o.Str("headline"), o.Str("summary"), o["user"].Str("name") }
            .Concat(Entries(o).Select(e => e.Str("subject")))
            .Concat(Changes(o).Select(c => c.Str("label")))
            .Concat(o["refs"]!.AsObject().Select(r => r.Value.Str("name"))))
        .OfType<string>();

    /// <summary>A project with everything below it, as the create dialog makes it, then one change of each kind.</summary>
    private sealed record Project(Guid Id, Guid Owner, Guid Colleague, Guid Team, SyncClient Client, Guid Section, Guid Rating, Guid Status2,
        Guid Gate, Guid File, Guid Target, string Stamp);

    private static async Task<Project> ProjectAsync(string prefix)
    {
        var stamp = Tag();
        var team = await GroupAsync(app, $"{prefix}-team");
        var owner = await UserAsync(app, $"{prefix}-owner", team);
        var colleague = await UserAsync(app, $"{prefix}-colleague", team);
        var client = new SyncClient(app.ClientFor(owner, Rights));
        await client.SyncAllAsync();
        var person = client.Rows("persons").Single(p => p.Str("userId") == owner.ToString()).Str("id")!;
        var section = await SectionAsync(app, ["project"]);
        var select = await FieldAsync(app, section, FieldType.Select, new JsonObject
        {
            ["options"] = new JsonArray(new JsonObject { ["id"] = "o1", ["label"] = "Low" }, new JsonObject { ["id"] = "o2", ["label"] = "High" }),
        });
        var rating = await FieldAsync(app, section, FieldType.Rating, new JsonObject { ["min"] = 0, ["max"] = 5, ["allowNa"] = true });
        var people = await FieldAsync(app, section, FieldType.Person, new JsonObject { ["multiple"] = true });
        var status1 = await StatusAsync(app, ItemType.Project);
        var status2 = await StatusAsync(app, ItemType.Project);
        var template = await TemplateAsync(app, status1, status2);
        var (project, gate, dod, assignment, itemSection, ratingValue, file, target) =
            (Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New());
        var today = DateOnly.FromDateTime(Clock.ToLocal(Clock.UtcNow));
        var batch = Ids.New();
        await client.SyncAllAsync([Insert("items", target, Item("project", $"Other project {stamp}", status1))]);
        var created = await client.SyncAllAsync(
        [
            Insert("items", project, Item("project", $"Invoice capture {stamp}", status1, new JsonObject { ["projectTemplateId"] = template.ToString() }), batch),
            Insert("item_shares", Ids.New(), Share(project, team, "edit"), batch),
            Insert("item_sections", itemSection, Row(("itemId", project.ToString()), ("sectionId", section.ToString()), ("sortOrder", 10)), batch),
            Insert("field_values", Ids.New(), Row(("itemId", project.ToString()), ("fieldId", select.Id.ToString()), ("value", "o2")), batch),
            Insert("field_values", ratingValue, Row(("itemId", project.ToString()), ("fieldId", rating.Id.ToString()), ("value", 2)), batch),
            Insert("field_values", Ids.New(), Row(("itemId", project.ToString()), ("fieldId", people.Id.ToString()), ("value", new JsonArray(person))), batch),
            Insert("milestones", gate, Row(("itemId", project.ToString()), ("kind", "gate"), ("title", "G1"), ("sortOrder", "a0"),
                ("dueDate", today.AddDays(-3).ToString("yyyy-MM-dd")), ("decision", "pending")), batch),
            Insert("dod_items", dod, Row(("milestoneId", gate.ToString()), ("text", "Proof"), ("sortOrder", "a0")), batch),
            Insert("assignments", assignment, Row(("itemId", project.ToString()), ("personId", person), ("role", "Contact"), ("sortOrder", "a0")), batch),
        ]);
        Assert.IsTrue(created.Arr("results").All(r => r.Str("status") == "accepted"), created["results"]!.ToJsonString());

        await client.SyncAllAsync([Patch("items", project, 1, ("title", $"Invoice capture {stamp}", $"Invoice capture 2 {stamp}"))]);
        await client.SyncAllAsync([Patch("items", project, 2, ("statusId", status1.ToString(), status2.ToString()))]);
        await client.SyncAllAsync([Patch("field_values", ratingValue, 1, ("value", 2, 4))]);
        await client.SyncAllAsync([Patch("assignments", assignment, 1, ("role", "Contact", "Sponsor"))]);
        await client.SyncAllAsync([Patch("milestones", gate, 1, ("decision", "pending", "go"))]);
        await client.SyncAllAsync([Patch("dod_items", dod, 1, ("state", "open", "done"))]);
        // A re-order only: no entry.
        await client.SyncAllAsync([Patch("item_sections", itemSection, 1, ("sortOrder", 10, 20))]);
        // A file: attached, its bytes uploaded (its state: no entry), renamed.
        var bytes = "abc"u8.ToArray();
        var sha = Convert.ToHexStringLower(SHA256.HashData(bytes));
        await client.SyncAllAsync([Insert("files", file, Row(("itemId", project.ToString()), ("purpose", "attachment"), ("fileName", "plan.txt"),
            ("contentType", "text/plain"), ("sizeBytes", bytes.Length), ("sha256", sha)))]);
        using (var chunk = await client.Http.PutAsync($"/api/v1/files/{file}/chunks/0", new ByteArrayContent(bytes)))
        {
            Assert.AreEqual(HttpStatusCode.OK, chunk.StatusCode);
        }
        using (var commit = await client.Http.PostJsonNodeAsync($"/api/v1/files/{file}/commit", new JsonObject { ["sha256"] = sha, ["size"] = bytes.Length }))
        {
            Assert.AreEqual(HttpStatusCode.OK, commit.StatusCode, await commit.Content.ReadAsStringAsync());
        }
        var fileRev = await RevAsync<Files.FileEntity>(file);
        await client.SyncAllAsync([Patch("files", file, fileRev, ("fileName", "plan.txt", "plan-v2.txt"))]);
        await client.SyncAllAsync([Insert("item_links", Ids.New(), Row(("fromItemId", project.ToString()), ("toItemId", target.ToString()),
            ("relation", "related")))]);
        // Online, without a batch: one operation per request.
        using (var shares = await client.Http.PutAsJsonAsync($"/api/v1/items/{project}/shares", new[] { new { groupId = team, access = "read" } }))
        {
            Assert.AreEqual(HttpStatusCode.OK, shares.StatusCode, await shares.Content.ReadAsStringAsync());
        }
        // A conflict: the colleague's title made on rev 1, and their decision.
        using (var edit = await client.Http.PutAsJsonAsync($"/api/v1/items/{project}/shares", new[] { new { groupId = team, access = "edit" } }))
        {
            Assert.AreEqual(HttpStatusCode.OK, edit.StatusCode);
        }
        var theirs = new SyncClient(app.ClientFor(colleague, Rights));
        var conflict = await theirs.SyncAllAsync([Patch("items", project, 1, ("title", $"Invoice capture {stamp}", $"Their title {stamp}"))]);
        Assert.AreEqual("conflict", conflict.Arr("results")[0].Str("status"));
        await theirs.SyncAllAsync(resolved: [new JsonObject { ["table"] = "items", ["id"] = project.ToString(), ["field"] = "title", ["resolution"] = "theirs" }]);
        return new Project(project, owner, colleague, team, client, section, rating.Id, status2, gate, file, target, stamp);
    }

    private static async Task<int> RevAsync<T>(Guid id) where T : class, ISyncedEntity
    {
        await using var db = app.NewDb();
        return await db.Set<T>().Where(r => r.Id == id).Select(r => r.Rev).SingleAsync();
    }

    /// <summary>
    /// Every table of docs/11 §2.2 in words: the create's headline and counts, the status with its name, a rating with its scale,
    /// options and persons, the assignment's role, a gate's decision, a criterion, a file attached and renamed, a link, the
    /// sharing, a conflict and its resolution. No id, sort order, hash or upload state anywhere; a re-order and an upload are no
    /// entries.
    /// </summary>
    [TestMethod]
    public async Task EveryTableIsShownInWordsWithItsReferences()
    {
        var p = await ProjectAsync("words");
        var page = await HistoryAsync(p.Client.Http, p.Id);
        var ops = Operations(page);
        // create, title, status, rating, role, decision, criterion, file, rename, link, share ×2, conflict, resolution.
        Assert.AreEqual(14, page.Int("totalCount"), string.Join("\n", ops.Select(o => o.Str("headline"))));
        CollectionAssert.AreEqual(new[] { "conflict", "conflict", "share", "share", "change", "change", "change", "change", "change", "change", "change", "change",
            "change", "create" }, ops.Select(o => o.Str("kind")).ToArray());

        var create = ops[^1];
        StringAssert.Matches(create.Str("headline"), new Regex(@"^Created project P-\d{4} from template Template \w+$"));
        await using (var db = app.NewDb())
        {
            var group = await db.Groups.Where(g => g.Id == p.Team).Select(g => g.Name).SingleAsync();
            Assert.AreEqual($"1 section · 1 gate · 1 person · shared with {group} (edit)", create.Str("summary"));
        }
        var select = Changes(create).Single(c => c.Str("type") == "select");
        Assert.AreEqual("High", select["config"]!["options"]![1].Str("label"), "a field's options come with its value");
        var persons = Changes(create).Single(c => c.Str("type") == "person");
        var personId = persons["new"]![0]!.GetValue<string>();
        Assert.AreEqual("person", create["refs"]![personId].Str("kind"));
        Assert.AreEqual(await DisplayNameAsync(app, p.Owner), create["refs"]![personId].Str("name"));

        var status = Changed(ops, "statusId");
        var statusChange = Changes(status).Single();
        Assert.AreEqual(("Status", "status"), (statusChange.Str("label"), statusChange.Str("type")));
        Assert.AreEqual("status", status["refs"]![p.Status2.ToString()].Str("kind"));
        StringAssert.StartsWith(status["refs"]![p.Status2.ToString()].Str("name"), "Project ");

        var rating = ops.Single(o => Changes(o).Any(c => c.Str("type") == "rating" && c["old"] is not null));
        await using (var db = app.NewDb())
        {
            var section = await db.Sections.Where(s => s.Id == p.Section).Select(s => s.Name).SingleAsync();
            Assert.AreEqual($"{section} › Rating", Entries(rating).Single().Str("subject"));
            Assert.AreEqual($"{section} › Rating: 2 / 5 → 4 / 5", rating.Str("headline"));
        }

        var role = ops.Single(o => o.Str("kind") != "create" && Entries(o).Any(e => e.Str("entity") == "assignments"));
        Assert.AreEqual(await DisplayNameAsync(app, p.Owner), Entries(role).Single().Str("subject"));
        Assert.AreEqual($"{await DisplayNameAsync(app, p.Owner)} role: Contact → Sponsor", role.Str("headline"));

        var decision = Changed(ops, "decision");
        Assert.AreEqual(("G1", "gate"), (Entries(decision).Single().Str("subject"), Entries(decision).Single().Str("detail")));
        Assert.AreEqual("Gate G1 decision: Pending → Go (3 days late)", decision.Str("headline"));

        var criterion = ops.Single(o => o.Str("kind") != "create" && Entries(o).Any(e => e.Str("entity") == "dod_items"));
        Assert.AreEqual("G1 › Proof: Open → Done", criterion.Str("headline"));

        var attached = ops.Single(o => o.Str("kind") != "create" && Entries(o).Any(e => e.Str("entity") == "files" && e.Str("action") == "create"));
        Assert.AreEqual(("plan-v2.txt", "attachment"), (Entries(attached).Single().Str("subject"), Entries(attached).Single().Str("detail")));
        Assert.AreEqual("plan-v2.txt attached", attached.Str("headline"), "the current name (decision #4)");
        var renamed = ops.Single(o => o.Str("kind") != "create" && Entries(o).Any(e => e.Str("entity") == "files" && e.Str("action") == "update"));
        Assert.AreEqual("plan.txt renamed to plan-v2.txt", renamed.Str("headline"));

        var link = ops.Single(o => o.Str("kind") != "create" && Entries(o).Any(e => e.Str("entity") == "item_links"));
        StringAssert.Matches(link.Str("headline"), new Regex($@"^Link related to P-\d{{4}} Other project {p.Stamp} added$"));

        var shared = ops.Where(o => o.Str("kind") == "share").ToList();
        Assert.AreEqual(("access", "read", "edit"), (Changes(shared[0]).Single().Str("type"), Changes(shared[0]).Single().Str("old"),
            Changes(shared[0]).Single().Str("new")));
        Assert.AreEqual(("edit", "read"), (Changes(shared[1]).Single().Str("old"), Changes(shared[1]).Single().Str("new")));

        var conflict = ops[1];
        Assert.AreEqual(("conflict", "Title"), (Entries(conflict).Single().Str("action"), Changes(conflict).Single().Str("label")));
        Assert.AreEqual(await DisplayNameAsync(app, p.Owner), Changes(conflict).Single().Str("by"));
        Assert.AreEqual($"Their title {p.Stamp}", Changes(conflict).Single().Str("new"), "yours is the new value");
        Assert.AreEqual("theirs", Changes(ops[0]).Single().Str("resolution"));
        Assert.AreEqual("Conflict on Title: kept theirs", ops[0].Str("headline"));
        Assert.AreEqual(await DisplayNameAsync(app, p.Colleague), ops[0]["user"].Str("name"));

        foreach (var word in Words(page))
        {
            Assert.IsFalse(Uuid().IsMatch(word), $"an id in \"{word}\"");
        }
        foreach (var e in ops.SelectMany(Entries))
        {
            var hidden = SyncTables.Get(e.Str("entity")!).HistoryHidden;
            foreach (var c in e.Arr("changes"))
            {
                Assert.IsFalse(c.Str("field") is { } f && hidden.Contains(f), $"{e.Str("entity")}.{c.Str("field")} is hidden");
            }
        }
    }

    /// <summary>
    /// Names are read when shown (decision #4): an archived status and section are marked, a deleted gate and file keep their
    /// names, marked as deleted; the owner transfer names both users.
    /// </summary>
    [TestMethod]
    public async Task DeletedAndArchivedObjectsKeepTheirNames()
    {
        var p = await ProjectAsync("names");
        await using (var db = app.NewDb())
        {
            (await db.Statuses.SingleAsync(s => s.Id == p.Status2)).IsArchived = true;
            (await db.Sections.SingleAsync(s => s.Id == p.Section)).IsArchived = true;
            await db.SaveChangesAsync();
        }
        var batch = Ids.New();
        await p.Client.SyncAllAsync([Delete("milestones", p.Gate, null, force: true).Also(m => m["batch"] = batch.ToString()),
            Delete("files", p.File, null, force: true).Also(m => m["batch"] = batch.ToString())]);
        using (var owner = await p.Client.Http.PostAsJsonAsync($"/api/v1/items/{p.Id}/owner", new { userId = p.Colleague }))
        {
            Assert.AreEqual(HttpStatusCode.NoContent, owner.StatusCode, await owner.Content.ReadAsStringAsync());
        }
        var ops = Operations(await HistoryAsync(p.Client.Http, p.Id));

        var transfer = ops[0];
        var change = Changes(transfer).Single();
        Assert.AreEqual(("Owner", "user"), (change.Str("label"), change.Str("type")));
        Assert.AreEqual(await DisplayNameAsync(app, p.Colleague), transfer["refs"]![p.Colleague.ToString()].Str("name"));
        Assert.AreEqual(await DisplayNameAsync(app, p.Owner), transfer["refs"]![p.Owner.ToString()].Str("name"));

        var removed = ops[1];
        CollectionAssert.AreEquivalent(new[] { "Gate G1 removed", "Criterion G1 › Proof removed", "plan-v2.txt deleted" },
            HistoryText.Lines(Read(removed), new Dictionary<string, Api.V1.Contracts.HistoryRef>()).ToArray());

        var status = Changed(ops, "statusId");
        Assert.IsTrue(status["refs"]![p.Status2.ToString()]!["archived"]!.GetValue<bool>());
        StringAssert.EndsWith(status.Str("headline"), "(archived)");
        var decision = Changed(ops, "decision");
        Assert.AreEqual("G1 (deleted)", Entries(decision).Single().Str("subject"));
        var attached = ops.Single(o => o.Str("kind") != "create" && Entries(o).Any(e => e.Str("entity") == "files" && e.Str("action") == "create"));
        Assert.AreEqual("plan-v2.txt (deleted)", Entries(attached).Single().Str("subject"));
        var rating = ops.Single(o => Changes(o).Any(c => c.Str("type") == "rating" && c["old"] is not null));
        StringAssert.Contains(Entries(rating).Single().Str("subject"), "(archived) › Rating");
    }

    private static List<Api.V1.Contracts.HistoryEntry> Read(JsonNode op) =>
        System.Text.Json.JsonSerializer.Deserialize<List<Api.V1.Contracts.HistoryEntry>>(op["entries"]!.ToJsonString(),
            new System.Text.Json.JsonSerializerOptions(System.Text.Json.JsonSerializerDefaults.Web))!;

    /// <summary>
    /// One operation per outbox batch (docs/11 §2.1), also when the batch came in two requests; two batches of one request are two;
    /// rows without a batch (older ones, MCP, admin) are grouped by their request.
    /// </summary>
    [TestMethod]
    public async Task OperationsAreBatchesElseRequests()
    {
        var owner = await UserAsync(app, "batches");
        var client = new SyncClient(app.ClientFor(owner, Rights));
        var (note, batch) = (Ids.New(), Ids.New());
        await client.SyncAllAsync([Insert("items", note, Note("First"), batch)]);
        await client.SyncAllAsync([Patch("items", note, 1, ("description", null, "Part of the create")) .Also(m => m["batch"] = batch.ToString())]);
        await client.SyncAllAsync([Patch("items", note, 2, ("title", "First", "Second")), Patch("items", note, 3, ("pinned", false, true))]);

        var page = await HistoryAsync(client.Http, note);
        Assert.AreEqual(3, page.Int("totalCount"));
        var ops = Operations(page);
        Assert.AreEqual(batch.ToString(), ops[2].Str("id"));
        Assert.AreEqual(2, ops[2].Arr("entries").Count, "one batch in two requests is one operation");
        Assert.AreEqual("Pinned: No → Yes", ops[0].Str("headline"));
        Assert.AreEqual("Title: First → Second", ops[1].Str("headline"));

        // Without their batch (as before the column): the request's rows are one operation.
        await using (var db = app.NewDb())
        {
            await db.ChangeLog.Where(c => c.ItemId == note).ExecuteUpdateAsync(s => s.SetProperty(c => c.BatchId, (Guid?)null));
        }
        page = await HistoryAsync(client.Http, note);
        Assert.AreEqual(3, page.Int("totalCount"), "the create and the description came in two requests, the two changes in one");
        Assert.AreEqual("Title: First → Second; Pinned: No → Yes", Operations(page)[0].Str("headline"));
    }

    /// <summary>
    /// The status says how long the item was in the previous one; a gate decision how late it came – whole days, the server's.
    /// A change on the same day says nothing.
    /// </summary>
    [TestMethod]
    public async Task StatusChangesSayHowLongAndDecisionsHowLate()
    {
        var owner = await UserAsync(app, "durations");
        var client = new SyncClient(app.ClientFor(owner, Rights));
        var (first, second, third) = (await StatusAsync(app, ItemType.Idea), await StatusAsync(app, ItemType.Idea), await StatusAsync(app, ItemType.Idea));
        var idea = Ids.New();
        await client.SyncAllAsync([Insert("items", idea, Item("idea", "Aging", first))]);
        await using (var db = app.NewDb())
        {
            await db.ChangeLog.Where(c => c.ItemId == idea).ExecuteUpdateAsync(s => s.SetProperty(c => c.At, c => c.At.AddDays(-12)));
        }
        await client.SyncAllAsync([Patch("items", idea, 1, ("statusId", first.ToString(), second.ToString()))]);
        await client.SyncAllAsync([Patch("items", idea, 2, ("statusId", second.ToString(), third.ToString()))]);

        var ops = Operations(await HistoryAsync(client.Http, idea));
        Assert.AreEqual(12, Changes(ops[1]).Single()["afterDays"]!.GetValue<int>());
        StringAssert.EndsWith(ops[1].Str("headline"), "(after 12 days)");
        Assert.IsNull(Changes(ops[0]).Single()["afterDays"], "the same day");
    }

    /// <summary>
    /// The filters run in the database (docs/11 §2.4): what, who, when, each with paging over operations – a create of nine rows is
    /// one operation on a page of one; <c>operation</c> finds an operation's page; a bad filter is 400.
    /// </summary>
    [TestMethod]
    public async Task FiltersPageOverWholeOperations()
    {
        var p = await ProjectAsync("filters");
        var http = p.Client.Http;
        async Task<List<string?>> Kinds(string what) => [.. Operations(await HistoryAsync(http, p.Id, $"&what={what}")).Select(o => o.Str("headline"))];

        var status = await Kinds("status");
        Assert.HasCount(1, status);
        StringAssert.StartsWith(status[0], "Status: ");
        var content = Operations(await HistoryAsync(http, p.Id, "&what=content"));
        CollectionAssert.AreEqual(new[] { "change", "create" }, content.Select(o => o.Str("kind")).ToArray(), "the title and the item's create");
        Assert.IsTrue(Entries(content[1]).All(e => e.Str("entity") == "items"), "only the item's own row of the create");
        Assert.HasCount(2, await Kinds("fields"));
        Assert.HasCount(2, await Kinds("persons"), "the create's assignment, the role");
        Assert.HasCount(3, await Kinds("milestones"), "the create, the decision, the criterion");
        Assert.HasCount(2, await Kinds("files"));
        Assert.HasCount(1, await Kinds("links"), "the link (a conversion's origin would be one too)");
        Assert.HasCount(3, await Kinds("sharing"), "the create's share and the two changes");
        Assert.HasCount(2, await Kinds("conflicts"));

        var byColleague = Operations(await HistoryAsync(http, p.Id, $"&userId={p.Colleague}"));
        Assert.HasCount(2, byColleague);
        var all = await HistoryAsync(http, p.Id);
        var at = DateTime.Parse(Operations(all)[^2].Str("at")!, null, System.Globalization.DateTimeStyles.RoundtripKind);
        var until = await HistoryAsync(http, p.Id, $"&to={Uri.EscapeDataString(at.ToString("O"))}");
        Assert.AreEqual(1, until.Int("totalCount"), "only the create before the title");
        var since = await HistoryAsync(http, p.Id, $"&from={Uri.EscapeDataString(at.ToString("O"))}");
        Assert.AreEqual(all.Int("totalCount") - 1, since.Int("totalCount"));

        var total = all.Int("totalCount");
        var seen = new List<string>();
        for (var number = 1; number <= total; number++)
        {
            using var response = await http.GetAsync($"/api/v1/history?itemId={p.Id}&pageSize=1&page={number}");
            var one = await response.JsonAsync();
            Assert.HasCount(1, one.Arr("items"));
            seen.Add(one.Arr("items")[0].Str("id")!);
        }
        CollectionAssert.AreEqual(Operations(all).Select(o => o.Str("id")).ToList(), seen, "page by page, the same operations");
        Assert.AreEqual(9, Operations(all)[^1].Arr("entries").Count, "the create's rows are never split");

        var create = Operations(all)[^1].Str("id")!;
        using (var found = await http.GetAsync($"/api/v1/history?itemId={p.Id}&pageSize=5&operation={create}"))
        {
            var answer = await found.JsonAsync();
            Assert.AreEqual((total - 1) / 5 + 1, answer.Int("page"));
            Assert.AreEqual(create, answer.Arr("items")[^1].Str("id"));
        }
        using (var filtered = await http.GetAsync($"/api/v1/history?itemId={p.Id}&what=conflicts&operation={create}"))
        {
            Assert.AreEqual(HttpStatusCode.NotFound, filtered.StatusCode, "the filter leaves it out");
        }
        using (var bad = await http.GetAsync($"/api/v1/history?itemId={p.Id}&what=everything"))
        {
            Assert.AreEqual(HttpStatusCode.BadRequest, bad.StatusCode);
        }

        var overview = await (await http.GetAsync($"/api/v1/history/overview?itemId={p.Id}")).JsonAsync();
        CollectionAssert.AreEqual(new[] { "status", "status", "decision" }, overview.Arr("timeline").Select(t => t.Str("kind")).ToArray());
        Assert.AreEqual("G1: Go", overview.Arr("timeline")[2].Str("label"));
        Assert.AreEqual(Changed(Operations(all), "decision").Str("id"), overview.Arr("timeline")[2].Str("operation"));
        CollectionAssert.AreEquivalent(new[] { await DisplayNameAsync(app, p.Owner), await DisplayNameAsync(app, p.Colleague) },
            overview.Arr("users").Select(u => u.Str("name")).ToArray());
    }

    /// <summary>
    /// Every column of an item's table is labelled in the catalog or hidden (docs/11 §4), so a new column can't show raw; and the
    /// tables with a History but no item are the maps' and the persons'.
    /// </summary>
    [TestMethod]
    public void EveryColumnOfAnItemsTableIsLabelledOrHidden()
    {
        using var db = app.NewDb();
        string[] notOfItems = ["persons", "maps", "map_layers", "map_elements", "apps"];
        var tables = SyncTables.All.Where(t => t.History && !notOfItems.Contains(t.Name)).ToList();
        CollectionAssert.AreEquivalent(HistoryCatalog.Tables.Keys.ToList(), tables.Select(t => t.Name).ToList());
        foreach (var table in tables)
        {
            foreach (var key in HistoryCatalog.ShownKeys(db, table))
            {
                Assert.IsTrue(HistoryCatalog.Fields[table.Name].ContainsKey(key), $"{table.Name}.{key}: a label in HistoryCatalog, or HistoryHidden");
            }
        }
        Assert.AreEqual(new HistoryField("Summary text", HistoryTypes.Raw), HistoryCatalog.FieldOf("reports", "summaryText"), "an unknown table's key");
        Assert.AreEqual("Lead next action", HistoryCatalog.Humanize("leadNextAction"));
        Assert.AreEqual("Status line", HistoryCatalog.FieldOf("items", "statusLine").Label, "P1's column (docs/10)");
        Assert.AreEqual(HistoryWhat.Content, HistoryCatalog.WhatOf("items", "statusLine"));
        Assert.AreEqual(HistoryWhat.Fields, HistoryCatalog.WhatOf("field_values", "comment"), "doc 08's comments");
    }

    /// <summary>
    /// The upgrade (decision #7): a database of 1.0 – its groups as they were – gets <i>History: View</i> for every group with a
    /// <i>Create</i> right, not for Viewers, groups without rights or with administration rights only.
    /// </summary>
    [TestMethod]
    public async Task TheUpgradeGrantsTheRightToGroupsThatCreate()
    {
        await using var db = PgpmDbContext.Create(TestDefaults.CreateDatabase("pgpm_test_history_upgrade"));
        await db.GetService<IMigrator>().MigrateAsync("20261127032027_Phase345Server");
        // In SQL, as 1.0 stored them: today's entities have columns of later migrations (docs/12's preselect flag).
        var seq = 9_000_000L;
        async Task<Guid> Group(string name, params (string Area, string Level)[] rights)
        {
            var id = Ids.New();
            var now = DateTime.UtcNow;
            seq++;
            await db.Database.ExecuteSqlAsync($"""
                INSERT INTO groups (id, name, normalized_name, deleted, rev, seq, created_at, updated_at)
                VALUES ({id}, {name}, {GroupEntity.Normalize(name)}, false, 1, {seq}, {now}, {now})
                """);
            foreach (var (area, level) in rights)
            {
                await db.Database.ExecuteSqlAsync($"INSERT INTO group_rights (group_id, area, level) VALUES ({id}, {area}, {level})");
            }
            return id;
        }
        var creators = await Group("Creators", ("notes", "create"), ("mcp", "use"));
        var projects = await Group("Project people", ("projects", "create"), ("auditlog", "view"));
        var viewers = await Group("Viewers 1.0");
        var auditors = await Group("Auditors", ("auditlog", "view"), ("configuration", "manage"));

        // Up to this upgrade's own migration: later ones grant more (doc 20's Initiatives: Create for every group).
        await db.GetService<IMigrator>().MigrateAsync("20261128143143_ReadableHistory");
        var history = await db.GroupRights.AsNoTracking().Where(r => r.Area == Area.History).ToDictionaryAsync(r => r.GroupId, r => r.Level);
        Assert.AreEqual(Level.View, history.GetValueOrDefault(creators));
        Assert.AreEqual(Level.View, history.GetValueOrDefault(projects));
        Assert.IsFalse(history.ContainsKey(viewers));
        Assert.IsFalse(history.ContainsKey(auditors));
        Assert.AreEqual(2, await db.GroupRights.CountAsync(r => r.GroupId == creators && r.Area != Area.History), "nothing else changed");
    }

    /// <summary>
    /// MCP's <c>get_history</c> (docs/11 §6): offered with <i>History: View</i> to both tokens, one line per operation as the tab
    /// shows them, filtered like it; a token whose user lacks the right isn't offered it and is refused. An MCP call's rows are
    /// one operation (its request).
    /// </summary>
    [TestMethod]
    public async Task TheMcpToolReadsTheHistoryWithTheRight()
    {
        var group = await GroupAsync(app, "mcp-history");
        var (user, read, write) = await McpKit.WriterAsync(app, "history", group);
        string key;
        Guid idea;
        await using (var writer = await McpKit.ClientAsync(app, write))
        {
            var created = await McpKit.OkAsync(writer, "create_idea", new
            {
                title = "Told by an assistant", status = (await StatusAsync(app, ItemType.Idea)).ToString(),
                share_with = new[] { new { group = group.ToString() } },
            });
            key = created.GetProperty("key").GetString()!;
            idea = Guid.Parse(created.GetProperty("id").GetString()!);
            await McpKit.OkAsync(writer, "update_item", new { id = key, title = "Told by an assistant, renamed" });
        }
        await using (var reader = await McpKit.ClientAsync(app, read))
        {
            Assert.IsTrue((await reader.ListToolsAsync()).Any(t => t.Name == "get_history"));
            var history = await McpKit.OkAsync(reader, "get_history", new { id = key });
            var lines = history.GetProperty("lines").EnumerateArray().Select(l => l.GetString()!).ToList();
            Assert.HasCount(2, lines);
            StringAssert.Contains(lines[0], "(mcp) · Title: Told by an assistant → Told by an assistant, renamed");
            StringAssert.Matches(lines[1], new Regex(@"^\d{4}-\d\d-\d\d \d\d:\d\d UTC · .+ \(mcp\) · Created idea I-\d+ \(.*shared with .+ \(edit\)\)$"));
            Assert.AreEqual(2, history.GetProperty("total").GetInt32());
            var content = await McpKit.OkAsync(reader, "get_history", new { id = key, what = "sharing", since = DateTime.UtcNow.AddDays(-1).ToString("yyyy-MM-dd") });
            Assert.AreEqual(1, content.GetProperty("total").GetInt32(), "the create's share");
        }
        var page = await HistoryAsync(app.ClientFor(user, Rights), idea);
        Assert.AreEqual("create", Operations(page)[^1].Str("kind"));
        Assert.IsTrue(Operations(page)[^1].Arr("entries").Count >= 2, "the item and its share: one request, one operation");

        var withoutRight = await McpKit.GroupWithRightsAsync(app, "mcp-nohistory", (Area.Notes, Level.Create), (Area.Mcp, Level.Use));
        var plain = await UserAsync(app, "nohistory", withoutRight);
        var token = (await McpKit.TurnOnAsync(app, plain, "read")).Value!;
        await using var refused = await McpKit.ClientAsync(app, token);
        Assert.IsFalse((await refused.ListToolsAsync()).Any(t => t.Name == "get_history"), "not offered without History: View");
        Assert.AreEqual("not_available", (await McpKit.ErrorAsync(refused, "get_history", new { id = key })).GetProperty("error").GetString());
    }
}

internal static class JsonObjectExtensions
{
    /// <summary>The object, changed by <paramref name="change"/>: a mutation with another batch.</summary>
    public static JsonObject Also(this JsonObject node, Action<JsonObject> change)
    {
        change(node);
        return node;
    }
}
