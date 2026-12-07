using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using PGPM.Config;
using PGPM.Data;
using PGPM.Items;
using PGPM.Lib.Helper;
using PGPM.Settings;
using static PGPM.Tests.Content.ContentKit;
using static PGPM.Tests.Sync.SyncKit;

namespace PGPM.Tests.Sync;

/// <summary>
/// The traffic light (doc 32 §5.4, server): set with edit access, stamped with who, when and how; not on notes, nor on a type the
/// settings switched off; switched off per item; set by a status report, which names itself as the source; and the evaluation
/// from the milestones as the shared vectors say (<c>spec/health-vectors.json</c>, the client's too).
/// </summary>
[TestClass]
public sealed class TrafficLightTests
{
    private static TestApp app = null!;

    [ClassInitialize]
    public static void Start(TestContext _) => app = new TestApp();

    [ClassCleanup]
    public static void Stop() => app.Dispose();

    private static async Task<string> OutcomeAsync(SyncClient client, JsonObject mutation)
    {
        var result = (await client.SyncAllAsync([mutation])).Arr("results")[0]!;
        return result.Str("code") ?? result.Str("status")!;
    }

    [TestMethod]
    public async Task EditorsSetItStampedAndSwitchItOffNotOnNotes()
    {
        var team = await GroupAsync(app, "tl-team");
        var owner = new SyncClient(app.ClientFor(await UserAsync(app, "tl-owner"), "Projects:Create,Notes:Create"));
        var reader = new SyncClient(app.ClientFor(await UserAsync(app, "tl-reader", team), ""));
        var (project, note, batch) = (Ids.New(), Ids.New(), Ids.New());
        await owner.SyncAllAsync(
        [
            Insert("items", project, Item("project", "Lit project", await StatusAsync(app, ItemType.Project)), batch),
            Insert("item_shares", Ids.New(), Share(project, team, "read"), batch),
            Insert("items", note, Note("A note")),
        ]);
        var rev = owner.Row("items", project).Int("rev");
        Assert.AreEqual("accepted", await OutcomeAsync(owner, Patch("items", project, rev, ("health", null, "red"))));
        await owner.SyncAllAsync();
        var row = owner.Row("items", project)!;
        Assert.AreEqual(("red", "manual"), (row.Str("health"), row.Str("healthSource")));
        Assert.IsNotNull(row.Str("healthChangedAt"));
        Assert.IsNotNull(row.Str("healthChangedBy"));
        // From the milestones' suggestion: said so.
        Assert.AreEqual("accepted", await OutcomeAsync(owner, Patch("items", project, row.Int("rev"), ("health", "red", "yellow"),
            ("healthSource", "manual", "milestones"))));
        await owner.SyncAllAsync();
        Assert.AreEqual(("yellow", "milestones"), (owner.Row("items", project).Str("health"), owner.Row("items", project).Str("healthSource")));
        // A client never claims a report's; readers don't set it; notes have none.
        Assert.AreEqual("validation_failed", await OutcomeAsync(owner, Patch("items", project, owner.Row("items", project).Int("rev"),
            ("healthSource", "milestones", "report"))));
        await reader.SyncAllAsync();
        Assert.AreEqual("missing_access", await OutcomeAsync(reader, Patch("items", project, reader.Row("items", project).Int("rev"),
            ("health", "yellow", "green"))));
        Assert.AreEqual("validation_failed", await OutcomeAsync(owner, Patch("items", note, owner.Row("items", note).Int("rev"), ("health", null, "green"))));
        // Switched off: kept, shown nowhere (the client's).
        await owner.SyncAllAsync();
        Assert.AreEqual("accepted", await OutcomeAsync(owner, Patch("items", project, owner.Row("items", project).Int("rev"), ("healthOff", false, true))));
        await owner.SyncAllAsync();
        Assert.IsTrue(owner.Row("items", project).Bool("healthOff"));
        // Cleared: no stamps.
        Assert.AreEqual("accepted", await OutcomeAsync(owner, Patch("items", project, owner.Row("items", project).Int("rev"), ("health", "yellow", null))));
        await owner.SyncAllAsync();
        Assert.IsNull(owner.Row("items", project).Str("healthChangedAt"));
    }

