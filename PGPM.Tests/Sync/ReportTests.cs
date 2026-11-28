using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using PGPM.Files;
using PGPM.Items;
using PGPM.Lib.Helper;
using PGPM.Reports;
using PGPM.Sharing;
using static PGPM.Tests.Content.ContentKit;
using static PGPM.Tests.Content.ReportKit;
using static PGPM.Tests.Sync.SyncKit;

namespace PGPM.Tests.Sync;

/// <summary>
/// Status reports (doc 16 §7, server): who writes, changes and deletes a report (read refused, <i>report</i> allowed, the author
/// against others, the 24 hours), the type and the item type, the level up to the clearance and hidden reports never delivered
/// (pull, History, files, a raised level evicting), the status line copied with its author and time, a report's files and their
/// cleanup, the Trash, the types' administration and the History's lines. The refusals of strangers are
/// <see cref="SyncSecurityTests"/>', the tables <i>report</i> may not write <see cref="ProjectOwnerTests"/>', MCP's
/// <c>McpReportToolTests</c>'.
/// </summary>
[TestClass]
public sealed class ReportTests
{
    private const string Creates = "Notes:Create,Ideas:Create,Leads:Create,Projects:Create,History:View";

    private static TestApp app = null!;

    [ClassInitialize]
    public static void Start(TestContext _) => app = new TestApp();

    [ClassCleanup]
    public static void Stop() => app.Dispose();

    /// <summary>
    /// An owner's project, shared with a group at <i>report</i> and one at <i>read</i>, and an idea and a note of theirs (the
    /// idea shared at report too); a reporter, a second reporter and a reader.
    /// </summary>
    private sealed record Setup(SyncClient Owner, Guid Project, Guid Idea, Guid Note, SyncClient Reporter, Guid ReporterId, SyncClient Other,
        SyncClient Reader, Guid Reporters, Guid Readers);

    private static async Task<Setup> SetupAsync(string prefix)
    {
        var reporters = await GroupAsync(app, $"{prefix}-reporters");
        var readers = await GroupAsync(app, $"{prefix}-readers");
        var owner = new SyncClient(app.ClientFor(await UserAsync(app, $"{prefix}-owner"), Creates));
        var reporterId = await UserAsync(app, $"{prefix}-reporter", reporters);
        var (project, idea, note, batch, ideaBatch) = (Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New());
        var created = await owner.SyncAllAsync(
        [
            Insert("items", project, Item("project", "Reported project", await StatusAsync(app, ItemType.Project)), batch),
            Insert("item_shares", Ids.New(), Share(project, reporters, "report"), batch),
            Insert("item_shares", Ids.New(), Share(project, readers, "read"), batch),
            Insert("items", idea, Item("idea", "Reported idea", await StatusAsync(app, ItemType.Idea)), ideaBatch),
            Insert("item_shares", Ids.New(), Share(idea, reporters, "report"), ideaBatch),
            Insert("items", note, Note("A note")),
        ]);
        Assert.IsTrue(created.Arr("results").All(r => r.Str("status") == "accepted"), created["results"]!.ToJsonString());
        var reporter = new SyncClient(app.ClientFor(reporterId, ""));
        var other = new SyncClient(app.ClientFor(await UserAsync(app, $"{prefix}-other", reporters), ""));
        var reader = new SyncClient(app.ClientFor(await UserAsync(app, $"{prefix}-reader", readers), ""));
        foreach (var client in new[] { owner, reporter, other, reader })
        {
            await client.SyncAllAsync();
        }
        return new Setup(owner, project, idea, note, reporter, reporterId, other, reader, reporters, readers);
    }

    private static async Task<JsonNode> OneAsync(SyncClient client, JsonObject mutation) => (await client.SyncAllAsync([mutation])).Arr("results")[0]!;

    private static string Outcome(JsonNode result) => result.Str("code") ?? result.Str("status")!;

