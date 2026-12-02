using System.Net;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using PGPM.Data;
using PGPM.Lib.Helper;
using PGPM.Packages;
using PGPM.Tests.Sync;
using static PGPM.Tests.Content.ContentKit;
using static PGPM.Tests.Sync.SyncKit;
using InitiativesMigration = PGPM.Data.Migrations.Initiatives;

namespace PGPM.Tests.Packages;

/// <summary>
/// Initiative forms in packages on installations that already have configuration and data (doc 20 §6.4, §6.8), each on a database
/// of its own without the first start's import: <c>core</c> adopts the migration's <i>General initiative</i> by name;
/// <c>innovation-ai</c> 1.3.0 over 1.2.0 brings its form, the section <i>Triage</i> and the view, extends the three sections, keeps
/// the data and the local edits; a form whose section was kept as a local edit that no longer fits is refused, naming it.
/// </summary>
[TestClass]
public sealed class InitiativeFormPackageTests
{
    private const string DryRun = "/api/v1/config/packages/dry-run";
    private const string Apply = "/api/v1/config/packages/apply";

    /// <summary>A database migrated, with the test users, and <paramref name="before"/> run on it; the app on it (no packages yet).</summary>
    private static TestApp Fresh(string name, Action<PgpmDbContext>? before = null)
    {
        var connection = TestDefaults.CreateDatabase(name);
        using (var db = PgpmDbContext.Create(connection))
        {
            DatabaseMigrator.Migrate(db, NullLogger.Instance);
            TestUsers.Seed(db);
            before?.Invoke(db);
        }
        var app = new TestApp(new Dictionary<string, string?> { ["Database:ConnectionString"] = connection });
        app.Client().Dispose();
        return app;
    }

    private static async Task<JsonObject> PostAsync(HttpClient client, string url, JsonNode body)
    {
        using var response = await client.PostJsonNodeAsync(url, body);
        var answer = await response.JsonAsync();
        Assert.AreEqual(HttpStatusCode.OK, response.StatusCode, answer.ToJsonString());
        return answer;
    }

    /// <summary>
    /// <c>innovation-ai</c> as 1.2.0 had it: 1.3.0 without what it added – the form, the view, the section Triage with its fields,
    /// <i>initiative</i> in three sections' <i>applies to</i>, the option <i>Initiative form</i> and the groups' Initiatives rights.
    /// </summary>
    internal static JsonObject InnovationAi120()
    {
        var p = BuiltInPackages.Load("innovation-ai");
        p["version"] = "1.2.0";
        p.Remove("initiativeForms");
        p["savedViews"]!.AsObject().Remove("view:initiatives_to_triage");
        p["sections"]!.AsObject().Remove("section:triage");
        p["fields"]!.AsObject().Remove("field:triage_outcome");
        p["fields"]!.AsObject().Remove("field:triage_feedback");
        foreach (var key in new[] { "section:use_case_profile", "section:value", "section:risk_responsibility" })
        {
            var applies = p["sections"]![key]!["appliesTo"]!.AsArray();
            applies.Remove(applies.Single(t => t!.GetValue<string>() == "initiative"));
        }
        var options = p["fields"]!["field:idea_source"]!["config"]!["options"]!.AsArray();
        options.Remove(options.Single(o => o.Str("id") == "initiative"));
        foreach (var group in new[] { "group:innovation_team", "group:review_board", "group:compliance" })
        {
            p["groups"]![group]!["rights"]!.AsObject().Remove("Initiatives");
        }
        return p;
    }

    private static JsonObject Row(params (string Key, JsonNode? Value)[] values)
    {
        var row = new JsonObject();
        foreach (var (key, value) in values)
        {
            row[key] = value;
        }
        return row;
    }

    /// <summary><c>core</c> as a first start imports it: what the migration seeded becomes the package's.</summary>
    private static async Task CoreAsync(HttpClient admin)
    {
        var core = BuiltInPackages.Load("core");
        var keys = PackageChecker.Collections.SelectMany(c => (core[c] as JsonObject ?? []).Select(p => (JsonNode)p.Key)).ToArray();
        await PostAsync(admin, Apply, new JsonObject { ["builtIn"] = "core", ["overwrite"] = new JsonArray(keys) });
    }

    private static List<string> Changes(JsonObject diff) =>
        [.. diff.Arr("entries").Where(e => e.Str("action") != "unchanged").Select(e => $"{e.Str("key")} {e.Str("action")}").Order(StringComparer.Ordinal)];

