using System.Net;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using PGPM.Auth;
using PGPM.Auth.Rights;
using PGPM.Config;
using PGPM.Data;
using PGPM.Initiatives;
using PGPM.Items;
using PGPM.Maps;
using PGPM.Packages;
using PGPM.Sync;
using PGPM.Tests.Sync;
using static PGPM.Tests.Sync.SyncKit;

namespace PGPM.Tests.Packages;

/// <summary>
/// The configuration packages' rules in C# (docs/03 §17): the built-in ones pass them, and the broken variants of
/// <c>tools/check-packages.py</c>'s self-test are refused with the same messages.
/// </summary>
[TestClass]
public sealed class PackageCheckTests
{
    private static Dictionary<string, (string File, JsonObject Data)> BuiltIn() =>
        BuiltInPackages.Names.ToDictionary(n => n, n => ($"{n}.pgpm.json", BuiltInPackages.Load(n)));

    private static List<string> Check(Dictionary<string, (string File, JsonObject Data)> packages)
    {
        var problems = packages.Values.SelectMany(p => BuiltInPackages.Schema.Errors(p.Data).Select(e => $"{p.File}: {e.Path}: {e.Message}")).ToList();
        return problems.Count > 0 ? problems : new PackageChecker(packages, oneDefaultAcrossAll: true).Run();
    }

    [TestMethod]
    public void TheBuiltInPackagesPassTheSchemaAndTheRules()
    {
        CollectionAssert.AreEqual(new[] { "core", "innovation-ai" }, BuiltInPackages.Names.ToList());
        Assert.AreEqual(0, BuiltInPackages.Schema.Problems.Count, string.Join("\n", BuiltInPackages.Schema.Problems));
        var problems = Check(BuiltIn());
        Assert.AreEqual("", string.Join("\n", problems));
    }

    private static JsonObject F(Dictionary<string, (string File, JsonObject Data)> p, string key) => p["innovation-ai"].Data["fields"]![key]!.AsObject();

    private static JsonObject Ai(Dictionary<string, (string File, JsonObject Data)> p) => p["innovation-ai"].Data;

    private static JsonObject Core(Dictionary<string, (string File, JsonObject Data)> p) => p["core"].Data;

    private static JsonObject Form(Dictionary<string, (string File, JsonObject Data)> p) =>
        Ai(p)["initiativeForms"]!["initiative_form:ai_use_case_proposal"]!.AsObject();

    private static JsonArray FormFields(Dictionary<string, (string File, JsonObject Data)> p) => Form(p)["fields"]!.AsArray();

    private static JsonObject Asked(string field) => new() { ["field"] = field, ["mode"] = "ask" };

