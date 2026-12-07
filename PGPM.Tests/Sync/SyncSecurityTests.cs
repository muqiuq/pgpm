using System.Net;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using PGPM.Auth;
using PGPM.Config;
using PGPM.Items;
using PGPM.Lib.Helper;
using PGPM.Sharing;
using PGPM.Sync;
using PGPM.Tests.Mcp;
using static PGPM.Tests.Content.ContentKit;
using static PGPM.Tests.Sync.SyncKit;

namespace PGPM.Tests.Sync;

/// <summary>
/// The security review's negative cases (docs/06): a user with no share pushing to every synced table, hidden sections in the
/// pull and the History, duplicate pairs of read-only users, the Trash and the files of foreign items; a confidential section
/// in every channel of docs/14 §2.4 for a user not cleared for it.
/// </summary>
[TestClass]
public sealed class SyncSecurityTests
{
    private const string AllButPersonsAndConfiguration = "Notes:Create,Ideas:Create,Leads:Create,Projects:Create,Maps:Create,Apps:Create";
    private const string Everything = AllButPersonsAndConfiguration + ",Persons:Edit,History:View";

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

    /// <summary>
    /// An owner's idea, project (milestone, DoD criterion, assignment, link, section, value, file, form request), canvas map (share, layer,
    /// element, map image), saved view and setting; then a stranger – every create right, no share, no Persons: Edit – pushes
    /// an insert, a patch and a delete to every table of <see cref="SyncTables.All"/>. Each is refused with the expected code,
    /// nothing of the owner's changes, and the stranger's pull holds none of it.
    /// </summary>
    [TestMethod]
    public async Task AStrangerIsRefusedOnEveryTableAndPullsNothingOfTheOwners()
    {
        var team = await GroupAsync(app, "secowner");
        var owner = await UserAsync(app, "secowner", team);
        var ownerClient = new SyncClient(app.ClientFor(owner, Everything));
        await ownerClient.SyncAllAsync();
        var person = Guid.Parse(ownerClient.Rows("persons").Single(p => p.Str("userId") == owner.ToString()).Str("id")!);
        var section = await SectionAsync(app, ["idea", "project"]);
        var field = await FieldAsync(app, section, FieldType.Text, new JsonObject { ["allowComment"] = true });
        var ideaStatus = await StatusAsync(app, ItemType.Idea);
        var projectStatus = await StatusAsync(app, ItemType.Project);
        var (idea, project, itemSection, value, milestone, dod, assignment, link) =
            (Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New());
        var (file, map, mapShare, layer, element, mapImage, view, setting, itemShare) =
            (Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New());
        var (projectSection, request) = (Ids.New(), Ids.New());
        var (report, reportFile, comment) = (Ids.New(), Ids.New(), Ids.New());
        var (appId, appShare, appBatch) = (Ids.New(), Ids.New(), Ids.New());
        var (sharedEntry, ownEntry) = (Ids.New(), Ids.New());
        var reportType = await Content.ReportKit.ReportTypeAsync(app, "project");
        var batch = Ids.New();
        var mapBatch = Ids.New();
        var created = await ownerClient.SyncAllAsync(
        [
            Insert("items", idea, Item("idea", "Owner's idea", ideaStatus), batch),
            Insert("item_shares", itemShare, Share(idea, team, "edit"), batch),
            Insert("items", project, Item("project", "Owner's project", projectStatus)),
            Insert("item_sections", itemSection, Row(("itemId", idea.ToString()), ("sectionId", section.ToString()), ("sortOrder", 10))),
            Insert("field_values", value, Row(("itemId", idea.ToString()), ("fieldId", field.Id.ToString()), ("value", "secret"),
                ("comment", "The secret's source"))),
            Insert("milestones", milestone, Row(("itemId", project.ToString()), ("kind", "gate"), ("title", "G1"), ("sortOrder", "a0"))),
            Insert("dod_items", dod, Row(("milestoneId", milestone.ToString()), ("text", "Proof"), ("sortOrder", "a0"))),
            Insert("assignments", assignment, Row(("itemId", project.ToString()), ("personId", person.ToString()), ("sortOrder", "a0"))),
            // doc 17: the owner asks themself to fill out the project's section.
            Insert("item_sections", projectSection, Row(("itemId", project.ToString()), ("sectionId", section.ToString()), ("sortOrder", 10))),
            Insert("form_requests", request, Row(("itemId", project.ToString()), ("sectionId", section.ToString()), ("personId", person.ToString()),
                ("message", "Mine to fill out"))),
            Insert("item_links", link, Row(("fromItemId", project.ToString()), ("toItemId", idea.ToString()), ("relation", "related"))),
            Insert("files", file, Row(("itemId", idea.ToString()), ("purpose", "attachment"), ("fileName", "plan.txt"), ("contentType", "text/plain"),
                ("sizeBytes", 3), ("sha256", new string('c', 64)))),
            Insert("maps", map, Row(("kind", "canvas"), ("name", "Owner's map"), ("settings", new JsonObject()), ("isTemplate", false)), mapBatch),
            Insert("map_shares", mapShare, Row(("mapId", map.ToString()), ("groupId", team.ToString()), ("access", "edit")), mapBatch),
            Insert("map_layers", layer, Row(("mapId", map.ToString()), ("name", "Base"), ("sortOrder", "a0"), ("isVisible", true), ("isLocked", false))),
            Insert("map_elements", element, Row(("mapId", map.ToString()), ("layerId", layer.ToString()), ("kind", "item"), ("z", "a0"), ("x", 0), ("y", 0),
                ("width", 100), ("height", 50), ("style", new JsonObject()), ("itemId", idea.ToString()))),
            Insert("files", mapImage, Row(("mapId", map.ToString()), ("purpose", "map_image"), ("fileName", "photo.png"), ("contentType", "image/png"),
                ("sizeBytes", 3), ("sha256", new string('d', 64)))),
            Insert("saved_views", view, Row(("itemType", "idea"), ("name", "Mine"), ("definition", new JsonObject()), ("isShared", false), ("sortOrder", 1))),
            Insert("user_settings", setting, Row(("key", "list.ideas"), ("value", new JsonObject { ["sort"] = "title" }))),
            Insert("status_reports", report, Content.ReportKit.Report(project, reportType, "The owner's report")),
            Insert("comments", comment, Row(("itemId", project.ToString()), ("body", "The owner's comment"))),
            Insert("files", reportFile, Row(("itemId", project.ToString()), ("reportId", report.ToString()), ("purpose", "attachment"), ("fileName", "r.txt"),
                ("contentType", "text/plain"), ("sizeBytes", 3), ("sha256", new string('e', 64)))),
            // docs/25 §7.1: the owner's app, shared with the team.
            Insert("apps", appId, Row(("name", "Owner's app"), ("code", "pgpm.ui([])"), ("settings", new JsonObject())), appBatch),
            Insert("app_shares", appShare, Row(("appId", appId.ToString()), ("groupId", team.ToString()), ("access", "edit")), appBatch),
            // docs/29 §4.1: its storage, a shared entry and the owner's own.
            Insert("app_records", sharedEntry, Row(("appId", appId.ToString()), ("collection", "notes"), ("key", "a"), ("value", "shared"))),
            Insert("app_records", ownEntry, Row(("appId", appId.ToString()), ("userId", owner.ToString()), ("collection", "notes"), ("key", "a"),
                ("value", "own"))),
        ]);
        Assert.IsTrue(created.Arr("results").All(r => r.Str("status") == "accepted"), created["results"]!.ToJsonString());
        await ownerClient.SyncAllAsync();
        var owned = new (string Table, Guid Id)[]
        {
            ("items", idea), ("item_shares", itemShare), ("items", project), ("item_sections", itemSection), ("field_values", value),
            ("milestones", milestone), ("dod_items", dod), ("assignments", assignment), ("item_links", link), ("files", file), ("maps", map),
            ("map_shares", mapShare), ("map_layers", layer), ("map_elements", element), ("files", mapImage), ("saved_views", view),
            ("user_settings", setting), ("persons", person), ("item_sections", projectSection), ("form_requests", request),
            ("status_reports", report), ("comments", comment), ("files", reportFile), ("apps", appId), ("app_shares", appShare), ("app_records", sharedEntry),
            ("app_records", ownEntry),
        };
        var before = await StateAsync(owned);

        var stranger = await UserAsync(app, "stranger");
        var strangerClient = new SyncClient(app.ClientFor(stranger, AllButPersonsAndConfiguration));
        await strangerClient.SyncAllAsync();
        var (myNote, myMap, myLayer) = (Ids.New(), Ids.New(), Ids.New());
        Assert.IsTrue((await strangerClient.SyncAllAsync(
        [
            Insert("items", myNote, Note("Stranger's note")),
            Insert("maps", myMap, Row(("kind", "canvas"), ("name", "Stranger's map"), ("settings", new JsonObject()), ("isTemplate", false))),
            Insert("map_layers", myLayer, Row(("mapId", myMap.ToString()), ("name", "Base"), ("sortOrder", "a0"), ("isVisible", true), ("isLocked", false))),
        ])).Arr("results").All(r => r.Str("status") == "accepted"));

        JsonObject Rev(string table, Guid id) => Patch(table, id, ownerClient.Row(table, id)?.Int("rev") ?? 1, ("x", 0, 1));
        JsonObject PatchOf(string table, Guid id, string key, JsonNode? old, JsonNode? @new) =>
            Patch(table, id, ownerClient.Row(table, id)?.Int("rev") ?? 1, (key, old, @new));
        JsonObject DeleteOf(string table, Guid id) => Delete(table, id, ownerClient.Row(table, id)?.Int("rev") ?? 1, force: true);
        var random = Ids.New();
        var cases = new List<(JsonObject Mutation, string Expected)>
        {
            // [S, ro] tables: no client writes at all.
            (Insert("groups", Ids.New(), Row(("name", "Mine"))), "not_supported"),
            (PatchOf("groups", team, "name", null, "Renamed"), "not_patchable"),
            (DeleteOf("groups", team), "not_supported"),
            (Insert("persons", Ids.New(), Row(("displayName", "Extern"))), "missing_right"),
            (PatchOf("persons", person, "notes", null, "x"), "missing_right"),
            (DeleteOf("persons", person), "missing_right"),
        };
        foreach (var table in new[]
                 {
                     "statuses", "sections", "field_definitions", "project_templates", "template_statuses", "template_sections", "template_field_defaults",
                     "template_milestones", "assignment_roles", "report_types",
                     // doc 20 §6.9: the initiative forms.
                     "initiative_forms", "initiative_form_fields", "initiative_form_shares", "initiative_form_groups",
                     // doc 21 §2.8: the instance's settings.
                     "app_settings",
                 })
        {
            var configId = table switch
            {
                "statuses" => ideaStatus, "sections" => section, "field_definitions" => field.Id, "report_types" => reportType, _ => random,
            };
            cases.Add((Insert(table, Ids.New(), Row(("name", "x"))), "not_supported"));
            cases.Add((PatchOf(table, configId, "name", null, "x"), "not_patchable"));
            cases.Add((DeleteOf(table, configId), "not_supported"));
        }
        cases.AddRange(
        [
            (Insert("saved_views", Ids.New(), Row(("itemType", "idea"), ("name", "Shared"), ("definition", new JsonObject()), ("isShared", true), ("sortOrder", 1))),
                "missing_right"),
            (PatchOf("saved_views", view, "name", "Mine", "Taken"), "missing_access"),
            (DeleteOf("saved_views", view), "missing_access"),
            // A project converted from the owner's idea: the origin must be readable.
            (Insert("items", Ids.New(), Item("project", "Stolen", projectStatus, new JsonObject { ["originItemId"] = idea.ToString() })), "validation_failed"),
            (PatchOf("items", idea, "title", "Owner's idea", "Mine now"), "missing_access"),
            (DeleteOf("items", idea), "missing_access"),
            (Insert("item_shares", Ids.New(), Share(idea, team, "manage")), "missing_access"),
            (PatchOf("item_shares", itemShare, "access", "edit", "manage"), "missing_access"),
            (DeleteOf("item_shares", itemShare), "missing_access"),
            (Insert("maps", Ids.New(), Row(("kind", "canvas"), ("name", "Template"), ("settings", new JsonObject()), ("isTemplate", true))), "missing_right"),
            (PatchOf("maps", map, "name", "Owner's map", "Mine"), "missing_access"),
            (DeleteOf("maps", map), "missing_access"),
            (Insert("map_shares", Ids.New(), Row(("mapId", map.ToString()), ("groupId", team.ToString()), ("access", "manage"))), "missing_access"),
            (PatchOf("map_shares", mapShare, "access", "edit", "manage"), "missing_access"),
            (DeleteOf("map_shares", mapShare), "missing_access"),
            (Insert("files", Ids.New(), Row(("itemId", idea.ToString()), ("purpose", "attachment"), ("fileName", "x.txt"), ("contentType", "text/plain"),
                ("sizeBytes", 3), ("sha256", new string('c', 64)))), "parent_missing"),
            (Insert("files", Ids.New(), Row(("mapId", map.ToString()), ("purpose", "map_image"), ("fileName", "x.png"), ("contentType", "image/png"),
                ("sizeBytes", 3), ("sha256", new string('d', 64)))), "parent_missing"),
            (PatchOf("files", file, "fileName", "plan.txt", "x.txt"), "missing_access"),
            (DeleteOf("files", file), "missing_access"),
            (Insert("item_sections", Ids.New(), Row(("itemId", project.ToString()), ("sectionId", section.ToString()), ("sortOrder", 1))), "parent_missing"),
            (PatchOf("item_sections", itemSection, "sortOrder", 10, 20), "missing_access"),
            (DeleteOf("item_sections", itemSection), "missing_access"),
            // A duplicate pair of a row the stranger can't see: refused before any merge.
            (Insert("field_values", Ids.New(), Row(("itemId", idea.ToString()), ("fieldId", field.Id.ToString()), ("value", "mine"))), "parent_missing"),
            (PatchOf("field_values", value, "value", "secret", "mine"), "missing_access"),
            (PatchOf("field_values", value, "comment", "The secret's source", "Mine"), "missing_access"),
            (Insert("field_values", Ids.New(), Row(("itemId", idea.ToString()), ("fieldId", field.Id.ToString()), ("comment", "Mine"))), "parent_missing"),
            (DeleteOf("field_values", value), "missing_access"),
            (Insert("milestones", Ids.New(), Row(("itemId", project.ToString()), ("kind", "milestone"), ("title", "M"), ("sortOrder", "a1"))), "parent_missing"),
            (PatchOf("milestones", milestone, "title", "G1", "Mine"), "missing_access"),
            (DeleteOf("milestones", milestone), "missing_access"),
            (Insert("dod_items", Ids.New(), Row(("milestoneId", milestone.ToString()), ("text", "X"), ("sortOrder", "a1"))), "parent_missing"),
            (PatchOf("dod_items", dod, "state", "open", "done"), "missing_access"),
            (DeleteOf("dod_items", dod), "missing_access"),
            (Insert("assignments", Ids.New(), Row(("itemId", project.ToString()), ("personId", person.ToString()), ("sortOrder", "a1"))), "parent_missing"),
            (Insert("assignments", Ids.New(), Row(("milestoneId", milestone.ToString()), ("personId", person.ToString()), ("sortOrder", "a1"))), "parent_missing"),
            (PatchOf("assignments", assignment, "role", null, "Sponsor"), "missing_access"),
            (DeleteOf("assignments", assignment), "missing_access"),
            (Insert("form_requests", Ids.New(), Row(("itemId", project.ToString()), ("sectionId", section.ToString()), ("personId", person.ToString()))),
                "parent_missing"),
            (PatchOf("form_requests", request, "state", "open", "submitted"), "missing_access"),
            (PatchOf("form_requests", request, "message", "Mine to fill out", "Mine"), "missing_access"),
            (DeleteOf("form_requests", request), "missing_access"),
            // A link from one's own note to the owner's idea: the target must be readable.
            (Insert("item_links", Ids.New(), Row(("fromItemId", myNote.ToString()), ("toItemId", idea.ToString()), ("relation", "related"))), "parent_missing"),
            (Insert("item_links", Ids.New(), Row(("fromItemId", project.ToString()), ("toItemId", myNote.ToString()), ("relation", "related"))), "parent_missing"),
            (PatchOf("item_links", link, "relation", "related", "depends_on"), "missing_access"),
            (DeleteOf("item_links", link), "missing_access"),
            (Insert("map_layers", Ids.New(), Row(("mapId", map.ToString()), ("name", "Mine"), ("sortOrder", "a1"), ("isVisible", true), ("isLocked", false))),
                "parent_missing"),
            (PatchOf("map_layers", layer, "name", "Base", "Mine"), "missing_access"),
            (DeleteOf("map_layers", layer), "missing_access"),
            (Insert("map_elements", Ids.New(), Row(("mapId", map.ToString()), ("layerId", layer.ToString()), ("kind", "rect"), ("z", "a1"), ("x", 0), ("y", 0),
                ("width", 10), ("height", 10), ("style", new JsonObject()))), "parent_missing"),
            // A card of the owner's idea on one's own map: the item must be readable.
            (Insert("map_elements", Ids.New(), Row(("mapId", myMap.ToString()), ("layerId", myLayer.ToString()), ("kind", "item"), ("z", "a0"), ("x", 0),
                ("y", 0), ("width", 10), ("height", 10), ("style", new JsonObject()), ("itemId", idea.ToString()))), "parent_missing"),
            (Rev("map_elements", element), "missing_access"),
            (DeleteOf("map_elements", element), "missing_access"),
            // doc 16: the owner's status report and its file.
            (Insert("status_reports", Ids.New(), Content.ReportKit.Report(project, reportType, "Mine")), "parent_missing"),
            (PatchOf("status_reports", report, "title", "The owner's report", "Mine"), "missing_access"),
            (DeleteOf("status_reports", report), "missing_access"),
            // doc 32 §4: the owner's comment.
            (Insert("comments", Ids.New(), Row(("itemId", project.ToString()), ("body", "Mine"))), "parent_missing"),
            (PatchOf("comments", comment, "body", "The owner's comment", "Mine"), "missing_access"),
            (DeleteOf("comments", comment), "missing_access"),
            (Insert("files", Ids.New(), Row(("itemId", project.ToString()), ("reportId", report.ToString()), ("purpose", "attachment"), ("fileName", "x.txt"),
                ("contentType", "text/plain"), ("sizeBytes", 3), ("sha256", new string('e', 64)))), "parent_missing"),
            (PatchOf("files", reportFile, "fileName", "r.txt", "x.txt"), "missing_access"),
            (PatchOf("user_settings", setting, "value", new JsonObject { ["sort"] = "title" }, new JsonObject()), "missing_access"),
            (DeleteOf("user_settings", setting), "missing_access"),
            // docs/25 §7.1, §8.2: an app that writes needs its right; the owner's app and its share stay the owner's.
            (Insert("apps", Ids.New(), Row(("name", "Writes"), ("code", ""), ("settings", new JsonObject()), ("write", true))), "missing_right"),
            (PatchOf("apps", appId, "name", "Owner's app", "Mine"), "missing_access"),
            (DeleteOf("apps", appId), "missing_access"),
            (Insert("app_shares", Ids.New(), Row(("appId", appId.ToString()), ("userId", stranger.ToString()), ("access", "manage"))), "missing_access"),
            (PatchOf("app_shares", appShare, "access", "edit", "manage"), "missing_access"),
            (DeleteOf("app_shares", appShare), "missing_access"),
            // docs/29 §5: the storage of an app one can't use, and nobody's own entries but one's own.
            (Insert("app_records", Ids.New(), Row(("appId", appId.ToString()), ("collection", "notes"), ("key", "b"), ("value", 1))), "parent_missing"),
            (Insert("app_records", Ids.New(), Row(("appId", appId.ToString()), ("userId", owner.ToString()), ("collection", "notes"), ("key", "b"),
                ("value", 1))), "missing_access"),
            (PatchOf("app_records", sharedEntry, "value", "shared", "mine"), "missing_access"),
            (PatchOf("app_records", ownEntry, "value", "own", "mine"), "missing_access"),
            (DeleteOf("app_records", sharedEntry), "missing_access"),
            (DeleteOf("app_records", ownEntry), "missing_access"),
        ]);
        var answer = await strangerClient.SyncAllAsync(cases.Select(c => c.Mutation));
        var results = answer.Arr("results");
        var wrong = cases.Select((c, i) => (c, r: results[i]!))
            .Where(x => x.r.Str("status") != "rejected" || x.r.Str("code") != x.c.Expected)
            .Select(x => $"{x.c.Mutation.Str("op")} {x.c.Mutation.Str("table")}: {x.r.Str("status")} {x.r.Str("code")}, expected {x.c.Expected}").ToList();
        Assert.AreEqual("", string.Join("\n", wrong));
        // No refusal hands out the hidden row.
        Assert.IsTrue(results.All(r => r!["current"] is null), "a refusal of a row one can't see carries no current");
        // Every table had its insert, patch and delete.
        var missing = SyncTables.All.Select(t => t.Name).Where(name =>
            new[] { "insert", "patch", "delete" }.Any(op => !cases.Any(c => c.Mutation.Str("table") == name && c.Mutation.Str("op") == op))).ToList();
        CollectionAssert.AreEqual(new[] { "user_settings" }, missing, "every table but user_settings' insert (its own row, below) is covered");

        // A setting with the owner's key is the stranger's own row; the owner's stays as it was.
        var mine = Ids.New();
        var own = await strangerClient.SyncAllAsync([Insert("user_settings", mine, Row(("key", "list.ideas"), ("value", new JsonObject { ["sort"] = "x" })))]);
        Assert.AreEqual("accepted", own.Arr("results").Single().Str("status"));
        Assert.IsNull(own.Arr("results").Single().Str("mergedInto"));

        CollectionAssert.AreEqual(before, await StateAsync(owned), "nothing of the owner's changed");
        await strangerClient.SyncAllAsync();
        var seen = owned.Where(o => strangerClient.Row(o.Table, o.Id) is not null).Select(o => $"{o.Table} {o.Id}").ToList();
        Assert.AreEqual("", string.Join(", ", seen), "the stranger pulls none of the owner's rows, not even the owner's person (docs/18)");
        await using var db = app.NewDb();
        Assert.IsNull(await db.Items.Where(i => i.Id == idea).Select(i => i.ConvertedToItemId).SingleAsync(), "the origin isn't marked converted");
    }

