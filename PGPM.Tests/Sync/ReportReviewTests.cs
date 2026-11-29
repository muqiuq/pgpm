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
/// Every report reviewed (doc 21 §4, server): a report starts to review; who may edit the item reviews it – alone the review's
/// keys –, stamped by the server, with an optional note; declined claims stay undone; reviewed, it is done – its author can no
/// longer change or delete it, a manager can, and only a manager reopens it, which changes no milestone; a reviewer submits their
/// own report reviewed at once, nobody else. What the review applies is <see cref="ReportMilestoneTests"/>'.
/// </summary>
[TestClass]
public sealed class ReportReviewTests
{
    private const string Creates = "Projects:Create";

    private static TestApp app = null!;

    [ClassInitialize]
    public static void Start(TestContext _) => app = new TestApp();

    [ClassCleanup]
    public static void Stop() => app.Dispose();

    /// <summary>A project of an owner (manage), shared at <i>report</i>, <i>edit</i> and <i>read</i>; the milestones Prototype and MVP.</summary>
    private sealed record Setup(SyncClient Owner, Guid Project, Guid Prototype, Guid Mvp, SyncClient Reporter, Guid ReporterId, SyncClient Editor,
        Guid EditorId, SyncClient Reader, Guid Type);

    private static async Task<Setup> SetupAsync(string prefix)
    {
        var (reporters, editors, readers) = (await GroupAsync(app, $"{prefix}-r"), await GroupAsync(app, $"{prefix}-e"), await GroupAsync(app, $"{prefix}-v"));
        var owner = new SyncClient(app.ClientFor(await UserAsync(app, $"{prefix}-owner"), Creates));
        var reporterId = await UserAsync(app, $"{prefix}-reporter", reporters);
        var editorId = await UserAsync(app, $"{prefix}-editor", editors);
        var readerId = await UserAsync(app, $"{prefix}-reader", readers);
        var (project, prototype, mvp, batch) = (Ids.New(), Ids.New(), Ids.New(), Ids.New());
        JsonObject Milestone(Guid item, string title, string order) => new()
        {
            ["itemId"] = item.ToString(), ["kind"] = "milestone", ["title"] = title, ["status"] = "planned", ["sortOrder"] = order,
        };
        var created = await owner.SyncAllAsync(
        [
            Insert("items", project, Item("project", "Invoice capture", await StatusAsync(app, ItemType.Project)), batch),
            Insert("item_shares", Ids.New(), Share(project, reporters, "report"), batch),
            Insert("item_shares", Ids.New(), Share(project, editors, "edit"), batch),
            Insert("item_shares", Ids.New(), Share(project, readers, "read"), batch),
            Insert("milestones", prototype, Milestone(project, "Prototype built", "a0"), batch),
            Insert("milestones", mvp, Milestone(project, "MVP live", "a1"), batch),
        ]);
        Assert.IsTrue(created.Arr("results").All(r => r.Str("status") == "accepted"), created["results"]!.ToJsonString());
        var reporter = new SyncClient(app.ClientFor(reporterId, ""));
        var editor = new SyncClient(app.ClientFor(editorId, ""));
        var reader = new SyncClient(app.ClientFor(readerId, ""));
        foreach (var client in new[] { reporter, editor, reader })
        {
            await client.SyncAllAsync();
        }
        return new Setup(owner, project, prototype, mvp, reporter, reporterId, editor, editorId, reader, await ReportTypeAsync(app, "project"));
    }

    private static JsonArray IdList(params Guid[] ids) => new([.. ids.Select(i => (JsonNode)i.ToString())]);

    private static async Task<JsonNode> OneAsync(SyncClient client, JsonObject mutation) => (await client.SyncAllAsync([mutation])).Arr("results")[0]!;

    private static string Outcome(JsonNode result) => result.Str("code") ?? result.Str("status")!;

