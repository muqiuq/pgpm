using System.Net;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using PGPM.Audit;
using PGPM.Auth;
using PGPM.Auth.Rights;
using PGPM.Config;
using PGPM.Data;
using PGPM.Items;
using PGPM.Lib.Helper;
using PGPM.Sharing;
using static PGPM.Tests.Content.ContentKit;
using static PGPM.Tests.Sync.SyncKit;

namespace PGPM.Tests.Sync;

/// <summary>
/// Confidentiality levels (docs/14): the level inside the section predicates beside the group rule, the clearance of users
/// (their groups' highest, every level for admins), the resets after level and clearance changes, the rules of scores and
/// matrix maps, the server's completion of new items and conversions with what the creator can't see (gap 1), and the
/// upgrade's embedded images (gap 2). The channels themselves are <see cref="SyncSecurityTests"/>'.
/// </summary>
// It raises section levels and changes clearances, which rightly resets every user whose view changes (docs/02 §11.5, docs/14 §2.5) – users of other
// classes in the shared database too: run alone, after the parallel classes.
[DoNotParallelize]
[TestClass]
public sealed class ConfidentialityTests
{
    private const string Everything = "Notes:Create,Ideas:Create,Leads:Create,Projects:Create,Maps:Create,History:View";

    private static TestApp app = null!;

    [ClassInitialize]
    public static void Start(TestContext _) => app = new TestApp();

    [ClassCleanup]
    public static void Stop() => app.Dispose();

    private static JsonObject Row(params (string Key, JsonNode? Value)[] values)
    {
        var row = new JsonObject();
        foreach (var (key, value) in values)
        {
            row[key] = value;
        }
        return row;
    }

    private static HttpClient Admin() => app.Client(TestUsers.Admin);

    private static async Task<Dictionary<Guid, int>> EpochsAsync(params Guid[] users)
    {
        await using var db = app.NewDb();
        return await db.Users.AsNoTracking().Where(u => users.Contains(u.Id)).ToDictionaryAsync(u => u.Id, u => u.AccessEpoch);
    }

    private static async Task<HttpResponseMessage> SectionLevelAsync(Guid section, short level)
    {
        await using var db = app.NewDb();
        var s = await db.Sections.AsNoTracking().SingleAsync(x => x.Id == section);
        return await Admin().PutJsonAsync($"/api/v1/config/sections/{section}", new JsonObject
        {
            ["name"] = s.Name, ["appliesTo"] = new JsonArray([.. s.AppliesTo.Select(a => (JsonNode)a)]), ["level"] = level,
        });
    }

    [TestMethod]
    public async Task TheLevelAddsToTheGroupRule()
    {
        var board = await GroupAsync(app, "lvboard");
        var normal = await SectionAsync(app, ["idea"]);
        var confidential = await SectionAsync(app, ["idea"]);
        var boardOnly = await SectionAsync(app, ["idea"], (board, SectionAccess.View));
        var editedByBoard = await SectionAsync(app, ["idea"], (board, SectionAccess.Edit));
        var strict = await SectionAsync(app, ["idea"]);
        foreach (var s in new[] { confidential, boardOnly, editedByBoard })
        {
            await LevelAsync(app, s, Confidentiality.Confidential);
        }
        await LevelAsync(app, strict, Confidentiality.StrictlyConfidential);
        var field = await FieldAsync(app, boardOnly, FieldType.Text);
        Guid[] all = [normal, confidential, boardOnly, editedByBoard, strict];
        static Viewer V(short clearance, params Guid[] groups) => new(Ids.New(), false, groups, UserRights.None) { Clearance = clearance };
        var admin = new Viewer(Ids.New(), true, [], new UserRights(true, new Dictionary<Area, Level>()));

        await using var db = app.NewDb();
        var access = new AccessService(db);
        async Task<Guid[]> VisibleAsync(Viewer viewer) =>
            [.. (await access.VisibleSections(db.Sections.Where(s => all.Contains(s.Id)), viewer).Select(s => s.Id).ToListAsync()).Order()];
        Guid[] Sorted(params Guid[] ids) => [.. ids.Order()];
        CollectionAssert.AreEqual(Sorted(normal), await VisibleAsync(V(1, board)), "the group lets in, the level doesn't");
        CollectionAssert.AreEqual(Sorted(normal, confidential, editedByBoard), await VisibleAsync(V(2)), "the level lets in, not the group");
        CollectionAssert.AreEqual(Sorted(normal, confidential, boardOnly, editedByBoard), await VisibleAsync(V(2, board)));
        CollectionAssert.AreEqual(Sorted(normal, confidential, editedByBoard, strict), await VisibleAsync(V(3)));
        CollectionAssert.AreEqual(Sorted(all), await VisibleAsync(admin), "admins are cleared for every level");

        CollectionAssert.AreEquivalent(new[] { normal }, (await access.EditableSectionsAsync(V(1, board), all, default)).ToList());
        CollectionAssert.AreEquivalent(new[] { normal, confidential }, (await access.EditableSectionsAsync(V(2), all, default)).ToList());
        CollectionAssert.AreEquivalent(new[] { normal, confidential, boardOnly, editedByBoard },
            (await access.EditableSectionsAsync(V(2, board), all, default)).ToList());

        Assert.IsFalse(await access.VisibleFields(db.FieldDefinitions, V(1, board)).AnyAsync(f => f.Id == field.Id));
        Assert.IsTrue(await access.VisibleFields(db.FieldDefinitions, V(2, board)).AnyAsync(f => f.Id == field.Id));
        var seen = await access.FieldSeenByAsync(field.Key, default);
        Assert.AreEqual((false, false, true, true), (seen(V(1, board)), seen(V(2)), seen(V(2, board)), seen(admin)));
        Assert.IsTrue((await access.FieldSeenByAsync("no_field_had_this", default))(V(1)), "a key no field had hides nothing");
    }

