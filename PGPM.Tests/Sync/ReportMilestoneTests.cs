using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using PGPM.Items;
using PGPM.Lib.Helper;
using PGPM.Reports;
using static PGPM.Tests.Content.ContentKit;
using static PGPM.Tests.Content.ReportKit;
using static PGPM.Tests.Sync.SyncKit;

namespace PGPM.Tests.Sync;

/// <summary>
/// Report on milestones (doc 20 §4.7, doc 21 §4.5, server): a report claims a project's plain milestones completed and their
/// criteria met; nothing changes until its review, which applies what it accepts in its own operation – done, completed on the
/// report's <i>occurred on</i>, stamped with the reviewer –, the History marks them <i>by report</i>, a colleague's device gets
/// them live; what was done meanwhile is skipped and trimmed from what the review accepted, a gate never completed, another
/// project's ids refused, the claims insert-only; a report-only user still can't plan milestones (<see cref="ProjectOwnerTests"/>
/// has every table); the one type suggested for milestone reports. The review's own rules are <see cref="ReportReviewTests"/>',
/// MCP's <c>McpReportToolTests</c>'.
/// </summary>
[TestClass]
public sealed class ReportMilestoneTests
{
    private const string Creates = "Notes:Create,Ideas:Create,Leads:Create,Projects:Create,History:View";

    private static readonly TimeSpan Wait = TimeSpan.FromSeconds(10);

    private static TestApp app = null!;

    [ClassInitialize]
    public static void Start(TestContext _) => app = new TestApp();

    [ClassCleanup]
    public static void Stop() => app.Dispose();

    /// <summary>
    /// An owner's project shared with a group at <i>report</i> and one at <i>edit</i>: the milestone <i>Prototype built</i> with four
    /// criteria, the milestone <i>MVP live</i>, the gate <i>PoC decision</i> with two criteria; a reporter and an editor.
    /// </summary>
    private sealed record Setup(SyncClient Owner, Guid OwnerId, Guid Project, Guid Prototype, Guid[] Criteria, Guid Mvp, Guid Gate, Guid[] GateCriteria,
        SyncClient Reporter, Guid ReporterId, SyncClient Editor, Guid EditorId);

    private static JsonObject Row(params (string Key, JsonNode? Value)[] values)
    {
        var row = new JsonObject();
        foreach (var (key, value) in values)
        {
            row[key] = value;
        }
        return row;
    }

    private static JsonObject Milestone(Guid project, string kind, string title, string sortOrder, string status = "planned") =>
        Row(("itemId", project.ToString()), ("kind", kind), ("title", title), ("status", status), ("sortOrder", sortOrder),
            ("decision", kind == "gate" ? "pending" : null));

    private static JsonObject Criterion(Guid milestone, string text, string sortOrder, string state = "open", string? note = null) =>
        Row(("milestoneId", milestone.ToString()), ("text", text), ("state", state), ("note", note), ("sortOrder", sortOrder));

    private static async Task<Setup> SetupAsync(string prefix)
    {
        var reporters = await GroupAsync(app, $"{prefix}-reporters");
        var editors = await GroupAsync(app, $"{prefix}-editors");
        var ownerId = await UserAsync(app, $"{prefix}-owner");
        var owner = new SyncClient(app.ClientFor(ownerId, Creates));
        var reporterId = await UserAsync(app, $"{prefix}-reporter", reporters);
        var editorId = await UserAsync(app, $"{prefix}-editor", editors);
        var (project, prototype, mvp, gate, batch) = (Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New());
        Guid[] criteria = [Ids.New(), Ids.New(), Ids.New(), Ids.New()];
        Guid[] gateCriteria = [Ids.New(), Ids.New()];
        var created = await owner.SyncAllAsync(
        [
            Insert("items", project, Item("project", "Invoice capture", await StatusAsync(app, ItemType.Project)), batch),
            Insert("item_shares", Ids.New(), Share(project, reporters, "report"), batch),
            Insert("item_shares", Ids.New(), Share(project, editors, "edit"), batch),
            Insert("milestones", prototype, Milestone(project, "milestone", "Prototype built", "a0", "in_progress"), batch),
            Insert("dod_items", criteria[0], Criterion(prototype, "Test concept", "a0"), batch),
            Insert("dod_items", criteria[1], Criterion(prototype, "Test data", "a1"), batch),
            Insert("dod_items", criteria[2], Criterion(prototype, "Evaluation criteria", "a2"), batch),
            Insert("dod_items", criteria[3], Criterion(prototype, "Prototype runs", "a3"), batch),
            Insert("milestones", mvp, Milestone(project, "milestone", "MVP live with pilot group", "a1"), batch),
            Insert("milestones", gate, Milestone(project, "gate", "PoC decision", "a2"), batch),
            Insert("dod_items", gateCriteria[0], Criterion(gate, "Goals and success criteria defined", "a0"), batch),
            Insert("dod_items", gateCriteria[1], Criterion(gate, "Result documented", "a1"), batch),
        ]);
        Assert.IsTrue(created.Arr("results").All(r => r.Str("status") == "accepted"), created["results"]!.ToJsonString());
        var reporter = new SyncClient(app.ClientFor(reporterId, ""));
        var editor = new SyncClient(app.ClientFor(editorId, "History:View"));
        foreach (var client in new[] { reporter, editor })
        {
            await client.SyncAllAsync();
        }
        return new Setup(owner, ownerId, project, prototype, criteria, mvp, gate, gateCriteria, reporter, reporterId, editor, editorId);
    }

