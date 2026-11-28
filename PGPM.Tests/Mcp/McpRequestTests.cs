using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using PGPM.Config;
using PGPM.Items;
using PGPM.Lib.Helper;
using PGPM.Requests;
using PGPM.Tests.Content;
using PGPM.Tests.Sync;
using static PGPM.Tests.Mcp.McpKit;
using static PGPM.Tests.Mcp.McpToolKit;
using static PGPM.Tests.Sync.SyncKit;

namespace PGPM.Tests.Mcp;

/// <summary>
/// Form requests through MCP (doc 17 §4, decision #9): <c>create_request</c> by an editor, <c>list_requests</c> for the asked
/// person and the requester, <c>update_item</c> filling the requested section with <i>report</i> access – and nothing else –,
/// <c>submit_request</c> with its required fields, <c>get_item</c>'s open requests per section.
/// </summary>
[TestClass]
public sealed class McpRequestTests
{
    private static TestApp app = null!;

    [ClassInitialize]
    public static void Start(TestContext _) => app = new TestApp();

    [ClassCleanup]
    public static void Stop() => app.Dispose();

    [TestMethod]
    public async Task AnAssistantHelpsTheProjectOwnerFillOutARequest()
    {
        var (anna, _, annaWrite) = await WriterAsync(app, "mcp-fr-anna");
        var (clara, claraRead, claraWrite) = await WriterAsync(app, "mcp-fr-clara");
        var claraPerson = await ProjectOwnerTests.PersonOfAsync(app, clara);
        var role = await ProjectOwnerTests.RoleAsync(app, ItemAccess.Report);
        var section = await ContentKit.SectionAsync(app, ["project"]);
        var other = await ContentKit.SectionAsync(app, ["project"]);
        var required = await ContentKit.FieldAsync(app, section, FieldType.Number, required: true);
        var otherField = await ContentKit.FieldAsync(app, other, FieldType.Text);
        var project = await ItemAsync(app, anna, "project", "Requested by MCP", await ContentKit.StatusAsync(app, ItemType.Project));
        await SyncAsync(app, anna,
            Insert("item_sections", Ids.New(), new JsonObject { ["itemId"] = project.ToString(), ["sectionId"] = section.ToString(), ["sortOrder"] = 10 }),
            Insert("item_sections", Ids.New(), new JsonObject { ["itemId"] = project.ToString(), ["sectionId"] = other.ToString(), ["sortOrder"] = 20 }),
            Insert("assignments", Ids.New(), ProjectOwnerTests.Assignment(project, claraPerson, role)));
        string sectionName;
        await using (var db = app.NewDb())
        {
            sectionName = await db.Sections.Where(s => s.Id == section).Select(s => s.Name).SingleAsync();
        }

        await using var annaClient = await ClientAsync(app, annaWrite);
        var created = await OkAsync(annaClient, "create_request",
            new { item = project.ToString(), section = sectionName.ToUpperInvariant(), person = claraPerson.ToString(), message = "The savings, please", dueOn = "2020-01-31" });
        var id = created.S("id")!;
        Assert.AreEqual(("open", "The savings, please", true), (created.S("state"), created.S("message"), created.GetProperty("overdue").GetBoolean()));
        var again = await OkAsync(annaClient, "create_request",
            new { item = project.ToString(), section = section.ToString(), person = claraPerson.ToString(), message = "By Friday" });
        Assert.AreEqual((id, "By Friday"), (again.S("id"), again.S("message")), "asking again edits the open request");
        Assert.AreEqual("not_found", (await ErrorAsync(annaClient, "create_request",
            new { item = project.ToString(), section = "No such section", person = claraPerson.ToString() })).Code());

        // Clara's read token lists it; her write token fills the section, nothing else.
        await using (var read = await ClientAsync(app, claraRead))
        {
            var listed = await OkAsync(read, "list_requests", new { mine = true });
            Assert.AreEqual(id, listed.Each("requests").Single().S("id"));
            Assert.AreEqual(project.ToString(), listed.Each("requests").Single().GetProperty("item").S("id"));
        }
        await using var claraClient = await ClientAsync(app, claraWrite);
        var detail = await OkAsync(claraClient, "get_item", new { id = project.ToString() });
        var sections = detail.Each("sections").ToDictionary(s => s.S("id")!);
        Assert.IsTrue(sections[section.ToString()].GetProperty("canEdit").GetBoolean(), "the requested section is hers to fill out");
        Assert.IsFalse(sections[other.ToString()].GetProperty("canEdit").GetBoolean());
        Assert.AreEqual(id, sections[section.ToString()].Each("requests").Single().S("id"));
        Assert.AreEqual("missing_access", (await ErrorAsync(claraClient, "update_item",
            new { id = project.ToString(), fields = new Dictionary<string, object> { [otherField.Key] = "elsewhere" } })).Code());
        Assert.AreEqual("missing_access", (await ErrorAsync(claraClient, "update_item", new { id = project.ToString(), title = "Mine" })).Code());

        var early = await ErrorAsync(claraClient, "submit_request", new { id });
        Assert.AreEqual("validation_failed", early.Code());
        StringAssert.Contains(early.GetProperty("message").GetString(), "required fields have no value yet");
        var updated = await OkAsync(claraClient, "update_item", new { id = project.ToString(), fields = new Dictionary<string, object> { [required.Key] = 120000 } });
        CollectionAssert.AreEqual(new[] { required.Key }, updated.Each("changed").Select(c => c.GetString()).ToList());
        var submitted = await OkAsync(claraClient, "submit_request", new { id });
        Assert.AreEqual(("submitted", 1), (submitted.S("state"), submitted.GetProperty("revision").GetInt32()));
        Assert.AreEqual("missing_access", (await ErrorAsync(claraClient, "update_item",
            new { id = project.ToString(), fields = new Dictionary<string, object> { [required.Key] = 1 } })).Code(), "submitted: read-only again");

        var sent = await OkAsync(annaClient, "list_requests", new { sent = true, state = "submitted" });
        var mine = sent.Each("requests").Single();
        Assert.AreEqual((id, 1), (mine.S("id"), mine.GetProperty("revision").GetInt32()));
        Assert.AreEqual(0, (await OkAsync(annaClient, "list_requests", new { mine = true })).Each("requests").Count());
        await using var check = app.NewDb();
        var stored = await check.FormRequests.SingleAsync(r => r.Id == Guid.Parse(id));
        Assert.AreEqual((FormRequestState.Submitted, clara), (stored.State, stored.SubmittedBy!.Value));
        Assert.AreEqual(PGPM.Sync.ChangeSource.Mcp, await check.ChangeLog.Where(c => c.EntityId == stored.Id && c.Action == "update")
            .OrderByDescending(c => c.Id).Select(c => c.Source).FirstAsync());
    }
}