    /// <summary>
    /// docs/18 §3.1: a user's pull holds the persons of their data and no other – assigned to a readable item or its milestone, in
    /// a person field of a visible section, on a readable map, owning or changing a readable item, their own and the manual ones
    /// they created; not those of an unreadable item or map, of a hidden section's field, of an item in the trash, nor the
    /// directory's rest. Reconcile answers by the same rule.
    /// </summary>
    [TestMethod]
    public async Task APullHoldsNoPersonOutsideTheUsersData()
    {
        var team = await GroupAsync(app, "secpersons");
        var insiders = await GroupAsync(app, "secpersons-insiders");
        var owner = await UserAsync(app, "secpersons-owner", team, insiders);
        var user = await UserAsync(app, "secpersons-user", team);
        var otherOwner = await UserAsync(app, "secpersons-other");
        var ownerClient = new SyncClient(app.ClientFor(owner, Everything));
        var otherClient = new SyncClient(app.ClientFor(otherOwner, Everything));
        async Task<Guid> PersonAsync(string name) => await PersonRefsTests.DirectoryPersonAsync(app, $"{name} {Guid.NewGuid():N}");
        var (assigned, onMilestone, inField, onMap, inHiddenField, elsewhere, onForeignMap, inTrash, directory) = (await PersonAsync("Assigned"),
            await PersonAsync("Milestone"), await PersonAsync("Field"), await PersonAsync("Card"), await PersonAsync("Hidden"), await PersonAsync("Elsewhere"),
            await PersonAsync("Foreign card"), await PersonAsync("Trash"), await PersonAsync("Directory"));
        var visibleSection = await SectionAsync(app, ["project"]);
        var hiddenSection = await SectionAsync(app, ["project"], (insiders, SectionAccess.View));
        var field = await FieldAsync(app, visibleSection, FieldType.Person);
        var hiddenField = await FieldAsync(app, hiddenSection, FieldType.Person);
        var status = await StatusAsync(app, ItemType.Project);
        var (project, milestone, map, layer, trashed, foreign, foreignMap, foreignLayer) =
            (Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New());
        var (batch, mapBatch, trashBatch) = (Ids.New(), Ids.New(), Ids.New());
        JsonObject Assign(string key, Guid parent, Guid person) => Row((key, parent.ToString()), ("personId", person.ToString()), ("sortOrder", "a0"));
        JsonObject Card(Guid m, Guid l, Guid person) => Row(("mapId", m.ToString()), ("layerId", l.ToString()), ("kind", "person"), ("z", "a0"), ("x", 0),
            ("y", 0), ("width", 100), ("height", 50), ("style", new JsonObject()), ("personId", person.ToString()));
        JsonObject Layer(Guid m) => Row(("mapId", m.ToString()), ("name", "Base"), ("sortOrder", "a0"), ("isVisible", true), ("isLocked", false));
        var created = await ownerClient.SyncAllAsync(
        [
            Insert("items", project, Item("project", "Shared project", status), batch),
            Insert("item_shares", Ids.New(), Share(project, team, "read"), batch),
            Insert("milestones", milestone, Row(("itemId", project.ToString()), ("kind", "gate"), ("title", "G1"), ("sortOrder", "a0"))),
            Insert("assignments", Ids.New(), Assign("itemId", project, assigned)),
            Insert("assignments", Ids.New(), Assign("milestoneId", milestone, onMilestone)),
            Insert("field_values", Ids.New(), Row(("itemId", project.ToString()), ("fieldId", field.Id.ToString()), ("value", new JsonArray(inField.ToString())))),
            Insert("field_values", Ids.New(), Row(("itemId", project.ToString()), ("fieldId", hiddenField.Id.ToString()),
                ("value", new JsonArray(inHiddenField.ToString())))),
            Insert("maps", map, Row(("kind", "canvas"), ("name", "Shared map"), ("settings", new JsonObject()), ("isTemplate", false)), mapBatch),
            Insert("map_shares", Ids.New(), Row(("mapId", map.ToString()), ("groupId", team.ToString()), ("access", "read")), mapBatch),
            Insert("map_layers", layer, Layer(map)),
            Insert("map_elements", Ids.New(), Card(map, layer, onMap)),
            Insert("items", trashed, Note("Trashed"), trashBatch),
            Insert("item_shares", Ids.New(), Share(trashed, team, "read"), trashBatch),
            Insert("assignments", Ids.New(), Assign("itemId", trashed, inTrash)),
        ]);
        Assert.IsTrue(created.Arr("results").All(r => r.Str("status") == "accepted"), created["results"]!.ToJsonString());
        var foreignAnswer = await otherClient.SyncAllAsync(
        [
            Insert("items", foreign, Note("Not shared")),
            Insert("assignments", Ids.New(), Assign("itemId", foreign, elsewhere)),
            Insert("maps", foreignMap, Row(("kind", "canvas"), ("name", "Not shared"), ("settings", new JsonObject()), ("isTemplate", false))),
            Insert("map_layers", foreignLayer, Layer(foreignMap)),
            Insert("map_elements", Ids.New(), Card(foreignMap, foreignLayer, onForeignMap)),
        ]);
        Assert.IsTrue(foreignAnswer.Arr("results").All(r => r.Str("status") == "accepted"), foreignAnswer["results"]!.ToJsonString());
        await ownerClient.SyncAllAsync();
        await ownerClient.SyncAllAsync([Delete("items", trashed, ownerClient.Row("items", trashed)!.Int("rev"))]);

        var userClient = new SyncClient(app.ClientFor(user, Everything));
        var mine = Ids.New();
        Assert.AreEqual("accepted", (await userClient.SyncAllAsync([Insert("persons", mine, Row(("displayName", "My contact")))])).Arr("results")
            .Single().Str("status"), "a manual person of one's own");
        await userClient.SyncAllAsync();
        var fresh = new SyncClient(app.ClientFor(user, Everything));
        await fresh.SyncAllAsync();
        var (ownerPerson, userPerson, otherPerson) = (await PersonRefsTests.PersonOfAsync(app, owner), await PersonRefsTests.PersonOfAsync(app, user),
            await PersonRefsTests.PersonOfAsync(app, otherOwner));
        var expected = new[] { assigned, onMilestone, inField, onMap, ownerPerson, userPerson, mine }.Select(g => g.ToString()).Order().ToList();
        var all = new[]
        {
            assigned, onMilestone, inField, onMap, inHiddenField, elsewhere, onForeignMap, inTrash, directory, ownerPerson, userPerson, otherPerson, mine,
        };
        var pulled = fresh.Rows("persons").Select(p => p.Str("id")!).ToList();
        var known = all.Select(g => g.ToString()).ToHashSet();
        CollectionAssert.AreEqual(expected, pulled.Where(known.Contains).Order().ToList(), "exactly the persons of the user's data");
        // Other classes share the database: a map template one of them made is the user's data too (everybody reads templates),
        // with its owner's and authors' persons. Nothing else.
        await using (var refs = app.NewDb())
        {
            var onTemplates = (await refs.PersonRefs.Where(r => r.MapId != null && refs.Maps.Any(m => m.Id == r.MapId && m.IsTemplate && !m.Deleted))
                .Select(r => r.PersonId).Distinct().ToListAsync()).Select(g => g.ToString()).ToHashSet();
            var unexplained = pulled.Where(p => !known.Contains(p) && !onTemplates.Contains(p)).ToList();
            Assert.AreEqual("", string.Join(", ", unexplained), "persons outside the user's data");
        }
        using var reconciled = await fresh.Http.PostJsonNodeAsync("/api/v1/persons/reconcile", new JsonObject
        {
            ["have"] = new JsonArray([.. all.Select(g => (JsonNode)g.ToString())]),
            ["need"] = new JsonArray([.. all.Select(g => (JsonNode)g.ToString())]),
        });
        var answer = await reconciled.JsonAsync();
        CollectionAssert.AreEqual(expected, answer.Arr("rows").Select(r => r.Str("id")!).Order().ToList());
        CollectionAssert.AreEquivalent(all.Select(g => g.ToString()).Except(expected).ToList(), answer.Arr("gone").Select(g => g!.GetValue<string>()).ToList());
    }