    private static async Task<Guid> ReportAsync(Setup s, params Guid[] completes)
    {
        var report = Ids.New();
        var result = await OneAsync(s.Reporter, Insert("status_reports", report, Report(s.Project, s.Type, "Prototype built reached",
            new JsonObject { ["completesMilestones"] = IdList(completes) })));
        Assert.AreEqual("accepted", Outcome(result), result.ToJsonString());
        return report;
    }

    private static async Task<StatusReportEntity> StoredAsync(Guid report)
    {
        await using var db = app.NewDb();
        return await db.StatusReports.AsNoTracking().SingleAsync(r => r.Id == report);
    }

    private static async Task<MilestoneStatus> StatusOfAsync(Guid milestone)
    {
        await using var db = app.NewDb();
        return await db.Milestones.Where(m => m.Id == milestone).Select(m => m.Status).SingleAsync();
    }

    [TestMethod]
    public async Task WhoMayEditReviewsWithTheReviewsKeysAloneStampedByTheServerAndDeclinedClaimsStayUndone()
    {
        var s = await SetupAsync("rv-who");
        var report = await ReportAsync(s, s.Prototype, s.Mvp);
        var stored = await StoredAsync(report);
        Assert.AreEqual((ReviewState.Pending, (DateTime?)null), (stored.ReviewState, stored.ReviewedAt), "every report starts to review");

        // The reporter (report access) and a reader may not; a reader can't even patch.
        Assert.AreEqual("missing_access", Outcome(await OneAsync(s.Reporter, ReportMilestoneTests.Review(report, 1, [s.Prototype], []))));
        Assert.AreEqual("missing_access", Outcome(await OneAsync(s.Reader, ReportMilestoneTests.Review(report, 1, [s.Prototype], []))));
        // A review holds the review's keys only; a note without marking it reviewed is no review.
        var mixed = await OneAsync(s.Editor, Patch("status_reports", report, 1, ("reviewState", "pending", "reviewed"), ("title", "Prototype built reached", "Mine")));
        Assert.AreEqual("validation_failed", Outcome(mixed), mixed.ToJsonString());
        var noteOnly = await OneAsync(s.Editor, Patch("status_reports", report, 1, ("reviewNote", null, "Looks good")));
        Assert.AreEqual("validation_failed", Outcome(noteOnly), noteOnly.ToJsonString());
        // The server stamps who and when; a client's stamp is not taken.
        var stamped = await OneAsync(s.Editor, Patch("status_reports", report, 1, ("reviewedBy", null, s.ReporterId.ToString())));
        Assert.AreEqual("not_patchable", Outcome(stamped), stamped.ToJsonString());

        // The editor accepts MVP live only: Prototype built – claimed – is declined and stays planned.
        var reviewed = await OneAsync(s.Editor, ReportMilestoneTests.Review(report, 1, [s.Mvp], [], note: "MVP yes – the prototype isn't built yet."));
        Assert.AreEqual("accepted", Outcome(reviewed), reviewed.ToJsonString());
        stored = await StoredAsync(report);
        Assert.AreEqual((ReviewState.Reviewed, (Guid?)s.EditorId, "MVP yes – the prototype isn't built yet."), (stored.ReviewState, stored.ReviewedBy, stored.ReviewNote));
        Assert.IsTrue(stored.ReviewedAt > Clock.UtcNow.AddMinutes(-1));
        CollectionAssert.AreEqual(new[] { s.Prototype, s.Mvp }, stored.CompletesMilestones, "the claim stays as written");
        CollectionAssert.AreEqual(new[] { s.Mvp }, stored.AcceptedMilestones);
        Assert.AreEqual((MilestoneStatus.Planned, MilestoneStatus.Done), (await StatusOfAsync(s.Prototype), await StatusOfAsync(s.Mvp)));
        // Every device with access sees the review.
        await s.Reporter.SyncAllAsync();
        var seen = s.Reporter.Row("status_reports", report)!;
        Assert.AreEqual(("reviewed", s.EditorId.ToString()), (seen.Str("reviewState"), seen.Str("reviewedBy")));
    }