    /// <summary>The author is shown by name to the item's readers (docs/18 §3.1): their device gets the author's person on request.</summary>
    [TestMethod]
    public async Task AReportsAuthorIsVisibleToTheItemsReaders()
    {
        var s = await SetupAsync("rauthor");
        var type = await Content.ReportKit.ReportTypeAsync(app, "project");
        var report = Ids.New();
        Assert.AreEqual("accepted", Outcome(await OneAsync(s.Reporter, Insert("status_reports", report, Content.ReportKit.Report(s.Project, type, "Late")))));
        Guid person;
        await using (var db = app.NewDb())
        {
            person = await db.Persons.Where(p => p.UserId == s.ReporterId).Select(p => p.Id).SingleAsync();
            var kinds = await db.PersonRefs.Where(r => r.PersonId == person && r.ItemId == s.Project).Select(r => r.Kind).ToListAsync();
            Assert.IsNotEmpty(kinds, "the report's author is a ref of the project");
        }
        using var response = await s.Reader.Http.PostAsJsonAsync("/api/v1/persons/reconcile", new { needUsers = new[] { s.ReporterId } });
        var answer = await response.JsonAsync();
        Assert.IsTrue(answer.Arr("rows").Any(r => r!.Str("id") == person.ToString()), answer.ToJsonString());
    }

    [TestMethod]
    public async Task AReportNeedsReportAccessAndALiveTypeOfTheItemsType()
    {
        var s = await SetupAsync("rp-insert");
        var projects = await ReportTypeAsync(app, "project");
        var all = await ReportTypeAsync(app, "idea", "lead", "project");
        var archived = await TypeAsync(app, ["idea", "lead", "project"], archived: true);
        var report = Ids.New();
        Assert.AreEqual("accepted", Outcome(await OneAsync(s.Reporter, Insert("status_reports", report, Report(s.Project, projects, "Vendor late")))),
            "report access writes a report");
        Assert.AreEqual("accepted", Outcome(await OneAsync(s.Reporter, Insert("status_reports", Ids.New(), Report(s.Idea, all, "On an idea")))));
        Assert.AreEqual("accepted", Outcome(await OneAsync(s.Owner, Insert("status_reports", Ids.New(), Report(s.Project, all, "The owner's")))),
            "manage includes report");
        var cases = new (SyncClient Client, JsonObject Row, string Expected)[]
        {
            (s.Reader, Report(s.Project, projects, "Read only"), "missing_access"),
            (s.Owner, Report(s.Note, all, "On a note"), "validation_failed"),
            (s.Reporter, Report(s.Idea, projects, "Projects only"), "validation_failed"),
            (s.Reporter, Report(s.Project, archived, "Archived type"), "validation_failed"),
            (s.Reporter, Report(s.Project, Ids.New(), "No such type"), "validation_failed"),
            (s.Reporter, Report(s.Project, all, "Above my clearance", new JsonObject { ["level"] = 2 }), "validation_failed"),
            (s.Reporter, Report(s.Project, all, "Two\nlines"), "validation_failed"),
            (s.Reporter, Report(s.Project, all, new string('x', 201)), "validation_failed"),
            (s.Reporter, Report(s.Project, all, "Too long", new JsonObject { ["summary"] = new string('y', 501) }), "validation_failed"),
            (s.Reporter, Report(s.Project, all, "Blank summary", new JsonObject { ["summary"] = "  " }), "validation_failed"),
            (s.Reporter, Report(s.Idea, all, "A line on an idea", new JsonObject { ["statusLine"] = "All fine" }), "validation_failed"),
        };
        var answer = await s.Reporter.SyncAllAsync(cases.Where(c => c.Client == s.Reporter).Select(c => Insert("status_reports", Ids.New(), c.Row)));
        var mine = cases.Where(c => c.Client == s.Reporter).ToList();
        CollectionAssert.AreEqual(mine.Select(c => c.Expected).ToList(), answer.Arr("results").Select(r => Outcome(r!)).ToList());
        Assert.AreEqual("missing_access", Outcome(await OneAsync(s.Reader, Insert("status_reports", Ids.New(), cases[0].Row))));
        Assert.AreEqual("validation_failed", Outcome(await OneAsync(s.Owner, Insert("status_reports", Ids.New(), cases[1].Row))));
        // A summary keeps its line breaks; the author is the creator, the report everyone's who reads the project.
        var multi = Ids.New();
        Assert.AreEqual("accepted", Outcome(await OneAsync(s.Reporter, Insert("status_reports", multi,
            Report(s.Project, all, "Two lines", new JsonObject { ["summary"] = "First.\nSecond." })))));
        await s.Reader.SyncAllAsync();
        Assert.AreEqual("First.\nSecond.", s.Reader.Row("status_reports", multi).Str("summary"));
        Assert.AreEqual(s.ReporterId.ToString(), s.Reader.Row("status_reports", report).Str("createdBy"));
        // The author is named on every reader's device (docs/18: an author ref of the item; a device that had pulled
        // already asks for the person by its reconcile).
        var fresh = new SyncClient(s.Reader.Http);
        await fresh.SyncAllAsync();
        Assert.IsTrue(fresh.Rows("persons").Any(p => p.Str("userId") == s.ReporterId.ToString()), "the reporter's person");
    }