    private static JsonArray IdList(params Guid[] ids) => new([.. ids.Select(i => (JsonNode)i.ToString())]);

    private static async Task<JsonNode> OneAsync(SyncClient client, JsonObject mutation) => (await client.SyncAllAsync([mutation])).Arr("results")[0]!;

    private static string Outcome(JsonNode result) => result.Str("code") ?? result.Str("status")!;

    /// <summary>The review (doc 21 §4.4): the report marked reviewed, accepting these milestones and criteria.</summary>
    internal static JsonObject Review(Guid report, int rev, IEnumerable<Guid> milestones, IEnumerable<Guid> criteria, string? note = null)
    {
        var changes = new List<(string, JsonNode?, JsonNode?)>
        {
            ("reviewState", "pending", "reviewed"),
            ("acceptedMilestones", new JsonArray(), new JsonArray([.. milestones.Select(i => (JsonNode)i.ToString())])),
            ("acceptedCriteria", new JsonArray(), new JsonArray([.. criteria.Select(i => (JsonNode)i.ToString())])),
        };
        if (note is not null)
        {
            changes.Add(("reviewNote", null, note));
        }
        return Patch("status_reports", report, rev, [.. changes]);
    }

    private static List<string> IdsOf(JsonObject? row, string key) => [.. row.Arr(key).Select(i => i!.GetValue<string>())];