    /// <summary>
    /// Server-owned columns are the server's whatever an insert sends (docs/03 §11.4): an item's owner, number and conversion, a
    /// person's user and source, a file's status and storage path – a path out of the files folder included.
    /// </summary>
    [TestMethod]
    public async Task AnInsertNeverSetsWhatTheServerOwns()
    {
        var victim = await UserAsync(app, "ownedvictim");
        var user = await UserAsync(app, "owneduser");
        var client = new SyncClient(app.ClientFor(user, Everything));
        var (note, person, file) = (Ids.New(), Ids.New(), Ids.New());
        var answer = await client.SyncAllAsync(
        [
            Insert("items", note, Row(("type", "note"), ("title", "Mine"), ("tags", new JsonArray()), ("ownerUserId", victim.ToString()), ("number", 1),
                ("convertedToItemId", Ids.New().ToString()), ("access", "manage"))),
            Insert("persons", person, Row(("displayName", "Impostor"), ("userId", victim.ToString()), ("source", "microsoft"),
                ("entraObjectId", Ids.New().ToString()))),
            Insert("files", file, Row(("itemId", note.ToString()), ("purpose", "attachment"), ("fileName", "passwd"), ("contentType", "text/plain"),
                ("sizeBytes", 3), ("sha256", new string('f', 64)), ("status", "available"), ("storagePath", "../../../etc/passwd"))),
        ]);
        Assert.IsTrue(answer.Arr("results").All(r => r.Str("status") == "accepted"), answer["results"]!.ToJsonString());
        await using var db = app.NewDb();
        var item = await db.Items.AsNoTracking().SingleAsync(i => i.Id == note);
        Assert.AreEqual(user, item.OwnerUserId);
        Assert.IsNull(item.ConvertedToItemId);
        var stored = await db.Persons.AsNoTracking().SingleAsync(p => p.Id == person);
        Assert.IsNull(stored.UserId);
        Assert.AreEqual(Persons.PersonSource.Manual, stored.Source);
        Assert.IsNull(stored.EntraObjectId);
        var row = await db.Files.AsNoTracking().SingleAsync(f => f.Id == file);
        Assert.AreEqual(Files.FileStatus.Pending, row.Status);
        Assert.IsNull(row.StoragePath);
        using var download = await client.Http.GetAsync($"/api/v1/files/{file}/passwd");
        Assert.AreEqual(HttpStatusCode.NotFound, download.StatusCode);
        // And no patch reaches them.
        var patched = await client.SyncAllAsync([Patch("items", note, 1, ("ownerUserId", user.ToString(), victim.ToString())),
            Patch("files", file, 1, ("storagePath", null, "../x"))]);
        CollectionAssert.AreEqual(new[] { "not_patchable", "not_patchable" }, Codes(patched));
    }