    [TestMethod]
    public async Task OnlyItsAuthorOrAManagerChangesAReportAndItsAuthorDeletesItWithin24Hours()
    {
        var s = await SetupAsync("rp-change");
        var type = await ReportTypeAsync(app, "project");
        var other = await ReportTypeAsync(app, "project");
        var (report, late) = (Ids.New(), Ids.New());
        await s.Reporter.SyncAllAsync([Insert("status_reports", report, Report(s.Project, type, "Mine")), Insert("status_reports", late, Report(s.Project, type, "Old"))]);
        await s.Other.SyncAllAsync();
        await s.Owner.SyncAllAsync();
        JsonObject Title(SyncClient c, Guid id, string to) => Patch("status_reports", id, c.Row("status_reports", id).Int("rev"), ("title", c.Row("status_reports", id).Str("title"), to));

        Assert.AreEqual("accepted", Outcome(await OneAsync(s.Reporter, Title(s.Reporter, report, "Mine, edited"))));
        Assert.AreEqual("accepted", Outcome(await OneAsync(s.Reporter, Patch("status_reports", report, s.Reporter.Row("status_reports", report).Int("rev"),
            ("typeId", type.ToString(), other.ToString()), ("body", null, "## Why\n\nThe vendor.")))));
        await s.Other.SyncAllAsync();
        Assert.AreEqual("missing_access", Outcome(await OneAsync(s.Other, Title(s.Other, report, "Not mine"))), "another reporter");
        Assert.AreEqual("not_patchable", Outcome(await OneAsync(s.Reporter, Patch("status_reports", report, s.Reporter.Row("status_reports", report).Int("rev"),
            ("statusLine", null, "Later")))), "the line went to the project with the report");
        await s.Owner.SyncAllAsync();
        Assert.AreEqual("accepted", Outcome(await OneAsync(s.Owner, Title(s.Owner, report, "Edited by the manager"))), "manage changes any report");

        // Deletes: not another reporter's; the author's within 24 hours; a manager's at any time.
        await s.Other.SyncAllAsync();
        Assert.AreEqual("missing_access", Outcome(await OneAsync(s.Other, Delete("status_reports", report, null))));
        await using (var db = app.NewDb())
        {
            await db.StatusReports.Where(r => r.Id == late).ExecuteUpdateAsync(r => r.SetProperty(x => x.CreatedAt, Clock.UtcNow.AddHours(-25)));
        }
        Assert.AreEqual("missing_access", Outcome(await OneAsync(s.Reporter, Delete("status_reports", late, null))), "the author, after 24 hours");
        Assert.AreEqual("accepted", Outcome(await OneAsync(s.Reporter, Delete("status_reports", report, null))), "the author, at once");
        Assert.AreEqual("accepted", Outcome(await OneAsync(s.Owner, Delete("status_reports", late, null))), "a manager, any time");
        await s.Reader.SyncAllAsync();
        Assert.IsNull(s.Reader.Row("status_reports", report));
        Assert.IsNull(s.Reader.Row("status_reports", late));

        // The author who lost report access changes nothing any more.
        var kept = Ids.New();
        await s.Reporter.SyncAllAsync([Insert("status_reports", kept, Report(s.Project, type, "Before"))]);
        await using (var db = app.NewDb())
        {
            await db.ItemShares.Where(x => x.ItemId == s.Project && x.GroupId == s.Reporters).ExecuteUpdateAsync(x => x.SetProperty(y => y.Access, ItemAccess.Read));
        }
        Assert.AreEqual("missing_access", Outcome(await OneAsync(s.Reporter, Title(s.Reporter, kept, "After"))));
    }