    [TestMethod]
    public async Task AUsersClearanceIsTheHighestOfTheirGroupsAndEveryLevelForAdmins()
    {
        var two = await GroupAsync(app, "lvtwo");
        var three = await GroupAsync(app, "lvthree");
        await ClearanceAsync(app, two, Confidentiality.Confidential);
        await ClearanceAsync(app, three, Confidentiality.StrictlyConfidential);
        var none = await UserAsync(app, "lvnone");
        var staff = await UserAsync(app, "lvstaff", two);
        var both = await UserAsync(app, "lvboth", two, three);
        async Task<int> MeAsync(HttpClient client) => (await (await client.GetAsync("/api/v1/auth/me")).JsonAsync())["user"].Int("clearance");
        Assert.AreEqual(1, await MeAsync(app.ClientFor(none)));
        Assert.AreEqual(2, await MeAsync(app.ClientFor(staff)));
        Assert.AreEqual(3, await MeAsync(app.ClientFor(both)));
        Assert.AreEqual(3, await MeAsync(Admin()));
        await using var db = app.NewDb();
        Assert.AreEqual(Confidentiality.Confidential, (await SessionCache.LoadAsync(db, staff))!.Clearance);
        Assert.AreEqual(Confidentiality.StrictlyConfidential, (await SessionCache.LoadAsync(db, TestUsers.IdOf(TestUsers.Admin)))!.Clearance);
    }

    /// <summary>
    /// A section restricted to a team: raising or lowering its level resets the devices of the team's members cleared for one
    /// of the two levels only (docs/14 §2.5) – nobody else's –, and is audited.
    /// </summary>
    [TestMethod]
    public async Task ALevelChangeResetsTheUsersWhoseViewChanges()
    {
        var team = await GroupAsync(app, "lvreset");
        var staff = await GroupAsync(app, "lvresetstaff");
        await ClearanceAsync(app, staff, Confidentiality.Confidential);
        var low = await UserAsync(app, "lvlow", team);
        var mid = await UserAsync(app, "lvmid", team, staff);
        var outsider = await UserAsync(app, "lvout", staff);
        var section = await SectionAsync(app, ["idea"], (team, SectionAccess.View));
        async Task<(int Low, int Mid, int Out)> ChangeAsync(short level)
        {
            var before = await EpochsAsync(low, mid, outsider);
            using var response = await SectionLevelAsync(section, level);
            Assert.AreEqual(HttpStatusCode.OK, response.StatusCode, await response.Content.ReadAsStringAsync());
            Assert.AreEqual(level, (await response.JsonAsync()).Int("level"));
            var after = await EpochsAsync(low, mid, outsider);
            return (after[low] - before[low], after[mid] - before[mid], after[outsider] - before[outsider]);
        }
        Assert.AreEqual((1, 0, 0), await ChangeAsync(Confidentiality.Confidential), "only who no longer sees it");
        Assert.AreEqual((0, 1, 0), await ChangeAsync(Confidentiality.StrictlyConfidential));
        Assert.AreEqual((1, 1, 0), await ChangeAsync(Confidentiality.Normal), "who sees it again");
        Assert.AreEqual((0, 0, 0), await ChangeAsync(Confidentiality.Normal), "no change, no reset");
        using (var invalid = await SectionLevelAsync(section, 4))
        {
            Assert.AreEqual(HttpStatusCode.BadRequest, invalid.StatusCode);
        }
        await using var db = app.NewDb();
        var audit = await db.AuditLog.AsNoTracking().Where(a => a.Event == AuditEvents.SectionLevelChanged && a.SubjectId == section).ToListAsync();
        Assert.HasCount(3, audit);
        StringAssert.Contains(AuditLog.ReadDetail(audit.OrderBy(a => a.At).First().Detail).Summary, "Normal → Confidential");
    }