    /// <summary>tools/check-packages.py's self_test, case by case.</summary>
    [TestMethod]
    public void TheCheckerRefusesTheBrokenVariantsOfTheScriptsSelfTest()
    {
        var cases = new List<(string Name, Action<Dictionary<string, (string, JsonObject)>> Mutate, string Expected)>
        {
            ("score cycle", p =>
            {
                F(p, "field:feasibility_index")["config"]!["inputs"]!.AsArray().Add("impact_score");
                F(p, "field:impact_score")["config"]!["inputs"]!.AsArray().Add("feasibility_index");
                F(p, "field:impact_score")["config"]!["max"] = 85;
            }, "score cycle"),
            ("score input not numeric", p => F(p, "field:impact_score")["config"]!["inputs"]![0] = "problem", "has no numeric value"),
            ("score input unknown", p => F(p, "field:feasibility_index")["config"]!["inputs"]!.AsArray().Add("nope"), "unknown field 'field:nope'"),
            ("select input without points", p => F(p, "field:time_to_proof_of_value")["config"]!["options"]![0]!.AsObject().Remove("points"),
                "without points"),
            ("rescale max not derivable", p =>
            {
                F(p, "field:effective_gain_pct")["config"]!["na"] = "rescale";
                F(p, "field:effective_gain_pct")["config"]!["op"] = "sum";
                F(p, "field:expected_gain_pct")["config"]!.AsObject().Remove("max");
            }, "can't be derived"),
            ("rescale max wrong", p => F(p, "field:feasibility_index")["config"]!["max"] = 60, "differs from the sum"),
            ("two default project statuses", p => Ai(p)["statuses"]!["status:project.closed"]!["isDefault"] = true, "exactly one default status"),
            ("no default lead status", p => Core(p)["statuses"]!["status:lead.new"]!.AsObject().Remove("isDefault"),
                "item type 'lead' needs exactly one default status"),
            ("template default status not allowed", p => Ai(p)["templates"]!["template:ai_use_case"]!["defaultStatus"] = "status:project.draft",
                "not among the template's allowed statuses"),
            ("gate suggestion not allowed", p => Ai(p)["templates"]!["template:ai_use_case"]!["milestones"]![2]!["onGoStatus"] = "status:project.done",
                "not among the template's allowed statuses"),
            ("gate suggestion idea status", p => Ai(p)["templates"]!["template:ai_use_case"]!["milestones"]![2]!["onNoGoStatus"] = "status:idea.rejected",
                "not of projects"),
            ("defaultFor beyond appliesTo", p => Ai(p)["sections"]!["section:charter"]!["defaultFor"] = new JsonArray("idea"), "not in appliesTo"),
            ("dangling section reference", p => Ai(p)["templates"]!["template:ai_use_case"]!["sections"]!.AsArray().Add("section:nope"),
                "unknown section 'section:nope'"),
            ("reference to a package not required", p => Ai(p)["requires"] = new JsonArray(), "does not require"),
            ("unknown required package", p => Ai(p)["requires"] = new JsonArray("core", "nope"), "unknown package 'nope'"),
            ("element on a missing layer", p => Ai(p)["mapTemplates"]!["maptemplate:crazy_8s"]!["elements"]![0]!["layer"] = "nope", "unknown layer 'nope'"),
            ("key defined twice", p => Core(p)["statuses"]!["status:project.closed"] = Ai(p)["statuses"]!["status:project.closed"]!.DeepClone(),
                "also defined by package"),
            ("bad field key", p => Ai(p)["fields"]!["field:Bad"] = F(p, "field:problem").DeepClone(), "does not match"),
            ("missing required property", p => Core(p)["statuses"]!["status:idea.new"]!.AsObject().Remove("category"), "missing required property 'category'"),
            ("bad enum", p => Core(p)["statuses"]!["status:idea.new"]!["category"] = "paused", "is not one of"),
            ("bad color", p => Core(p)["statuses"]!["status:idea.new"]!["color"] = "#ABCDEF", "does not match"),
            ("unknown icon", p => Core(p)["statuses"]!["status:idea.new"]!["icon"] = "pi-unicorn", "not a PrimeIcons"),
            ("milestone with status suggestion", p => Ai(p)["templates"]!["template:ai_use_case"]!["milestones"]![1]!["onGoStatus"] = "status:project.mvp_pilot",
                "must be null"),
            ("view status of another type", p => Ai(p)["savedViews"]!["view:review_board_agenda"]!["definition"]!["filters"]!["statuses"] =
                new JsonArray("status:project.prototype"), "the view lists ideas"),
            ("view column unknown", p => Ai(p)["savedViews"]!["view:running_experiments"]!["definition"]!["columns"]!.AsArray().Add("field:rb_decision"),
                "does not apply to projects"),
            ("view in on unknown option", p => Ai(p)["savedViews"]!["view:ai_system_inventory"]!["definition"]!["filters"]!["fields"]!.AsArray()
                .Add(new JsonObject { ["field"] = "field:eu_ai_act_class", ["op"] = "in", ["values"] = new JsonArray("huge") }), "not an option"),
            ("matrix axis not numeric", p => Ai(p)["matrixPresets"]!["matrixpreset:prioritization"]!["matrix"]!["x"]!["field"] = "problem",
                "axes need number, rating or score"),
            ("field default of a foreign section", p => Ai(p)["templates"]!["template:ai_ambition"]!["fieldDefaults"]!["field:is_ai_system"] = true,
                "not one of the template's sections"),
            ("field default not an option", p => Ai(p)["templates"]!["template:ai_use_case"]!["fieldDefaults"]!["field:make_or_buy"] = "steal",
                "not an option of the field"),
            ("comment placeholder without comments", p => F(p, "field:problem")["config"] = new JsonObject { ["commentPlaceholder"] = "Why?" },
                "needs allowComment: true"),
            ("comment on a score", p => F(p, "field:impact_score")["config"]!["allowComment"] = true, "allowComment: unknown property"),
            ("score input above the score's level", p =>
            {
                var secret = Ai(p)["sections"]!["section:feasibility"]!.DeepClone().AsObject();
                secret["level"] = 2;
                Ai(p)["sections"]!["section:secret"] = secret;
                F(p, "field:time_to_proof_of_value")["section"] = "section:secret";
            }, "higher confidentiality level than the score's"),
            ("matrix axis not Normal", p => Ai(p)["sections"]![F(p, "field:feasibility_index")["section"]!.GetValue<string>()]!["level"] = 3,
                "matrices take Normal fields only"),
            ("level out of range", p => Ai(p)["sections"]!["section:charter"]!["level"] = 4, "must be ≤ 3"),
            ("clearance not a number", p => Core(p)["groups"]!["group:members"]!["clearance"] = "high", "integer"),
            ("role granting an unknown level", p => Core(p)["roles"]!["role:project_owner"]!["grants"] = "admin", "is not one of"),
            ("template sharing a grants level", p => Ai(p)["templates"]!["template:ai_use_case"]!["defaultShares"] =
                new JsonArray(new JsonObject { ["group"] = "group:innovation_team", ["access"] = "none" }), "is not one of"),
            ("role receiving requests not a boolean", p => Core(p)["roles"]!["role:project_owner"]!["receivesRequests"] = "yes", "boolean"),
            ("read role receiving requests", p => Core(p)["roles"]!["role:project_owner"]!["grants"] = "read", "a role granting read receives no requests"),
            ("report type for notes", p => Core(p)["reportTypes"]!["report_type:delay"]!["appliesTo"] = new JsonArray("note"), "is not one of"),
            ("report type applying to nothing", p => Core(p)["reportTypes"]!["report_type:delay"]!["appliesTo"] = new JsonArray(), "at least 1"),
            ("report type name twice", p => Ai(p)["reportTypes"]!["report_type:experiment_result"]!["name"] = "delay",
                "report type name 'delay' is already used"),
            ("report type unknown icon", p => Core(p)["reportTypes"]!["report_type:delay"]!["icon"] = "pi-snail", "not a PrimeIcons"),
            ("report type for milestones not a boolean", p => Core(p)["reportTypes"]!["report_type:delay"]!["forMilestones"] = "yes", "boolean"),
            ("two report types for milestones", p => Core(p)["reportTypes"]!["report_type:delay"]!["forMilestones"] = true,
                "is suggested for milestone reports already: one type at most"),
            ("report type for milestones not for projects", p => Core(p)["reportTypes"]!["report_type:milestone_reached"]!["appliesTo"] = new JsonArray("idea"),
                "a type suggested for milestone reports applies to projects"),
            ("form field of a restricted section", p => FormFields(p).Add(Asked("field:triage_feedback")), "groups restrict who sees or edits its section Triage"),
            ("form field of a section not for initiatives", p => FormFields(p).Add(Asked("field:feas_infra")),
                "its section Feasibility doesn't apply to initiatives"),
            ("form field above Normal", p => Ai(p)["sections"]!["section:value"]!["level"] = 2, "its section Value isn't at level Normal"),
            ("form asking for a score", p => FormFields(p).Add(Asked("field:impact_score")), "scores are computed, never asked"),
            ("form preset not an option", p => FormFields(p)[5]!["value"] = "nope", "\"nope\" is not an option of the field"),
            ("form preset without a value", p => FormFields(p)[5]!.AsObject().Remove("value"), "missing required property 'value'"),
            ("form preset blank", p =>
            {
                FormFields(p)[4]!["mode"] = "preset";
                FormFields(p)[4]!["value"] = " ";
            }, "a preset has a value"),
            ("form preset of a person", p =>
            {
                Ai(p)["sections"]!["section:data_platform"]!["appliesTo"]!.AsArray().Add("initiative");
                FormFields(p).Add(new JsonObject { ["field"] = "field:data_owner", ["mode"] = "preset", ["value"] = "x" });
            }, "person fields aren't preset"),
            ("form value of an asked field", p => FormFields(p)[0]!["value"] = "Paper", "is not allowed in this shape"),
            ("form mode unknown", p => FormFields(p)[0]!["mode"] = "optional", "is not one of"),
            ("form field listed twice", p => FormFields(p).Add(Asked("field:problem")), "field 'field:problem' listed twice"),
            ("form status of another type", p => Form(p)["defaultStatus"] = "status:idea.new", "is a status of ideas, not of initiatives"),
            ("form nobody triages", p => Form(p)["goesTo"] = new JsonArray(new JsonObject { ["group"] = "group:review_board", ["access"] = "read" }),
                "at least one group with edit or manage: someone triages"),
            ("form group listed twice", p => Form(p)["goesTo"]!.AsArray().Add(new JsonObject { ["group"] = "group:review_board", ["access"] = "edit" }),
                "group 'group:review_board' listed twice"),
            ("form for an unknown group", p => Form(p)["availableTo"] = new JsonArray("group:nope"), "unknown group 'group:nope'"),
            ("form name twice", p => Core(p)["initiativeForms"]!["initiative_form:general"]!["name"] = "ai use case proposal",
                "initiative form name 'AI use case proposal' is already used"),
            ("form intro too long", p => Form(p)["intro"] = new string('x', 2001), "must have at most 2000 characters"),
            ("form key bad", p => Ai(p)["initiativeForms"]!["initiative_form:Bad"] = Form(p).DeepClone(), "does not match"),
            ("status on conversion not a boolean", p => Core(p)["statuses"]!["status:idea.watch"]!["onConvert"] = "yes", "boolean"),
            ("two statuses on conversion", p => Core(p)["statuses"]!["status:idea.watch"]!["onConvert"] = true,
                "is set on conversion already: one status per item type at most"),
            ("project status on conversion", p => Core(p)["statuses"]!["status:project.done"]!["onConvert"] = true,
                "projects aren't converted: a project status isn't set on conversion"),
        };
        var failures = new List<string>();
        foreach (var (name, mutate, expected) in cases)
        {
            var variant = BuiltIn();
            mutate(variant!);
            var problems = Check(variant);
            if (!problems.Any(p => p.Contains(expected, StringComparison.Ordinal)))
            {
                failures.Add($"{name}: expected a problem containing '{expected}', got: {string.Join("; ", problems)}");
            }
        }
        Assert.AreEqual("", string.Join("\n", failures));
        Assert.ThrowsExactly<System.Text.Json.JsonException>(() => BuiltInPackages.Parse("""{"statuses": {"a": {}, "a": {}}}"""), "duplicate keys");
    }