    [TestMethod]
    public async Task AReportsStatusLineBecomesTheProjectsWithItsAuthorAndTime()
    {
        var s = await SetupAsync("rp-line");
        var type = await TypeAsync(app, ["project"], name: $"Delay {Tag()}");
        var report = Ids.New();
        var before = Clock.UtcNow;
        var batch = Ids.New();
        Assert.AreEqual("accepted", Outcome(await OneAsync(s.Reporter, Insert("status_reports", report,
            Report(s.Project, type, "Vendor contract signed two weeks late", new JsonObject { ["statusLine"] = "PoC starts on 3 Dec" }), batch))));
        await using (var db = app.NewDb())
        {
            var item = await db.Items.SingleAsync(i => i.Id == s.Project);
            Assert.AreEqual(("PoC starts on 3 Dec", (Guid?)s.ReporterId), (item.StatusLine, item.StatusLineChangedBy));
            Assert.IsTrue(item.StatusLineChangedAt >= before.AddSeconds(-1));
        }
        await s.Reader.SyncAllAsync();
        Assert.AreEqual("PoC starts on 3 Dec", s.Reader.Row("items", s.Project).Str("statusLine"), "every reader sees the new line");

        // The History: one operation – the report and the line under it; the filter Reports has the report.
        var history = await (await s.Owner.Http.GetAsync($"/api/v1/history?itemId={s.Project}&pageSize=50")).JsonAsync();
        var op = history.Arr("items").Single(o => o!.Arr("entries").Any(e => e.Str("entity") == "status_reports"))!;
        var entries = op.Arr("entries");
        var entry = entries.Single(e => e.Str("entity") == "status_reports")!;
        Assert.AreEqual(("create", $"{await TypeNameAsync(type)} – \"Vendor contract signed two weeks late\""), (entry.Str("action"), entry.Str("subject")));
        Assert.IsTrue(entries.Any(e => e.Str("entity") == "items" && e.Arr("changes").Any(c => c.Str("field") == "statusLine")),
            "the status line in the same operation");
        StringAssert.Contains(op.Str("headline"), $"Report: {await TypeNameAsync(type)} – \"Vendor contract signed two weeks late\"");
        var reports = await (await s.Owner.Http.GetAsync($"/api/v1/history?itemId={s.Project}&what=reports")).JsonAsync();
        Assert.IsTrue(reports.Arr("items").SelectMany(o => o!.Arr("entries")).All(e => e.Str("entity") == "status_reports"));
        Assert.AreEqual(1, reports.Arr("items").Count);

        // An edit and a delete are lines too, with labels.
        await s.Reporter.SyncAllAsync([Patch("status_reports", report, 1, ("summary", "What happened, in short.", "Two weeks late."))]);
        await s.Reporter.SyncAllAsync([Delete("status_reports", report, null)]);
        var after = await (await s.Owner.Http.GetAsync($"/api/v1/history?itemId={s.Project}&what=reports")).JsonAsync();
        var headlines = after.Arr("items").Select(o => o.Str("headline")).ToList();
        Assert.IsTrue(headlines.Any(h => h!.Contains("short description", StringComparison.Ordinal)), string.Join(" | ", headlines));
        Assert.IsTrue(headlines.Any(h => h!.Contains("deleted", StringComparison.Ordinal)), string.Join(" | ", headlines));
    }

    private static async Task<string> TypeNameAsync(Guid type)
    {
        await using var db = app.NewDb();
        return await db.ReportTypes.Where(t => t.Id == type).Select(t => t.Name).SingleAsync();
    }

