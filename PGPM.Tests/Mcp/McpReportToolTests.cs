using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using PGPM.Items;
using PGPM.Lib.Helper;
using PGPM.Sharing;
using PGPM.Tests.Content;
using static PGPM.Tests.Mcp.McpKit;
using static PGPM.Tests.Mcp.McpToolKit;
using static PGPM.Tests.Sync.SyncKit;

namespace PGPM.Tests.Mcp;

/// <summary>
/// The status report tools (doc 16 §6): <c>create_report</c> needs a write token and <i>report</i> access, writes Normal unless
/// a level up to the user's clearance is given (decision #9), sets a project's status line and reports its milestones completed
/// and criteria met (doc 20 §4.6) – applied by <c>review_report</c> (doc 21 §4.6), with edit access; <c>list_reports</c> lists what
/// the user may read, at their levels, newest first, filtered, to review or reviewed; <c>get_item</c> has the last three and which
/// report completed a milestone, <c>list_config</c> the types.
/// </summary>
[TestClass]
public sealed class McpReportToolTests
{
    private static TestApp app = null!;

    [ClassInitialize]
    public static void Start(TestContext _) => app = new TestApp();

    [ClassCleanup]
    public static void Stop() => app.Dispose();

    [TestMethod]
    public async Task AReportOnlyUserWritesAndListsReportsAtTheirLevels()
    {
        var reporters = await Sync.SyncKit.GroupAsync(app, "mcp-reporters");
        var cleared = await Sync.SyncKit.GroupAsync(app, "mcp-cleared");
        await ContentKit.ClearanceAsync(app, cleared, Confidentiality.Confidential);
        var owner = await MemberAsync(app, "mcp-rp-owner");
        var (reporter, read, write) = await WriterAsync(app, "mcp-rp", reporters);
        var (_, staffRead, staffWrite) = await WriterAsync(app, "mcp-rp-staff", reporters, cleared);
        var project = await ItemAsync(app, owner, "project", "Reported project", await ContentKit.StatusAsync(app, ItemType.Project), "report", reporters);
        var note = await ItemAsync(app, owner, "note", "A note", null, "report", reporters);
        var tag = ContentKit.Tag();
        var delay = await ReportKit.TypeAsync(app, ["project"], needsAttention: true, name: $"Delay {tag}");
        var progress = await ReportKit.TypeAsync(app, ["idea", "lead", "project"], name: $"Progress {tag}");

        await using (var client = await ClientAsync(app, write))
        {
            var created = await OkAsync(client, "create_report", new
            {
                item = project.ToString(), type = $"delay {tag}", title = "Vendor contract signed two weeks late", summary = "The PoC moves by two weeks.",
                body = "## Why\n\nThe vendor.", occurredOn = "2026-11-20", statusLine = "PoC starts on 3 Dec",
            });
            var report = created.GetProperty("report");
            Assert.AreEqual(("Normal", "2026-11-20", true), (report.S("confidentiality"), report.S("occurredOn"),
                report.GetProperty("type").GetProperty("needsAttention").GetBoolean()));
            StringAssert.EndsWith(report.S("url"), $"/projects/{project}/reports/{report.S("id")}");
            var reportId = Guid.Parse(report.S("id")!);
            await using (var db = app.NewDb())
            {
                var item = await db.Items.SingleAsync(i => i.Id == project);
                Assert.AreEqual(("PoC starts on 3 Dec", (Guid?)reporter), (item.StatusLine, item.StatusLineChangedBy), "the status line, by the reporter");
                Assert.AreEqual(PGPM.Sync.ChangeSource.Mcp, await db.ChangeLog.Where(c => c.Entity == "status_reports" && c.EntityId == reportId).OrderByDescending(c => c.Id)
                    .Select(c => c.Source).FirstAsync(), "written as MCP");
            }
            Assert.AreEqual("validation_failed", (await ErrorAsync(client, "create_report", new
            {
                item = project.ToString(), type = progress.ToString(), title = "Secret", summary = "Above my clearance.", level = 2,
            })).Code(), "at most the user's clearance");
            Assert.AreEqual("validation_failed", (await ErrorAsync(client, "create_report", new
            {
                item = note.ToString(), type = progress.ToString(), title = "On a note", summary = "Notes have none.",
            })).Code());
            Assert.AreEqual("not_found", (await ErrorAsync(client, "create_report", new
            {
                item = project.ToString(), type = "no such type", title = "X", summary = "Y",
            })).Code());
            await OkAsync(client, "create_report", new { item = project.ToString(), type = progress.ToString(), title = "Weekly", summary = "All good.",
                occurredOn = "2026-11-25" });
        }
        await using (var staffClient = await ClientAsync(app, staffWrite))
        {
            var secret = await OkAsync(staffClient, "create_report", new
            {
                item = project.ToString(), type = progress.ToString(), title = "Confidential update", summary = "Only for the cleared.", level = 2,
                occurredOn = "2026-11-26",
            });
            Assert.AreEqual("Confidential", secret.GetProperty("report").S("confidentiality"));
        }

        // The read token lists what its user reads, newest first; never above the clearance.
        await using (var client = await ClientAsync(app, read))
        {
            var all = await OkAsync(client, "list_reports", new { item = project.ToString() });
            CollectionAssert.AreEqual(new[] { "Weekly", "Vendor contract signed two weeks late" }, all.Each("items").Select(r => r.S("title")).ToList(),
                "newest first; not the confidential one");
            var attention = await OkAsync(client, "list_reports", new { attentionOnly = true, since = "2026-11-01" });
            Assert.IsTrue(attention.Each("items").All(r => r.GetProperty("type").GetProperty("needsAttention").GetBoolean()));
            Assert.IsTrue(attention.Each("items").Any(r => r.S("title") == "Vendor contract signed two weeks late"));
            var byType = await OkAsync(client, "list_reports", new { type = $"Progress {tag}" });
            CollectionAssert.AreEqual(new[] { "Weekly" }, byType.Each("items").Select(r => r.S("title")).ToList());
            var since = await OkAsync(client, "list_reports", new { item = project.ToString(), since = "2026-11-24" });
            CollectionAssert.AreEqual(new[] { "Weekly" }, since.Each("items").Select(r => r.S("title")).ToList());
            var detail = await OkAsync(client, "get_item", new { id = project.ToString() });
            CollectionAssert.AreEqual(new[] { "Weekly", "Vendor contract signed two weeks late" },
                detail.Each("reports").Select(r => r.S("title")).ToList(), "get_item: the last three it sees");
            Assert.IsNotNull(detail.Each("reports").First().S("author"));
            var config = await OkAsync(client, "list_config", new { include = new[] { "reportTypes" } });
            var types = config.Each("reportTypes").ToList();
            Assert.IsTrue(types.Any(t => t.S("name") == $"Delay {tag}" && t.GetProperty("needsAttention").GetBoolean()));
            Assert.AreEqual("not_available", (await ErrorAsync(client, "create_report", new
            {
                item = project.ToString(), type = progress.ToString(), title = "Read token", summary = "Not offered.",
            })).Code(), "a read token isn't offered the tool");
        }
        await using (var client = await ClientAsync(app, staffRead))
        {
            var all = await OkAsync(client, "list_reports", new { item = project.ToString() });
            Assert.AreEqual("Confidential update", all.Each("items").First().S("title"), "the cleared user lists it");
        }

        // A user who may only read the project doesn't report.
        var readers = await Sync.SyncKit.GroupAsync(app, "mcp-readers");
        var (_, _, readerWrite) = await WriterAsync(app, "mcp-rp-reader", readers);
        var readable = await ItemAsync(app, owner, "project", "Read only", await ContentKit.StatusAsync(app, ItemType.Project), "read", readers);
        await using (var client = await ClientAsync(app, readerWrite))
        {
            Assert.AreEqual("missing_access", (await ErrorAsync(client, "create_report", new
            {
                item = readable.ToString(), type = progress.ToString(), title = "Read only", summary = "Refused.",
            })).Code());
        }
    }