    /// <summary>The icon list is check-packages.py's (which follows PGPM.WebUI's pinned PrimeIcons).</summary>
    [TestMethod]
    public void ThePrimeIconsAreTheScripts()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null && !File.Exists(Path.Combine(dir.FullName, "tools", "check-packages.py")))
        {
            dir = dir.Parent;
        }
        Assert.IsNotNull(dir, "the repository");
        var script = File.ReadAllText(Path.Combine(dir.FullName, "tools", "check-packages.py"));
        var list = Regex.Match(script, "PRIMEICONS = set\\(\"\"\"(.*?)\"\"\"", RegexOptions.Singleline).Groups[1].Value
            .Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries).ToHashSet();
        Assert.IsTrue(list.SetEquals(PrimeIcons.Names), "PGPM/Packages/PrimeIcons.cs differs from tools/check-packages.py");
        var version = Regex.Match(script, "PRIMEICONS_VERSION = \"([^\"]+)\"").Groups[1].Value;
        Assert.AreEqual(PrimeIcons.Version, version);
    }
}

/// <summary>
/// The importer on a database of its own (docs/03 §17): the first start imports <c>core</c> and <c>innovation-ai</c>, a second
/// import changes nothing, a dry run tells local edits apart (kept unless overwritten), groups need an admin, the export is a
/// valid package.
/// </summary>
[TestClass]
public sealed class PackageImportTests
{
    private static TestApp app = null!;
    private static string connection = null!;

    [ClassInitialize]
    public static void Start(TestContext _)
    {
        connection = TestDefaults.CreateDatabase("pgpm_test_packages");
        using (var db = PgpmDbContext.Create(connection))
        {
            DatabaseMigrator.Migrate(db, NullLogger.Instance);
            TestUsers.Seed(db);
        }
        app = new TestApp(new Dictionary<string, string?>
        {
            ["Database:ConnectionString"] = connection, ["Packages:SeedOnFirstStart"] = "core,innovation-ai",
        });
        app.Client().Dispose();
    }

    [ClassCleanup]
    public static void Stop() => app.Dispose();

    private static HttpClient Admin() => app.Client(TestUsers.Admin);

    private static async Task<JsonObject> PostAsync(HttpClient client, string url, JsonNode body) =>
        await (await client.PostJsonNodeAsync(url, body)).JsonAsync();

    [TestMethod]
    public async Task TheFirstStartImportsBothPackages()
    {
        await using var db = app.NewDb();
        var core = BuiltInPackages.Load("core");
        var ai = BuiltInPackages.Load("innovation-ai");
        int Count(string collection) => (core[collection] as JsonObject)?.Count + (ai[collection] as JsonObject)?.Count ?? (core[collection] as JsonObject)?.Count
            ?? (ai[collection] as JsonObject)?.Count ?? 0;
        Assert.AreEqual(Count("statuses"), await db.Statuses.CountAsync(s => !s.Deleted));
        Assert.AreEqual(Count("sections"), await db.Sections.CountAsync(s => !s.Deleted));
        Assert.AreEqual(Count("fields"), await db.FieldDefinitions.CountAsync(f => !f.Deleted));
        Assert.AreEqual(Count("templates"), await db.ProjectTemplates.CountAsync(t => !t.Deleted));
        Assert.IsTrue(await db.AssignmentRoles.CountAsync(r => !r.Deleted) >= Count("roles"), "the packages' roles");
        Assert.AreEqual(Count("reportTypes"), await db.ConfigKeys.CountAsync(k => k.Entity == "report_types" && (k.Package == "core" || k.Package == "innovation-ai")),
            "the packages' report types (doc 16)");
        Assert.IsTrue(await db.ReportTypes.AnyAsync(t => t.Name == "Delay" && t.NeedsAttention && t.AppliesTo.Contains("project") && t.BodyTemplate!.Contains("## Why")));
        Assert.AreEqual("Milestone reached", await db.ReportTypes.Where(t => t.ForMilestones).Select(t => t.Name).SingleAsync(),
            "core 1.4.0 suggests it for milestone reports (doc 20 §4.5)");
        CollectionAssert.AreEquivalent(new[] { "idea Selected", "lead Won", "initiative Accepted" },
            (await db.Statuses.Where(s => s.OnConvert && !s.Deleted).ToListAsync()).Select(s => $"{EnumText.Of(s.ItemType)} {s.Name}").ToList(),
            "core 1.4.0 sets them on conversion (doc 20 §6.7)");
        Assert.AreEqual(Count("savedViews"), await db.SavedViews.CountAsync(v => !v.Deleted && v.IsShared));
        Assert.AreEqual(Count("mapTemplates") + Count("matrixPresets"), await db.Maps.CountAsync(m => m.IsTemplate && !m.Deleted));
        Assert.AreEqual(1, await db.Maps.CountAsync(m => m.IsTemplate && m.Kind == MapKind.Matrix));
        // One default status per type; the seeded groups taken over (by their fixed ids), with core's description.
        foreach (var type in new[] { ItemType.Idea, ItemType.Lead, ItemType.Project, ItemType.Initiative })
        {
            Assert.AreEqual(1, await db.Statuses.CountAsync(s => s.ItemType == type && s.IsDefault));
        }
        var members = await db.Groups.Include(g => g.Rights).SingleAsync(g => g.Id == GroupEntity.MembersId);
        Assert.AreEqual(core["groups"]!["group:members"]!["description"]!.GetValue<string>(), members.Description);
        Assert.AreEqual(10, members.Rights.Count);
        Assert.IsTrue(members.Rights.Any(r => r.Area == Area.Initiatives && r.Level == Level.Triage), "core: Members triage initiatives (doc 20 §6.5)");
        // The migration's initiative statuses and role Submitter, adopted by name: no second of them.
        Assert.AreEqual(5, await db.Statuses.CountAsync(s => s.ItemType == ItemType.Initiative && !s.Deleted));
        Assert.AreEqual(1, await db.AssignmentRoles.CountAsync(r => r.Name == "Submitter" && !r.Deleted));
        Assert.IsTrue(await db.ConfigKeys.AnyAsync(k => k.Key == "role:submitter" && k.Package == "core"));
        Assert.IsTrue(members.Rights.Any(r => r.Area == Area.History && r.Level == Level.View), "core seeds History: View for Members");
        Assert.AreEqual(5, await db.Groups.CountAsync(), "Members, Viewers, Innovation team, Review board, Compliance");
        // New items of their members are shared with Members and the Innovation team (docs/12 §3.3), not the others.
        CollectionAssert.AreEquivalent(new[] { "Innovation team", "Members" },
            await db.Groups.Where(g => g.PreselectForNewItems).Select(g => g.Name).ToListAsync());
        Assert.IsTrue(await db.ConfigKeys.AnyAsync(k => k.Key == "group:members" && k.Id == GroupEntity.MembersId && k.Package == "core"));
        // The template AI use case: its statuses, sections, defaults, gates with their checklists (as fractional orders).
        var template = await db.ProjectTemplates.SingleAsync(t => t.Name == "AI use case");
        var milestones = await db.TemplateMilestones.Where(m => m.TemplateId == template.Id).ToListAsync();
        Assert.AreEqual(7, milestones.Count);
        Assert.IsTrue(milestones.All(m => Lib.Helper.FractionalKey.IsValid(m.SortOrder)));
        Assert.AreEqual(7, await db.TemplateStatuses.CountAsync(s => s.TemplateId == template.Id));
        Assert.AreEqual(2, await db.TemplateFieldDefaults.CountAsync(d => d.TemplateId == template.Id));
        // The review board's section: only that group edits it.
        var board = await db.Sections.SingleAsync(s => s.Name == "Review board decision");
        Assert.AreEqual(SectionAccess.Edit, (await db.SectionGroups.SingleAsync(g => g.SectionId == board.Id)).Access);
        // The feasibility index evaluates as the playbook's example (docs/03 §16): 12 ratings and the time to proof of value.
        var fields = (await db.FieldDefinitions.AsNoTracking().ToListAsync()).Select(ConfigService.Spec).ToList();
        var feasibility = fields.Single(f => f.Key == "feasibility_index");
        Assert.AreEqual(0, ScoreConfigValidator.Validate(feasibility, fields).Count);
        Assert.AreEqual(1, await db.KeyValues.CountAsync(k => k.Key == ConfigPackageSeeder.Marker));
    }