    /// <summary>A group's clearance (admins only): its members whose own clearance changes reset; it is never synced.</summary>
    [TestMethod]
    public async Task AClearanceChangeResetsTheMembersWhoseClearanceChanges()
    {
        var group = await GroupAsync(app, "lvclear");
        var other = await GroupAsync(app, "lvclearother");
        await ClearanceAsync(app, other, Confidentiality.Confidential);
        var plain = await UserAsync(app, "lvplain", group);
        var high = await UserAsync(app, "lvhigh", group, other);
        string name;
        await using (var db = app.NewDb())
        {
            name = await db.Groups.Where(g => g.Id == group).Select(g => g.Name).SingleAsync();
        }
        async Task<(int Plain, int High)> ChangeAsync(JsonObject body)
        {
            var before = await EpochsAsync(plain, high);
            using var response = await Admin().PutJsonAsync($"/api/v1/groups/{group}", body);
            Assert.AreEqual(HttpStatusCode.OK, response.StatusCode, await response.Content.ReadAsStringAsync());
            var after = await EpochsAsync(plain, high);
            return (after[plain] - before[plain], after[high] - before[high]);
        }
        Assert.AreEqual((1, 0), await ChangeAsync(new JsonObject { ["name"] = name, ["clearance"] = 2 }), "the other group clears the second already");
        Assert.AreEqual((1, 1), await ChangeAsync(new JsonObject { ["name"] = name, ["clearance"] = 3 }));
        Assert.AreEqual((0, 0), await ChangeAsync(new JsonObject { ["name"] = name, ["description"] = "Unchanged clearance" }));
        var detail = await (await Admin().GetAsync($"/api/v1/groups/{group}")).JsonAsync();
        Assert.AreEqual(3, detail.Int("clearance"));
        var list = await (await Admin().GetAsync($"/api/v1/groups?search={Uri.EscapeDataString(name)}")).JsonAsync();
        Assert.AreEqual(3, list.Arr("items").Single()!.Int("clearance"));
        using (var refused = await app.ClientWithRights("Configuration:Manage").PutJsonAsync($"/api/v1/groups/{group}",
                   new JsonObject { ["name"] = name, ["clearance"] = 1 }))
        {
            Assert.AreEqual(HttpStatusCode.Forbidden, refused.StatusCode, "admins only");
        }
        using (var invalid = await Admin().PutJsonAsync($"/api/v1/groups/{group}", new JsonObject { ["name"] = name, ["clearance"] = 0 }))
        {
            Assert.AreEqual(HttpStatusCode.BadRequest, invalid.StatusCode);
        }
        await using (var db = app.NewDb())
        {
            Assert.AreEqual(2, await db.AuditLog.CountAsync(a => a.Event == AuditEvents.GroupClearanceChanged && a.SubjectId == group));
        }
        var client = new SyncClient(app.ClientFor(plain));
        await client.SyncAllAsync();
        Assert.IsNotNull(client.Row("groups", group));
        Assert.IsFalse(client.Row("groups", group)!.ContainsKey("clearance"), "never delivered");
    }

    /// <summary>
    /// A score's inputs come from sections of its own level or lower (docs/14 §2.4): a score shown to users who can't see an
    /// input would be empty or different. Raising the input's section (or moving the input up) is refused, listing the scores.
    /// </summary>
    [TestMethod]
    public async Task AScoreUsesNoInputOfAHigherLevel()
    {
        var low = await SectionAsync(app, ["idea"]);
        var high = await SectionAsync(app, ["idea"]);
        var input = await FieldAsync(app, high, FieldType.Number, new JsonObject { ["max"] = 10 });
        var key = $"score_{Tag()}";
        JsonObject Score(Guid section) => new()
        {
            ["sectionId"] = section.ToString(), ["key"] = key, ["label"] = $"Score {key}", ["type"] = "score",
            ["config"] = new JsonObject { ["op"] = "sum", ["inputs"] = new JsonArray(input.Key) },
        };
        Guid score;
        using (var created = await Admin().PostJsonNodeAsync("/api/v1/config/fields", Score(low)))
        {
            Assert.AreEqual(HttpStatusCode.OK, created.StatusCode, await created.Content.ReadAsStringAsync());
            score = Guid.Parse((await created.JsonAsync()).Str("id")!);
        }
        using (var raised = await SectionLevelAsync(high, Confidentiality.Confidential))
        {
            Assert.AreEqual(HttpStatusCode.Conflict, raised.StatusCode);
            var body = JsonNode.Parse(await raised.Content.ReadAsStringAsync())!;
            Assert.AreEqual("score_inputs_above_level", body.Str("code"), body.ToJsonString());
            StringAssert.Contains(body.ToJsonString(), $"Score {key}");
        }
        // The score's own section first, then the input's: allowed; lowering the score's back is not.
        Assert.AreEqual(HttpStatusCode.OK, (await SectionLevelAsync(low, Confidentiality.Confidential)).StatusCode);
        Assert.AreEqual(HttpStatusCode.OK, (await SectionLevelAsync(high, Confidentiality.Confidential)).StatusCode);
        using (var lowered = await SectionLevelAsync(low, Confidentiality.Normal))
        {
            Assert.AreEqual("score_inputs_above_level", await lowered.CodeAsync());
        }
        // A new score in a Normal section on the level-2 input: its configuration is refused.
        var normal = await SectionAsync(app, ["idea"]);
        var other = Score(normal);
        other["key"] = $"{key}_b";
        using (var refused = await Admin().PostJsonNodeAsync("/api/v1/config/fields", other))
        {
            Assert.AreEqual(HttpStatusCode.BadRequest, refused.StatusCode);
            StringAssert.Contains(await refused.Content.ReadAsStringAsync(), $"input_above_level: {input.Key}");
        }
        // Moving the input into a Strictly confidential section, above the score: refused.
        var strict = await SectionAsync(app, ["idea"]);
        await LevelAsync(app, strict, Confidentiality.StrictlyConfidential);
        using (var moved = await Admin().PutJsonAsync($"/api/v1/config/fields/{input.Id}",
                   new JsonObject { ["sectionId"] = strict.ToString(), ["label"] = "Number", ["config"] = new JsonObject { ["max"] = 10 } }))
        {
            Assert.AreEqual("score_inputs_above_level", await moved.CodeAsync());
        }
        Assert.IsTrue(score != Guid.Empty);
    }

