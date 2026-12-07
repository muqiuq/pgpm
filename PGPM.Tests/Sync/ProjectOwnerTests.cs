using System.Net;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.Extensions.DependencyInjection;
using PGPM.Audit;
using PGPM.Auth;
using PGPM.Config;
using PGPM.Data;
using PGPM.Items;
using PGPM.Lib.Helper;
using PGPM.Persons;
using PGPM.Sharing;
using PGPM.Sync;
using PGPM.Sync.History;
using static PGPM.Tests.Content.ContentKit;
using static PGPM.Tests.Sync.SyncKit;

namespace PGPM.Tests.Sync;

/// <summary>
/// Project owners (doc 15): the <i>report</i> level, roles that grant access – the access matrix, what <i>report</i> may
/// write (enumerated over <see cref="SyncTables.All"/>), the assign rule per role level, re-stamp, eviction and reset when
/// access through a role comes or goes, a person without a user, a report-only user's pull, the History, the roles
/// endpoint and the upgrade's name matching. MCP's refusals are <c>McpProjectOwnerTests</c>'.
/// </summary>
[TestClass]
public sealed class ProjectOwnerTests
{
    private const string Projects = "Projects:Create,Ideas:Create";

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

    /// <summary>A configured role of a name of its own (other classes import <c>core</c>'s <i>Project owner</i> meanwhile).</summary>
    internal static async Task<Guid> RoleAsync(TestApp app, ItemAccess grants, string? name = null, bool deleted = false)
    {
        await using var db = app.NewDb();
        var role = new AssignmentRoleEntity { Id = Ids.New(), Name = name ?? $"Role {grants} {Tag()}", Grants = grants, SortOrder = 500, Deleted = deleted };
        db.AssignmentRoles.Add(role);
        await db.SaveChangesAsync();
        return role.Id;
    }

    internal static async Task<Guid> PersonOfAsync(TestApp app, Guid user)
    {
        await using var db = app.NewDb();
        return await db.Persons.Where(p => p.UserId == user).Select(p => p.Id).SingleAsync();
    }

    internal static JsonObject Assignment(Guid itemId, Guid personId, Guid? roleId, string? role = "Project owner", string sortOrder = "a0") =>
        Row(("itemId", itemId.ToString()), ("personId", personId.ToString()), ("role", role), ("roleId", roleId?.ToString()), ("sortOrder", sortOrder));

    private static async Task<Viewer> ViewerAsync(Guid user)
    {
        await using var db = app.NewDb();
        var entry = await SessionCache.LoadAsync(db, user);
        return new Viewer(user, entry!.Rights.IsAdmin, entry.GroupIds, entry.Rights) { PersonId = entry.PersonId };
    }

    private static string Result(JsonObject answer, int index = 0) =>
        answer.Arr("results")[index].Str("code") ?? answer.Arr("results")[index].Str("status")!;

    /// <summary>
    /// The access matrix (doc 15 §2.2, §6): owner and admin manage; otherwise the highest of the groups' shares and the roles the
    /// person is assigned to the item with – a role that grants nothing, a deleted one, one on a milestone give nothing; an MCP
    /// token is capped; without a person no role counts. The predicates (<c>Readable</c>, the users with access, the reach) agree.
    /// </summary>
    [TestMethod]
    public async Task TheHighestOfOwnerSharesAndRolesWins()
    {
        var team = await GroupAsync(app, "po-matrix");
        var owner = await UserAsync(app, "po-owner");
        var member = await UserAsync(app, "po-member", team);
        var person = await PersonOfAsync(app, member);
        var status = await StatusAsync(app, ItemType.Project);
        var report = await RoleAsync(app, ItemAccess.Report);
        var manage = await RoleAsync(app, ItemAccess.Manage);
        var plain = await RoleAsync(app, ItemAccess.None);
        var gone = await RoleAsync(app, ItemAccess.Edit, deleted: true);
        var (readAndReport, editAndReport, managed, plainRole, deletedRole, onMilestone, readOnly, nothing) =
            (Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New());
        await using (var db = app.NewDb())
        {
            foreach (var id in new[] { readAndReport, editAndReport, managed, plainRole, deletedRole, onMilestone, readOnly, nothing })
            {
                db.Items.Add(new ItemEntity { Id = id, Type = ItemType.Project, Title = "Matrix", OwnerUserId = owner, StatusId = status, Number = 1 });
            }
            await db.SaveChangesAsync();
            db.ItemShares.AddRange(
                new ItemShareEntity { Id = Ids.New(), ItemId = readAndReport, GroupId = team, Access = ItemAccess.Read },
                new ItemShareEntity { Id = Ids.New(), ItemId = editAndReport, GroupId = team, Access = ItemAccess.Edit },
                new ItemShareEntity { Id = Ids.New(), ItemId = readOnly, GroupId = team, Access = ItemAccess.Read });
            var milestone = new MilestoneEntity { Id = Ids.New(), ItemId = onMilestone, Kind = MilestoneKind.Gate, Title = "G1" };
            db.Milestones.Add(milestone);
            await db.SaveChangesAsync();
            db.Assignments.AddRange(
                new AssignmentEntity { Id = Ids.New(), ItemId = readAndReport, PersonId = person, RoleId = report },
                new AssignmentEntity { Id = Ids.New(), ItemId = editAndReport, PersonId = person, RoleId = report },
                new AssignmentEntity { Id = Ids.New(), ItemId = managed, PersonId = person, RoleId = manage },
                new AssignmentEntity { Id = Ids.New(), ItemId = plainRole, PersonId = person, RoleId = plain },
                new AssignmentEntity { Id = Ids.New(), ItemId = deletedRole, PersonId = person, RoleId = gone },
                new AssignmentEntity { Id = Ids.New(), MilestoneId = milestone.Id, PersonId = person, RoleId = manage });
            await db.SaveChangesAsync();
        }
        var all = new[] { readAndReport, editAndReport, managed, plainRole, deletedRole, onMilestone, readOnly, nothing };
        var viewer = await ViewerAsync(member);
        Assert.AreEqual(person, viewer.PersonId, "the session knows the user's person");
        await using var check = app.NewDb();
        var access = new AccessService(check);

        var levels = await access.ItemAccessAsync(viewer, all, CancellationToken.None);
        CollectionAssert.AreEqual(
            new[] { ItemAccess.Report, ItemAccess.Edit, ItemAccess.Manage, ItemAccess.None, ItemAccess.None, ItemAccess.None, ItemAccess.Read, ItemAccess.None },
            all.Select(id => levels[id]).ToArray());
        CollectionAssert.AreEquivalent(new[] { readAndReport, editAndReport, managed, readOnly },
            await access.Readable(check.Items, viewer).Where(i => all.Contains(i.Id)).Select(i => i.Id).ToListAsync());

        // MCP caps it: the read token reads, the write token edits at most.
        var read = await access.ItemAccessAsync(viewer with { MaxAccess = ItemAccess.Read }, all, CancellationToken.None);
        Assert.AreEqual(ItemAccess.Read, read[managed]);
        Assert.AreEqual(ItemAccess.Read, read[readAndReport]);
        var write = await access.ItemAccessAsync(viewer with { MaxAccess = ItemAccess.Edit }, all, CancellationToken.None);
        Assert.AreEqual((ItemAccess.Edit, ItemAccess.Report), (write[managed], write[readAndReport]));
        // Without a person (one not linked yet) no role counts.
        var unlinked = await access.ItemAccessAsync(viewer with { PersonId = null }, all, CancellationToken.None);
        Assert.AreEqual((ItemAccess.Read, ItemAccess.Edit, ItemAccess.None), (unlinked[readAndReport], unlinked[editAndReport], unlinked[managed]));
        Assert.IsFalse(await access.Readable(check.Items, viewer with { PersonId = null }).AnyAsync(i => i.Id == managed));
        // The owner and admins manage everything.
        var ownerViewer = await ViewerAsync(owner);
        Assert.IsTrue((await access.ItemAccessAsync(ownerViewer, all, CancellationToken.None)).Values.All(a => a == ItemAccess.Manage));

        Assert.IsTrue((await access.UsersWithItemAccessAsync(managed, CancellationToken.None)).Contains(member));
        Assert.IsFalse((await access.UsersWithItemAccessAsync(plainRole, CancellationToken.None)).Contains(member));
        Assert.IsFalse((await access.UsersWithItemAccessAsync(onMilestone, CancellationToken.None)).Contains(member));
        Assert.AreEqual(await access.ItemReachAsync(nothing, CancellationToken.None) + 1, await access.ItemReachAsync(managed, CancellationToken.None),
            "the reach counts the role's user");
    }