    [TestMethod]
    public async Task ASecondImportChangesNothing()
    {
        foreach (var name in BuiltInPackages.Names)
        {
            var diff = await PostAsync(Admin(), "/api/v1/config/packages/dry-run", new JsonObject { ["builtIn"] = name });
            var changed = diff.Arr("entries").Where(e => e.Str("action") != "unchanged").Select(e => $"{e.Str("key")} {e.Str("action")} {e!["changed"]?.ToJsonString()}");
            Assert.AreEqual("", string.Join("\n", changed), $"{name}: a dry run after the first start");
        }
        long head;
        await using (var db = app.NewDb())
        {
            head = await SyncCounter.HeadAsync(db, CancellationToken.None);
        }
        var applied = await PostAsync(Admin(), "/api/v1/config/packages/apply", new JsonObject { ["builtIn"] = "innovation-ai" });
        Assert.AreEqual((0, 0), (applied.Int("created"), applied.Int("updated")));
        await using (var db = app.NewDb())
        {
            Assert.AreEqual(head, await SyncCounter.HeadAsync(db, CancellationToken.None), "no synced row was written");
        }
        var list = await (await Admin().GetAsync("/api/v1/config/packages")).Content.ReadAsStringAsync();
        Assert.IsTrue(JsonNode.Parse(list)!.AsArray().All(p => p!["imported"] is JsonObject), list);
    }

    [TestMethod]
    public async Task ALocalEditIsAConflictKeptUnlessOverwritten()
    {
        Guid id;
        await using (var db = app.NewDb())
        {
            id = await db.ConfigKeys.Where(k => k.Key == "status:lead.proposal").Select(k => k.Id).SingleAsync();
        }
        var admin = Admin();
        using (var put = await admin.PutJsonAsync($"/api/v1/config/statuses/{id}",
            JsonNode.Parse("""{"name": "Offer", "color": "#6366f1", "icon": "pi-file-edit", "category": "active"}""")!))
        {
            Assert.AreEqual(HttpStatusCode.OK, put.StatusCode, await put.Content.ReadAsStringAsync());
        }
        var diff = await PostAsync(admin, "/api/v1/config/packages/dry-run", new JsonObject { ["builtIn"] = "core" });
        var entry = diff.Arr("entries").Single(e => e.Str("key") == "status:lead.proposal")!;
        Assert.AreEqual("conflict", entry.Str("action"));
        Assert.AreEqual("name", entry.Arr("changed").Single()!.GetValue<string>());
        Assert.AreEqual(1, diff["counts"].Int("conflict"));

        var kept = await PostAsync(admin, "/api/v1/config/packages/apply", new JsonObject { ["builtIn"] = "core" });
        Assert.AreEqual(1, kept.Int("skipped"));
        await using (var db = app.NewDb())
        {
            Assert.AreEqual("Offer", await db.Statuses.Where(s => s.Id == id).Select(s => s.Name).SingleAsync(), "the local edit wins");
        }
        var overwritten = await PostAsync(admin, "/api/v1/config/packages/apply",
            new JsonObject { ["builtIn"] = "core", ["overwrite"] = new JsonArray("status:lead.proposal") });
        Assert.AreEqual((1, 0), (overwritten.Int("updated"), overwritten.Int("skipped")));
        await using (var db = app.NewDb())
        {
            Assert.AreEqual("Proposal", await db.Statuses.Where(s => s.Id == id).Select(s => s.Name).SingleAsync());
        }
        var again = await PostAsync(admin, "/api/v1/config/packages/dry-run", new JsonObject { ["builtIn"] = "core" });
        Assert.AreEqual(0, again["counts"].Int("conflict") + again["counts"].Int("update") + again["counts"].Int("create"));
    }