    /// <summary>
    /// An attachment that merely says image/png (its bytes never checked) lends its bytes to attachments only: a cover or an
    /// embedded image of the same bytes needs an upload of its own, which the image check sees (docs/06 S-07).
    /// </summary>
    [TestMethod]
    public async Task AnAttachmentNeverLendsItsBytesToAnImage()
    {
        var client = new SyncClient(app.ClientFor(await UserAsync(app, "fakeimage"), Everything));
        var bytes = "<svg onload=alert(1)>"u8.ToArray();
        var sha = Convert.ToHexStringLower(System.Security.Cryptography.SHA256.HashData(bytes));
        JsonObject File(Guid item, string purpose, string name) => Row(("itemId", item.ToString()), ("purpose", purpose), ("fileName", name),
            ("contentType", "image/png"), ("sizeBytes", bytes.Length), ("sha256", sha));
        var (note, attachment, copy, cover, embedded) = (Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New());
        await client.SyncAllAsync([Insert("items", note, Note("Fake image")), Insert("files", attachment, File(note, "attachment", "x.png"))]);
        (await client.Http.PutAsync($"/api/v1/files/{attachment}/chunks/0", new ByteArrayContent(bytes))).Dispose();
        using (var committed = await client.Http.PostJsonNodeAsync($"/api/v1/files/{attachment}/commit",
                   new JsonObject { ["sha256"] = sha, ["size"] = bytes.Length }))
        {
            Assert.AreEqual(HttpStatusCode.OK, committed.StatusCode, await committed.Content.ReadAsStringAsync());
        }
        await client.SyncAllAsync([Insert("files", copy, File(note, "attachment", "y.png")), Insert("files", cover, File(note, "cover", "c.png")),
            Insert("files", embedded, File(note, "embedded", "e.png"))]);
        Assert.AreEqual("available", client.Row("files", copy).Str("status"), "attachments share");
        Assert.AreEqual("pending", client.Row("files", cover).Str("status"));
        Assert.AreEqual("pending", client.Row("files", embedded).Str("status"));
    }