    [TestMethod]
    public async Task AReportAboveAReadersClearanceIsNeverDeliveredAndARaisedLevelEvictsIt()
    {
        var s = await SetupAsync("rp-level");
        var cleared = await GroupAsync(app, "rp-level-cleared");
        await ClearanceAsync(app, cleared, Confidentiality.Confidential);
        var staff = new SyncClient(app.ClientFor(await UserAsync(app, "rp-level-staff", s.Readers, cleared), "History:View"));
        var author = new SyncClient(app.ClientFor(await UserAsync(app, "rp-level-author", s.Reporters, cleared), ""));
        var type = await ReportTypeAsync(app, "project");
        var (secret, open, file) = (Ids.New(), Ids.New(), Ids.New());
        var bytes = Encoding.UTF8.GetBytes("Confidential minutes.");
        var created = await author.SyncAllAsync(
        [
            Insert("status_reports", secret, Report(s.Project, type, "Confidential report", new JsonObject { ["level"] = 2 })),
            Insert("files", file, FileRow(s.Project, secret, "minutes.txt", bytes)),
            Insert("status_reports", open, Report(s.Project, type, "Open report")),
        ]);
        Assert.IsTrue(created.Arr("results").All(r => r.Str("status") == "accepted"), created["results"]!.ToJsonString());
        await UploadAsync(author.Http, file, bytes);
        foreach (var client in new[] { s.Reader, staff, s.Owner })
        {
            await client.SyncAllAsync();
        }
        Assert.IsNull(s.Reader.Row("status_reports", secret), "not delivered above the clearance");
        Assert.IsNull(s.Reader.Row("files", file), "nor its file");
        Assert.IsNotNull(s.Reader.Row("status_reports", open));
        Assert.IsNotNull(staff.Row("status_reports", secret), "a cleared reader has it");
        Assert.IsNotNull(staff.Row("files", file));
        Assert.IsNull(s.Owner.Row("status_reports", secret), "the owner isn't cleared either");
        using (var download = await s.Reader.Http.GetAsync($"/api/v1/files/{file}/minutes.txt"))
        {
            Assert.AreEqual(HttpStatusCode.NotFound, download.StatusCode, "as if it didn't exist");
        }
        using (var download = await staff.Http.GetAsync($"/api/v1/files/{file}/minutes.txt"))
        {
            Assert.AreEqual(HttpStatusCode.OK, download.StatusCode);
        }
        var history = await (await s.Owner.Http.GetAsync($"/api/v1/history?itemId={s.Project}&pageSize=100")).JsonAsync();
        Assert.IsFalse(history.ToJsonString().Contains("Confidential report", StringComparison.Ordinal), "nor in the History");
        Assert.IsFalse(history.ToJsonString().Contains("minutes.txt", StringComparison.Ordinal));
        var staffHistory = await (await staff.Http.GetAsync($"/api/v1/history?itemId={s.Project}&pageSize=100")).JsonAsync();
        StringAssert.Contains(staffHistory.ToJsonString(), "Confidential report");

        // Raised to Confidential: the readers below lose it from their devices, an eviction each; the cleared keep it.
        await author.SyncAllAsync();
        var raised = await OneAsync(author, Patch("status_reports", open, author.Row("status_reports", open).Int("rev"), ("level", 1, 2)));
        Assert.AreEqual("accepted", Outcome(raised));
        var pulled = await s.Reader.SyncAsync();
        Assert.IsTrue(pulled.Arr("evictions").Any(e => e.Str("kind") == "report" && e.Str("id") == open.ToString()), pulled.ToJsonString());
        Assert.IsNull(s.Reader.Row("status_reports", open));
        var staffPull = await staff.SyncAsync();
        Assert.IsFalse(staffPull.Arr("evictions").Any(), "the cleared reader keeps it");
        Assert.AreEqual(2, staff.Row("status_reports", open).Int("level"));
        await using (var db = app.NewDb())
        {
            var evicted = await db.SyncEvictions.Where(e => e.RootId == open).Select(e => e.UserId).ToListAsync();
            Assert.IsFalse(evicted.Contains(TestUsers.IdOf(TestUsers.Admin)), "admins see every level");
            Assert.IsTrue(evicted.Count >= 3, "the reader, the reporters, the owner");
        }
        // Lowered again: delivered to them by its new seq.
        await author.SyncAllAsync();
        Assert.AreEqual("accepted", Outcome(await OneAsync(author, Patch("status_reports", open, author.Row("status_reports", open).Int("rev"), ("level", 2, 1)))));
        await s.Reader.SyncAllAsync();
        Assert.AreEqual(1, s.Reader.Row("status_reports", open).Int("level"));
        // A level above one's own clearance is never set, not even by a manager (who may leave it as it is).
        await s.Owner.SyncAllAsync();
        Assert.AreEqual("validation_failed", Outcome(await OneAsync(s.Owner, Patch("status_reports", open, s.Owner.Row("status_reports", open).Int("rev"),
            ("level", 1, 3)))));
    }

    private static string Sha(byte[] bytes) => Convert.ToHexStringLower(SHA256.HashData(bytes));