    /// <summary>
    /// What <i>report</i> may write (doc 15 §4): nothing yet but what P7 and P8 bring – status reports and requested sections –,
    /// and a project's progress (doc 20 §4.8: a milestone's status, a criterion's state and note, <see cref="ReportFillsOutTheMilestones"/>). A
    /// project owner (a role granting report) and a group with a report share push an insert, a patch and a delete to every
    /// table below an item; each is refused, nothing of the owner's changes. Every table of <see cref="SyncTables.All"/> is
    /// either covered here, or not below an item (its rules don't ask for an item's access: <see cref="SyncSecurityTests"/>), or
    /// one <i>report</i> writes – P7's <c>status_reports</c> (and a report's files, <c>ReportTests</c>); P8 <c>form_requests</c> (the
    /// requested person submits, doc 17) and the requested section's values: <c>field_values</c> stay refused without a request,
    /// and are written with one (the rest of the rule is <see cref="FormRequestTests"/>').
    /// </summary>
    [TestMethod]
    public async Task ReportWritesNothingBelowAnItemYet()
    {
        // P7 (doc 16): status reports are what report writes, their rules are ReportTests'; P8 (doc 17): form requests.
        // doc 32 §4: comments too (CommentsTests).
        string[] reportWritable = ["status_reports", "form_requests", "comments"];
        string[] notBelowAnItem =
        [
            "groups", "persons", "statuses", "sections", "field_definitions", "project_templates", "template_statuses", "template_sections",
            "template_field_defaults", "template_milestones", "assignment_roles", "saved_views", "maps", "map_shares", "map_layers", "map_elements",
            "user_settings", "report_types", "initiative_forms", "initiative_form_fields", "initiative_form_shares", "initiative_form_groups",
            "app_settings", "apps", "app_shares", "app_records",
        ];
        var reporters = await GroupAsync(app, "po-reporters");
        var owner = await UserAsync(app, "po-wowner");
        var ownerClient = new SyncClient(app.ClientFor(owner, Projects));
        var reporter = await UserAsync(app, "po-reporter", reporters);
        var reporterPerson = await PersonOfAsync(app, reporter);
        var ownerPerson = await PersonOfAsync(app, owner);
        var role = await RoleAsync(app, ItemAccess.Report);
        var section = await SectionAsync(app, ["idea", "project"]);
        var field = await FieldAsync(app, section, FieldType.Text, new JsonObject { ["allowComment"] = true });
        var projectStatus = await StatusAsync(app, ItemType.Project);
        var ideaStatus = await StatusAsync(app, ItemType.Idea);
        var (project, idea, share, itemSection, value, milestone, dod, mine, other, link, file) =
            (Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New());
        var ideaBatch = Ids.New();
        var created = await ownerClient.SyncAllAsync(
        [
            Insert("items", project, Item("project", "Owned project", projectStatus)),
            Insert("items", idea, Item("idea", "Reported idea", ideaStatus), ideaBatch),
            Insert("item_shares", share, Share(idea, reporters, "report"), ideaBatch),
            Insert("item_sections", itemSection, Row(("itemId", project.ToString()), ("sectionId", section.ToString()), ("sortOrder", 10))),
            Insert("field_values", value, Row(("itemId", project.ToString()), ("fieldId", field.Id.ToString()), ("value", "owner's"), ("comment", "why"))),
            Insert("milestones", milestone, Row(("itemId", project.ToString()), ("kind", "gate"), ("title", "G1"), ("sortOrder", "a0"))),
            Insert("dod_items", dod, Row(("milestoneId", milestone.ToString()), ("text", "Proof"), ("sortOrder", "a0"))),
            Insert("assignments", mine, Assignment(project, reporterPerson, role)),
            Insert("assignments", other, Assignment(project, ownerPerson, null, "Responsible", "a1")),
            Insert("item_links", link, Row(("fromItemId", project.ToString()), ("toItemId", idea.ToString()), ("relation", "related"))),
            Insert("files", file, Row(("itemId", project.ToString()), ("purpose", "attachment"), ("fileName", "plan.txt"), ("contentType", "text/plain"),
                ("sizeBytes", 3), ("sha256", new string('e', 64)))),
        ]);
        Assert.IsTrue(created.Arr("results").All(r => r.Str("status") == "accepted"), created["results"]!.ToJsonString());
        await ownerClient.SyncAllAsync();

        var reporterClient = new SyncClient(app.ClientFor(reporter, ""));
        await reporterClient.SyncAllAsync();
        Assert.AreEqual("report", reporterClient.Row("items", project).Str("access"), "the role");
        Assert.AreEqual("report", reporterClient.Row("items", idea).Str("access"), "the share");
        await using (var db = app.NewDb())
        {
            Assert.AreEqual(1, await db.ItemShares.CountAsync(s => s.Id == share && s.Access == ItemAccess.Report), "a report share is stored");
        }
        var before = await StateAsync(project, idea);
        JsonObject PatchOf(string table, Guid id, string key, JsonNode? old, JsonNode? @new) =>
            Patch(table, id, reporterClient.Row(table, id)?.Int("rev") ?? 1, (key, old, @new));
        JsonObject DeleteOf(string table, Guid id) => Delete(table, id, reporterClient.Row(table, id)?.Int("rev") ?? 1, force: true);
        var cases = new List<(JsonObject Mutation, string Expected)>
        {
            (Insert("items", Ids.New(), Item("project", "Converted", projectStatus, new JsonObject { ["originItemId"] = idea.ToString() })), "missing_right"),
            (PatchOf("items", project, "statusLine", null, "All fine"), "missing_access"),
            (PatchOf("items", idea, "title", "Reported idea", "Mine"), "missing_access"),
            (DeleteOf("items", project), "missing_access"),
            (Insert("item_shares", Ids.New(), Share(project, reporters, "edit")), "missing_access"),
            (PatchOf("item_shares", share, "access", "report", "edit"), "not_patchable"),
            (DeleteOf("item_shares", share), "not_supported"),
            (Insert("files", Ids.New(), Row(("itemId", project.ToString()), ("purpose", "attachment"), ("fileName", "report.txt"), ("contentType", "text/plain"),
                ("sizeBytes", 3), ("sha256", new string('f', 64)))), "missing_access"),
            (PatchOf("files", file, "fileName", "plan.txt", "mine.txt"), "missing_access"),
            (DeleteOf("files", file), "missing_access"),
            (Insert("item_sections", Ids.New(), Row(("itemId", idea.ToString()), ("sectionId", section.ToString()), ("sortOrder", 1))), "missing_access"),
            (PatchOf("item_sections", itemSection, "sortOrder", 10, 20), "missing_access"),
            (DeleteOf("item_sections", itemSection), "missing_access"),
            (Insert("field_values", Ids.New(), Row(("itemId", project.ToString()), ("fieldId", field.Id.ToString()), ("value", "mine"))), "missing_access"),
            (PatchOf("field_values", value, "value", "owner's", "mine"), "missing_access"),
            (PatchOf("field_values", value, "comment", "why", "because"), "missing_access"),
            (DeleteOf("field_values", value), "missing_access"),
            (Insert("milestones", Ids.New(), Row(("itemId", project.ToString()), ("kind", "milestone"), ("title", "M"), ("sortOrder", "a1"))), "missing_access"),
            (PatchOf("milestones", milestone, "status", "planned", "done"), "missing_access"),
            (DeleteOf("milestones", milestone), "missing_access"),
            (Insert("dod_items", Ids.New(), Row(("milestoneId", milestone.ToString()), ("text", "X"), ("sortOrder", "a1"))), "missing_access"),
            (PatchOf("dod_items", dod, "text", "Proof", "Mine"), "missing_access"),
            (DeleteOf("dod_items", dod), "missing_access"),
            (Insert("assignments", Ids.New(), Row(("milestoneId", milestone.ToString()), ("personId", reporterPerson.ToString()), ("sortOrder", "a1"))),
                "missing_access"),
            (PatchOf("assignments", other, "role", "Responsible", "Contributor"), "missing_access"),
            (PatchOf("assignments", mine, "roleId", role.ToString(), null), "missing_access"),
            (DeleteOf("assignments", mine), "missing_access"),
            (Insert("item_links", Ids.New(), Row(("fromItemId", project.ToString()), ("toItemId", idea.ToString()), ("relation", "depends_on"))),
                "missing_access"),
            (PatchOf("item_links", link, "relation", "related", "depends_on"), "not_patchable"),
            (DeleteOf("item_links", link), "missing_access"),
        };
        var answer = await reporterClient.SyncAllAsync(cases.Select(c => c.Mutation));
        var results = answer.Arr("results");
        var wrong = cases.Select((c, i) => (c, r: results[i]!))
            .Where(x => x.r.Str("status") != "rejected" || x.r.Str("code") != x.c.Expected)
            .Select(x => $"{x.c.Mutation.Str("op")} {x.c.Mutation.Str("table")}: {x.r.Str("status")} {x.r.Str("code")}, expected {x.c.Expected}").ToList();
        Assert.AreEqual("", string.Join("\n", wrong));

        var covered = SyncTables.All.Select(t => t.Name)
            .Where(name => new[] { "insert", "patch", "delete" }.All(op => cases.Any(c => c.Mutation.Str("table") == name && c.Mutation.Str("op") == op)))
            .ToList();
        CollectionAssert.AreEquivalent(SyncTables.All.Select(t => t.Name).ToList(), covered.Concat(notBelowAnItem).Concat(reportWritable).ToList(),
            "every table is refused to report here, not below an item, or one report writes (P7, P8)");
        CollectionAssert.AreEqual(before, await StateAsync(project, idea), "nothing of the owner's changed");

        // doc 17: with an open request for the project owner, the section's values are theirs to write – and only those.
        var request = Ids.New();
        var asked = await ownerClient.SyncAllAsync([Insert("form_requests", request, Row(("itemId", project.ToString()), ("sectionId", section.ToString()),
            ("personId", reporterPerson.ToString())))]);
        Assert.AreEqual("accepted", asked.Arr("results")[0].Str("status"), asked["results"]!.ToJsonString());
        var requested = await reporterClient.SyncAllAsync([PatchOf("field_values", value, "value", "owner's", "mine"), PatchOf("items", project, "statusLine", null, "All fine")]);
        Assert.AreEqual(("accepted", "missing_access"), (Result(requested), Result(requested, 1)));
    }