    /// <summary>Each row's rev and deleted flag, as the database has them.</summary>
    private static async Task<List<string>> StateAsync(IEnumerable<(string Table, Guid Id)> rows)
    {
        await using var db = app.NewDb();
        var state = new List<string>();
        foreach (var (table, id) in rows)
        {
            var row = await SyncTables.Get(table).FindAsync(db, id, CancellationToken.None);
            state.Add($"{table} {id}: rev {row?.Rev} deleted {row?.Deleted}");
        }
        return state;
    }

    /// <summary>
    /// A section only the board may view (docs/02 §7.3): its item sections, values, field definitions and template defaults never
    /// reach a colleague who reads the idea – not by the pull, not by the History (docs/06 S-01): neither the section's name, a
    /// field's label nor an option's label is in it – and do reach a board member. A link to an item the colleague can't read
    /// names no title in their History (docs/11 §4).
    /// </summary>
    [TestMethod]
    public async Task AHiddenSectionNeverReachesOthersByPullOrHistory()
    {
        var team = await GroupAsync(app, "hidteam");
        var board = await GroupAsync(app, "hidboard");
        var owner = await UserAsync(app, "hidowner", team);
        var colleague = await UserAsync(app, "hidcolleague", team);
        var member = await UserAsync(app, "hidmember", team, board);
        var hidden = await SectionAsync(app, ["idea", "project"], (board, SectionAccess.View));
        var open = await SectionAsync(app, ["idea"]);
        var secret = await FieldAsync(app, hidden, FieldType.Text, new JsonObject { ["allowComment"] = true });
        var visible = await FieldAsync(app, open, FieldType.Text);
        var stamp = Tag();
        var verdict = await FieldAsync(app, hidden, FieldType.Select, new JsonObject
        {
            ["options"] = new JsonArray(new JsonObject { ["id"] = "o1", ["label"] = $"Unacceptable {stamp}" }, new JsonObject { ["id"] = "o2", ["label"] = $"Fine {stamp}" }),
        });
        var template = await TemplateAsync(app);
        string hiddenName;
        await using (var db = app.NewDb())
        {
            db.TemplateFieldDefaults.Add(new TemplateFieldDefaultEntity { Id = Ids.New(), TemplateId = template, FieldId = secret.Id, Value = "\"default\"" });
            (await db.FieldDefinitions.SingleAsync(f => f.Id == verdict.Id)).Label = $"Board verdict {stamp}";
            hiddenName = (await db.Sections.SingleAsync(s => s.Id == hidden)).Name;
            await db.SaveChangesAsync();
        }
        var ownerClient = new SyncClient(app.ClientFor(owner, Everything));
        var memberClient = new SyncClient(app.ClientFor(member, Everything));
        var colleagueClient = new SyncClient(app.ClientFor(colleague, Everything));
        var (idea, hiddenSection, hiddenValue, openValue, target) = (Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New());
        var batch = Ids.New();
        await ownerClient.SyncAllAsync([Insert("items", idea, Item("idea", "Assessed", await StatusAsync(app, ItemType.Idea)), batch),
            Insert("item_shares", Ids.New(), Share(idea, team, "edit"), batch),
            Insert("field_values", openValue, Row(("itemId", idea.ToString()), ("fieldId", visible.Id.ToString()), ("value", "open"))),
            Insert("items", target, Note($"Owner's private plan {stamp}")),
            Insert("item_links", Ids.New(), Row(("fromItemId", idea.ToString()), ("toItemId", target.ToString()), ("relation", "related")))]);
        var byMember = await memberClient.SyncAllAsync(
        [
            Insert("item_sections", hiddenSection, Row(("itemId", idea.ToString()), ("sectionId", hidden.ToString()), ("sortOrder", 10))),
            Insert("field_values", hiddenValue, Row(("itemId", idea.ToString()), ("fieldId", secret.Id.ToString()), ("value", "Compliance: high risk"),
                ("comment", "Per the legal opinion"))),
            Insert("field_values", Ids.New(), Row(("itemId", idea.ToString()), ("fieldId", verdict.Id.ToString()), ("value", "o1"))),
        ]);
        Assert.IsTrue(byMember.Arr("results").All(r => r.Str("status") == "accepted"), byMember["results"]!.ToJsonString());
        // The colleague may edit the idea, not see the section: a value pushed into it is refused as if the field didn't exist.
        var refused = await colleagueClient.SyncAllAsync([Insert("field_values", Ids.New(), Row(("itemId", idea.ToString()), ("fieldId", secret.Id.ToString()),
            ("value", "guess")))]);
        Assert.AreEqual("parent_missing", Codes(refused)[0]);
        await memberClient.SyncAllAsync([Patch("field_values", hiddenValue, 1, ("value", "Compliance: high risk", "Compliance: limited risk"))]);
        // Its comment (docs/08 §4) is hidden as its value is: a change of it alone included.
        await memberClient.SyncAllAsync([Patch("field_values", hiddenValue, 2, ("comment", "Per the legal opinion", "Per the second legal opinion"))]);

        await colleagueClient.SyncAllAsync();
        await memberClient.SyncAllAsync();
        Assert.IsNotNull(colleagueClient.Row("items", idea));
        Assert.IsNotNull(colleagueClient.Row("field_values", openValue));
        Assert.IsNull(colleagueClient.Row("item_sections", hiddenSection));
        Assert.IsNull(colleagueClient.Row("field_values", hiddenValue));
        Assert.IsNull(colleagueClient.Row("sections", hidden));
        Assert.IsNull(colleagueClient.Row("field_definitions", secret.Id));
        Assert.IsFalse(colleagueClient.Rows("template_field_defaults").Any(d => d.Str("fieldId") == secret.Id.ToString()));
        Assert.IsNotNull(memberClient.Row("item_sections", hiddenSection));
        Assert.AreEqual("Compliance: limited risk", memberClient.Row("field_values", hiddenValue).Str("value"));
        Assert.AreEqual("Per the second legal opinion", memberClient.Row("field_values", hiddenValue).Str("comment"));
        Assert.IsTrue(memberClient.Rows("template_field_defaults").Any(d => d.Str("fieldId") == secret.Id.ToString()));

        async Task<string> HistoryAsync(SyncClient client)
        {
            using var response = await client.Http.GetAsync($"/api/v1/history?itemId={idea}&pageSize=200");
            Assert.AreEqual(HttpStatusCode.OK, response.StatusCode);
            return await response.Content.ReadAsStringAsync();
        }
        var theirs = await HistoryAsync(colleagueClient);
        Assert.DoesNotContain("high risk", theirs);
        Assert.DoesNotContain("limited risk", theirs);
        Assert.DoesNotContain("legal opinion", theirs);
        Assert.DoesNotContain(hiddenSection.ToString(), theirs);
        Assert.DoesNotContain(hiddenValue.ToString(), theirs);
        Assert.DoesNotContain(hiddenName, theirs, "the hidden section's name");
        Assert.DoesNotContain($"Board verdict {stamp}", theirs, "the hidden field's label");
        Assert.DoesNotContain($"Unacceptable {stamp}", theirs, "an option's label");
        Assert.DoesNotContain($"Fine {stamp}", theirs, "an option's label");
        Assert.DoesNotContain($"Owner's private plan {stamp}", theirs, "a restricted link target's title");
        StringAssert.Contains(theirs, "related to a restricted item");
        StringAssert.Contains(theirs, openValue.ToString(), "the visible section's values stay in the History");
        var boards = await HistoryAsync(memberClient);
        StringAssert.Contains(boards, "limited risk");
        StringAssert.Contains(boards, "second legal opinion");
        StringAssert.Contains(boards, hiddenSection.ToString());
        StringAssert.Contains(boards, $"{hiddenName} › Board verdict {stamp}");
        StringAssert.Contains(boards, $"Unacceptable {stamp}", "the field's options come with its value");
        var admins = await HistoryAsync(new SyncClient(app.Client(TestUsers.Admin)));
        StringAssert.Contains(admins, "limited risk");
        StringAssert.Contains(admins, $"Owner's private plan {stamp}", "an admin reads every item");

        // The overview (the timeline and the Who filter) has the same visibility.
        using var overview = await colleagueClient.Http.GetAsync($"/api/v1/history/overview?itemId={idea}");
        var text = await overview.Content.ReadAsStringAsync();
        Assert.AreEqual(HttpStatusCode.OK, overview.StatusCode, text);
        Assert.DoesNotContain(hiddenName, text);
    }