    /// <summary>
    /// doc 20 §4.6: <c>completes</c> and <c>meets</c> by title, text or id – the open one among several of a name, several open ones
    /// refused –, a gate and what is done meanwhile skipped and said so, projects only; <c>get_item</c> names the report that completed
    /// a milestone, <c>list_reports</c> what a report completed.
    /// </summary>
    [TestMethod]
    public async Task AReportsMilestonesAreAppliedByItsReviewByTheirNames()
    {
        var reporters = await Sync.SyncKit.GroupAsync(app, "mcp-rm-reporters");
        var editors = await Sync.SyncKit.GroupAsync(app, "mcp-rm-editors");
        var owner = await MemberAsync(app, "mcp-rm-owner");
        var (reporter, read, write) = await WriterAsync(app, "mcp-rm", reporters);
        var (_, _, staffWrite) = await WriterAsync(app, "mcp-rm-staff", editors);
        var (project, shared) = (Ids.New(), Ids.New());
        // Shares come with the item: the reporters at report, the staff at edit.
        await SyncAsync(app, owner, Insert("items", project, ContentKit.Item("project", "Invoice capture", await ContentKit.StatusAsync(app, ItemType.Project)), shared),
            Insert("item_shares", Ids.New(), Share(project, reporters, "report"), shared), Insert("item_shares", Ids.New(), Share(project, editors, "edit"), shared));
        var idea = await ItemAsync(app, owner, "idea", "An idea", await ContentKit.StatusAsync(app, ItemType.Idea), "report", reporters);
        var (prototype, earlier, gate, testData, oldData, gateData, again) = (Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New());
        JsonObject Milestone(Guid id, string kind, string title, string order, string status) => Insert("milestones", id, new JsonObject
        {
            ["itemId"] = project.ToString(), ["kind"] = kind, ["title"] = title, ["status"] = status, ["sortOrder"] = order,
            ["decision"] = kind == "gate" ? "pending" : null,
        });
        JsonObject Criterion(Guid id, Guid milestone, string text, string order, string state = "open") => Insert("dod_items", id, new JsonObject
        {
            ["milestoneId"] = milestone.ToString(), ["text"] = text, ["state"] = state, ["sortOrder"] = order,
        });
        await SyncAsync(app, owner, Milestone(earlier, "milestone", "Prototype built", "a0", "done"), Milestone(prototype, "milestone", "Prototype built", "a1", "planned"),
            Milestone(gate, "gate", "PoC decision", "a2", "planned"), Criterion(oldData, earlier, "Test data", "a0", "done"),
            Criterion(testData, prototype, "Test data", "a0"), Criterion(again, prototype, "Result documented", "a1"),
            Criterion(gateData, gate, "Result documented", "a0"));
        var type = await ReportKit.TypeAsync(app, ["idea", "project"], name: $"Reached {ContentKit.Tag()}");
        string reportId;

        await using (var client = await ClientAsync(app, write))
        {
            Assert.AreEqual("invalid_argument", (await ErrorAsync(client, "create_report", new
            {
                item = project.ToString(), type = type.ToString(), title = "Ambiguous", summary = "Which one?", meets = new[] { "Result documented" },
            })).Code(), "two open criteria of the name");
            Assert.AreEqual("not_found", (await ErrorAsync(client, "create_report", new
            {
                item = project.ToString(), type = type.ToString(), title = "Unknown", summary = "No such.", completes = new[] { "Moon landing" },
            })).Code());
            Assert.AreEqual("invalid_argument", (await ErrorAsync(client, "create_report", new
            {
                item = idea.ToString(), type = type.ToString(), title = "Idea", summary = "Ideas have none.", completes = new[] { "Prototype built" },
            })).Code(), "projects only");
            var created = await OkAsync(client, "create_report", new
            {
                item = project.ToString(), type = type.ToString(), title = "Prototype built reached", summary = "It runs.", occurredOn = "2026-11-20",
                completes = new[] { "prototype built", "PoC decision" }, meets = new[] { "Test data", gateData.ToString() },
            });
            var report = created.GetProperty("report");
            CollectionAssert.AreEquivalent(new[] { "Prototype built", "PoC decision" }, report.Each("reportsCompleted").Select(t => t.GetString()).ToList());
            Assert.IsTrue(report.Missing("completed"), "nothing applied before the review");
            Assert.AreEqual("to_review", report.GetProperty("review").S("state"));
            StringAssert.Contains(created.S("message"), "applied when it is reviewed");
            reportId = report.S("id")!;
            // The reporter may not review it.
            Assert.AreEqual("missing_access", (await ErrorAsync(client, "review_report", new { report = reportId })).Code());
        }
        await using (var db = app.NewDb())
        {
            Assert.AreEqual(MilestoneStatus.Planned, await db.Milestones.Where(m => m.Id == prototype).Select(m => m.Status).SingleAsync(), "waits for the review");
        }
        await using (var client = await ClientAsync(app, staffWrite))
        {
            var reviewed = await OkAsync(client, "review_report", new { report = reportId, note = "Well done." });
            var report = reviewed.GetProperty("report");
            CollectionAssert.AreEqual(new[] { "Prototype built" }, report.Each("completed").Select(t => t.GetString()).ToList());
            CollectionAssert.AreEquivalent(new[] { "Test data", "Result documented" }, report.Each("criteriaMet").Select(t => t.GetString()).ToList());
            Assert.AreEqual(("reviewed", "Well done."), (report.GetProperty("review").S("state"), report.GetProperty("review").S("note")));
            StringAssert.Contains(reviewed.S("message"), "completed Prototype built");
            StringAssert.Contains(reviewed.S("message"), "1 skipped");
            Assert.AreEqual("invalid_argument", (await ErrorAsync(client, "review_report", new { report = reportId })).Code(), "reviewed already");
            var toReview = await OkAsync(client, "list_reports", new { item = project.ToString(), review = "to_review" });
            Assert.AreEqual(0, toReview.Each("items").Count());
        }
        await using (var db = app.NewDb())
        {
            var states = await db.Milestones.Where(m => m.ItemId == project).ToDictionaryAsync(m => m.Id, m => m.Status);
            Assert.AreEqual((MilestoneStatus.Done, MilestoneStatus.Planned), (states[prototype], states[gate]), "the open one of the name; never a gate");
            Assert.AreEqual(DodState.Done, await db.DodItems.Where(d => d.Id == testData).Select(d => d.State).SingleAsync(), "the open criterion of the name");
            Assert.AreEqual(DodState.Done, await db.DodItems.Where(d => d.Id == gateData).Select(d => d.State).SingleAsync());
            Assert.AreEqual(PGPM.Sync.ChangeSource.Mcp, await db.ChangeLog.Where(c => c.Entity == "milestones" && c.EntityId == prototype).OrderByDescending(c => c.Id)
                .Select(c => c.Source).FirstAsync());
        }
        await using (var client = await ClientAsync(app, read))
        {
            var detail = await OkAsync(client, "get_item", new { id = project.ToString() });
            var done = detail.Each("milestones").Single(m => m.S("id") == prototype.ToString());
            Assert.AreEqual(("Prototype built reached", "2026-11-20"), (done.GetProperty("completedByReport").S("title"),
                done.GetProperty("completedByReport").S("occurredOn")));
            Assert.IsTrue(detail.Each("milestones").Single(m => m.S("id") == earlier.ToString()).Missing("completedByReport"));
            var listed = await OkAsync(client, "list_reports", new { item = project.ToString() });
            CollectionAssert.AreEqual(new[] { "Prototype built" }, listed.Each("items").First().Each("completed").Select(t => t.GetString()).ToList());
        }
    }
}