    /// <summary>
    /// A project owner fills out the milestones (doc 20 §4.8) without changing them: with <i>report</i> access – a role, or a report
    /// share – they set a plain milestone's status (done stamps it) and a criterion's state and note, of a gate's criteria too. A
    /// milestone's title, due date or colour, a status patched with them, a gate's status and decision, a criterion's text and place,
    /// adding and removing stay refused; <i>read</i> changes nothing.
    /// </summary>
    [TestMethod]
    public async Task ReportFillsOutTheMilestones()
    {
        var reporters = await GroupAsync(app, "po-fill-reporters");
        var readers = await GroupAsync(app, "po-fill-readers");
        var owner = await UserAsync(app, "po-fill-owner");
        var ownerClient = new SyncClient(app.ClientFor(owner, Projects));
        var projectOwner = await UserAsync(app, "po-fill-po");
        var sharer = await UserAsync(app, "po-fill-sharer", reporters);
        var reader = await UserAsync(app, "po-fill-reader", readers);
        var role = await RoleAsync(app, ItemAccess.Report);
        var status = await StatusAsync(app, ItemType.Project);
        var (project, milestone, gate, criterion, gateCriterion, other) = (Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New());
        var batch = Ids.New();
        var created = await ownerClient.SyncAllAsync(
        [
            Insert("items", project, Item("project", "Filled out", status), batch),
            Insert("item_shares", Ids.New(), Share(project, reporters, "report"), batch),
            Insert("item_shares", Ids.New(), Share(project, readers, "read"), batch),
            Insert("assignments", Ids.New(), Assignment(project, await PersonOfAsync(app, projectOwner), role)),
            Insert("milestones", milestone, Row(("itemId", project.ToString()), ("kind", "milestone"), ("title", "Pilot"), ("sortOrder", "a0"))),
            Insert("milestones", gate, Row(("itemId", project.ToString()), ("kind", "gate"), ("title", "G1"), ("sortOrder", "a1"))),
            Insert("dod_items", criterion, Row(("milestoneId", milestone.ToString()), ("text", "Test data"), ("sortOrder", "a0"))),
            Insert("dod_items", other, Row(("milestoneId", milestone.ToString()), ("text", "Evaluation"), ("sortOrder", "a1"))),
            Insert("dod_items", gateCriterion, Row(("milestoneId", gate.ToString()), ("text", "Business case"), ("sortOrder", "a0"))),
        ]);
        Assert.IsTrue(created.Arr("results").All(r => r.Str("status") == "accepted"), created["results"]!.ToJsonString());

        foreach (var (user, how) in new[] { (projectOwner, "the role"), (sharer, "the share") })
        {
            var client = new SyncClient(app.ClientFor(user, ""));
            await client.SyncAllAsync();
            Assert.AreEqual("report", client.Row("items", project).Str("access"), how);
            JsonObject PatchOf(string table, Guid id, params (string Key, JsonNode? Old, JsonNode? New)[] changes) =>
                Patch(table, id, client.Row(table, id).Int("rev"), changes);
            var current = (string table, Guid id, string key) => client.Row(table, id)![key]?.DeepClone();
            var refused = new List<(JsonObject Mutation, string What)>
            {
                (PatchOf("milestones", milestone, ("title", "Pilot", "Mine")), "a milestone's title"),
                (PatchOf("milestones", milestone, ("dueDate", null, "2027-01-15")), "its due date"),
                (PatchOf("milestones", milestone, ("color", null, "#ff0000")), "its colour"),
                (PatchOf("milestones", milestone, ("status", current("milestones", milestone, "status"), "cancelled"),
                    ("description", null, "Mine")), "its status with its description"),
                (PatchOf("milestones", gate, ("status", "planned", "done")), "a gate's status"),
                (PatchOf("milestones", gate, ("decision", null, "go")), "a gate's decision"),
                (PatchOf("dod_items", criterion, ("text", "Test data", "Mine")), "a criterion's text"),
                (PatchOf("dod_items", criterion, ("sortOrder", "a0", "a2")), "its place"),
                (PatchOf("dod_items", criterion, ("state", current("dod_items", criterion, "state"), "done"), ("text", "Test data", "Mine")),
                    "its state with its text"),
                (Insert("dod_items", Ids.New(), Row(("milestoneId", milestone.ToString()), ("text", "Mine"), ("sortOrder", "a2"))), "a new criterion"),
                (Delete("dod_items", other, 1, force: true), "removing one"),
                (Insert("milestones", Ids.New(), Row(("itemId", project.ToString()), ("kind", "milestone"), ("title", "Mine"), ("sortOrder", "a2"))),
                    "a new milestone"),
            };
            var answer = await client.SyncAllAsync(refused.Select(r => r.Mutation));
            var wrong = refused.Select((r, i) => (r.What, Code: Result(answer, i))).Where(x => x.Code != "missing_access").ToList();
            Assert.AreEqual(0, wrong.Count, $"{how}: {string.Join(", ", wrong)}");

            var filled = await client.SyncAllAsync(
            [
                PatchOf("milestones", milestone, ("status", current("milestones", milestone, "status"), "in_progress")),
                PatchOf("dod_items", criterion, ("state", current("dod_items", criterion, "state"), "done"),
                    ("note", current("dod_items", criterion, "note"), $"Loaded by {how}")),
                PatchOf("dod_items", gateCriterion, ("state", current("dod_items", gateCriterion, "state"), "na"),
                    ("note", current("dod_items", gateCriterion, "note"), "Not needed for the pilot")),
            ]);
            Assert.IsTrue(filled.Arr("results").All(r => r.Str("status") == "accepted"), $"{how}: {filled["results"]!.ToJsonString()}");
            await client.SyncAllAsync();
            var done = await client.SyncAllAsync([PatchOf("milestones", milestone, ("status", "in_progress", "done"))]);
            Assert.AreEqual("accepted", Result(done), how);
            await using var db = app.NewDb();
            var stored = await db.Milestones.SingleAsync(m => m.Id == milestone);
            Assert.AreEqual((MilestoneStatus.Done, true, "Pilot"), (stored.Status, stored.CompletedAt is not null, stored.Title), how);
            var ticked = await db.DodItems.SingleAsync(d => d.Id == criterion);
            Assert.AreEqual((DodState.Done, (string?)$"Loaded by {how}", (Guid?)user, "Test data"),
                (ticked.State, ticked.Note, ticked.StateChangedBy, ticked.Text), how);
            var na = await db.DodItems.SingleAsync(d => d.Id == gateCriterion);
            Assert.AreEqual((DodState.Na, (Guid?)user), (na.State, na.StateChangedBy), how);
            var untouched = await db.Milestones.SingleAsync(m => m.Id == gate);
            Assert.AreEqual((MilestoneStatus.Planned, (GateDecision?)null), (untouched.Status, untouched.Decision), how);
            // Back to where the next one starts.
            await ownerClient.SyncAllAsync();
            var ownerRev = (Guid id, string table) => ownerClient.Row(table, id)!.Int("rev");
            var back = await ownerClient.SyncAllAsync(
            [
                Patch("milestones", milestone, ownerRev(milestone, "milestones"), ("status", "done", "planned")),
                Patch("dod_items", criterion, ownerRev(criterion, "dod_items"), ("state", "done", "open"), ("note", $"Loaded by {how}", null)),
                Patch("dod_items", gateCriterion, ownerRev(gateCriterion, "dod_items"), ("state", "na", "open"), ("note", "Not needed for the pilot", null)),
            ]);
            Assert.IsTrue(back.Arr("results").All(r => r.Str("status") == "accepted"), back["results"]!.ToJsonString());
        }

        var readerClient = new SyncClient(app.ClientFor(reader, ""));
        await readerClient.SyncAllAsync();
        Assert.AreEqual("read", readerClient.Row("items", project).Str("access"));
        var read = await readerClient.SyncAllAsync(
        [
            Patch("milestones", milestone, readerClient.Row("milestones", milestone).Int("rev"), ("status", "planned", "in_progress")),
            Patch("dod_items", criterion, readerClient.Row("dod_items", criterion).Int("rev"), ("state", "open", "done")),
        ]);
        Assert.AreEqual(("missing_access", "missing_access"), (Result(read), Result(read, 1)), "read changes nothing");
    }