    /// <summary>
    /// A user who only reads an idea never patches it through a duplicate pair: the insert of an existing (item, field), (item,
    /// section) or (item, person) is refused before it would merge (docs/03 §11.5).
    /// </summary>
    [TestMethod]
    public async Task ADuplicatePairNeverPatchesARowTheUserMayNotEdit()
    {
        var team = await GroupAsync(app, "dupteam");
        var owner = await UserAsync(app, "dupowner", team);
        var reader = await UserAsync(app, "dupreader", team);
        var ownerClient = new SyncClient(app.ClientFor(owner, Everything));
        var readerClient = new SyncClient(app.ClientFor(reader, Everything));
        await ownerClient.SyncAllAsync();
        var person = ownerClient.Rows("persons").Single(p => p.Str("userId") == owner.ToString()).Str("id")!;
        var section = await SectionAsync(app, ["idea"]);
        var field = await FieldAsync(app, section, FieldType.Text);
        var (idea, value) = (Ids.New(), Ids.New());
        var batch = Ids.New();
        await ownerClient.SyncAllAsync(
        [
            Insert("items", idea, Item("idea", "Read only", await StatusAsync(app, ItemType.Idea)), batch),
            Insert("item_shares", Ids.New(), Share(idea, team, "read"), batch),
            Insert("item_sections", Ids.New(), Row(("itemId", idea.ToString()), ("sectionId", section.ToString()), ("sortOrder", 10))),
            Insert("field_values", value, Row(("itemId", idea.ToString()), ("fieldId", field.Id.ToString()), ("value", "owner's"))),
            Insert("assignments", Ids.New(), Row(("itemId", idea.ToString()), ("personId", person), ("role", "Owner"), ("sortOrder", "a0"))),
        ]);
        await readerClient.SyncAllAsync();
        Assert.AreEqual("read", readerClient.Row("items", idea).Str("access"));
        var answer = await readerClient.SyncAllAsync(
        [
            Insert("field_values", Ids.New(), Row(("itemId", idea.ToString()), ("fieldId", field.Id.ToString()), ("value", "reader's"))),
            Insert("item_sections", Ids.New(), Row(("itemId", idea.ToString()), ("sectionId", section.ToString()), ("sortOrder", 1))),
            Insert("assignments", Ids.New(), Row(("itemId", idea.ToString()), ("personId", person), ("role", "Reader"), ("sortOrder", "a1"))),
            Insert("item_links", Ids.New(), Row(("fromItemId", idea.ToString()), ("toItemId", idea.ToString()), ("relation", "related"))),
        ]);
        CollectionAssert.AreEqual(new[] { "missing_access", "missing_access", "missing_access", "missing_access" }, Codes(answer),
            answer["results"]!.ToJsonString());
        await using var db = app.NewDb();
        Assert.AreEqual("\"owner's\"", await db.FieldValues.Where(v => v.Id == value).Select(v => v.Value).SingleAsync());
        Assert.AreEqual(1, await db.FieldValues.Where(v => v.Id == value).Select(v => v.Rev).SingleAsync());
        Assert.AreEqual("Owner", await db.Assignments.Where(a => a.ItemId == idea).Select(a => a.Role).SingleAsync());
    }

    /// <summary>
    /// The Trash and the History of a foreign item, and its files: a stranger lists none of it, restores and purges nothing, reads
    /// no History, downloads, uploads and commits nothing (404: the file doesn't exist for them). Another user's deleted setting
    /// isn't theirs to restore either (docs/06 S-05).
    /// </summary>
    [TestMethod]
    public async Task TheTrashHistoryAndFilesOfForeignItemsAreRefused()
    {
        var owner = await UserAsync(app, "trashowner");
        var ownerClient = new SyncClient(app.ClientFor(owner, Everything));
        var strangerClient = new SyncClient(app.ClientFor(await UserAsync(app, "trashstranger"), Everything));
        var (note, map, file, setting) = (Ids.New(), Ids.New(), Ids.New(), Ids.New());
        var bytes = "abc"u8.ToArray();
        await ownerClient.SyncAllAsync(
        [
            Insert("items", note, Note("Foreign")),
            Insert("maps", map, Row(("kind", "canvas"), ("name", "Foreign map"), ("settings", new JsonObject()), ("isTemplate", false))),
            Insert("files", file, Row(("itemId", note.ToString()), ("purpose", "attachment"), ("fileName", "a.txt"), ("contentType", "text/plain"),
                ("sizeBytes", bytes.Length), ("sha256", Convert.ToHexStringLower(System.Security.Cryptography.SHA256.HashData(bytes))))),
            Insert("user_settings", setting, Row(("key", "theme"), ("value", "dark"))),
        ]);
        using (var chunk = await ownerClient.Http.PutAsync($"/api/v1/files/{file}/chunks/0", new ByteArrayContent(bytes)))
        {
            Assert.AreEqual(HttpStatusCode.OK, chunk.StatusCode);
        }
        using (var stolen = await strangerClient.Http.PostJsonNodeAsync($"/api/v1/files/{file}/commit",
                   new JsonObject { ["sha256"] = Convert.ToHexStringLower(System.Security.Cryptography.SHA256.HashData(bytes)), ["size"] = bytes.Length }))
        {
            Assert.AreEqual(HttpStatusCode.NotFound, stolen.StatusCode, "another user's upload isn't committed by a stranger");
        }
        using (var restart = await strangerClient.Http.PutAsync($"/api/v1/files/{file}/chunks/0", new ByteArrayContent(bytes)))
        {
            Assert.AreEqual(HttpStatusCode.NotFound, restart.StatusCode);
        }
        using (var committed = await ownerClient.Http.PostJsonNodeAsync($"/api/v1/files/{file}/commit",
                   new JsonObject { ["sha256"] = Convert.ToHexStringLower(System.Security.Cryptography.SHA256.HashData(bytes)), ["size"] = bytes.Length }))
        {
            Assert.AreEqual(HttpStatusCode.OK, committed.StatusCode, await committed.Content.ReadAsStringAsync());
        }
        using (var download = await strangerClient.Http.GetAsync($"/api/v1/files/{file}/a.txt"))
        {
            Assert.AreEqual(HttpStatusCode.NotFound, download.StatusCode);
        }
        using (var history = await strangerClient.Http.GetAsync($"/api/v1/history?itemId={note}"))
        {
            Assert.AreEqual(HttpStatusCode.Forbidden, history.StatusCode);
        }

        await ownerClient.SyncAllAsync([Delete("items", note, 1), Delete("maps", map, 1), Delete("user_settings", setting, 1)]);
        await using var db = app.NewDb();
        var batches = await db.DeleteBatches.AsNoTracking().Where(b => b.RootId == note || b.RootId == map || b.RootId == setting)
            .ToDictionaryAsync(b => b.RootId, b => b.Id);
        Assert.HasCount(3, batches);
        var trash = await (await strangerClient.Http.GetAsync("/api/v1/trash?pageSize=200")).JsonAsync();
        Assert.IsFalse(trash.Arr("items").Any(e => e.Str("rootId") == note.ToString() || e.Str("rootId") == map.ToString()));
        foreach (var (root, batch) in batches)
        {
            using var restore = await strangerClient.Http.PostEmptyAsync($"/api/v1/trash/{batch}/restore");
            Assert.AreEqual(HttpStatusCode.Forbidden, restore.StatusCode, $"restore of {root}");
            using var purge = await strangerClient.Http.DeleteAsync($"/api/v1/trash/{batch}");
            Assert.AreEqual(HttpStatusCode.Forbidden, purge.StatusCode, "purging is the admins'");
        }
        Assert.IsTrue(await db.Items.AnyAsync(i => i.Id == note && i.Deleted));
        Assert.IsTrue(await db.UserSettings.AnyAsync(s => s.Id == setting && s.Deleted), "another user's setting stays deleted");
        // The owner restores their own setting.
        using var mine = await ownerClient.Http.PostEmptyAsync($"/api/v1/trash/{batches[setting]}/restore");
        Assert.AreEqual(HttpStatusCode.OK, mine.StatusCode);
    }

