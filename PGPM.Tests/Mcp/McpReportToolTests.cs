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
/// a level up to the user's clearance is given (decision #9) and sets a project's status line; <c>list_reports</c> lists what
/// the user may read, at their levels, newest first, filtered; <c>get_item</c> has the last three, <c>list_config</c> the types.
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
            await using (var db = app.NewDb())
            {
                var item = await db.Items.SingleAsync(i => i.Id == project);
                Assert.AreEqual(("PoC starts on 3 Dec", (Guid?)reporter), (item.StatusLine, item.StatusLineChangedBy), "the status line, by the reporter");
                Assert.AreEqual(PGPM.Sync.ChangeSource.Mcp, await db.ChangeLog.Where(c => c.Entity == "status_reports").OrderByDescending(c => c.Id)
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
}