    [TestMethod]
    public async Task TheReviewCompletesAMilestoneAndMeetsCriteriaInItsOperationAndTheColleaguesSeeItLive()
    {
        var s = await SetupAsync("rm-apply");
        var type = await TypeAsync(app, ["project"], name: $"Milestone reached {Tag()}");
        await using var live = await LiveSocket.WelcomedAsync(app, s.OwnerId, s.Owner, Creates);
        var report = Ids.New();
        var claims = new[] { s.Criteria[0], s.Criteria[1], s.Criteria[2], s.GateCriteria[1] };
        var result = await OneAsync(s.Reporter, Insert("status_reports", report, Report(s.Project, type, "Prototype built reached", new JsonObject
        {
            ["occurredOn"] = "2026-11-20",
            ["completesMilestones"] = IdList(s.Prototype),
            ["meetsCriteria"] = IdList(claims),
        })));
        Assert.AreEqual("accepted", Outcome(result), result.ToJsonString());
        // doc 21 §4.5: submitted, nothing changes yet – the report waits for its review.
        await using (var db = app.NewDb())
        {
            Assert.AreEqual(MilestoneStatus.InProgress, await db.Milestones.Where(m => m.Id == s.Prototype).Select(m => m.Status).SingleAsync());
            Assert.AreEqual(DodState.Open, await db.DodItems.Where(d => d.Id == s.Criteria[0]).Select(d => d.State).SingleAsync());
            var pending = await db.StatusReports.SingleAsync(r => r.Id == report);
            Assert.AreEqual((ReviewState.Pending, 0), (pending.ReviewState, pending.AcceptedMilestones.Count));
        }

        // The editor reviews it, accepting what it claims.
        await s.Editor.SyncAllAsync();
        var reviewed = await OneAsync(s.Editor, Review(report, s.Editor.Row("status_reports", report)!.Int("rev"), [s.Prototype], claims));
        Assert.AreEqual("accepted", Outcome(reviewed), reviewed.ToJsonString());

        // The owner's device gets the milestone done at once, without a pull.
        var changes = await live.WaitForAsync(m => m.Str("type") == "changes" && m["changes"]?["milestones"] is JsonArray rows
            && rows.Any(r => r.Str("id") == s.Prototype.ToString() && r.Str("status") == "done"), Wait);
        Assert.IsNotNull(changes, "the milestone done, live");

        await using (var db = app.NewDb())
        {
            var milestone = await db.Milestones.SingleAsync(m => m.Id == s.Prototype);
            Assert.AreEqual(MilestoneStatus.Done, milestone.Status);
            // Decision #4: completed on the report's date – noon of it in the server's zone, that day wherever it is shown.
            Assert.AreEqual(ReportRules.CompletedOn(new DateOnly(2026, 11, 20), Clock.UtcNow), milestone.CompletedAt);
            Assert.AreEqual(new DateOnly(2026, 11, 20), DateOnly.FromDateTime(Clock.ToLocal(milestone.CompletedAt!.Value)));
            var criteria = await db.DodItems.Where(d => s.Criteria.Contains(d.Id) || s.GateCriteria.Contains(d.Id)).ToDictionaryAsync(d => d.Id);
            foreach (var id in claims)
            {
                Assert.AreEqual((DodState.Done, (Guid?)s.EditorId), (criteria[id].State, criteria[id].StateChangedBy), "met, by the reviewer");
                Assert.IsTrue(criteria[id].StateChangedAt > Clock.UtcNow.AddMinutes(-1));
            }
            Assert.AreEqual(DodState.Open, criteria[s.Criteria[3]].State, "a criterion left open: the milestone done anyway");
            Assert.AreEqual(DodState.Open, criteria[s.GateCriteria[0]].State);
            var gate = await db.Milestones.SingleAsync(m => m.Id == s.Gate);
            Assert.AreEqual((MilestoneStatus.Planned, (GateDecision?)GateDecision.Pending), (gate.Status, gate.Decision), "the gate's criteria only");
            var stored = await db.StatusReports.SingleAsync(r => r.Id == report);
            CollectionAssert.AreEqual(new[] { s.Prototype }, stored.AcceptedMilestones);
            Assert.HasCount(4, stored.AcceptedCriteria);
            Assert.AreEqual((ReviewState.Reviewed, (Guid?)s.EditorId), (stored.ReviewState, stored.ReviewedBy));
        }

        // The History: one operation – the review, the milestone and the criteria, the latter by report.
        var history = await (await s.Editor.Http.GetAsync($"/api/v1/history?itemId={s.Project}&pageSize=50")).JsonAsync();
        var op = history.Arr("items").Single(o => o!.Arr("entries").Any(e => e.Str("entity") == "milestones" && e.Str("action") == "update"))!;
        var entries = op.Arr("entries");
        var done = entries.Single(e => e.Str("entity") == "milestones")!;
        Assert.AreEqual(("Prototype built", true), (done.Str("subject"), done.Bool("byReport")));
        Assert.IsTrue(done.Arr("changes").Any(c => c.Str("field") == "status" && c.Str("old") == "in_progress" && c.Str("new") == "done"));
        Assert.AreEqual(4, entries.Count(e => e.Str("entity") == "dod_items" && e.Bool("byReport")));
        Assert.IsFalse(entries.Single(e => e.Str("entity") == "status_reports")!.Arr("changes")
                .Any(c => c.Str("field") is "completesMilestones" or "meetsCriteria" or "acceptedMilestones" or "acceptedCriteria"),
            "the report's own entry doesn't list ids");
        StringAssert.Contains(op.Str("headline")!, "Milestone Prototype built status: In progress → Done (by report)");
        var overview = await (await s.Editor.Http.GetAsync($"/api/v1/history/overview?itemId={s.Project}")).JsonAsync();
        Assert.IsTrue(overview.Arr("timeline").Any(t => t.Str("kind") == "done" && t.Str("label") == "Prototype built done"), "the timeline's point");
        // A report the viewer can't see marks nothing: the milestone's change stays, without by report.
        await using (var db = app.NewDb())
        {
            await db.StatusReports.Where(r => r.Id == report).ExecuteUpdateAsync(r => r.SetProperty(x => x.Level, (short)3));
        }
        var hidden = await (await s.Editor.Http.GetAsync($"/api/v1/history?itemId={s.Project}&pageSize=50&what=milestones")).JsonAsync();
        var milestoneEntry = hidden.Arr("items").SelectMany(o => o!.Arr("entries")).First(e => e.Str("entity") == "milestones" && e.Str("action") == "update")!;
        Assert.IsFalse(milestoneEntry.Bool("byReport"));
    }