    /// <summary>
    /// A matrix map's axes and bubble size take Normal fields only (docs/14 §2.4): raising the level of a field's section a
    /// matrix uses is refused (listing the maps), and a matrix naming a field of a higher level is invalid.
    /// </summary>
    [TestMethod]
    public async Task AMatrixPlacesByNormalFieldsOnly()
    {
        var section = await SectionAsync(app, ["idea"]);
        var axis = await FieldAsync(app, section, FieldType.Number, new JsonObject { ["max"] = 10 });
        var client = new SyncClient(app.ClientFor(await UserAsync(app, "lvmatrix"), "Maps:Create"));
        JsonObject Matrix(string field) => new()
        {
            ["x"] = new JsonObject { ["field"] = field, ["min"] = 0, ["max"] = 10 }, ["y"] = new JsonObject { ["field"] = field, ["min"] = 0, ["max"] = 10 },
        };
        JsonObject Map(string name, JsonObject matrix) => Row(("kind", "matrix"), ("name", name), ("settings", new JsonObject()), ("matrix", matrix),
            ("isTemplate", false));
        var mapName = $"Matrix {Tag()}";
        var map = Ids.New();
        Assert.AreEqual("accepted", Codes(await client.SyncAllAsync([Insert("maps", map, Map(mapName, Matrix(axis.Key)))]))[0]);
        using (var raised = await SectionLevelAsync(section, Confidentiality.Confidential))
        {
            Assert.AreEqual(HttpStatusCode.Conflict, raised.StatusCode);
            var body = JsonNode.Parse(await raised.Content.ReadAsStringAsync())!;
            Assert.AreEqual("used_by_matrix", body.Str("code"), body.ToJsonString());
            StringAssert.Contains(body.ToJsonString(), mapName);
        }
        var secret = await SectionAsync(app, ["idea"]);
        await LevelAsync(app, secret, Confidentiality.Confidential);
        var hidden = await FieldAsync(app, secret, FieldType.Number, new JsonObject { ["max"] = 10 });
        var answer = await client.SyncAllAsync(
        [
            Insert("maps", Ids.New(), Map("Hidden axis", Matrix(hidden.Key))),
            Patch("maps", map, 1, ("matrix.size", null, new JsonObject { ["field"] = hidden.Key })),
            Insert("maps", Ids.New(), Map("Unknown axis", Matrix("no_such_field"))),
        ]);
        CollectionAssert.AreEqual(new[] { "validation_failed", "validation_failed", "accepted" }, Codes(answer));
    }

    /// <summary>
    /// Gap 1: a project from a template whose second section its creator can't see (level 2) gets it from the server, with
    /// the template's and the field's defaults, as the system – between the creator's sections, for the cleared readers
    /// only, in a History entry of its own (<i>Added by the template</i>).
    /// </summary>
    [TestMethod]
    public async Task ATemplatesSectionTheCreatorCantSeeComesFromTheServer()
    {
        var team = await GroupAsync(app, "lvtpl");
        var staff = await GroupAsync(app, "lvtplstaff");
        await ClearanceAsync(app, staff, Confidentiality.Confidential);
        var creator = await UserAsync(app, "lvtplcreator", team);
        var cleared = await UserAsync(app, "lvtplcleared", team, staff);
        var open = await SectionAsync(app, ["project"]);
        var tail = await SectionAsync(app, ["project"]);
        var secret = await SectionAsync(app, ["project"]);
        await LevelAsync(app, secret, Confidentiality.Confidential);
        var budget = await FieldAsync(app, secret, FieldType.Number);
        var note = await FieldAsync(app, secret, FieldType.Text);
        var template = await TemplateAsync(app);
        string secretName;
        await using (var db = app.NewDb())
        {
            await db.FieldDefinitions.Where(f => f.Id == note.Id).ExecuteUpdateAsync(f => f.SetProperty(x => x.DefaultValue, "\"Field default\""));
            db.TemplateSections.AddRange(new TemplateSectionEntity { Id = Ids.New(), TemplateId = template, SectionId = open, SortOrder = 10 },
                new TemplateSectionEntity { Id = Ids.New(), TemplateId = template, SectionId = secret, SortOrder = 20 },
                new TemplateSectionEntity { Id = Ids.New(), TemplateId = template, SectionId = tail, SortOrder = 30 });
            db.TemplateFieldDefaults.Add(new TemplateFieldDefaultEntity { Id = Ids.New(), TemplateId = template, FieldId = budget.Id, Value = "7" });
            await db.SaveChangesAsync();
            secretName = await db.Sections.Where(s => s.Id == secret).Select(s => s.Name).SingleAsync();
        }
        var creatorClient = new SyncClient(app.ClientFor(creator, Everything));
        var (project, batch) = (Ids.New(), Ids.New());
        // What the creator's device sends: the sections it knows, numbered 10, 20.
        var answer = await creatorClient.SyncAllAsync(
        [
            Insert("items", project, Item("project", "From the template", await StatusAsync(app, ItemType.Project), new JsonObject
            {
                ["projectTemplateId"] = template.ToString(),
            }), batch),
            Insert("item_shares", Ids.New(), Share(project, team, "edit"), batch),
            Insert("item_sections", Ids.New(), Row(("itemId", project.ToString()), ("sectionId", open.ToString()), ("sortOrder", 10)), batch),
            Insert("item_sections", Ids.New(), Row(("itemId", project.ToString()), ("sectionId", tail.ToString()), ("sortOrder", 20)), batch),
        ]);
        Assert.IsTrue(answer.Arr("results").All(r => r.Str("status") == "accepted"), answer["results"]!.ToJsonString());
        await using (var db = app.NewDb())
        {
            var added = await db.ItemSections.AsNoTracking().SingleAsync(s => s.ItemId == project && s.SectionId == secret);
            Assert.AreEqual((11, (Guid?)null), (added.SortOrder, added.CreatedBy), "between its neighbours, as the system");
            var values = await db.FieldValues.AsNoTracking().Where(v => v.ItemId == project).ToDictionaryAsync(v => v.FieldId, v => v.Value);
            Assert.AreEqual("7", values[budget.Id], "the template's default");
            Assert.AreEqual("\"Field default\"", values[note.Id], "the field's own");
            var log = await db.ChangeLog.AsNoTracking().Where(c => c.ItemId == project && c.Entity == "item_sections" && c.EntityId == added.Id).SingleAsync();
            Assert.AreEqual(PGPM.Sync.ChangeSource.System, log.Source);
        }
        await creatorClient.SyncAllAsync();
        Assert.IsFalse(creatorClient.Rows("item_sections").Any(s => s.Str("sectionId") == secret.ToString()));
        Assert.IsFalse(creatorClient.Rows("field_values").Any(v => v.Str("itemId") == project.ToString() && v.Str("fieldId") == budget.Id.ToString()));
        var clearedClient = new SyncClient(app.ClientFor(cleared, Everything));
        await clearedClient.SyncAllAsync();
        Assert.IsTrue(clearedClient.Rows("item_sections").Any(s => s.Str("itemId") == project.ToString() && s.Str("sectionId") == secret.ToString()));
        Assert.AreEqual(7, clearedClient.Rows("field_values").Single(v => v.Str("fieldId") == budget.Id.ToString() && v.Str("itemId") == project.ToString())
            .Int("value"));

        async Task<string> HistoryAsync(SyncClient client) =>
            await (await client.Http.GetAsync($"/api/v1/history?itemId={project}&pageSize=200")).Content.ReadAsStringAsync();
        var theirs = await HistoryAsync(clearedClient);
        StringAssert.Contains(theirs, "Added by the template");
        StringAssert.Contains(theirs, secretName);
        var mine = await HistoryAsync(creatorClient);
        Assert.DoesNotContain("Added by the template", mine);
        Assert.DoesNotContain(secretName, mine);
        StringAssert.Contains(mine, "2 sections", "the create's summary counts what the creator sees");
    }