    private static JsonObject FileRow(Guid item, Guid report, string name, byte[] bytes, string purpose = "attachment", string type = "text/plain") => new()
    {
        ["itemId"] = item.ToString(), ["reportId"] = report.ToString(), ["purpose"] = purpose, ["fileName"] = name, ["contentType"] = type,
        ["sizeBytes"] = bytes.Length, ["sha256"] = Sha(bytes),
    };

    private static async Task UploadAsync(HttpClient http, Guid id, byte[] bytes)
    {
        using (var chunk = await http.PutAsync($"/api/v1/files/{id}/chunks/0",
            new ByteArrayContent(bytes) { Headers = { ContentType = new MediaTypeHeaderValue("application/octet-stream") } }))
        {
            Assert.AreEqual(HttpStatusCode.OK, chunk.StatusCode, await chunk.Content.ReadAsStringAsync());
        }
        using var commit = await http.PostJsonNodeAsync($"/api/v1/files/{id}/commit", new JsonObject { ["sha256"] = Sha(bytes), ["size"] = bytes.Length });
        Assert.AreEqual(HttpStatusCode.OK, commit.StatusCode, await commit.Content.ReadAsStringAsync());
    }

    [TestMethod]
    public async Task AReportsFilesAreAddedByWhoMayChangeItAndSeenWithIt()
    {
        var s = await SetupAsync("rp-files");
        var type = await ReportTypeAsync(app, "idea", "project");
        var (report, onIdea) = (Ids.New(), Ids.New());
        await s.Reporter.SyncAllAsync([Insert("status_reports", report, Report(s.Project, type, "With a PDF")),
            Insert("status_reports", onIdea, Report(s.Idea, type, "On the idea"))]);
        var pdf = Encoding.UTF8.GetBytes("%PDF-1.4 minutes");
        var (attachment, foreign, others, plain) = (Ids.New(), Ids.New(), Ids.New(), Ids.New());
        Assert.AreEqual("accepted", Outcome(await OneAsync(s.Reporter, Insert("files", attachment, FileRow(s.Project, report, "minutes.pdf", pdf,
            type: "application/pdf")))), "the author attaches files to the report");
        await UploadAsync(s.Reporter.Http, attachment, pdf);
        Assert.AreEqual("validation_failed", Outcome(await OneAsync(s.Reporter, Insert("files", foreign, FileRow(s.Idea, report, "x.txt", [1, 2])))),
            "a report of the file's item");
        await s.Other.SyncAllAsync();
        Assert.AreEqual("missing_access", Outcome(await OneAsync(s.Other, Insert("files", others, FileRow(s.Project, report, "y.txt", [1, 2])))),
            "another reporter doesn't");
        Assert.AreEqual("missing_access", Outcome(await OneAsync(s.Reporter, Insert("files", plain, new JsonObject
        {
            ["itemId"] = s.Project.ToString(), ["purpose"] = "attachment", ["fileName"] = "z.txt", ["contentType"] = "text/plain", ["sizeBytes"] = 2,
            ["sha256"] = Sha([1, 2]),
        }))), "the item's own files need edit");
        Assert.AreEqual("validation_failed", Outcome(await OneAsync(s.Reporter, Insert("files", Ids.New(), FileRow(s.Project, report, "cover.png", [1, 2],
            purpose: "cover", type: "image/png")))), "attachments and embedded images only");
        // Every reader of the report reads it; the author renames it, the reader doesn't.
        await s.Reader.SyncAllAsync();
        Assert.AreEqual(report.ToString(), s.Reader.Row("files", attachment).Str("reportId"));
        using (var download = await s.Reader.Http.GetAsync($"/api/v1/files/{attachment}/minutes.pdf"))
        {
            Assert.AreEqual(HttpStatusCode.OK, download.StatusCode);
        }
        Assert.AreEqual("missing_access", Outcome(await OneAsync(s.Reader, Patch("files", attachment, s.Reader.Row("files", attachment).Int("rev"),
            ("fileName", "minutes.pdf", "mine.pdf")))));
        await s.Reporter.SyncAllAsync();
        Assert.AreEqual("accepted", Outcome(await OneAsync(s.Reporter, Patch("files", attachment, s.Reporter.Row("files", attachment).Int("rev"),
            ("fileName", "minutes.pdf", "minutes-1.pdf")))));
        // Deleting the report takes its files along, in its batch.
        Assert.AreEqual("accepted", Outcome(await OneAsync(s.Reporter, Delete("status_reports", report, null))));
        await using var db = app.NewDb();
        var stored = await db.Files.SingleAsync(f => f.Id == attachment);
        var deleted = await db.StatusReports.SingleAsync(r => r.Id == report);
        Assert.IsTrue(stored.Deleted);
        Assert.AreEqual(deleted.DeleteBatchId, stored.DeleteBatchId);
    }