    /// <summary>The rows below two items, as stored: (table, id, rev, deleted).</summary>
    private static async Task<List<string>> StateAsync(params Guid[] items)
    {
        await using var db = app.NewDb();
        var milestones = await db.Milestones.Where(m => items.Contains(m.ItemId)).Select(m => m.Id).ToListAsync();
        var rows = new List<string>();
        rows.AddRange(await db.Items.Where(i => items.Contains(i.Id)).Select(i => $"items {i.Id} {i.Rev} {i.Deleted}").ToListAsync());
        rows.AddRange(await db.ItemShares.Where(s => items.Contains(s.ItemId)).Select(s => $"item_shares {s.Id} {s.Rev} {s.Deleted}").ToListAsync());
        rows.AddRange(await db.FieldValues.Where(v => items.Contains(v.ItemId)).Select(v => $"field_values {v.Id} {v.Rev} {v.Deleted}").ToListAsync());
        rows.AddRange(await db.ItemSections.Where(s => items.Contains(s.ItemId)).Select(s => $"item_sections {s.Id} {s.Rev} {s.Deleted}").ToListAsync());
        rows.AddRange(await db.Milestones.Where(m => items.Contains(m.ItemId)).Select(m => $"milestones {m.Id} {m.Rev} {m.Deleted}").ToListAsync());
        rows.AddRange(await db.DodItems.Where(d => milestones.Contains(d.MilestoneId)).Select(d => $"dod_items {d.Id} {d.Rev} {d.Deleted}").ToListAsync());
        rows.AddRange(await db.Assignments.Where(a => (a.ItemId != null && items.Contains(a.ItemId.Value))
            || (a.MilestoneId != null && milestones.Contains(a.MilestoneId.Value))).Select(a => $"assignments {a.Id} {a.Rev} {a.Deleted}").ToListAsync());
        rows.AddRange(await db.ItemLinks.Where(l => items.Contains(l.FromItemId)).Select(l => $"item_links {l.Id} {l.Rev} {l.Deleted}").ToListAsync());
        rows.AddRange(await db.Files.Where(f => f.ItemId != null && items.Contains(f.ItemId.Value)).Select(f => $"files {f.Id} {f.Rev} {f.Deleted}").ToListAsync());
        rows.Sort(StringComparer.Ordinal);
        return rows;
    }