    [TestMethod]
    public async Task CoreAdoptsTheMigrationsFormByName()
    {
        // An upgraded installation: Members was there when the migration ran, so it seeded the form (doc 20 P12 part 1, #10).
        using var app = Fresh("pgpm_test_packages_forms_adopted", db => db.Database.ExecuteSqlRaw(InitiativesMigration.SeedForm));
        var seeded = Guid.Parse("01970000-0000-7000-8000-000000000321");
        var admin = app.Client(TestUsers.Admin);

        var diff = await PostAsync(admin, DryRun, new JsonObject { ["builtIn"] = "core" });
        var entry = diff.Arr("entries").Single(e => e.Str("key") == "initiative_form:general")!;
        Assert.AreEqual(("unchanged", true, "initiative form"), (entry.Str("action"), entry.Bool("adopted"), entry.Str("entity")), entry.ToJsonString());

        await PostAsync(admin, Apply, new JsonObject { ["builtIn"] = "core" });
        await using (var db = app.NewDb())
        {
            Assert.AreEqual(seeded, await db.InitiativeForms.Where(f => !f.Deleted).Select(f => f.Id).SingleAsync(), "no second General initiative");
            var key = await db.ConfigKeys.SingleAsync(k => k.Key == "initiative_form:general");
            Assert.AreEqual((seeded, "initiative_forms", "core"), (key.Id, key.Entity, key.Package));
        }
        var again = await PostAsync(admin, DryRun, new JsonObject { ["builtIn"] = "core" });
        var known = again.Arr("entries").Single(e => e.Str("key") == "initiative_form:general")!;
        Assert.AreEqual(("unchanged", false), (known.Str("action"), known.Bool("adopted")));
    }

    [TestMethod]
    public async Task InnovationAi130UpgradesAnInstallationThatHasData()
    {
        using var app = Fresh("pgpm_test_packages_forms_upgrade");
        var admin = app.Client(TestUsers.Admin);
        await CoreAsync(admin);
        await PostAsync(admin, Apply, new JsonObject { ["package"] = InnovationAi120() });
        Guid profile, problem, source, prototype;
        await using (var db = app.NewDb())
        {
            // What the upgrade's migration did to an installation with 1.2.0: every group submits, the innovation team triages.
            await db.Database.ExecuteSqlRawAsync(InitiativesMigration.GrantRights);
            await db.Database.ExecuteSqlRawAsync(PGPM.Data.Migrations.ObjectAccess.RenameTriage);
            profile = await db.Sections.Where(s => s.Name == "Use case profile").Select(s => s.Id).SingleAsync();
            problem = await db.FieldDefinitions.Where(f => f.Key == "problem").Select(f => f.Id).SingleAsync();
            source = await db.FieldDefinitions.Where(f => f.Key == "idea_source").Select(f => f.Id).SingleAsync();
            prototype = await db.ConfigKeys.Where(k => k.Key == "status:project.prototype").Select(k => k.Id).SingleAsync();
        }

        // Data: an idea with values in Use case profile; a local edit of a project status.
        var idea = Ids.New();
        var answer = await new SyncClient(admin).SyncAllAsync(
        [
            Insert("items", idea, Item("idea", "Invoice recognition", null)),
            Insert("item_sections", Ids.New(), Row(("itemId", idea.ToString()), ("sectionId", profile.ToString()), ("sortOrder", 10))),
            Insert("field_values", Ids.New(), Row(("itemId", idea.ToString()), ("fieldId", problem.ToString()), ("value", "Invoices are typed by hand"))),
            Insert("field_values", Ids.New(), Row(("itemId", idea.ToString()), ("fieldId", source.ToString()), ("value", "workshop"))),
        ]);
        Assert.IsTrue(answer.Arr("results").All(r => r.Str("status") == "accepted"), answer.ToJsonString());
        using (var put = await admin.PutJsonAsync($"/api/v1/config/statuses/{prototype}",
            JsonNode.Parse("""{"name": "Proof of concept", "color": "#8b5cf6", "icon": "pi-bolt", "category": "active", "maxDays": 84}""")!))
        {
            Assert.AreEqual(HttpStatusCode.OK, put.StatusCode, await put.Content.ReadAsStringAsync());
        }

        var diff = await PostAsync(admin, DryRun, new JsonObject { ["builtIn"] = "innovation-ai" });
        CollectionAssert.AreEqual(new[]
        {
            "field:idea_source update", "field:triage_feedback create", "field:triage_outcome create", "initiative_form:ai_use_case_proposal create",
            "section:risk_responsibility update", "section:triage create", "section:use_case_profile update", "section:value update",
            "status:project.prototype conflict", "view:initiatives_to_triage create",
        }, Changes(diff), "the groups' rights are the migration's already");
        var applied = await PostAsync(admin, Apply, new JsonObject { ["builtIn"] = "innovation-ai" });
        Assert.AreEqual((5, 4, 1), (applied.Int("created"), applied.Int("updated"), applied.Int("skipped")));

        await using (var db = app.NewDb())
        {
            var form = await db.InitiativeForms.SingleAsync(f => f.Name == "AI use case proposal");
            Assert.AreEqual(11, await db.InitiativeFormFields.CountAsync(f => f.FormId == form.Id && !f.Deleted));
            Assert.AreEqual(2, await db.InitiativeFormShares.CountAsync(s => s.FormId == form.Id && !s.Deleted));
            var values = await db.FieldValues.AsNoTracking().Where(v => v.ItemId == idea && !v.Deleted).ToDictionaryAsync(v => v.FieldId, v => v.Value);
            Assert.AreEqual(("\"Invoices are typed by hand\"", "\"workshop\""), (values[problem], values[source]), "the idea's values stay");
            Assert.AreEqual("Proof of concept", await db.Statuses.Where(s => s.Id == prototype).Select(s => s.Name).SingleAsync(), "the local edit wins");
            Assert.AreEqual("1.3.0", System.Text.Json.JsonDocument.Parse(await db.KeyValues.Where(k => k.Key == "package:innovation-ai").Select(k => k.Value)
                .SingleAsync()).RootElement.GetProperty("version").GetString());
        }
        CollectionAssert.AreEqual(new[] { "status:project.prototype conflict" }, Changes(await PostAsync(admin, DryRun, new JsonObject { ["builtIn"] = "innovation-ai" })));
    }