    // --- confidentiality levels (docs/14 §2.4, §7): one test per channel -------------------------------------------------

    /// <summary>
    /// A Confidential section (level 2) on an idea of a team: a value with its comment, a Markdown value showing an embedded
    /// image of the section (uploaded), and the image's row – each with the marker. In the team: a member cleared for level 2
    /// (the staff group's clearance) and one who isn't; both in Members (MCP: Use).
    /// </summary>
    private sealed record Leveled(Guid Team, Guid Staff, Guid Cleared, Guid Uncleared, Guid Section, string SectionName, (Guid Id, string Key) Secret,
        Guid Idea, Guid ItemSection, Guid Value, Guid File, string Marker, SyncClient ClearedClient, SyncClient UnclearedClient);

    private static async Task<Leveled> LeveledAsync(string prefix)
    {
        var team = await GroupAsync(app, $"{prefix}team");
        var staff = await GroupAsync(app, $"{prefix}staff");
        await ClearanceAsync(app, staff, Confidentiality.Confidential);
        var cleared = await UserAsync(app, $"{prefix}cleared", GroupEntity.MembersId, team, staff);
        var uncleared = await UserAsync(app, $"{prefix}uncleared", GroupEntity.MembersId, team);
        var section = await SectionAsync(app, ["idea", "project"]);
        await LevelAsync(app, section, Confidentiality.Confidential);
        var marker = $"Marker{Tag()}";
        var secret = await FieldAsync(app, section, FieldType.Text, new JsonObject { ["allowComment"] = true });
        var notes = await FieldAsync(app, section, FieldType.Markdown);
        string sectionName;
        await using (var db = app.NewDb())
        {
            sectionName = (await db.Sections.SingleAsync(s => s.Id == section)).Name;
            (await db.FieldDefinitions.SingleAsync(f => f.Id == secret.Id)).Label = $"Verdict {marker}";
            await db.SaveChangesAsync();
        }
        var clearedClient = new SyncClient(app.ClientFor(cleared, Everything));
        var unclearedClient = new SyncClient(app.ClientFor(uncleared, Everything));
        var (idea, itemSection, value, file) = (Ids.New(), Ids.New(), Ids.New(), Ids.New());
        var png = Content.FileTests.Png();
        var sha = Convert.ToHexStringLower(System.Security.Cryptography.SHA256.HashData(png));
        var batch = Ids.New();
        var answer = await clearedClient.SyncAllAsync(
        [
            Insert("items", idea, Item("idea", "Assessed", await StatusAsync(app, ItemType.Idea)), batch),
            Insert("item_shares", Ids.New(), Share(idea, team, "edit"), batch),
            Insert("item_sections", itemSection, Row(("itemId", idea.ToString()), ("sectionId", section.ToString()), ("sortOrder", 10))),
            Insert("field_values", value, Row(("itemId", idea.ToString()), ("fieldId", secret.Id.ToString()), ("value", $"{marker} value"),
                ("comment", $"{marker} comment"))),
            Insert("files", file, Row(("itemId", idea.ToString()), ("sectionId", section.ToString()), ("purpose", "embedded"), ("fileName", $"{marker}.png"),
                ("contentType", "image/png"), ("sizeBytes", png.Length), ("sha256", sha))),
            Insert("field_values", Ids.New(), Row(("itemId", idea.ToString()), ("fieldId", notes.Id.ToString()),
                ("value", $"{marker} text ![image](/api/v1/files/{file}/{marker}.png)"))),
        ]);
        Assert.IsTrue(answer.Arr("results").All(r => r.Str("status") == "accepted"), answer["results"]!.ToJsonString());
        using (var chunk = await clearedClient.Http.PutAsync($"/api/v1/files/{file}/chunks/0", new ByteArrayContent(png)))
        {
            Assert.AreEqual(HttpStatusCode.OK, chunk.StatusCode, await chunk.Content.ReadAsStringAsync());
        }
        using (var commit = await clearedClient.Http.PostJsonNodeAsync($"/api/v1/files/{file}/commit", new JsonObject { ["sha256"] = sha, ["size"] = png.Length }))
        {
            Assert.AreEqual(HttpStatusCode.OK, commit.StatusCode, await commit.Content.ReadAsStringAsync());
        }
        return new Leveled(team, staff, cleared, uncleared, section, sectionName, secret, idea, itemSection, value, file, marker, clearedClient, unclearedClient);
    }

    /// <summary>Nothing of a level-2 section in what a clearance-1 user's device pulls, and nothing pushed into it; the cleared one gets it all.</summary>
    [TestMethod]
    public async Task ALevelNeverReachesTheUnclearedByPull()
    {
        var l = await LeveledAsync("lvpull");
        await l.UnclearedClient.SyncAllAsync();
        await l.ClearedClient.SyncAllAsync();
        Assert.IsNotNull(l.UnclearedClient.Row("items", l.Idea), "the item itself isn't covered by the level");
        Assert.IsNull(l.UnclearedClient.Row("sections", l.Section));
        Assert.IsNull(l.UnclearedClient.Row("field_definitions", l.Secret.Id));
        Assert.IsNull(l.UnclearedClient.Row("item_sections", l.ItemSection));
        Assert.IsNull(l.UnclearedClient.Row("field_values", l.Value));
        Assert.IsNull(l.UnclearedClient.Row("files", l.File), "a section's embedded image (gap 2)");
        var theirs = JsonSerializer.Serialize(l.UnclearedClient.Store);
        Assert.DoesNotContain(l.Marker, theirs);
        Assert.DoesNotContain(l.SectionName, theirs);
        Assert.DoesNotContain(l.Secret.Key, theirs);
        Assert.IsFalse(l.UnclearedClient.Rows("groups").Any(g => g.ContainsKey("clearance")), "group clearances are never delivered");
        Assert.AreEqual(Confidentiality.Confidential, (short)l.ClearedClient.Row("sections", l.Section)!.Int("level"));
        Assert.AreEqual(l.Section.ToString(), l.ClearedClient.Row("files", l.File).Str("sectionId"));
        Assert.IsNotNull(l.ClearedClient.Row("field_values", l.Value));

        // Pushed into it, as if it didn't exist: a value, an image of the section, the section on another item.
        var note = Ids.New();
        var refused = await l.UnclearedClient.SyncAllAsync(
        [
            Insert("field_values", Ids.New(), Row(("itemId", l.Idea.ToString()), ("fieldId", l.Secret.Id.ToString()), ("value", "guess"))),
            Insert("files", Ids.New(), Row(("itemId", l.Idea.ToString()), ("sectionId", l.Section.ToString()), ("purpose", "embedded"), ("fileName", "a.png"),
                ("contentType", "image/png"), ("sizeBytes", 10), ("sha256", new string('a', 64)))),
            Insert("item_sections", Ids.New(), Row(("itemId", l.Idea.ToString()), ("sectionId", l.Section.ToString()), ("sortOrder", 20))),
            Insert("items", note, Note("Mine")),
            Patch("field_values", l.Value, 1, ("value", $"{l.Marker} value", "changed")),
        ]);
        CollectionAssert.AreEqual(new[] { "parent_missing", "parent_missing", "parent_missing", "accepted", "missing_access" }, Codes(refused));
    }

    private static async Task<string> HistoryTextAsync(SyncClient client, Guid item)
    {
        using var response = await client.Http.GetAsync($"/api/v1/history?itemId={item}&pageSize=200");
        Assert.AreEqual(HttpStatusCode.OK, response.StatusCode);
        return await response.Content.ReadAsStringAsync();
    }

    /// <summary>The History of the item: no entry of the section, its values, comments or image for the uncleared user.</summary>
    [TestMethod]
    public async Task ALevelNeverReachesTheUnclearedByHistory()
    {
        var l = await LeveledAsync("lvhist");
        var theirs = await HistoryTextAsync(l.UnclearedClient, l.Idea);
        Assert.DoesNotContain(l.Marker, theirs);
        Assert.DoesNotContain(l.SectionName, theirs);
        Assert.DoesNotContain(l.File.ToString(), theirs);
        Assert.DoesNotContain(l.ItemSection.ToString(), theirs);
        Assert.DoesNotContain(l.Value.ToString(), theirs);
        Assert.DoesNotContain("section", theirs, "no count of sections either");
        var mine = await HistoryTextAsync(l.ClearedClient, l.Idea);
        StringAssert.Contains(mine, $"{l.Marker} value");
        StringAssert.Contains(mine, $"{l.Marker} comment");
        StringAssert.Contains(mine, $"{l.Marker}.png");
        StringAssert.Contains(mine, $"{l.SectionName} › Verdict {l.Marker}");
        using var overview = await l.UnclearedClient.Http.GetAsync($"/api/v1/history/overview?itemId={l.Idea}");
        Assert.DoesNotContain(l.Marker, await overview.Content.ReadAsStringAsync());
    }