    /// <summary>
    /// The assign rule (decision #2), checked at the push – offline changes are refused there and roll back: with <i>edit</i>, roles
    /// granting nothing, read or report; with <i>manage</i>, roles granting edit or manage – for the insert, for both the old and the
    /// new role of a change, and for the removal. A milestone's assignment grants nothing, so <i>edit</i> assigns any role there; a
    /// role must be a configured one that isn't deleted.
    /// </summary>
    [TestMethod]
    public async Task AssigningARoleNeedsTheLevelItGrants()
    {
        var editors = await GroupAsync(app, "po-editors");
        var owner = await UserAsync(app, "po-aowner");
        var editor = await UserAsync(app, "po-editor", editors);
        var (anna, ben, clara) = (await UserAsync(app, "po-anna"), await UserAsync(app, "po-ben"), await UserAsync(app, "po-clara"));
        var (annaPerson, benPerson, claraPerson) = (await PersonOfAsync(app, anna), await PersonOfAsync(app, ben), await PersonOfAsync(app, clara));
        var (report, edit, manage) = (await RoleAsync(app, ItemAccess.Report), await RoleAsync(app, ItemAccess.Edit), await RoleAsync(app, ItemAccess.Manage));
        var deleted = await RoleAsync(app, ItemAccess.Report, deleted: true);
        var status = await StatusAsync(app, ItemType.Project);
        var ownerClient = new SyncClient(app.ClientFor(owner, Projects));
        var (project, gate, benAsEditor) = (Ids.New(), Ids.New(), Ids.New());
        var batch = Ids.New();
        await ownerClient.SyncAllAsync(
        [
            Insert("items", project, Item("project", "Rules", status), batch),
            Insert("item_shares", Ids.New(), Share(project, editors, "edit"), batch),
            Insert("milestones", gate, Row(("itemId", project.ToString()), ("kind", "gate"), ("title", "G1"), ("sortOrder", "a0"))),
            Insert("assignments", benAsEditor, Assignment(project, benPerson, edit, "Co-lead")),
        ]);
        var editorClient = new SyncClient(app.ClientFor(editor));
        await editorClient.SyncAllAsync();
        Assert.AreEqual("edit", editorClient.Row("items", project).Str("access"));

        var annaAssignment = Ids.New();
        var pushed = await editorClient.SyncAllAsync(
        [
            Insert("assignments", annaAssignment, Assignment(project, annaPerson, report)),
            Insert("assignments", Ids.New(), Assignment(project, claraPerson, manage, "Lead")),
            Insert("assignments", Ids.New(), Row(("milestoneId", gate.ToString()), ("personId", claraPerson.ToString()), ("roleId", manage.ToString()),
                ("sortOrder", "a0"))),
            Insert("assignments", Ids.New(), Assignment(project, claraPerson, deleted)),
            Insert("assignments", Ids.New(), Assignment(project, claraPerson, Ids.New())),
        ]);
        CollectionAssert.AreEqual(new[] { "accepted", "missing_access", "accepted", "validation_failed", "validation_failed" },
            Enumerable.Range(0, 5).Select(i => Result(pushed, i)).ToArray(), pushed["results"]!.ToJsonString());

        // Changing the role: the old one's level and the new one's; the text alone is the edit's. A refusal carries the row as stored.
        var annaRow = editorClient.Row("assignments", annaAssignment)!;
        var raise = await editorClient.SyncAllAsync([Patch("assignments", annaAssignment, annaRow.Int("rev"), ("roleId", report.ToString(), manage.ToString()))]);
        Assert.AreEqual("missing_access", Result(raise));
        Assert.AreEqual(report.ToString(), raise.Arr("results")[0]!["current"].Str("roleId"), "current is the stored row");
        var lower = await editorClient.SyncAllAsync([Patch("assignments", benAsEditor, editorClient.Row("assignments", benAsEditor)!.Int("rev"),
            ("roleId", edit.ToString(), null))]);
        Assert.AreEqual("missing_access", Result(lower));
        var renamed = await editorClient.SyncAllAsync([Patch("assignments", benAsEditor, editorClient.Row("assignments", benAsEditor)!.Int("rev"),
            ("role", "Co-lead", "Deputy"))]);
        Assert.AreEqual("accepted", Result(renamed));
        var removed = await editorClient.SyncAllAsync([Delete("assignments", benAsEditor, editorClient.Row("assignments", benAsEditor)!.Int("rev"))]);
        Assert.AreEqual("missing_access", Result(removed));
        var mineRemoved = await editorClient.SyncAllAsync([Delete("assignments", annaAssignment, editorClient.Row("assignments", annaAssignment)!.Int("rev"))]);
        Assert.AreEqual("accepted", Result(mineRemoved), "a report role is the editor's to remove");

        // The owner manages: every level.
        await ownerClient.SyncAllAsync();
        var byOwner = await ownerClient.SyncAllAsync(
            [Patch("assignments", benAsEditor, ownerClient.Row("assignments", benAsEditor)!.Int("rev"), ("roleId", edit.ToString(), manage.ToString()))]);
        Assert.AreEqual("accepted", Result(byOwner));
        await using var db = app.NewDb();
        Assert.AreEqual(manage, await db.Assignments.Where(a => a.Id == benAsEditor).Select(a => a.RoleId).SingleAsync());
    }