    [TestMethod]
    public async Task AFormAskingFromASectionKeptAsALocalEditIsRefusedNamingIt()
    {
        using var app = Fresh("pgpm_test_packages_forms_kept");
        var admin = app.Client(TestUsers.Admin);
        await CoreAsync(admin);
        await PostAsync(admin, Apply, new JsonObject { ["package"] = InnovationAi120() });
        Guid value, board;
        await using (var db = app.NewDb())
        {
            value = await db.Sections.Where(s => s.Name == "Value").Select(s => s.Id).SingleAsync();
            board = await db.Groups.Where(g => g.Name == "Review board").Select(g => g.Id).SingleAsync();
        }
        // Here, only the review board sees Value – which no form used under 1.2.0.
        var restricted = new JsonObject
        {
            ["name"] = "Value", ["description"] = "What the use case is worth.", ["appliesTo"] = new JsonArray("idea", "project"),
            ["defaultFor"] = new JsonArray("idea"), ["collapsedByDefault"] = false,
            ["access"] = new JsonArray(new JsonObject { ["groupId"] = board.ToString(), ["level"] = "view" }),
        };
        using (var put = await admin.PutJsonAsync($"/api/v1/config/sections/{value}", restricted))
        {
            Assert.AreEqual(HttpStatusCode.OK, put.StatusCode, await put.Content.ReadAsStringAsync());
        }

        var diff = await PostAsync(admin, DryRun, new JsonObject { ["builtIn"] = "innovation-ai" });
        Assert.AreEqual("conflict", diff.Arr("entries").Single(e => e.Str("key") == "section:value").Str("action"));
        using (var refused = await admin.PostJsonNodeAsync(Apply, new JsonObject { ["builtIn"] = "innovation-ai" }))
        {
            Assert.AreEqual(HttpStatusCode.BadRequest, refused.StatusCode);
            var problem = await refused.ProblemAsync();
            Assert.AreEqual("invalid_package", problem.GetProperty("code").GetString());
            // Kept as it is here: restricted, and – as 1.2.0 had it – not for initiatives.
            Assert.Contains("initiative_form:ai_use_case_proposal: fields: strategic_advantages: its section Value doesn't apply to initiatives.",
                problem.GetProperty("problems").ToString());
        }
        await using (var db = app.NewDb())
        {
            Assert.IsFalse(await db.Sections.AnyAsync(s => s.Name == "Triage"), "nothing of the package was written");
            Assert.IsFalse(await db.InitiativeForms.AnyAsync(f => f.Name == "AI use case proposal"));
        }

        // Taking the package's section, the form fits.
        await PostAsync(admin, Apply, new JsonObject { ["builtIn"] = "innovation-ai", ["overwrite"] = new JsonArray("section:value") });
        await using (var db = app.NewDb())
        {
            Assert.IsFalse(await db.SectionGroups.AnyAsync(g => g.SectionId == value));
            Assert.IsTrue(await db.InitiativeForms.AnyAsync(f => f.Name == "AI use case proposal"));
        }
    }
}