    [TestMethod]
    public async Task APackageUpdatesWhatWasNotEditedHereAndNeedsAnAdminForGroups()
    {
        var package = BuiltInPackages.Load("core");
        package["name"] = "core";
        package["version"] = "1.1.0";
        package["roles"]!["role:contact"]!["description"] = "Contact person (updated).";
        package["roles"]!["role:sponsor_core"] = new JsonObject { ["name"] = "Core sponsor", ["sortOrder"] = 40 };
        var manager = app.ClientWithRights("Configuration:Manage");
        var diff = await PostAsync(manager, "/api/v1/config/packages/dry-run", new JsonObject { ["package"] = package.DeepClone() });
        Assert.AreEqual("update", diff.Arr("entries").Single(e => e.Str("key") == "role:contact")!.Str("action"));
        Assert.AreEqual("create", diff.Arr("entries").Single(e => e.Str("key") == "role:sponsor_core")!.Str("action"));
        Assert.IsFalse(diff.Bool("needsAdmin"));
        var applied = await PostAsync(manager, "/api/v1/config/packages/apply", new JsonObject { ["package"] = package.DeepClone() });
        Assert.AreEqual((1, 1), (applied.Int("created"), applied.Int("updated")));

        // A group's change is the admins'.
        package["groups"]!["group:viewers"]!["description"] = "Read only.";
        using var refused = await manager.PostJsonNodeAsync("/api/v1/config/packages/apply", new JsonObject { ["package"] = package.DeepClone() });
        Assert.AreEqual(HttpStatusCode.Forbidden, refused.StatusCode);
        Assert.AreEqual("admin_required", await refused.CodeAsync());
        var byAdmin = await PostAsync(Admin(), "/api/v1/config/packages/apply", new JsonObject { ["package"] = package.DeepClone() });
        Assert.AreEqual(1, byAdmin.Int("updated"));
        // Back to the built-in version, for the other tests.
        await PostAsync(Admin(), "/api/v1/config/packages/apply",
            new JsonObject { ["builtIn"] = "core", ["overwrite"] = new JsonArray("role:contact", "group:viewers") });
    }

    /// <summary>
    /// A map template layer's lock mode (doc 24 §4) travels as <c>lockedSelectable</c>, written only where set: a package setting
    /// it on *Crazy 8s*' frames updates that template alone, the export carries it, and the built-in package without it takes it
    /// back to false – the other templates stay unchanged, their forms as before.
    /// </summary>
    [TestMethod]
    public async Task AMapTemplatesLockModeIsPartOfThePackage()
    {
        var admin = Admin();
        var package = BuiltInPackages.Load("innovation-ai");
        package["version"] = "1.3.1";
        var frames = package["mapTemplates"]!["maptemplate:crazy_8s"]!["layers"]!.AsArray().Single(l => l!["key"]!.GetValue<string>() == "frames")!;
        frames["lockedSelectable"] = true;
        var diff = await PostAsync(admin, "/api/v1/config/packages/dry-run", new JsonObject { ["package"] = package.DeepClone() });
        CollectionAssert.AreEqual(new[] { "maptemplate:crazy_8s update" },
            diff.Arr("entries").Where(e => e.Str("action") != "unchanged").Select(e => $"{e.Str("key")} {e.Str("action")}").ToList());
        await PostAsync(admin, "/api/v1/config/packages/apply", new JsonObject { ["package"] = package.DeepClone() });
        bool Selectable(PgpmDbContext db) => db.MapLayers.AsNoTracking()
            .Single(l => l.Name == "Frames" && !l.Deleted && db.Maps.Any(m => m.Id == l.MapId && m.Name == "Crazy 8s" && m.IsTemplate && !m.Deleted)).LockedSelectable;
        await using (var db = app.NewDb())
        {
            Assert.IsTrue(Selectable(db));
        }
        var export = await (await admin.GetAsync("/api/v1/config/packages/export")).JsonAsync();
        var exported = export["mapTemplates"]!.AsObject().Single(t => t.Value!.Str("name") == "Crazy 8s").Value!["layers"]!.AsArray();
        Assert.IsTrue(exported.Single(l => l.Str("name") == "Frames")!.Bool("lockedSelectable"));
        Assert.IsNull(exported.Single(l => l.Str("name") == "Sketches")!["lockedSelectable"], "written only where set");

        // Back to the built-in version, for the other tests: without the key, false again.
        await PostAsync(admin, "/api/v1/config/packages/apply", new JsonObject { ["builtIn"] = "innovation-ai" });
        await using (var db = app.NewDb())
        {
            Assert.IsFalse(Selectable(db));
        }
    }

    /// <summary>
    /// An update keeps a template an admin disabled disabled (doc 23 decision #5): a package has no enabled state, so the dry run
    /// shows the update as usual and the import changes the template, not whether it is offered.
    /// </summary>
    [TestMethod]
    public async Task AnUpdateKeepsADisabledTemplateDisabled()
    {
        var admin = Admin();
        Guid id;
        await using (var db = app.NewDb())
        {
            id = await db.ProjectTemplates.Where(t => t.Name == "General project" && !t.Deleted).Select(t => t.Id).SingleAsync();
        }
        Assert.IsTrue((await PostAsync(admin, $"/api/v1/config/templates/{id}/archive", new JsonObject())).Bool("isArchived"));
        try
        {
            var package = BuiltInPackages.Load("core");
            package["version"] = "1.4.1";
            package["templates"]!["template:general_project"]!["description"] = "Changed by the package.";
            var diff = await PostAsync(admin, "/api/v1/config/packages/dry-run", new JsonObject { ["package"] = package.DeepClone() });
            Assert.AreEqual("update", diff.Arr("entries").Single(e => e.Str("key") == "template:general_project")!.Str("action"));
            var applied = await PostAsync(admin, "/api/v1/config/packages/apply", new JsonObject { ["package"] = package.DeepClone() });
            Assert.AreEqual(1, applied.Int("updated"));
            await using var db = app.NewDb();
            var template = await db.ProjectTemplates.AsNoTracking().SingleAsync(t => t.Id == id);
            Assert.AreEqual(("Changed by the package.", true), (template.Description, template.IsArchived));
        }
        finally
        {
            // Back to the built-in version, enabled, for the other tests.
            await PostAsync(admin, "/api/v1/config/packages/apply", new JsonObject { ["builtIn"] = "core" });
            await PostAsync(admin, $"/api/v1/config/templates/{id}/unarchive", new JsonObject());
        }
    }

    /// <summary>
    /// <i>Set on conversion</i> (doc 20 §6.7) travels with the statuses, written only where set: a package moving it from Selected to
    /// Watch changes those two – the dry run says so, the import takes it from Selected (one per type) –, the export carries it.
    /// </summary>
    [TestMethod]
    public async Task APackageMovesSetOnConversion()
    {
        var package = BuiltInPackages.Load("core");
        package["version"] = "1.4.1";
        package["statuses"]!["status:idea.selected"]!.AsObject().Remove("onConvert");
        package["statuses"]!["status:idea.watch"]!["onConvert"] = true;
        var diff = await PostAsync(Admin(), "/api/v1/config/packages/dry-run", new JsonObject { ["package"] = package.DeepClone() });
        CollectionAssert.AreEquivalent(new[] { "status:idea.selected update [\"onConvert\"]", "status:idea.watch update [\"onConvert\"]" },
            diff.Arr("entries").Where(e => e.Str("action") != "unchanged").Select(e => $"{e.Str("key")} {e.Str("action")} {e!["changed"]!.ToJsonString()}")
                .ToList());
        var applied = await PostAsync(Admin(), "/api/v1/config/packages/apply", new JsonObject { ["package"] = package.DeepClone() });
        Assert.AreEqual(2, applied.Int("updated"));
        await using (var db = app.NewDb())
        {
            Assert.AreEqual("Watch", await db.Statuses.Where(s => s.ItemType == ItemType.Idea && s.OnConvert && !s.Deleted).Select(s => s.Name).SingleAsync());
        }
        var export = await (await Admin().GetAsync("/api/v1/config/packages/export")).JsonAsync();
        var statuses = export["statuses"]!.AsObject();
        Assert.IsTrue(statuses.Single(p => p.Value!.Str("name") == "Watch").Value!.Bool("onConvert"));
        Assert.IsNull(statuses.Single(p => p.Value!.Str("name") == "Selected").Value!["onConvert"], "written only where set");
        // Back to the built-in version, for the other tests.
        var back = await PostAsync(Admin(), "/api/v1/config/packages/apply", new JsonObject { ["builtIn"] = "core" });
        Assert.AreEqual(2, back.Int("updated"));
        await using (var db = app.NewDb())
        {
            Assert.AreEqual("Selected", await db.Statuses.Where(s => s.ItemType == ItemType.Idea && s.OnConvert && !s.Deleted).Select(s => s.Name).SingleAsync());
        }
    }