    [TestMethod]
    public async Task TheCleanupKeepsTheImagesAReportShows()
    {
        var s = await SetupAsync("rp-cleanup");
        var type = await ReportTypeAsync(app, "project");
        var (report, shown, dropped) = (Ids.New(), Ids.New(), Ids.New());
        var png = Convert.FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==");
        await s.Reporter.SyncAllAsync(
        [
            Insert("status_reports", report, Report(s.Project, type, "With an image", new JsonObject { ["body"] = $"![chart](/api/v1/files/{shown}/chart.png)" })),
            Insert("files", shown, FileRow(s.Project, report, "chart.png", png, purpose: "embedded", type: "image/png")),
            Insert("files", dropped, FileRow(s.Project, report, "old.png", png, purpose: "embedded", type: "image/png")),
        ]);
        await using (var db = app.NewDb())
        {
            await db.Files.Where(f => f.Id == shown || f.Id == dropped).ExecuteUpdateAsync(u => u.SetProperty(f => f.UnreferencedSince, Clock.UtcNow.AddDays(-31)));
        }
        await using (var scope = app.Services.CreateAsyncScope())
        await using (var db = app.NewDb())
        {
            await FileCleanup.RunOnceAsync(db, app.Services.GetRequiredService<FileStore>(), scope.ServiceProvider, CancellationToken.None);
        }
        await using (var db = app.NewDb())
        {
            Assert.IsTrue(await db.Files.AnyAsync(f => f.Id == shown && !f.Deleted && f.UnreferencedSince == null), "the report's long description names it");
            Assert.IsTrue(await db.Files.AnyAsync(f => f.Id == dropped && f.Deleted), "no text names it");
        }
    }

    [TestMethod]
    public async Task DeletingTheItemTakesItsReportsToTheTrashAndARestoreBringsThemBack()
    {
        var s = await SetupAsync("rp-trash");
        var type = await ReportTypeAsync(app, "project");
        var report = Ids.New();
        await s.Reporter.SyncAllAsync([Insert("status_reports", report, Report(s.Project, type, "Before the trash"))]);
        await s.Owner.SyncAllAsync();
        Assert.AreEqual("accepted", Outcome(await OneAsync(s.Owner, Delete("items", s.Project, s.Owner.Row("items", s.Project).Int("rev")))));
        Guid batch;
        await using (var db = app.NewDb())
        {
            var item = await db.Items.SingleAsync(i => i.Id == s.Project);
            var row = await db.StatusReports.SingleAsync(r => r.Id == report);
            Assert.IsTrue(row.Deleted);
            Assert.AreEqual(item.DeleteBatchId, row.DeleteBatchId, "in the item's delete batch");
            batch = item.DeleteBatchId!.Value;
        }
        await s.Reader.SyncAllAsync();
        Assert.IsNull(s.Reader.Row("status_reports", report));
        using (var restored = await s.Owner.Http.PostEmptyAsync($"/api/v1/trash/{batch}/restore"))
        {
            Assert.AreEqual(HttpStatusCode.OK, restored.StatusCode, await restored.Content.ReadAsStringAsync());
        }
        await s.Reader.SyncAllAsync();
        Assert.AreEqual("Before the trash", s.Reader.Row("status_reports", report).Str("title"));
    }