    /// <summary>
    /// Access through a role comes and goes as a share's (doc 15 §2.5, docs/02 §11.5): an assignment with a granting role
    /// re-stamps the item's subtree – the person's user receives it, same revs, with <i>report</i> –; lowering the role to one
    /// that grants nothing evicts; so does removing the assignment. Deleting the item keeps the assignment deleted with it as an
    /// access rule: the holder's device gets the tombstone, and a role granting manage lists it in the holder's Trash.
    /// </summary>
    [TestMethod]
    public async Task ARoleGivesAccessAndTakesItAway()
    {
        var owner = await UserAsync(app, "po-rowner");
        var holder = await UserAsync(app, "po-holder");
        var holderPerson = await PersonOfAsync(app, holder);
        var (report, plain, manage) = (await RoleAsync(app, ItemAccess.Report), await RoleAsync(app, ItemAccess.None), await RoleAsync(app, ItemAccess.Manage));
        var status = await StatusAsync(app, ItemType.Project);
        var ownerClient = new SyncClient(app.ClientFor(owner, Projects));
        var (project, milestone) = (Ids.New(), Ids.New());
        await ownerClient.SyncAllAsync(
        [
            Insert("items", project, Item("project", "Owned by a role", status)),
            Insert("milestones", milestone, Row(("itemId", project.ToString()), ("kind", "milestone"), ("title", "Kick-off"), ("sortOrder", "a0"))),
        ]);
        var holderClient = new SyncClient(app.ClientFor(holder));
        await holderClient.SyncAllAsync();
        Assert.IsNull(holderClient.Row("items", project));
        var revBefore = ownerClient.Row("items", project).Int("rev");

        var assignment = Ids.New();
        Assert.AreEqual("accepted", Result(await ownerClient.SyncAllAsync([Insert("assignments", assignment, Assignment(project, holderPerson, report))])));
        var gained = await holderClient.SyncAllAsync();
        Assert.AreEqual(0, gained.Arr("evictions").Count);
        Assert.AreEqual("report", holderClient.Row("items", project).Str("access"));
        Assert.AreEqual(revBefore, holderClient.Row("items", project).Int("rev"), "a re-stamp keeps the rev");
        Assert.IsNotNull(holderClient.Row("milestones", milestone), "the whole subtree");
        Assert.IsNotNull(holderClient.Row("assignments", assignment));

        // Lowered to a role that grants nothing: evicted.
        await ownerClient.SyncAllAsync();
        var lowered = await ownerClient.SyncAllAsync(
            [Patch("assignments", assignment, ownerClient.Row("assignments", assignment)!.Int("rev"), ("roleId", report.ToString(), plain.ToString()))]);
        Assert.AreEqual("accepted", Result(lowered));
        var lost = await holderClient.SyncAllAsync();
        Assert.AreEqual(project.ToString(), lost.Arr("evictions").Single().Str("id"));
        Assert.IsNull(holderClient.Row("items", project));

        // Raised again, then removed: evicted again.
        await ownerClient.SyncAllAsync();
        await ownerClient.SyncAllAsync(
            [Patch("assignments", assignment, ownerClient.Row("assignments", assignment)!.Int("rev"), ("roleId", plain.ToString(), report.ToString()))]);
        await holderClient.SyncAllAsync();
        Assert.AreEqual("report", holderClient.Row("items", project).Str("access"));
        await ownerClient.SyncAllAsync();
        await ownerClient.SyncAllAsync([Delete("assignments", assignment, ownerClient.Row("assignments", assignment)!.Int("rev"))]);
        Assert.AreEqual(project.ToString(), (await holderClient.SyncAllAsync()).Arr("evictions").Single().Str("id"));

        // A manager through a role: the item's deletion reaches the device as a tombstone, and its Trash lists it.
        var managing = Ids.New();
        await ownerClient.SyncAllAsync([Insert("assignments", managing, Assignment(project, holderPerson, manage, "Lead"))]);
        await holderClient.SyncAllAsync();
        Assert.AreEqual("manage", holderClient.Row("items", project).Str("access"));
        await ownerClient.SyncAllAsync();
        await ownerClient.SyncAllAsync([Delete("items", project, ownerClient.Row("items", project).Int("rev"))]);
        var deleted = await holderClient.SyncAllAsync();
        Assert.AreEqual(0, deleted.Arr("evictions").Count, "no eviction: the tombstone");
        Assert.IsTrue(deleted["changes"]!["items"]!.AsArray().Any(r => r.Str("id") == project.ToString() && r.Bool("deleted")));
        using var trash = await holderClient.Http.GetAsync("/api/v1/trash");
        Assert.IsTrue((await trash.JsonAsync()).Arr("items").Any(t => t.Str("rootId") == project.ToString()), "the Trash of a manager through a role");
    }