    /// <summary>Field comments (docs/08 §3.1) travel in a field's config: the dry run shows the change, the import and the export carry both keys.</summary>
    [TestMethod]
    public async Task APackageSwitchesCommentsOnForAField()
    {
        var package = BuiltInPackages.Load("innovation-ai");
        package["version"] = "1.1.0";
        var field = package["fields"]!["field:feas_data_access"]!.AsObject();
        field["config"]!["allowComment"] = true;
        field["config"]!["commentPlaceholder"] = "Why this rating?";
        var admin = Admin();
        var diff = await PostAsync(admin, "/api/v1/config/packages/dry-run", new JsonObject { ["package"] = package.DeepClone() });
        var entry = diff.Arr("entries").Single(e => e.Str("key") == "field:feas_data_access")!;
        Assert.AreEqual("update", entry.Str("action"));
        CollectionAssert.AreEqual(new[] { "config" }, entry.Arr("changed").Select(c => c!.GetValue<string>()).ToList());
        var applied = await PostAsync(admin, "/api/v1/config/packages/apply", new JsonObject { ["package"] = package.DeepClone() });
        Assert.AreEqual(1, applied.Int("updated"));
        await using (var db = app.NewDb())
        {
            var stored = JsonNode.Parse(await db.FieldDefinitions.Where(f => f.Key == "feas_data_access").Select(f => f.Config).SingleAsync())!;
            Assert.IsTrue(stored["allowComment"]!.GetValue<bool>());
            Assert.AreEqual("Why this rating?", stored["commentPlaceholder"]!.GetValue<string>());
        }
        var export = await (await admin.GetAsync("/api/v1/config/packages/export")).JsonAsync();
        Assert.AreEqual("Why this rating?", export["fields"]!["field:feas_data_access"]!["config"]!["commentPlaceholder"]!.GetValue<string>());

        // A placeholder without comments on is refused.
        field["config"]!.AsObject().Remove("allowComment");
        using (var refused = await admin.PostJsonNodeAsync("/api/v1/config/packages/dry-run", new JsonObject { ["package"] = package.DeepClone() }))
        {
            Assert.AreEqual(HttpStatusCode.BadRequest, refused.StatusCode);
            Assert.Contains("needs allowComment: true", await refused.Content.ReadAsStringAsync());
        }
        // Back to the built-in version, for the other tests.
        await PostAsync(admin, "/api/v1/config/packages/apply",
            new JsonObject { ["builtIn"] = "innovation-ai", ["overwrite"] = new JsonArray("field:feas_data_access") });
    }

    /// <summary>A group's preselect flag (docs/12 §3.3) travels in packages: a change is the group's update, in the diff.</summary>
    [TestMethod]
    public async Task AGroupsPreselectFlagIsPartOfThePackage()
    {
        var package = BuiltInPackages.Load("core");
        package["groups"]!["group:viewers"]!["preselectForNewItems"] = true;
        var diff = await PostAsync(Admin(), "/api/v1/config/packages/dry-run", new JsonObject { ["package"] = package.DeepClone() });
        var entry = diff.Arr("entries").Single(e => e.Str("key") == "group:viewers")!;
        Assert.AreEqual("update", entry.Str("action"));
        CollectionAssert.AreEqual(new[] { "preselectForNewItems" }, entry.Arr("changed").Select(c => c!.GetValue<string>()).ToArray());
        await PostAsync(Admin(), "/api/v1/config/packages/apply", new JsonObject { ["package"] = package.DeepClone() });
        await using (var db = app.NewDb())
        {
            Assert.IsTrue(await db.Groups.Where(g => g.Id == GroupEntity.ViewersId).Select(g => g.PreselectForNewItems).SingleAsync());
        }
        var export = await (await Admin().GetAsync("/api/v1/config/packages/export?package=core")).JsonAsync();
        Assert.IsTrue(export["groups"]!["group:viewers"].Bool("preselectForNewItems"));
        Assert.IsTrue(export["groups"]!["group:members"].Bool("preselectForNewItems"));
        // Back to the built-in version, for the other tests.
        await PostAsync(Admin(), "/api/v1/config/packages/apply", new JsonObject { ["builtIn"] = "core", ["overwrite"] = new JsonArray("group:viewers") });
        await using (var db = app.NewDb())
        {
            Assert.IsFalse(await db.Groups.Where(g => g.Id == GroupEntity.ViewersId).Select(g => g.PreselectForNewItems).SingleAsync());
        }
    }