    /// <summary>MCP: what the uncleared user's token reads has nothing of the section; the cleared user's token reads it (no cap, decision #8).</summary>
    [TestMethod]
    public async Task ALevelNeverReachesTheUnclearedByMcp()
    {
        var l = await LeveledAsync("lvmcp");
        async Task<string> ReadAsync(Guid user)
        {
            await McpKit.SecondFactorAsync(app, user);
            var token = (await McpKit.TurnOnAsync(app, user, "read")).Value!;
            await using var client = await McpKit.ClientAsync(app, token);
            var item = await McpKit.OkAsync(client, "get_item", new { id = l.Idea.ToString() });
            var config = await McpKit.OkAsync(client, "list_config");
            var history = await McpKit.OkAsync(client, "get_history", new { id = l.Idea.ToString() });
            var found = await McpKit.OkAsync(client, "search_items", new { text = l.Marker });
            return string.Join("\n", item.GetRawText(), config.GetRawText(), history.GetRawText(), found.GetRawText());
        }
        var theirs = await ReadAsync(l.Uncleared);
        Assert.DoesNotContain(l.Marker, theirs);
        Assert.DoesNotContain(l.SectionName, theirs);
        Assert.DoesNotContain(l.Secret.Key, theirs);
        Assert.DoesNotContain("\"level\"", theirs, "levels only to configuration managers");
        var mine = await ReadAsync(l.Cleared);
        StringAssert.Contains(mine, $"{l.Marker} value");
        StringAssert.Contains(mine, l.SectionName);
    }

    /// <summary>The section's image: not downloaded, not renamed, its bytes not lent to a copy – as if it didn't exist.</summary>
    [TestMethod]
    public async Task ALevelNeverReachesTheUnclearedByFiles()
    {
        var l = await LeveledAsync("lvfile");
        await l.ClearedClient.SyncAllAsync();
        var stored = l.ClearedClient.Row("files", l.File)!;
        using (var download = await l.UnclearedClient.Http.GetAsync($"/api/v1/files/{l.File}/x.png"))
        {
            Assert.AreEqual(HttpStatusCode.NotFound, download.StatusCode);
        }
        using (var own = await l.ClearedClient.Http.GetAsync($"/api/v1/files/{l.File}/x.png"))
        {
            Assert.AreEqual(HttpStatusCode.OK, own.StatusCode);
        }
        var (note, copy) = (Ids.New(), Ids.New());
        var answer = await l.UnclearedClient.SyncAllAsync(
        [
            Insert("items", note, Note("Mine")),
            Insert("files", copy, Row(("itemId", note.ToString()), ("purpose", "embedded"), ("fileName", "copy.png"), ("contentType", "image/png"),
                ("sizeBytes", stored.Long("sizeBytes")), ("sha256", stored.Str("sha256")))),
            Patch("files", l.File, stored.Int("rev"), ("fileName", stored.Str("fileName"), "renamed.png")),
        ]);
        CollectionAssert.AreEqual(new[] { "accepted", "accepted", "missing_access" }, Codes(answer));
        Assert.AreEqual("pending", l.UnclearedClient.Row("files", copy).Str("status"), "the hidden image's bytes are not lent");
    }

    /// <summary>"… is editing" on the section's field (its value or its comment) reaches only who sees the field (gap 3).</summary>
    [TestMethod]
    public async Task ALevelNeverReachesTheUnclearedByPresence()
    {
        var l = await LeveledAsync("lvlive");
        await l.UnclearedClient.SyncAllAsync();
        await l.ClearedClient.SyncAllAsync();
        var other = await UserAsync(app, "lvlivepeer", l.Team, l.Staff);
        var otherClient = new SyncClient(app.ClientFor(other, Everything));
        await otherClient.SyncAllAsync();
        async Task<LiveSocket> LiveAsync(SyncClient client, Guid user)
        {
            var socket = await LiveSocket.WelcomedAsync(app, user, client, Everything);
            return socket;
        }
        await using var theirs = await LiveAsync(l.UnclearedClient, l.Uncleared);
        await using var peers = await LiveAsync(otherClient, other);
        foreach (var target in new[] { $"field:{l.Secret.Key}", $"comment:{l.Secret.Key}", "description" })
        {
            using var started = await l.ClearedClient.Http.PostJsonNodeAsync("/api/v1/editing", new JsonObject { ["itemId"] = l.Idea.ToString(), ["target"] = target });
            Assert.AreEqual(HttpStatusCode.NoContent, started.StatusCode);
        }
        var wait = TimeSpan.FromSeconds(10);
        Assert.IsNotNull(await theirs.WaitForAsync(m => m.Str("type") == "editing" && m.Str("target") == "description", wait));
        Assert.IsNull(await theirs.WaitForAsync(m => m.Str("type") == "editing" && m.Str("target") != "description", TimeSpan.FromSeconds(1)));
        Assert.IsNotNull(await peers.WaitForAsync(m => m.Str("type") == "editing" && m.Str("target") == $"comment:{l.Secret.Key}", wait),
            "a cleared reader hears of it");
        // A connection opened afterwards hears of the editors still open: the same rule.
        await using var later = await LiveAsync(l.UnclearedClient, l.Uncleared);
        Assert.IsNotNull(await later.WaitForAsync(m => m.Str("type") == "editing" && m.Str("target") == "description", wait));
        Assert.IsNull(await later.WaitForAsync(m => m.Str("type") == "editing" && m.Str("target") != "description", TimeSpan.FromSeconds(1)));
    }

    /// <summary>
    /// The MCP log (S-19): a call of the cleared user keeps its clearance; to a viewer with <i>MCP: View</i> cleared lower its
    /// arguments, result and changes are withheld and its summary too, and a search never finds it by them.
    /// </summary>
    [TestMethod]
    public async Task ALevelNeverReachesTheUnclearedByTheMcpLog()
    {
        var l = await LeveledAsync("lvlog");
        await McpKit.SecondFactorAsync(app, l.Cleared);
        var token = (await McpKit.TurnOnAsync(app, l.Cleared, "write")).Value!;
        await using (var client = await McpKit.ClientAsync(app, token))
        {
            await McpKit.OkAsync(client, "get_item", new { id = l.Idea.ToString() });
            await McpKit.OkAsync(client, "update_item", new { id = l.Idea.ToString(), fields = new Dictionary<string, object> { [l.Secret.Key] = $"{l.Marker} new" } });
        }
        await using (var db = app.NewDb())
        {
            Assert.IsTrue(await db.McpLog.Where(e => e.UserId == l.Cleared && e.Method == "tools/call").AllAsync(e => e.Clearance == Confidentiality.Confidential));
        }
        var auditor = app.ClientFor(await UserAsync(app, "lvlogauditor"), "Mcp:View");
        var cleared = app.ClientFor(await UserAsync(app, "lvlogcleared", l.Staff), "Mcp:View");
        var page = await (await auditor.GetAsync($"/api/v1/mcp/log?userId={l.Cleared}")).JsonAsync();
        var calls = page.Arr("items").Where(i => i.Str("method") == "tools/call").ToList();
        Assert.HasCount(2, calls);
        Assert.IsTrue(calls.All(i => i.Str("summary") == Api.V1.McpAdminController.WithheldSummary));
        var searched = await (await auditor.GetAsync($"/api/v1/mcp/log?userId={l.Cleared}&search={l.Secret.Key[2..]}")).JsonAsync();
        Assert.IsEmpty(searched.Arr("items"), "never found by what it withholds");
        foreach (var entry in calls)
        {
            var detail = await (await auditor.GetAsync($"/api/v1/mcp/log/{entry.Long("id")}")).JsonAsync();
            Assert.IsTrue(detail.Bool("withheld"));
            Assert.DoesNotContain(l.Marker, detail.ToJsonString());
            Assert.DoesNotContain(l.Secret.Key, detail.ToJsonString());
            var full = await (await cleared.GetAsync($"/api/v1/mcp/log/{entry.Long("id")}")).JsonAsync();
            Assert.IsFalse(full.Bool("withheld"));
            Assert.IsNotNull(full.Str("result"));
        }
        var shown = await (await cleared.GetAsync($"/api/v1/mcp/log?userId={l.Cleared}&search={l.Secret.Key[2..]}")).JsonAsync();
        Assert.HasCount(1, shown.Arr("items"), "the update's summary names the field");
    }
}