    [TestMethod]
    public async Task ATypeSwitchedOffInTheSettingsTakesNoTrafficLight()
    {
        var owner = new SyncClient(app.ClientFor(await UserAsync(app, "tl-settings"), "Leads:Create"));
        var lead = Ids.New();
        await owner.SyncAllAsync([Insert("items", lead, Item("lead", "A lead", await StatusAsync(app, ItemType.Lead)))]);
        await using (var db = app.NewDb())
        {
            var row = await db.AppSettings.FirstOrDefaultAsync(s => s.Id == AppSettingsEntity.TheId);
            if (row is null)
            {
                db.AppSettings.Add(new AppSettingsEntity { Id = AppSettingsEntity.TheId, HealthTypes = ["project", "idea", "initiative"] });
            }
            else
            {
                row.HealthTypes = ["project", "idea", "initiative"];
            }
            await db.SaveChangesAsync();
        }
        try
        {
            Assert.AreEqual("validation_failed", await OutcomeAsync(owner, Patch("items", lead, owner.Row("items", lead).Int("rev"), ("health", null, "green"))));
        }
        finally
        {
            await using var db = app.NewDb();
            await db.AppSettings.Where(s => s.Id == AppSettingsEntity.TheId).ExecuteUpdateAsync(s => s.SetProperty(x => x.HealthTypes, (List<string>?)null));
        }
        Assert.AreEqual("accepted", await OutcomeAsync(owner, Patch("items", lead, owner.Row("items", lead).Int("rev"), ("health", null, "green"))),
            "on again by default");
    }

    [TestMethod]
    public async Task AReportSetsItAndNamesItselfAsTheSource()
    {
        var reporters = await GroupAsync(app, "tl-reporters");
        var owner = new SyncClient(app.ClientFor(await UserAsync(app, "tl-rowner"), "Projects:Create"));
        var reporter = new SyncClient(app.ClientFor(await UserAsync(app, "tl-reporter", reporters), ""));
        var (project, batch, report) = (Ids.New(), Ids.New(), Ids.New());
        await owner.SyncAllAsync(
        [
            Insert("items", project, Item("project", "Reported light", await StatusAsync(app, ItemType.Project)), batch),
            Insert("item_shares", Ids.New(), Share(project, reporters, "report"), batch),
        ]);
        await reporter.SyncAllAsync();
        var type = await Content.ReportKit.ReportTypeAsync(app, "project");
        Assert.AreEqual("accepted", await OutcomeAsync(reporter, Insert("status_reports", report,
            Content.ReportKit.Report(project, type, "Blocked", new JsonObject { ["setsHealth"] = "red" }))));
        await owner.SyncAllAsync();
        var row = owner.Row("items", project)!;
        Assert.AreEqual(("red", "report", report.ToString()), (row.Str("health"), row.Str("healthSource"), row.Str("healthReportId")));
    }

    /// <summary>spec/health-vectors.json: the same suggestions and reasons as the browser's.</summary>
    [TestMethod]
    public void TheEvaluationFollowsTheSharedVectors()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null && !File.Exists(Path.Combine(dir.FullName, "spec", "health-vectors.json")))
        {
            dir = dir.Parent;
        }
        Assert.IsNotNull(dir, "spec/health-vectors.json");
        using var doc = JsonDocument.Parse(File.ReadAllText(Path.Combine(dir.FullName, "spec", "health-vectors.json")));
        static T Parse<T>(string text) where T : struct, Enum => Enum.GetValues<T>().Single(v => EnumText.Of(v) == text);
        foreach (var c in doc.RootElement.GetProperty("cases").EnumerateArray())
        {
            var milestones = c.GetProperty("milestones").EnumerateArray().Select(m => new HealthMilestone(
                m.GetProperty("title").GetString()!,
                Parse<MilestoneKind>(m.GetProperty("kind").GetString()!),
                Parse<MilestoneStatus>(m.GetProperty("status").GetString()!),
                m.GetProperty("dueDate").GetString() is { } due ? DateOnly.Parse(due, System.Globalization.CultureInfo.InvariantCulture) : null,
                Parse<GateDecision>(m.GetProperty("decision").GetString()!),
                m.GetProperty("decidedAt").GetString() is { } at ? DateTime.Parse(at, System.Globalization.CultureInfo.InvariantCulture).ToUniversalTime() : null,
                m.GetProperty("dodDone").GetInt32(), m.GetProperty("dodCounted").GetInt32())).ToList();
            var (health, reason) = HealthRule.Evaluate(milestones, DateOnly.Parse(c.GetProperty("today").GetString()!, System.Globalization.CultureInfo.InvariantCulture));
            var name = c.GetProperty("name").GetString();
            Assert.AreEqual(c.GetProperty("health").GetString(), health is { } h ? EnumText.Of(h) : null, name);
            Assert.AreEqual(c.GetProperty("reason").GetString(), reason, name);
        }
    }
}