    /// <summary>
    /// What a role grants is configuration (doc 15 §2.5): the roles endpoint takes and answers <c>grants</c>; changing it resets the
    /// devices of the users holding the role, as deleting a granting role does; the audit names the change. A person gets access
    /// only once linked to a user (decision #10): linking resets that user, whose next pull has the item.
    /// </summary>
    [TestMethod]
    public async Task ChangingWhatARoleGrantsAndLinkingAPersonReset()
    {
        var owner = await UserAsync(app, "po-cowner");
        var holder = await UserAsync(app, "po-cholder");
        var holderPerson = await PersonOfAsync(app, holder);
        var status = await StatusAsync(app, ItemType.Project);
        var admin = app.ClientWithRights("Configuration:Manage");
        using (var invalid = await admin.PostJsonNodeAsync("/api/v1/config/roles", new JsonObject { ["name"] = $"Bad {Tag()}", ["grants"] = "owner" }))
        {
            Assert.AreEqual(HttpStatusCode.BadRequest, invalid.StatusCode);
        }
        var created = await (await admin.PostJsonNodeAsync("/api/v1/config/roles", new JsonObject { ["name"] = $"Sponsor {Tag()}", ["grants"] = "read" }))
            .JsonAsync();
        Assert.AreEqual("read", created.Str("grants"));
        var role = Guid.Parse(created.Str("id")!);
        var ownerClient = new SyncClient(app.ClientFor(owner, Projects));
        var project = Ids.New();
        await ownerClient.SyncAllAsync([Insert("items", project, Item("project", "Sponsored", status)),
            Insert("assignments", Ids.New(), Assignment(project, holderPerson, role, "Sponsor"))]);
        var holderClient = new SyncClient(app.ClientFor(holder));
        await holderClient.SyncAllAsync();
        Assert.AreEqual("read", holderClient.Row("items", project).Str("access"));

        // The name alone: no reset. Report: a reset, then the new access.
        var renamed = await (await admin.PutJsonAsync($"/api/v1/config/roles/{role}", new JsonObject { ["name"] = $"Sponsor {Tag()}" })).JsonAsync();
        Assert.AreEqual("read", renamed.Str("grants"), "null keeps what it grants");
        await holderClient.SyncAllAsync();
        Assert.AreEqual(0, holderClient.Resets);
        await (await admin.PutJsonAsync($"/api/v1/config/roles/{role}", new JsonObject { ["name"] = renamed.Str("name"), ["grants"] = "report" })).JsonAsync();
        await holderClient.SyncAllAsync();
        Assert.AreEqual(1, holderClient.Resets);
        Assert.AreEqual("report", holderClient.Row("items", project).Str("access"));
        await using (var db = app.NewDb())
        {
            var audit = await db.AuditLog.Where(l => l.SubjectId == role).Select(l => l.Detail).ToListAsync();
            Assert.IsTrue(audit.Any(d => d.Contains("grants read → report access", StringComparison.Ordinal)), string.Join("\n", audit));
        }
        // Deleted: what it granted is gone.
        using (var gone = await admin.DeleteAsync($"/api/v1/config/roles/{role}"))
        {
            Assert.AreEqual(HttpStatusCode.NoContent, gone.StatusCode);
        }
        await holderClient.SyncAllAsync();
        Assert.AreEqual(2, holderClient.Resets);
        Assert.IsNull(holderClient.Row("items", project));

        // A directory person not linked yet: the role grants nothing until the user's Microsoft sign-in links it.
        var tenant = Ids.New();
        var oid = Ids.New();
        var granting = await RoleAsync(app, ItemAccess.Report);
        var newcomer = await UserAsync(app, "po-newcomer");
        Guid directoryPerson;
        await using (var db = app.NewDb())
        {
            var person = new PersonEntity
            {
                Id = Ids.New(), Source = PersonSource.Microsoft, EntraTenantId = tenant, EntraObjectId = oid, DisplayName = "Newcomer", IsActive = true,
            };
            db.Persons.Add(person);
            await db.SaveChangesAsync();
            directoryPerson = person.Id;
        }
        await ownerClient.SyncAllAsync([Insert("assignments", Ids.New(), Assignment(project, directoryPerson, granting))]);
        var newcomerClient = new SyncClient(app.ClientFor(newcomer));
        await newcomerClient.SyncAllAsync();
        Assert.IsNull(newcomerClient.Row("items", project), "no account yet");
        async Task LinkAsync(Guid userId)
        {
            await using var db = app.NewDb();
            var user = await db.Users.SingleAsync(u => u.Id == userId);
            var relinked = new List<Guid>();
            await UserPersons.LinkMicrosoftAsync(db, user, tenant, oid, null, null, null, AuditWho.Seed, CancellationToken.None, relinked);
            await db.SaveChangesAsync();
            // As the callers do after their commit.
            foreach (var changed in relinked)
            {
                app.Services.GetRequiredService<SessionCache>().Forget(changed);
            }
        }
        await LinkAsync(newcomer);
        await newcomerClient.SyncAllAsync();
        Assert.AreEqual(1, newcomerClient.Resets, "the link resets");
        Assert.AreEqual("report", newcomerClient.Row("items", project).Str("access"));

        // The account's person moves to another user (docs/06: no stale access): the newcomer resets and has nothing left.
        var successor = await UserAsync(app, "po-successor");
        await LinkAsync(successor);
        await newcomerClient.SyncAllAsync();
        Assert.AreEqual(2, newcomerClient.Resets, "the unlink resets");
        Assert.IsNull(newcomerClient.Row("items", project));
        var successorClient = new SyncClient(app.ClientFor(successor));
        await successorClient.SyncAllAsync();
        Assert.AreEqual("report", successorClient.Row("items", project).Str("access"));
    }

    /// <summary>
    /// A report-only user's pull (doc 15 §2.3, §6): a group without rights; their items – the one they are project owner of –
    /// and nothing else of the owner's; none of a section only staff may view, neither its definition nor its values.
    /// </summary>
    [TestMethod]
    public async Task AReportOnlyUserPullsTheirItemsOnlyAndNoHiddenSection()
    {
        var staff = await GroupAsync(app, "po-staff");
        var owners = await GroupAsync(app, "po-owners");
        var owner = await UserAsync(app, "po-sowner", staff);
        var reporter = await UserAsync(app, "po-sreporter", owners);
        var reporterPerson = await PersonOfAsync(app, reporter);
        var role = await RoleAsync(app, ItemAccess.Report);
        var open = await SectionAsync(app, ["project"]);
        var hidden = await SectionAsync(app, ["project"], (staff, SectionAccess.View));
        var openField = await FieldAsync(app, open, FieldType.Text);
        var hiddenField = await FieldAsync(app, hidden, FieldType.Text);
        var status = await StatusAsync(app, ItemType.Project);
        var ownerClient = new SyncClient(app.ClientFor(owner, Projects));
        var (mine, theirs, openValue, hiddenValue) = (Ids.New(), Ids.New(), Ids.New(), Ids.New());
        var answer = await ownerClient.SyncAllAsync(
        [
            Insert("items", mine, Item("project", "Reported project", status)),
            Insert("items", theirs, Item("project", "Staff project", status)),
            Insert("item_sections", Ids.New(), Row(("itemId", mine.ToString()), ("sectionId", open.ToString()), ("sortOrder", 1))),
            Insert("item_sections", Ids.New(), Row(("itemId", mine.ToString()), ("sectionId", hidden.ToString()), ("sortOrder", 2))),
            Insert("field_values", openValue, Row(("itemId", mine.ToString()), ("fieldId", openField.Id.ToString()), ("value", "for everyone"))),
            Insert("field_values", hiddenValue, Row(("itemId", mine.ToString()), ("fieldId", hiddenField.Id.ToString()), ("value", "staff only"))),
            Insert("assignments", Ids.New(), Assignment(mine, reporterPerson, role)),
        ]);
        Assert.IsTrue(answer.Arr("results").All(r => r.Str("status") == "accepted"), answer["results"]!.ToJsonString());

        var reporterClient = new SyncClient(app.ClientFor(reporter));
        await reporterClient.SyncAllAsync();
        var ownersItems = new[] { mine, theirs };
        CollectionAssert.AreEqual(new[] { mine.ToString() },
            reporterClient.Rows("items").Select(r => r.Str("id")).Where(id => ownersItems.Contains(Guid.Parse(id!))).ToArray());
        Assert.AreEqual("report", reporterClient.Row("items", mine).Str("access"));
        Assert.IsNotNull(reporterClient.Row("field_values", openValue));
        Assert.IsNull(reporterClient.Row("field_values", hiddenValue));
        Assert.IsNull(reporterClient.Row("sections", hidden));
        Assert.IsNull(reporterClient.Row("field_definitions", hiddenField.Id));
        Assert.IsFalse(reporterClient.Rows("item_sections").Any(s => s.Str("sectionId") == hidden.ToString()));
    }