    [TestMethod]
    public async Task TheReportTypesAreAdministeredAndOnlyArchivedOnceUsed()
    {
        var admin = app.ClientWithRights("Configuration:Manage");
        var name = $"Escalation {Tag()}";
        var body = new JsonObject
        {
            ["name"] = name, ["description"] = "Someone must act.", ["icon"] = "pi-megaphone", ["color"] = "#B91C1C",
            ["appliesTo"] = new JsonArray("project", "idea", "project"), ["needsAttention"] = true, ["bodyTemplate"] = "## What\n\n## Who acts\n",
        };
        var created = await (await admin.PostJsonNodeAsync("/api/v1/config/report-types", body)).JsonAsync();
        Assert.AreEqual(("#b91c1c", "idea,project", true, 0), (created.Str("color"), string.Join(",", created.Arr("appliesTo").Select(a => a!.GetValue<string>())),
            created.Bool("needsAttention"), created.Int("reports")));
        var id = Guid.Parse(created.Str("id")!);
        using (var duplicate = await admin.PostJsonNodeAsync("/api/v1/config/report-types", body.DeepClone().AsObject()))
        {
            Assert.AreEqual((HttpStatusCode.Conflict, "duplicate_name"), (duplicate.StatusCode, await duplicate.CodeAsync()));
        }
        using (var invalid = await admin.PostJsonNodeAsync("/api/v1/config/report-types", new JsonObject
        {
            ["name"] = "Notes", ["color"] = "#123456", ["appliesTo"] = new JsonArray("note"),
        }))
        {
            Assert.AreEqual(HttpStatusCode.BadRequest, invalid.StatusCode);
        }
        body["name"] = $"{name} (renamed)";
        var updated = await (await admin.PutAsJsonAsync($"/api/v1/config/report-types/{id}", body)).JsonAsync();
        Assert.AreEqual($"{name} (renamed)", updated.Str("name"));
        // Every user has it through the sync; a report of the type makes it used.
        var s = await SetupAsync("rp-types");
        await s.Reporter.SyncAllAsync();
        Assert.AreEqual("## What\n\n## Who acts\n", s.Reporter.Row("report_types", id).Str("bodyTemplate"));
        await s.Reporter.SyncAllAsync([Insert("status_reports", Ids.New(), Report(s.Project, id, "Used"))]);
        using (var inUse = await admin.DeleteAsync($"/api/v1/config/report-types/{id}"))
        {
            Assert.AreEqual((HttpStatusCode.Conflict, "report_type_in_use"), (inUse.StatusCode, await inUse.CodeAsync()));
        }
        var archived = await (await admin.PostEmptyAsync($"/api/v1/config/report-types/{id}/archive")).JsonAsync();
        Assert.IsTrue(archived.Bool("isArchived"));
        Assert.AreEqual(1, archived.Int("reports"));
        Assert.AreEqual("validation_failed", Outcome(await OneAsync(s.Reporter, Insert("status_reports", Ids.New(), Report(s.Project, id, "Archived")))));
        await (await admin.PostEmptyAsync($"/api/v1/config/report-types/{id}/unarchive")).JsonAsync();
        // The order: every type once.
        var list = await admin.GetFromJsonAsync<JsonArray>("/api/v1/config/report-types");
        var ids = list!.Select(t => t!.Str("id")!).ToList();
        ids.Reverse();
        var ordered = await (await admin.PutAsJsonAsync("/api/v1/config/report-types/order", new JsonObject { ["ids"] = new JsonArray([.. ids.Select(i => (JsonNode)i)]) }))
            .Content.ReadFromJsonAsync<JsonArray>();
        CollectionAssert.AreEqual(ids, ordered!.Select(t => t!.Str("id")).ToList());
        using (var partial = await admin.PutAsJsonAsync("/api/v1/config/report-types/order", new JsonObject { ["ids"] = new JsonArray(ids[0]) }))
        {
            Assert.AreEqual(HttpStatusCode.BadRequest, partial.StatusCode);
        }
        // An unused type is deleted.
        var unused = await (await admin.PostJsonNodeAsync("/api/v1/config/report-types", new JsonObject
        {
            ["name"] = $"Unused {Tag()}", ["color"] = "#123456", ["appliesTo"] = new JsonArray("lead"),
        })).JsonAsync();
        using (var gone = await admin.DeleteAsync($"/api/v1/config/report-types/{unused.Str("id")}"))
        {
            Assert.AreEqual(HttpStatusCode.NoContent, gone.StatusCode);
        }
        await using var db = app.NewDb();
        Assert.IsTrue(await db.ReportTypes.AnyAsync(t => t.Id == Guid.Parse(unused.Str("id")!) && t.Deleted));
        Assert.IsTrue(await db.AuditLog.AnyAsync(a => a.Event == Audit.AuditEvents.ConfigArchived && a.SubjectId == id), "audited");
    }
}