    [TestMethod]
    public async Task StaleEntriesAreSkippedAndTheReviewKeepsWhatWasApplied()
    {
        var s = await SetupAsync("rm-stale");
        var type = await ReportTypeAsync(app, "project");
        var (finished, cancelled, deleted, finishedCriterion, naCriterion, deletedCriterion, ofFinished) =
            (Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New());
        var batch = Ids.New();
        var setup = await s.Owner.SyncAllAsync(
        [
            Insert("milestones", finished, Milestone(s.Project, "milestone", "Finished", "a3", "done"), batch),
            Insert("dod_items", ofFinished, Criterion(finished, "Left open", "a0"), batch),
            Insert("milestones", cancelled, Milestone(s.Project, "milestone", "Cancelled", "a4", "cancelled"), batch),
            Insert("milestones", deleted, Milestone(s.Project, "milestone", "Deleted", "a5"), batch),
            Insert("dod_items", finishedCriterion, Criterion(s.Mvp, "Done already", "a0", "done"), batch),
            Insert("dod_items", naCriterion, Criterion(s.Mvp, "Doesn't apply", "a1", "na", "Out of scope"), batch),
            Insert("dod_items", deletedCriterion, Criterion(s.Mvp, "Deleted", "a2"), batch),
        ]);
        Assert.IsTrue(setup.Arr("results").All(r => r.Str("status") == "accepted"), setup["results"]!.ToJsonString());
        await s.Owner.SyncAllAsync([Delete("milestones", deleted, null), Delete("dod_items", deletedCriterion, null)]);
        var report = Ids.New();
        Guid[] milestones = [finished, cancelled, deleted, s.Gate, s.Mvp, s.Mvp];
        Guid[] criteria = [finishedCriterion, naCriterion, deletedCriterion, ofFinished, s.Criteria[3]];
        var result = await OneAsync(s.Reporter, Insert("status_reports", report, Report(s.Project, type, "Written offline", new JsonObject
        {
            ["completesMilestones"] = IdList(milestones),
            ["meetsCriteria"] = IdList(criteria),
        })));
        Assert.AreEqual("accepted", Outcome(result), "stale claims are kept, not refused: " + result.ToJsonString());
        await s.Editor.SyncAllAsync();
        var reviewed = await OneAsync(s.Editor, Review(report, s.Editor.Row("status_reports", report)!.Int("rev"), milestones, criteria));
        Assert.AreEqual("accepted", Outcome(reviewed), "skipped, not refused: " + reviewed.ToJsonString());
        CollectionAssert.AreEqual(new[] { s.Mvp.ToString() }, IdsOf(s.Editor.Row("status_reports", report), "acceptedMilestones"),
            "the device has the review as the server kept it");
        CollectionAssert.AreEqual(new[] { s.Criteria[3].ToString() }, IdsOf(s.Editor.Row("status_reports", report), "acceptedCriteria"));
        await using var db = app.NewDb();
        var states = await db.Milestones.Where(m => m.ItemId == s.Project).ToDictionaryAsync(m => m.Id, m => (m.Status, m.Deleted));
        Assert.AreEqual((MilestoneStatus.Cancelled, false), states[cancelled]);
        Assert.AreEqual((MilestoneStatus.Planned, true), states[deleted]);
        Assert.AreEqual((MilestoneStatus.Planned, false), states[s.Gate], "a gate is never completed by a report (decision #3)");
        Assert.AreEqual((MilestoneStatus.Done, false), states[s.Mvp]);
        Assert.AreEqual(DodState.Open, await db.DodItems.Where(d => d.Id == ofFinished).Select(d => d.State).SingleAsync(), "of a milestone done meanwhile");
        Assert.AreEqual(DodState.Na, await db.DodItems.Where(d => d.Id == naCriterion).Select(d => d.State).SingleAsync());
        Assert.AreEqual(s.OwnerId, await db.DodItems.Where(d => d.Id == finishedCriterion).Select(d => d.StateChangedBy).SingleAsync(),
            "done already: not stamped again");
    }