    /// <summary>
    /// A configuration manager below a section's level saves a template with it: the template keeps the section (its id is
    /// on their device) and the defaults of its fields (never on their device), as they were.
    /// </summary>
    [TestMethod]
    public async Task AnUnclearedManagerKeepsATemplatesHiddenDefaults()
    {
        var open = await SectionAsync(app, ["project"]);
        var secret = await SectionAsync(app, ["project"]);
        await LevelAsync(app, secret, Confidentiality.StrictlyConfidential);
        var visible = await FieldAsync(app, open, FieldType.Number);
        var hidden = await FieldAsync(app, secret, FieldType.Number);
        var template = await TemplateAsync(app);
        await using (var db = app.NewDb())
        {
            db.TemplateSections.AddRange(new TemplateSectionEntity { Id = Ids.New(), TemplateId = template, SectionId = open, SortOrder = 10 },
                new TemplateSectionEntity { Id = Ids.New(), TemplateId = template, SectionId = secret, SortOrder = 20 });
            db.TemplateFieldDefaults.AddRange(new TemplateFieldDefaultEntity { Id = Ids.New(), TemplateId = template, FieldId = visible.Id, Value = "1" },
                new TemplateFieldDefaultEntity { Id = Ids.New(), TemplateId = template, FieldId = hidden.Id, Value = "9" });
            await db.SaveChangesAsync();
        }
        var manager = app.ClientFor(await UserAsync(app, "lvmanager"), "Configuration:Manage");
        using var saved = await manager.PutJsonAsync($"/api/v1/config/templates/{template}", new JsonObject
        {
            ["name"] = $"Template {Tag()}", ["sectionIds"] = new JsonArray(open.ToString(), secret.ToString()),
            ["fieldDefaults"] = new JsonArray(new JsonObject { ["fieldId"] = visible.Id.ToString(), ["value"] = 2 }),
        });
        Assert.AreEqual(HttpStatusCode.OK, saved.StatusCode, await saved.Content.ReadAsStringAsync());
        await using var check = app.NewDb();
        var defaults = await check.TemplateFieldDefaults.AsNoTracking().Where(d => d.TemplateId == template && !d.Deleted).ToDictionaryAsync(d => d.FieldId, d => d.Value);
        Assert.AreEqual(("2", "9"), (defaults[visible.Id], defaults[hidden.Id]));
    }