    /// <summary>
    /// A section's level and a group's clearance (docs/14 §3) travel in packages: in the diff, imported – the users whose view
    /// changes reset, audited –, exported only where they aren't Normal (forms imported before levels keep their hashes).
    /// </summary>
    [TestMethod]
    public async Task LevelsAndClearancesArePartOfThePackages()
    {
        var core = BuiltInPackages.Load("core");
        core["groups"]!["group:viewers"]!["clearance"] = 2;
        var ai = BuiltInPackages.Load("innovation-ai");
        ai["sections"]!["section:charter"]!["level"] = 3;
        var coreDiff = await PostAsync(Admin(), "/api/v1/config/packages/dry-run", new JsonObject { ["package"] = core.DeepClone() });
        var group = coreDiff.Arr("entries").Single(e => e.Str("key") == "group:viewers")!;
        Assert.AreEqual("update", group.Str("action"));
        CollectionAssert.AreEqual(new[] { "clearance" }, group.Arr("changed").Select(c => c!.GetValue<string>()).ToArray());
        var aiDiff = await PostAsync(Admin(), "/api/v1/config/packages/dry-run", new JsonObject { ["package"] = ai.DeepClone() });
        var section = aiDiff.Arr("entries").Single(e => e.Str("key") == "section:charter")!;
        Assert.AreEqual("update", section.Str("action"));
        CollectionAssert.AreEqual(new[] { "level" }, section.Arr("changed").Select(c => c!.GetValue<string>()).ToArray());

        var (viewer, member) = (TestUsers.IdOf(TestUsers.Viewer), TestUsers.IdOf(TestUsers.Member));
        async Task<(int Viewer, int Member)> EpochsAsync()
        {
            await using var db = app.NewDb();
            var epochs = await db.Users.AsNoTracking().Where(u => u.Id == viewer || u.Id == member).ToDictionaryAsync(u => u.Id, u => u.AccessEpoch);
            return (epochs[viewer], epochs[member]);
        }
        var before = await EpochsAsync();
        await PostAsync(Admin(), "/api/v1/config/packages/apply", new JsonObject { ["package"] = core.DeepClone() });
        Assert.AreEqual((before.Viewer + 1, before.Member), await EpochsAsync(), "the Viewers' members are cleared higher now");
        await PostAsync(Admin(), "/api/v1/config/packages/apply", new JsonObject { ["package"] = ai.DeepClone() });
        Assert.AreEqual((before.Viewer + 2, before.Member + 1), await EpochsAsync(), "Strictly confidential: both lost the section");
        await using (var db = app.NewDb())
        {
            Assert.AreEqual(Sharing.Confidentiality.Confidential, await db.Groups.Where(g => g.Id == GroupEntity.ViewersId).Select(g => g.Clearance).SingleAsync());
            Assert.IsTrue(await db.AuditLog.AnyAsync(a => a.Event == Audit.AuditEvents.GroupClearanceChanged && a.SubjectId == GroupEntity.ViewersId));
            Assert.IsTrue(await db.AuditLog.AnyAsync(a => a.Event == Audit.AuditEvents.SectionLevelChanged));
        }
        var unchanged = await PostAsync(Admin(), "/api/v1/config/packages/dry-run", new JsonObject { ["package"] = ai.DeepClone() });
        Assert.AreEqual("unchanged", unchanged.Arr("entries").Single(e => e.Str("key") == "section:charter")!.Str("action"));
        var coreExport = await (await Admin().GetAsync("/api/v1/config/packages/export?package=core")).JsonAsync();
        Assert.AreEqual(2, coreExport["groups"]!["group:viewers"].Int("clearance"));
        Assert.IsFalse(coreExport["groups"]!["group:members"]!.AsObject().ContainsKey("clearance"), "Normal: left out");
        var aiExport = await (await Admin().GetAsync("/api/v1/config/packages/export?package=innovation-ai")).JsonAsync();
        Assert.AreEqual(3, aiExport["sections"]!["section:charter"].Int("level"));

        // Back to the built-in versions, for the other tests.
        await PostAsync(Admin(), "/api/v1/config/packages/apply", new JsonObject { ["builtIn"] = "core", ["overwrite"] = new JsonArray("group:viewers") });
        await PostAsync(Admin(), "/api/v1/config/packages/apply", new JsonObject { ["builtIn"] = "innovation-ai", ["overwrite"] = new JsonArray("section:charter") });
        var back = await (await Admin().GetAsync("/api/v1/config/packages/export?package=innovation-ai")).JsonAsync();
        Assert.IsFalse(back["sections"]!["section:charter"]!.AsObject().ContainsKey("level"));
    }