    [TestMethod]
    public async Task ForeignIdsAreRefusedTheArraysAreInsertOnlyAndMilestonesStayEditorsToPlan()
    {
        var s = await SetupAsync("rm-foreign");
        var other = await SetupAsync("rm-foreign-other");
        var type = await ReportTypeAsync(app, "idea", "project");
        var idea = Ids.New();
        var shares = await s.Owner.SyncAllAsync([Insert("items", idea, Item("idea", "An idea", await StatusAsync(app, ItemType.Idea)))]);
        Assert.AreEqual("accepted", shares.Arr("results")[0].Str("status"));
        JsonObject With(Guid item, string key, params Guid[] ids) => Report(item, type, "Refused", new JsonObject { [key] = IdList(ids) });
        var cases = new (JsonObject Row, string Field)[]
        {
            (With(s.Project, "completesMilestones", other.Prototype), "completesMilestones"),
            (With(s.Project, "meetsCriteria", other.Criteria[0]), "meetsCriteria"),
            (With(s.Project, "completesMilestones", Ids.New()), "completesMilestones"),
            (With(s.Project, "meetsCriteria", s.Prototype), "meetsCriteria"),
            (With(s.Project, "completesMilestones", [.. Enumerable.Range(0, 51).Select(_ => s.Prototype)]), "completesMilestones"),
            (With(s.Project, "meetsCriteria", [.. Enumerable.Range(0, 201).Select(_ => s.Criteria[0])]), "meetsCriteria"),
        };
        var answer = await s.Reporter.SyncAllAsync(cases.Select(c => Insert("status_reports", Ids.New(), c.Row)));
        var results = answer.Arr("results");
        for (var i = 0; i < cases.Length; i++)
        {
            Assert.AreEqual("validation_failed", Outcome(results[i]!), $"case {i}: {results[i]!.ToJsonString()}");
            Assert.IsNotNull(results[i]!["errors"]?[cases[i].Field], $"case {i}: {results[i]!.ToJsonString()}");
        }
        var onIdea = await OneAsync(s.Owner, Insert("status_reports", Ids.New(), With(idea, "completesMilestones", s.Prototype)));
        Assert.AreEqual("validation_failed", Outcome(onIdea), "only projects have milestones");
        await using (var db = app.NewDb())
        {
            Assert.AreEqual(MilestoneStatus.InProgress, await db.Milestones.Where(m => m.Id == other.Prototype).Select(m => m.Status).SingleAsync());
        }

        // Insert-only: a later edit doesn't change what the author claimed (doc 20 §4.4); a review accepts only the project's own.
        var report = Ids.New();
        Assert.AreEqual("accepted", Outcome(await OneAsync(s.Reporter, Insert("status_reports", report, With(s.Project, "meetsCriteria", s.Criteria[0])))));
        var patch = await OneAsync(s.Reporter, Patch("status_reports", report, 1, ("meetsCriteria", IdList(s.Criteria[0]), IdList(s.Criteria[0], s.Criteria[1]))));
        Assert.AreEqual("not_patchable", Outcome(patch));
        var foreign = await OneAsync(s.Editor, Review(report, 1, [other.Prototype], [s.Criteria[0]]));
        Assert.AreEqual("validation_failed", Outcome(foreign), foreign.ToJsonString());
        Assert.IsNotNull(foreign["errors"]?["acceptedMilestones"], foreign.ToJsonString());
        Assert.AreEqual("accepted", Outcome(await OneAsync(s.Editor, Review(report, 1, [], [s.Criteria[0]]))));
        // The reporter fills out the milestones (their status, the criteria's states and notes: ProjectOwnerTests), but doesn't plan
        // them: a milestone's title or a criterion's text stay the editors' (doc 20 §4.8).
        await s.Reporter.SyncAllAsync();
        var milestone = s.Reporter.Row("milestones", s.Mvp)!;
        Assert.AreEqual("missing_access", Outcome(await OneAsync(s.Reporter, Patch("milestones", s.Mvp, milestone.Int("rev"),
            ("title", milestone["title"]!.DeepClone(), "Mine")))));
        var criterion = s.Reporter.Row("dod_items", s.Criteria[1])!;
        Assert.AreEqual("missing_access", Outcome(await OneAsync(s.Reporter, Patch("dod_items", s.Criteria[1], criterion.Int("rev"),
            ("text", criterion["text"]!.DeepClone(), "Mine")))));
        // Deleting the report – reviewed, a manager's – reopens nothing.
        Assert.AreEqual("missing_access", Outcome(await OneAsync(s.Reporter, Delete("status_reports", report, null))), "reviewed: done");
        Assert.AreEqual("accepted", Outcome(await OneAsync(s.Owner, Delete("status_reports", report, null))));
        await using (var db = app.NewDb())
        {
            Assert.AreEqual(DodState.Done, await db.DodItems.Where(d => d.Id == s.Criteria[0]).Select(d => d.State).SingleAsync());
        }
    }