    [TestMethod]
    public async Task AReviewedReportIsDoneOnlyAManagerChangesOrReopensItAndReopeningChangesNoMilestone()
    {
        var s = await SetupAsync("rv-done");
        var report = await ReportAsync(s, s.Prototype);
        Assert.AreEqual("accepted", Outcome(await OneAsync(s.Editor, ReportMilestoneTests.Review(report, 1, [s.Prototype], []))));
        await s.Reporter.SyncAllAsync();
        var rev = s.Reporter.Row("status_reports", report)!.Int("rev");

        // Its author can no longer change or delete it (doc 21 decision #15); an editor doesn't reopen it.
        Assert.AreEqual("missing_access", Outcome(await OneAsync(s.Reporter, Patch("status_reports", report, rev, ("title", "Prototype built reached", "Edited")))));
        Assert.AreEqual("missing_access", Outcome(await OneAsync(s.Reporter, Delete("status_reports", report, null))));
        Assert.AreEqual("missing_access", Outcome(await OneAsync(s.Editor, Patch("status_reports", report, rev, ("reviewState", "reviewed", "pending")))));

        // The owner (manage) reopens it: the stamps go, the milestone stays done; what was accepted can't change in a reopening.
        var changingAccepted = await OneAsync(s.Owner, Patch("status_reports", report, rev, ("reviewState", "reviewed", "pending"),
            ("acceptedMilestones", IdList(s.Prototype), IdList())));
        Assert.AreEqual("validation_failed", Outcome(changingAccepted), changingAccepted.ToJsonString());
        Assert.AreEqual("accepted", Outcome(await OneAsync(s.Owner, Patch("status_reports", report, rev, ("reviewState", "reviewed", "pending")))));
        var stored = await StoredAsync(report);
        Assert.AreEqual((ReviewState.Pending, (DateTime?)null, (Guid?)null), (stored.ReviewState, stored.ReviewedAt, stored.ReviewedBy));
        Assert.AreEqual(MilestoneStatus.Done, await StatusOfAsync(s.Prototype), "reopening reopens no milestone");
        // To review again, its author may edit it once more.
        await s.Reporter.SyncAllAsync();
        Assert.AreEqual("accepted", Outcome(await OneAsync(s.Reporter, Patch("status_reports", report, s.Reporter.Row("status_reports", report)!.Int("rev"),
            ("title", "Prototype built reached", "Prototype built – reached")))));
    }

    [TestMethod]
    public async Task AReviewerSubmitsTheirOwnReportReviewedAtOnceNobodyElse()
    {
        var s = await SetupAsync("rv-own");
        JsonObject Reviewed(params Guid[] accepted) => Report(s.Project, s.Type, "Prototype built – my own", new JsonObject
        {
            ["completesMilestones"] = IdList(accepted), ["reviewState"] = "reviewed", ["acceptedMilestones"] = IdList(accepted),
            ["reviewNote"] = null,
        });
        var own = Ids.New();
        Assert.AreEqual("accepted", Outcome(await OneAsync(s.Editor, Insert("status_reports", own, Reviewed(s.Prototype)))));
        var stored = await StoredAsync(own);
        Assert.AreEqual((ReviewState.Reviewed, (Guid?)s.EditorId), (stored.ReviewState, stored.ReviewedBy));
        Assert.AreEqual(MilestoneStatus.Done, await StatusOfAsync(s.Prototype), "applied at once");

        // The reporter may not submit theirs reviewed, nor accept anything before a review.
        Assert.AreEqual("missing_access", Outcome(await OneAsync(s.Reporter, Insert("status_reports", Ids.New(), Reviewed(s.Mvp)))));
        var accepting = await OneAsync(s.Reporter, Insert("status_reports", Ids.New(), Report(s.Project, s.Type, "Sneaky",
            new JsonObject { ["acceptedMilestones"] = IdList(s.Mvp) })));
        Assert.AreEqual("validation_failed", Outcome(accepting), accepting.ToJsonString());
        Assert.AreEqual(MilestoneStatus.Planned, await StatusOfAsync(s.Mvp));
    }
}