    /// <summary>
    /// A configuration manager below a section's level duplicates a template (doc 23 §4.2): the server copies the section and the
    /// defaults of its fields too, which their device never had – a copy made in the browser would have lost them.
    /// </summary>
    [TestMethod]
    public async Task AnUnclearedManagersDuplicateKeepsTheHiddenDefaults()
    {
        var open = await SectionAsync(app, ["project"]);
        var secret = await SectionAsync(app, ["project"]);
        await LevelAsync(app, secret, Confidentiality.StrictlyConfidential);
        var visible = await FieldAsync(app, open, FieldType.Number);
        var hidden = await FieldAsync(app, secret, FieldType.Number);
        var template = await TemplateAsync(app);
        await using (var db = app.NewDb())
        {
            db.TemplateSections.AddRange(new TemplateSectionEntity { Id = Ids.New(), TemplateId = template, SectionId = open, SortOrder = 10 },
                new TemplateSectionEntity { Id = Ids.New(), TemplateId = template, SectionId = secret, SortOrder = 20 });
            db.TemplateFieldDefaults.AddRange(new TemplateFieldDefaultEntity { Id = Ids.New(), TemplateId = template, FieldId = visible.Id, Value = "1" },
                new TemplateFieldDefaultEntity { Id = Ids.New(), TemplateId = template, FieldId = hidden.Id, Value = "9" });
            await db.SaveChangesAsync();
        }
        var manager = app.ClientFor(await UserAsync(app, "lvcopier"), "Configuration:Manage");
        using var duplicated = await manager.PostJsonNodeAsync($"/api/v1/config/templates/{template}/duplicate", new JsonObject());
        Assert.AreEqual(HttpStatusCode.OK, duplicated.StatusCode, await duplicated.Content.ReadAsStringAsync());
        var copy = Guid.Parse((await duplicated.JsonAsync()).Str("id")!);
        await using var check = app.NewDb();
        var sections = await check.TemplateSections.AsNoTracking().Where(s => s.TemplateId == copy && !s.Deleted).OrderBy(s => s.SortOrder).Select(s => s.SectionId)
            .ToListAsync();
        CollectionAssert.AreEqual(new[] { open, secret }, sections);
        var defaults = await check.TemplateFieldDefaults.AsNoTracking().Where(d => d.TemplateId == copy && !d.Deleted).ToDictionaryAsync(d => d.FieldId, d => d.Value);
        Assert.AreEqual(("1", "9"), (defaults[visible.Id], defaults[hidden.Id]));
    }

    /// <summary>
    /// Gap 1 for the default sections: a new idea of a creator who can't see a section <i>default for ideas</i> gets it from the
    /// server. Alone: every new idea of every test would get the section meanwhile.
    /// </summary>
    [TestMethod]
    [DoNotParallelize]
    public async Task ADefaultSectionTheCreatorCantSeeComesFromTheServer()
    {
        var secret = await SectionAsync(app, ["idea"]);
        await using (var db = app.NewDb())
        {
            await db.Sections.Where(s => s.Id == secret).ExecuteUpdateAsync(s => s.SetProperty(x => x.Level, Confidentiality.StrictlyConfidential)
                .SetProperty(x => x.DefaultFor, new List<string> { "idea" }));
        }
        try
        {
            var field = await FieldAsync(app, secret, FieldType.Text);
            await using (var db = app.NewDb())
            {
                await db.FieldDefinitions.Where(f => f.Id == field.Id).ExecuteUpdateAsync(f => f.SetProperty(x => x.DefaultValue, "\"Default\""));
            }
            var creator = new SyncClient(app.ClientFor(await UserAsync(app, "lvdefault"), Everything));
            var idea = Ids.New();
            Assert.AreEqual("accepted", Codes(await creator.SyncAllAsync([Insert("items", idea, Item("idea", "Plain", await StatusAsync(app, ItemType.Idea)))]))[0]);
            await using var check = app.NewDb();
            var added = await check.ItemSections.AsNoTracking().SingleAsync(s => s.ItemId == idea && s.SectionId == secret);
            Assert.IsNull(added.CreatedBy, "as the system");
            Assert.AreEqual("\"Default\"", await check.FieldValues.Where(v => v.ItemId == idea && v.FieldId == field.Id).Select(v => v.Value).SingleAsync());
            await creator.SyncAllAsync();
            Assert.IsNull(creator.Row("item_sections", added.Id));
        }
        finally
        {
            await using var db = app.NewDb();
            await db.Sections.Where(s => s.Id == secret).ExecuteUpdateAsync(s => s.SetProperty(x => x.IsArchived, true));
        }
    }