    /// <summary>An editor's offline change of a milestone a review completed meanwhile is a conflict, as any (doc 20 §4.4).</summary>
    [TestMethod]
    public async Task AnEditorsOfflineChangeOfTheMilestoneBecomesAConflict()
    {
        var s = await SetupAsync("rm-conflict");
        var type = await ReportTypeAsync(app, "project");
        var seen = s.Editor.Row("milestones", s.Prototype)!;
        var report = Ids.New();
        Assert.AreEqual("accepted", Outcome(await OneAsync(s.Reporter, Insert("status_reports", report, Report(s.Project, type, "Done",
            new JsonObject { ["completesMilestones"] = IdList(s.Prototype) })))));
        Assert.AreEqual("accepted", Outcome(await OneAsync(s.Owner, Review(report, 1, [s.Prototype], []))));
        var answer = await s.Editor.SyncAsync([Patch("milestones", s.Prototype, seen.Int("rev"), ("status", "in_progress", "cancelled"))]);
        var result = answer.Arr("results")[0]!;
        Assert.AreEqual(("conflict", "field"), (result.Str("status"), result.Str("kind")), result.ToJsonString());
        await using var db = app.NewDb();
        Assert.AreEqual(MilestoneStatus.Done, await db.Milestones.Where(m => m.Id == s.Prototype).Select(m => m.Status).SingleAsync());
    }

    /// <summary>
    /// <i>Suggested for milestone reports</i> (doc 20 §4.3): at most one type – setting it takes it from the other –, only on a type
    /// for projects; every device gets the flag.
    /// </summary>
    [TestMethod]
    public async Task OneReportTypeAtMostIsSuggestedForMilestoneReports()
    {
        var admin = app.ClientWithRights("Configuration:Manage");
        JsonObject Body(string name, bool flag, params string[] appliesTo) => new()
        {
            ["name"] = name, ["color"] = "#16a34a", ["icon"] = "pi-flag", ["appliesTo"] = new JsonArray([.. appliesTo.Select(a => (JsonNode)a)]),
            ["forMilestones"] = flag,
        };
        var first = await (await admin.PostJsonNodeAsync("/api/v1/config/report-types", Body($"Reached {Tag()}", true, "project"))).JsonAsync();
        Assert.IsTrue(first.Bool("forMilestones"));
        var secondName = $"Done {Tag()}";
        var second = await (await admin.PostJsonNodeAsync("/api/v1/config/report-types", Body(secondName, false, "project"))).JsonAsync();
        Assert.IsFalse(second.Bool("forMilestones"));
        var moved = await (await admin.PutAsJsonAsync($"/api/v1/config/report-types/{second.Str("id")}", Body(secondName, true, "project", "idea"))).JsonAsync();
        Assert.IsTrue(moved.Bool("forMilestones"));
        await using (var db = app.NewDb())
        {
            Assert.AreEqual(Guid.Parse(second.Str("id")!), await db.ReportTypes.Where(t => t.ForMilestones && !t.Deleted).Select(t => t.Id).SingleAsync(),
                "taken from the first");
        }
        using (var ideas = await admin.PostJsonNodeAsync("/api/v1/config/report-types", Body($"Idea reached {Tag()}", true, "idea")))
        {
            Assert.AreEqual(HttpStatusCode.BadRequest, ideas.StatusCode, "only a type for projects");
        }
        var list = await admin.GetFromJsonAsync<JsonArray>("/api/v1/config/report-types");
        Assert.AreEqual(1, list!.Count(t => t.Bool("forMilestones")));
        var device = new SyncClient(app.ClientFor(await UserAsync(app, "rm-types"), ""));
        await device.SyncAllAsync();
        Assert.IsTrue(device.Row("report_types", Guid.Parse(second.Str("id")!)).Bool("forMilestones"));
        Assert.IsFalse(device.Row("report_types", Guid.Parse(first.Str("id")!)).Bool("forMilestones"));
    }
}