    /// <summary>
    /// The History names the access a role gives (doc 15 §4, P2): <i>Anna Muster assigned as Project owner → report access</i>, and
    /// a change of the role as the access before and after; a role that grants nothing shows no access line.
    /// </summary>
    [TestMethod]
    public async Task TheHistorySaysWhatAccessARoleGives()
    {
        var owner = await UserAsync(app, "po-howner");
        var anna = await UserAsync(app, "po-hanna");
        var annaPerson = await PersonOfAsync(app, anna);
        var annaName = await DisplayNameAsync(app, anna);
        var (report, plain) = (await RoleAsync(app, ItemAccess.Report), await RoleAsync(app, ItemAccess.None));
        var status = await StatusAsync(app, ItemType.Project);
        var ownerClient = new SyncClient(app.ClientFor(owner, Projects + ",History:View"));
        var (project, assignment) = (Ids.New(), Ids.New());
        await ownerClient.SyncAllAsync([Insert("items", project, Item("project", "Told", status))]);
        await ownerClient.SyncAllAsync([Insert("assignments", assignment, Assignment(project, annaPerson, report))]);
        await ownerClient.SyncAllAsync();
        await ownerClient.SyncAllAsync([Patch("assignments", assignment, ownerClient.Row("assignments", assignment)!.Int("rev"),
            ("role", "Project owner", "Contributor"), ("roleId", report.ToString(), plain.ToString()))]);

        await using var db = app.NewDb();
        var (operations, _) = await new HistoryPresenter(db, await ViewerAsync(owner)).ReadAsync(project, new HistoryFilter(), 0, 50, CancellationToken.None);
        var lines = operations.SelectMany(o => HistoryText.Lines(o.Entries, o.Refs)).ToList();
        CollectionAssert.Contains(lines, $"{annaName} assigned as Project owner → report access", string.Join("\n", lines));
        CollectionAssert.Contains(lines, $"{annaName} role: Project owner → Contributor", string.Join("\n", lines));
        CollectionAssert.Contains(lines, $"{annaName} access: report → –", string.Join("\n", lines));
    }

    /// <summary>
    /// The upgrade (doc 15 §3): an assignment whose role text is a live role's name – case and spaces aside – refers to that role,
    /// with a new seq so devices receive it; free text and deleted roles' names stay text only. Nobody's access changes.
    /// </summary>
    [TestMethod]
    public async Task TheUpgradeMatchesRolesByName()
    {
        await using var db = PgpmDbContext.Create(TestDefaults.CreateDatabase("pgpm_test_project_owners_upgrade"));
        await db.GetService<IMigrator>().MigrateAsync("20261128143143_ReadableHistory");
        // In SQL, as 1.1 stored them: today's entities have the new columns.
        var now = DateTime.UtcNow;
        var (user, person, item) = (Ids.New(), Ids.New(), Ids.New());
        var (responsible, oldRole) = (Ids.New(), Ids.New());
        var (matched, spaced, free, ofDeleted, none) = (Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New());
        await db.Database.ExecuteSqlAsync($"""
            INSERT INTO persons (id, source, display_name, is_active, deleted, rev, seq, created_at, updated_at)
            VALUES ({person}, 'manual', 'Anna', true, false, 1, 1, {now}, {now})
            """);
        await db.Database.ExecuteSqlAsync($"""
            INSERT INTO items (id, type, number, title, owner_user_id, pinned, tags, deleted, rev, seq, created_at, updated_at)
            VALUES ({item}, 'note', 1, 'Upgraded', {user}, false, ARRAY[]::text[], false, 1, 2, {now}, {now})
            """);
        await db.Database.ExecuteSqlAsync($"""
            INSERT INTO assignment_roles (id, name, sort_order, is_archived, deleted, rev, seq, created_at, updated_at)
            VALUES ({responsible}, 'Responsible', 10, false, false, 1, 3, {now}, {now}), ({oldRole}, 'Retired', 20, false, true, 1, 4, {now}, {now})
            """);
        var seq = 10L;
        foreach (var (id, role) in new[] { (matched, "responsible"), (spaced, "  RESPONSIBLE "), (free, "Coach"), (ofDeleted, "Retired"), (none, (string?)null) })
        {
            seq++;
            // One person per item: each assignment on an item of its own.
            var on = id == matched ? item : Ids.New();
            if (on != item)
            {
                await db.Database.ExecuteSqlAsync($"""
                    INSERT INTO items (id, type, number, title, owner_user_id, pinned, tags, deleted, rev, seq, created_at, updated_at)
                    VALUES ({on}, 'note', {seq}, 'Upgraded', {user}, false, ARRAY[]::text[], false, 1, {seq + 100}, {now}, {now})
                    """);
            }
            await db.Database.ExecuteSqlAsync($"""
                INSERT INTO assignments (id, item_id, person_id, role, sort_order, deleted, rev, seq, created_at, updated_at)
                VALUES ({id}, {on}, {person}, {role}, {"a" + seq}, false, 1, {seq}, {now}, {now})
                """);
        }
        await db.Database.ExecuteSqlAsync($"UPDATE sync_counter SET value = 200 WHERE id = 1");

        // Up to this upgrade's own migration: later ones seed rows (doc 20's initiative statuses and the role Submitter).
        await db.GetService<IMigrator>().MigrateAsync("20261128163653_ProjectOwners");
        var rows = await db.Assignments.AsNoTracking().ToDictionaryAsync(a => a.Id, a => (a.RoleId, a.Seq, a.Rev));
        Assert.AreEqual((responsible, responsible, null, null, null), (rows[matched].RoleId, rows[spaced].RoleId, rows[free].RoleId, rows[ofDeleted].RoleId,
            rows[none].RoleId));
        CollectionAssert.AreEquivalent(new[] { 201L, 202L }, new[] { rows[matched].Seq, rows[spaced].Seq }, "re-stamped from the counter");
        Assert.AreEqual(13L, rows[free].Seq, "the others keep their seq");
        Assert.AreEqual(1, rows[matched].Rev);
        Assert.AreEqual(202L, await db.Database.SqlQuery<long>($"SELECT value AS \"Value\" FROM sync_counter WHERE id = 1").SingleAsync());
        Assert.IsTrue(await db.AssignmentRoles.AllAsync(r => r.Grants == ItemAccess.None), "nobody's access changes");
    }
}