    /// <summary>
    /// Gap 1 for conversions: the idea's values (and comments) in a section the converting user can't see are copied by the
    /// server on the project's insert, its embedded images too – new files of the project and the section sharing the stored
    /// bytes, the text pointed at them.
    /// </summary>
    [TestMethod]
    public async Task AConversionCarriesWhatTheConverterCantSee()
    {
        var team = await GroupAsync(app, "lvconv");
        var staff = await GroupAsync(app, "lvconvstaff");
        await ClearanceAsync(app, staff, Confidentiality.Confidential);
        var owner = await UserAsync(app, "lvconvowner", team, staff);
        var converter = await UserAsync(app, "lvconverter", team);
        var secret = await SectionAsync(app, ["idea", "project"]);
        await LevelAsync(app, secret, Confidentiality.Confidential);
        var verdict = await FieldAsync(app, secret, FieldType.Text, new JsonObject { ["allowComment"] = true });
        var notes = await FieldAsync(app, secret, FieldType.Markdown);
        var ownerClient = new SyncClient(app.ClientFor(owner, Everything));
        var (idea, image, batch) = (Ids.New(), Ids.New(), Ids.New());
        var png = Content.FileTests.Png();
        var sha = Convert.ToHexStringLower(System.Security.Cryptography.SHA256.HashData(png));
        await ownerClient.SyncAllAsync(
        [
            Insert("items", idea, Item("idea", "To convert", await StatusAsync(app, ItemType.Idea)), batch),
            Insert("item_shares", Ids.New(), Share(idea, team, "edit"), batch),
            Insert("item_sections", Ids.New(), Row(("itemId", idea.ToString()), ("sectionId", secret.ToString()), ("sortOrder", 10))),
            Insert("field_values", Ids.New(), Row(("itemId", idea.ToString()), ("fieldId", verdict.Id.ToString()), ("value", "High risk"),
                ("comment", "Per counsel"))),
            Insert("files", image, Row(("itemId", idea.ToString()), ("sectionId", secret.ToString()), ("purpose", "embedded"), ("fileName", "chart.png"),
                ("contentType", "image/png"), ("sizeBytes", png.Length), ("sha256", sha))),
            Insert("field_values", Ids.New(), Row(("itemId", idea.ToString()), ("fieldId", notes.Id.ToString()),
                ("value", $"See ![chart](/api/v1/files/{image}/chart.png)"))),
        ]);
        using (var chunk = await ownerClient.Http.PutAsync($"/api/v1/files/{image}/chunks/0", new ByteArrayContent(png)))
        {
            Assert.AreEqual(HttpStatusCode.OK, chunk.StatusCode);
        }
        using (var commit = await ownerClient.Http.PostJsonNodeAsync($"/api/v1/files/{image}/commit", new JsonObject { ["sha256"] = sha, ["size"] = png.Length }))
        {
            Assert.AreEqual(HttpStatusCode.OK, commit.StatusCode, await commit.Content.ReadAsStringAsync());
        }

        var converterClient = new SyncClient(app.ClientFor(converter, Everything));
        var (project, conversion) = (Ids.New(), Ids.New());
        var answer = await converterClient.SyncAllAsync(
        [
            Insert("items", project, Item("project", "Converted", await StatusAsync(app, ItemType.Project), new JsonObject { ["originItemId"] = idea.ToString() }),
                conversion),
            Insert("item_shares", Ids.New(), Share(project, team, "edit"), conversion),
        ]);
        Assert.IsTrue(answer.Arr("results").All(r => r.Str("status") == "accepted"), answer["results"]!.ToJsonString());
        await using (var db = app.NewDb())
        {
            Assert.IsTrue(await db.ItemSections.AnyAsync(s => s.ItemId == project && s.SectionId == secret));
            var values = await db.FieldValues.AsNoTracking().Where(v => v.ItemId == project).ToDictionaryAsync(v => v.FieldId);
            Assert.AreEqual(("\"High risk\"", "Per counsel"), (values[verdict.Id].Value, values[verdict.Id].Comment));
            var copy = await db.Files.AsNoTracking().SingleAsync(f => f.ItemId == project);
            Assert.AreNotEqual(image, copy.Id);
            Assert.AreEqual((secret, Files.FileStatus.Available, Files.FilePurpose.Embedded), (copy.SectionId!.Value, copy.Status, copy.Purpose));
            Assert.AreEqual($"\"See ![chart](/api/v1/files/{copy.Id}/chart.png)\"", values[notes.Id].Value, "pointed at the copy");
            Assert.AreEqual(project, await db.Items.Where(i => i.Id == idea).Select(i => i.ConvertedToItemId).SingleAsync());
        }
        await converterClient.SyncAllAsync();
        Assert.IsFalse(converterClient.Rows("field_values").Any(v => v.Str("itemId") == project.ToString()));
        Assert.IsFalse(converterClient.Rows("files").Any(f => f.Str("itemId") == project.ToString()));
        await ownerClient.SyncAllAsync();
        var copied = ownerClient.Rows("files").Single(f => f.Str("itemId") == project.ToString());
        using var download = await ownerClient.Http.GetAsync($"/api/v1/files/{copied.Str("id")}/chart.png");
        Assert.AreEqual(HttpStatusCode.OK, download.StatusCode, "the copy shares the stored bytes");
    }