    /// <summary>
    /// Initiative forms (doc 20 §6.4, §6.8): core's General initiative and innovation-ai's AI use case proposal arrive with the first
    /// start – their fields in order, asked, required or preset, where they go, their status –, the sections the proposal asks from
    /// apply to initiatives and Triage is the innovation team's; the export imports again without a change; a local edit of a form is a
    /// conflict, kept unless overwritten; a form asking for what not every submitter may fill in is refused.
    /// </summary>
    [TestMethod]
    public async Task InitiativeFormsArePartOfThePackages()
    {
        Guid formId;
        await using (var db = app.NewDb())
        {
            var forms = await db.InitiativeForms.AsNoTracking().Where(f => !f.Deleted).OrderBy(f => f.SortOrder).ToListAsync();
            CollectionAssert.AreEqual(new[] { "General initiative", "AI use case proposal" }, forms.Select(f => f.Name).ToArray());
            var (general, ai) = (forms[0], forms[1]);
            formId = ai.Id;
            var submitted = await db.Statuses.Where(s => s.ItemType == ItemType.Initiative && s.IsDefault).Select(s => s.Id).SingleAsync();
            Assert.AreEqual(("Name of the use case", "What should AI do? (in your words)", false, true, submitted),
                (ai.TitleLabel, ai.DescriptionLabel, ai.DescriptionRequired, ai.AllowFiles, ai.DefaultStatusId));
            StringAssert.StartsWith(ai.Intro, "Describe a task where AI could help.");
            Assert.Contains("- Which decisions are made on gut feeling?", ai.Intro!);
            var fields = await db.InitiativeFormFields.AsNoTracking().Where(f => f.FormId == ai.Id && !f.Deleted).OrderBy(f => f.SortOrder)
                .Join(db.FieldDefinitions, f => f.FieldId, d => d.Id, (f, d) => new { d.Key, f.Mode, f.PresetValue }).ToListAsync();
            CollectionAssert.AreEqual(new[]
            {
                "problem require", "expected_output ask", "data_basis ask", "impact_field ask", "business_unit ask", "idea_source preset \"initiative\"",
                "strategic_advantages ask", "business_value_chf ask", "value_assumptions ask", "personal_data ask", "risk_flags ask",
            }, fields.Select(f => $"{f.Key} {EnumText.Of(f.Mode)}{(f.PresetValue is null ? "" : " " + f.PresetValue)}").ToArray());
            async Task<string[]> SharesAsync(Guid form) => [.. (await db.InitiativeFormShares.AsNoTracking().Where(s => s.FormId == form && !s.Deleted)
                .Join(db.Groups, s => s.GroupId, g => g.Id, (s, g) => new { g.Name, s.Access }).ToListAsync()).Select(s => $"{s.Name} {EnumText.Of(s.Access)}").Order()];
            CollectionAssert.AreEqual(new[] { "Innovation team edit", "Review board read" }, await SharesAsync(ai.Id));
            CollectionAssert.AreEqual(new[] { "Members edit" }, await SharesAsync(general.Id));
            Assert.AreEqual((true, submitted, 0), (general.AllowFiles, general.DefaultStatusId, await db.InitiativeFormFields.CountAsync(f => f.FormId == general.Id)));
            Assert.IsFalse(await db.InitiativeFormGroups.AnyAsync(), "both for everyone who may submit");

            foreach (var name in new[] { "Use case profile", "Value", "Risk & responsibility" })
            {
                CollectionAssert.AreEqual(new[] { "idea", "project", "initiative" }, (await db.Sections.SingleAsync(s => s.Name == name)).AppliesTo, name);
            }
            var triage = await db.Sections.SingleAsync(s => s.Name == "Triage");
            Assert.AreEqual(("initiative", "initiative"), (triage.AppliesTo.Single(), triage.DefaultFor.Single()));
            var team = await db.Groups.Include(g => g.Rights).SingleAsync(g => g.Name == "Innovation team");
            var access = await db.SectionGroups.AsNoTracking().SingleAsync(g => g.SectionId == triage.Id);
            Assert.AreEqual((team.Id, SectionAccess.Edit), (access.GroupId, access.Access), "only the innovation team edits Triage");
            Assert.AreEqual(Level.Triage, team.Rights.Single(r => r.Area == Area.Initiatives).Level, "the innovation team triages");
            Assert.AreEqual(Level.Create, await db.GroupRights.Where(r => r.Area == Area.Initiatives && db.Groups.Any(g => g.Id == r.GroupId && g.Name == "Review board"))
                .Select(r => r.Level).SingleAsync(), "everyone may submit (decision #8)");
            Assert.AreEqual(ViewItemType.Initiative, await db.SavedViews.Where(v => v.Name == "Initiatives to triage").Select(v => v.ItemType).SingleAsync());
        }

        // Exported, the forms import again without a change.
        var export = await (await Admin().GetAsync("/api/v1/config/packages/export?package=innovation-ai")).JsonAsync();
        Assert.AreEqual("initiative", export["initiativeForms"]!["initiative_form:ai_use_case_proposal"]!["fields"]![5]!.Str("value"));
        export["name"] = "innovation-ai";
        export["requires"] = new JsonArray("core");
        // An older package uses Manage for the same triage capability.
        export["groups"]!["group:innovation_team"]!["rights"]!["Initiatives"] = "Manage";
        var back = await PostAsync(Admin(), "/api/v1/config/packages/dry-run", new JsonObject { ["package"] = export });
        Assert.AreEqual("", string.Join("\n", back.Arr("entries").Where(e => e.Str("action") != "unchanged").Select(e => $"{e.Str("key")} {e.Str("action")}")));

        // A local edit is a conflict, kept unless overwritten.
        var stored = await (await Admin().GetAsync($"/api/v1/config/initiative-forms/{formId}")).JsonAsync();
        var edit = new JsonObject
        {
            ["name"] = stored.Str("name"), ["intro"] = "Tell us about it.", ["titleLabel"] = stored.Str("titleLabel"), ["descriptionLabel"] = stored.Str("descriptionLabel"),
            ["descriptionRequired"] = false, ["allowFiles"] = true, ["defaultStatusId"] = stored.Str("defaultStatusId"),
            ["fields"] = new JsonArray([.. stored.Arr("fields").Select(f => (JsonNode)new JsonObject
            {
                ["fieldId"] = f.Str("fieldId"), ["mode"] = f.Str("mode"), ["presetValue"] = f!["presetValue"]?.DeepClone(),
            })]),
            ["goesTo"] = new JsonArray([.. stored.Arr("goesTo").Select(g => (JsonNode)new JsonObject { ["groupId"] = g.Str("groupId"), ["access"] = g.Str("access") })]),
            ["availableTo"] = new JsonArray(),
        };
        using (var put = await Admin().PutJsonAsync($"/api/v1/config/initiative-forms/{formId}", edit))
        {
            Assert.AreEqual(HttpStatusCode.OK, put.StatusCode, await put.Content.ReadAsStringAsync());
        }
        var diff = await PostAsync(Admin(), "/api/v1/config/packages/dry-run", new JsonObject { ["builtIn"] = "innovation-ai" });
        var entry = diff.Arr("entries").Single(e => e.Str("key") == "initiative_form:ai_use_case_proposal")!;
        Assert.AreEqual(("conflict", "initiative form", "AI use case proposal"), (entry.Str("action"), entry.Str("entity"), entry.Str("name")));
        CollectionAssert.AreEqual(new[] { "intro" }, entry.Arr("changed").Select(c => c!.GetValue<string>()).ToArray());
        var overwritten = await PostAsync(Admin(), "/api/v1/config/packages/apply",
            new JsonObject { ["builtIn"] = "innovation-ai", ["overwrite"] = new JsonArray("initiative_form:ai_use_case_proposal") });
        Assert.AreEqual((1, 0), (overwritten.Int("updated"), overwritten.Int("skipped")));
        await using (var db = app.NewDb())
        {
            StringAssert.StartsWith((await db.InitiativeForms.SingleAsync(f => f.Id == formId)).Intro, "Describe a task where AI could help.");
        }

        // Only what every submitter may fill in: Triage is the innovation team's.
        var broken = BuiltInPackages.Load("innovation-ai");
        broken["initiativeForms"]!["initiative_form:ai_use_case_proposal"]!["fields"]!.AsArray()
            .Add(new JsonObject { ["field"] = "field:triage_feedback", ["mode"] = "ask" });
        using var refused = await Admin().PostJsonNodeAsync("/api/v1/config/packages/dry-run", new JsonObject { ["package"] = broken });
        Assert.AreEqual(HttpStatusCode.BadRequest, refused.StatusCode);
        Assert.Contains("'field:triage_feedback' can't be on a form: groups restrict who sees or edits its section Triage",
            await refused.Content.ReadAsStringAsync());
    }

    [TestMethod]
    public async Task AnInvalidPackageIsRefusedWithItsProblems()
    {
        var package = BuiltInPackages.Load("innovation-ai");
        package["fields"]!["field:feasibility_index"]!["config"]!["inputs"]!.AsArray().Add("nope");
        using var response = await Admin().PostJsonNodeAsync("/api/v1/config/packages/dry-run", new JsonObject { ["package"] = package });
        Assert.AreEqual(HttpStatusCode.BadRequest, response.StatusCode);
        var problem = await response.ProblemAsync();
        Assert.AreEqual("invalid_package", problem.GetProperty("code").GetString());
        Assert.Contains("unknown field 'field:nope'", problem.GetProperty("problems").ToString());
        using var unknown = await Admin().PostJsonNodeAsync("/api/v1/config/packages/dry-run",
            new JsonObject { ["package"] = new JsonObject { ["format"] = "pgpm-config-package", ["formatVersion"] = 1, ["name"] = "x-y", ["title"] = "X",
                ["version"] = "1.0.0", ["requires"] = new JsonArray("other") } });
        Assert.Contains("is not imported yet", await unknown.Content.ReadAsStringAsync());
    }

    [TestMethod]
    public async Task TheExportIsAValidPackageOfTheConfiguration()
    {
        var export = (await (await Admin().GetAsync("/api/v1/config/packages/export")).JsonAsync());
        Assert.AreEqual(0, BuiltInPackages.Schema.Errors(export).Count, string.Join("\n", BuiltInPackages.Schema.Errors(export)));
        var problems = new PackageChecker(new() { ["export"] = ("export.pgpm.json", export) }, oneDefaultAcrossAll: true).Run();
        Assert.AreEqual("", string.Join("\n", problems));
        Assert.IsNotNull(export["fields"]?["field:feasibility_index"]);
        Assert.IsNotNull(export["templates"]?["template:ai_use_case"]?["milestones"]);
        Assert.IsNotNull(export["matrixPresets"]?["matrixpreset:prioritization"]);
        // What a package brought, as that package: core's keys only.
        var core = (await (await Admin().GetAsync("/api/v1/config/packages/export?package=core")).JsonAsync());
        Assert.IsNull(core["fields"]);
        Assert.IsNotNull(core["statuses"]?["status:idea.new"]);
    }
}