    /// <summary>
    /// The upgrade (gap 2): an embedded image the Markdown fields of one section show gets that section; one the description
    /// shows too, or fields of two sections, stays the item's. The users who can't see the section reset.
    /// </summary>
    [TestMethod]
    public async Task TheUpgradeGivesEmbeddedImagesTheirSection()
    {
        await using var db = PgpmDbContext.Create(TestDefaults.CreateDatabase("pgpm_test_levels_upgrade"));
        await db.GetService<IMigrator>().MigrateAsync("20261128143143_ReadableHistory");
        // In SQL, as 1.x stored them before levels: today's entities have the new columns.
        var now = DateTime.UtcNow;
        var seq = 9_000_000L;
        var (group, inside, outside, admin) = (Ids.New(), Ids.New(), Ids.New(), Ids.New());
        var (board, open, item) = (Ids.New(), Ids.New(), Ids.New());
        var (boardNotes, openNotes) = (Ids.New(), Ids.New());
        var (only, described, twice) = (Ids.New(), Ids.New(), Ids.New());
        await db.Database.ExecuteSqlAsync($"""
            INSERT INTO groups (id, name, normalized_name, deleted, rev, seq, created_at, updated_at) VALUES ({group}, 'Board', 'board', false, 1, {++seq}, {now}, {now})
            """);
        foreach (var (id, name, isAdmin) in new[] { (inside, "inside", false), (outside, "outside", false), (admin, "admin1", true) })
        {
            await db.Database.ExecuteSqlAsync($"""
                INSERT INTO users (id, username, normalized_username, display_name, security_stamp, is_active, is_admin, is_totp_enabled,
                    must_change_password, failed_login_count, lockout_count, created_at)
                VALUES ({id}, {name}, {name}, {name}, 'stamp', true, {isAdmin}, false, false, 0, 0, {now})
                """);
        }
        await db.Database.ExecuteSqlAsync($"INSERT INTO user_groups (user_id, group_id) VALUES ({inside}, {group})");
        foreach (var (id, name) in new[] { (board, "Board review"), (open, "Open") })
        {
            await db.Database.ExecuteSqlAsync($"""
                INSERT INTO sections (id, name, applies_to, default_for, sort_order, collapsed_by_default, is_archived, deleted, rev, seq, created_at, updated_at)
                VALUES ({id}, {name}, ARRAY['idea'], ARRAY[]::text[], 10, false, false, false, 1, {++seq}, {now}, {now})
                """);
        }
        await db.Database.ExecuteSqlAsync($"INSERT INTO section_groups (section_id, group_id, access) VALUES ({board}, {group}, 'view')");
        foreach (var (id, section, key) in new[] { (boardNotes, board, "board_notes_up"), (openNotes, open, "open_notes_up") })
        {
            await db.Database.ExecuteSqlAsync($"""
                INSERT INTO field_definitions (id, section_id, key, label, type, config, required, sort_order, is_archived, deleted, rev, seq, created_at, updated_at)
                VALUES ({id}, {section}, {key}, {key}, 'markdown', CAST({"{}"} AS jsonb), false, 10, false, false, 1, {++seq}, {now}, {now})
                """);
        }
        await db.Database.ExecuteSqlAsync($"""
            INSERT INTO items (id, type, title, description, owner_user_id, tags, pinned, deleted, rev, seq, created_at, updated_at)
            VALUES ({item}, 'note', 'Old note', {$"Shown: ![d](/api/v1/files/{described}/d.png)"}, {inside}, ARRAY[]::text[], false, false, 1, {++seq}, {now}, {now})
            """);
        var fileSeqs = new Dictionary<Guid, long>();
        foreach (var id in new[] { only, described, twice })
        {
            fileSeqs[id] = ++seq;
            await db.Database.ExecuteSqlAsync($"""
                INSERT INTO files (id, item_id, purpose, file_name, content_type, size_bytes, sha256, status, deleted, rev, seq, created_at, updated_at)
                VALUES ({id}, {item}, 'embedded', 'a.png', 'image/png', 10, {new string('a', 64)}, 'available', false, 1, {fileSeqs[id]}, {now}, {now})
                """);
        }
        var boardText = $"\"![o](/api/v1/files/{only}/a.png) ![d](/api/v1/files/{described}/d.png) ![t](/api/v1/files/{twice.ToString().ToUpperInvariant()}/t.png)\"";
        var openText = $"\"![t](/api/v1/files/{twice}/t.png)\"";
        foreach (var (field, text) in new[] { (boardNotes, boardText), (openNotes, openText) })
        {
            await db.Database.ExecuteSqlAsync($"""
                INSERT INTO field_values (id, item_id, field_id, value, deleted, rev, seq, created_at, updated_at)
                VALUES ({Ids.New()}, {item}, {field}, {text}::jsonb, false, 1, {++seq}, {now}, {now})
                """);
        }
        await db.Database.ExecuteSqlAsync($"UPDATE sync_counter SET value = {seq} WHERE id = 1");
        var epochs = await db.Database.SqlQuery<int>($"SELECT access_epoch AS \"Value\" FROM users WHERE id IN ({inside}, {outside}, {admin}) ORDER BY username")
            .ToListAsync();

        await db.GetService<IMigrator>().MigrateAsync();
        var files = await db.Files.AsNoTracking().Where(f => f.ItemId == item).ToDictionaryAsync(f => f.Id);
        Assert.AreEqual(board, files[only].SectionId, "shown by the board's field only");
        Assert.IsNull(files[described].SectionId, "the description shows it too");
        Assert.IsNull(files[twice].SectionId, "fields of two sections show it");
        Assert.IsGreaterThan(fileSeqs[only], files[only].Seq, "received again, with its section");
        Assert.AreEqual(fileSeqs[described], files[described].Seq);
        var after = await db.Users.AsNoTracking().Where(u => u.Id == inside || u.Id == outside || u.Id == admin).OrderBy(u => u.Username)
            .Select(u => u.AccessEpoch).ToListAsync();
        // admin1, inside, outside
        CollectionAssert.AreEqual(new[] { epochs[0], epochs[1], epochs[2] + 1 }, after, "who can't see the section resets");
        Assert.AreEqual(Confidentiality.Normal, await db.Sections.Where(s => s.Id == board).Select(s => s.Level).SingleAsync());
        Assert.AreEqual(Confidentiality.Normal, await db.Groups.IgnoreQueryFilters().Where(g => g.Id == group).Select(g => g.Clearance).SingleAsync());
    }
}
