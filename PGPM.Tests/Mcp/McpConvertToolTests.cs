using System.Text;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using PGPM.Audit;
using PGPM.Auth;
using PGPM.Auth.Rights;
using PGPM.Config;
using PGPM.Files;
using PGPM.Items;
using PGPM.Lib.Helper;
using PGPM.Tests.Content;
using PGPM.Tests.Sync;
using static PGPM.Tests.Mcp.McpKit;
using static PGPM.Tests.Mcp.McpToolKit;

namespace PGPM.Tests.Mcp;

/// <summary>
/// <c>convert_to_project</c> and <c>convert_item</c> (docs/03 §7.3, doc 20 §6.7): what the browser's conversion carries over
/// (docs/01 §8, PGPM.WebUI/src/local/items.ts) – shares, cover and attachments sharing the stored bytes, the sections and values that
/// apply to the new item and that the user may edit, the template, persons, links, the source's status set on conversion and its link
/// to the new item; an initiative into an idea or a note (its submitted values as text), with <i>Initiatives: Triage</i>, once.
/// </summary>
[TestClass]
public sealed class McpConvertToolTests
{
    private static TestApp app = null!;

    [ClassInitialize]
    public static void Start(TestContext _) => app = new TestApp();

    [ClassCleanup]
    public static void Stop() => app.Dispose();

    /// <summary>A status of the type <i>set on conversion</i> (doc 20 §6.7), taken from any other as the admin page does: one per type.</summary>
    private static async Task<Guid> OnConvertStatusAsync(ItemType type, string name)
    {
        await using var db = app.NewDb();
        await db.Statuses.Where(s => s.ItemType == type && s.OnConvert).ExecuteUpdateAsync(s => s.SetProperty(x => x.OnConvert, false));
        var status = new StatusEntity { Id = Ids.New(), ItemType = type, Name = name, Category = StatusCategory.Closed, OnConvert = true };
        db.Statuses.Add(status);
        await db.SaveChangesAsync();
        return status.Id;
    }

    [TestMethod]
    public async Task AConversionCarriesWhatTheBrowsersCarries()
    {
        var (team, former, board) = (await SyncKit.GroupAsync(app, "mcp-conv"), await SyncKit.GroupAsync(app, "mcp-conv-old"), await SyncKit.GroupAsync(app, "mcp-conv-board"));
        var (user, read, write) = await WriterAsync(app, "converter", team, former);
        var colleague = await MemberAsync(app, "conv-colleague", team, former);
        var ideaOpen = await ContentKit.StatusAsync(app, ItemType.Idea);
        var selected = await OnConvertStatusAsync(ItemType.Idea, "Selected");
        var running = await ContentKit.StatusAsync(app, ItemType.Project, StatusCategory.Active);
        var both = await ContentKit.SectionAsync(app, ["idea", "project"]);
        var (_, value) = await ContentKit.FieldAsync(app, both, FieldType.Number);
        var (_, rating) = await ContentKit.FieldAsync(app, both, FieldType.Rating, new JsonObject { ["max"] = 5, ["allowComment"] = true });
        var (_, origin) = await ContentKit.FieldAsync(app, both, FieldType.Text, new JsonObject { ["allowComment"] = true });
        var ideasOnly = await ContentKit.SectionAsync(app, ["idea"]);
        var (_, pitch) = await ContentKit.FieldAsync(app, ideasOnly, FieldType.Text);
        var locked = await ContentKit.SectionAsync(app, ["idea", "project"], (board, SectionAccess.Edit));
        var (lockedId, verdict) = await ContentKit.FieldAsync(app, locked, FieldType.Text);
        var projectSection = await ContentKit.SectionAsync(app, ["project"]);
        var template = await ContentKit.TemplateAsync(app, running);
        await using (var db = app.NewDb())
        {
            db.TemplateSections.Add(new TemplateSectionEntity { Id = Ids.New(), TemplateId = template, SectionId = projectSection, SortOrder = 10 });
            db.TemplateMilestones.Add(new TemplateMilestoneEntity
            {
                Id = Ids.New(), TemplateId = template, Kind = MilestoneKind.Gate, Title = "G1 MVP", OffsetDays = 14, Dod = """["MVP live"]""", SortOrder = "a0",
            });
            await db.SaveChangesAsync();
        }

        var idea = await ItemAsync(app, user, "idea", "Ticket triage", ideaOpen, "manage", team);
        await using var client = await ClientAsync(app, write);
        await OkAsync(client, "update_item", new
        {
            id = idea.ToString(), description = "Sort the tickets by urgency", color = "#336699",
            fields = new Dictionary<string, object> { [value] = 42, [rating] = 4, [pitch] = "Saves hours" },
            field_comments = new Dictionary<string, object> { [rating] = "Seen in the pilot", [origin] = "Waiting for the data team" },
        });
        await AdminSyncAsync(app, Value(idea, lockedId, "Approved"));
        var attachment = await UploadAsync(app, user, idea, "attachment", "notes.txt", "text/plain", Encoding.UTF8.GetBytes("The pilot's notes"));
        var cover = await UploadAsync(app, user, idea, "cover", "cover.png", "image/png", FileTests.Png(2, 2));
        await using (var db = app.NewDb())
        {
            var rev = await db.Items.Where(i => i.Id == idea).Select(i => i.Rev).SingleAsync();
            await SyncAsync(app, user, SyncKit.Patch("items", idea, rev, ("imageFileId", null, cover.ToString())));
        }
        await OkAsync(client, "assign_person", new { item = idea.ToString(), person = "me", role = "Owner" });
        var learning = await ItemAsync(app, colleague, "note", "A learning", null, "read", team);
        var gone = await ItemAsync(app, colleague, "note", "Shared no longer", null, "read", former);
        await OkAsync(client, "link_items", new { from = idea.ToString(), to = learning.ToString(), relation = "learning_of" });
        await OkAsync(client, "link_items", new { from = idea.ToString(), to = gone.ToString() });
        await using (var db = app.NewDb())
        {
            await db.UserGroups.Where(m => m.UserId == user && m.GroupId == former).ExecuteDeleteAsync();
        }
        app.Services.GetRequiredService<SessionCache>().Forget(user);

        await using (var reader = await ClientAsync(app, read))
        {
            Assert.AreEqual("not_available", (await ErrorAsync(reader, "convert_to_project", new { id = idea.ToString() })).Code());
        }
        var project = await OkAsync(client, "convert_to_project", new { id = idea.ToString(), template = template.ToString(), startDate = "2027-05-01" });
        var id = Guid.Parse(project.S("id")!);
        Assert.AreEqual(("project", "Ticket triage", "#336699", running.ToString()),
            (project.S("type"), project.S("title"), project.S("color"), project.GetProperty("status").S("id")));
        Assert.AreEqual(idea.ToString(), project.GetProperty("origin").S("id"));
        var copied = project.GetProperty("copied");
        Assert.AreEqual((1, 1, 2, "Selected"), (copied.GetProperty("shares").GetInt32(), copied.GetProperty("links").GetInt32(), copied.GetProperty("files").GetInt32(),
            copied.S("sourceStatus")), "the link to a note the user no longer reads stays behind");
        Assert.AreEqual("2027-05-15", project.Each("milestones").Single().S("dueDate"));
        Assert.AreEqual(42, FieldOf(project, value)!.Value.GetProperty("value").GetInt32());
        Assert.AreEqual(4, FieldOf(project, rating)!.Value.GetProperty("value").GetInt32());
        Assert.AreEqual("Seen in the pilot", FieldOf(project, rating)!.Value.S("comment"), "comments come with the values (docs/08 §2.3)");
        Assert.AreEqual("Waiting for the data team", FieldOf(project, origin)!.Value.S("comment"), "a comment without a value too");
        Assert.IsTrue(FieldOf(project, origin)!.Value.Missing("value"));
        Assert.IsNull(FieldOf(project, pitch), "an ideas-only section doesn't come along");
        Assert.IsTrue(FieldOf(project, verdict) is null || FieldOf(project, verdict)!.Value.Missing("value"), "nor a value the user may not edit");
        CollectionAssert.IsSubsetOf(new[] { both.ToString(), projectSection.ToString() }, project.Each("sections").Select(s => s.S("id")).ToList());
        Assert.AreEqual("Owner", project.Each("persons").Single().S("role"));
        var links = project.Each("links").Where(l => l.S("direction") == "out").Select(l => (l.S("relation"), l.GetProperty("item").S("id"))).ToList();
        CollectionAssert.AreEquivalent(new[] { ("learning_of", (string?)learning.ToString()), ("related", (string?)idea.ToString()) }, links);
        var share = project.Each("shares").Single();
        Assert.AreEqual((team.ToString(), "edit"), (share.S("groupId"), share.S("access")), "the source's shares, at most edit");

        await using (var db = app.NewDb())
        {
            var source = await db.Items.SingleAsync(i => i.Id == idea);
            Assert.AreEqual((id, selected), (source.ConvertedToItemId!.Value, source.StatusId!.Value));
            var originals = await db.Files.Where(f => f.ItemId == idea).ToDictionaryAsync(f => f.Id);
            var copies = await db.Files.Where(f => f.ItemId == id).ToListAsync();
            Assert.AreEqual(2, copies.Count);
            Assert.IsTrue(copies.All(c => c.Status == FileStatus.Available && originals.Values.Any(o => o.StoragePath == c.StoragePath && o.Sha256 == c.Sha256)),
                "the copies share the stored bytes");
            var projectRow = await db.Items.SingleAsync(i => i.Id == id);
            Assert.AreEqual(FilePurpose.Cover, copies.Single(c => c.Id == projectRow.ImageFileId).Purpose, "the cover's copy is the project's cover");
            Assert.IsFalse(await db.FieldValues.AnyAsync(v => v.ItemId == id && v.FieldId == lockedId));
            Assert.IsTrue(await db.AuditLog.AnyAsync(l => l.Event == AuditEvents.McpItemConverted && l.SubjectId == id && l.Actor == AuditActor.Mcp));
            var rows = copies.Select(c => c.Id).Append(id).ToList();
            Assert.AreEqual(1, await db.SyncMutations.Where(m => rows.Contains(m.RowId)).Select(m => m.BatchId).Distinct().CountAsync(), "one batch");
        }
        var again = await ErrorAsync(client, "convert_to_project", new { id = idea.ToString() });
        Assert.AreEqual(("already_converted", id.ToString()), (again.Code(), again.GetProperty("project").S("id")));

        // Converting needs Projects: Create besides edit on the source.
        var ideasOnlyRights = await GroupWithRightsAsync(app, "mcp-no-projects", (Area.Ideas, Level.Create), (Area.Mcp, Level.Use));
        var limited = await SyncKit.UserAsync(app, "no-projects", ideasOnlyRights, team);
        await SecondFactorAsync(app, limited);
        await using var limitedClient = await ClientAsync(app, (await TurnOnAsync(app, limited, "write")).Value!);
        Assert.IsFalse((await limitedClient.ListToolsAsync()).Any(t => t.Name == "convert_to_project"));
        var other = await ItemAsync(app, user, "idea", "Another", ideaOpen, "edit", team);
        Assert.AreEqual("not_available", (await ErrorAsync(limitedClient, "convert_to_project", new { id = other.ToString() })).Code());
    }
    /// <summary>
    /// doc 20 §6.7: a triager turns one initiative into an idea – the values of the sections that apply to ideas come along, the
    /// Submitter as a name only (a token gives no access, doc 15 §4) – and another into a note, whose text is the description and
    /// the submitted values as a list, as the pages show them. Each initiative moves to its status set on conversion; a second
    /// conversion is refused, so is one without <i>Initiatives: Triage</i> and one into a type the source doesn't become.
    /// </summary>
    [TestMethod]
    public async Task AnInitiativeBecomesAnIdeaOrANote()
    {
        var triage = await SyncKit.GroupAsync(app, "mcp-cvi-triage");
        var (_, _, write) = await WriterAsync(app, "mcp-cvi-tri", triage);
        var submitted = await ContentKit.StatusAsync(app, ItemType.Initiative);
        var accepted = await OnConvertStatusAsync(ItemType.Initiative, $"Accepted {ContentKit.Tag()}");
        var section = await ContentKit.SectionAsync(app, ["initiative", "idea"]);
        var (problem, problemKey) = await ContentKit.FieldAsync(app, section, FieldType.Text);
        var options = new JsonObject { ["options"] = new JsonArray(new JsonObject { ["id"] = "fin", ["label"] = "Finance" }) };
        var (unit, _) = await ContentKit.FieldAsync(app, section, FieldType.Select, options);
        var (personal, _) = await ContentKit.FieldAsync(app, section, FieldType.Bool);
        var (due, _) = await ContentKit.FieldAsync(app, section, FieldType.Date);
        var (unasked, _) = await ContentKit.FieldAsync(app, section, FieldType.Textarea);
        var form = await InitiativeTests.FormAsync(app, submitted, [(triage, "edit")], fields:
        [
            new JsonObject { ["fieldId"] = problem.ToString(), ["mode"] = "require" },
            new JsonObject { ["fieldId"] = unit.ToString(), ["mode"] = "ask" },
            new JsonObject { ["fieldId"] = personal.ToString(), ["mode"] = "ask" },
            new JsonObject { ["fieldId"] = due.ToString(), ["mode"] = "ask" },
        ]);
        var submitter = await SyncKit.UserAsync(app, "mcp-cvi-sub", await GroupWithRightsAsync(app, "mcp-cvi-sub", (Area.Initiatives, Level.Create)));
        var role = await ProjectOwnerTests.RoleAsync(app, ItemAccess.Report, $"Submitter {ContentKit.Tag()}");
        var person = await ProjectOwnerTests.PersonOfAsync(app, submitter);
        var submitterClient = new SyncClient(app.ClientFor(submitter, "Initiatives:Create"));
        async Task<Guid> SubmitAsync(string title)
        {
            var (id, batch) = (Ids.New(), Ids.New());
            var answer = await submitterClient.SyncAsync(
            [
                SyncKit.Insert("items", id, InitiativeTests.Initiative(title, form), batch),
                SyncKit.Insert("item_sections", Ids.New(), new JsonObject { ["itemId"] = id.ToString(), ["sectionId"] = section.ToString(), ["sortOrder"] = 10 }, batch),
                Value(id, problem, "Typing invoices takes days"), Value(id, unit, "fin"), Value(id, personal, false), Value(id, due, "2026-12-01"),
                Value(id, unasked, "Not on the form"),
                SyncKit.Insert("assignments", Ids.New(), ProjectOwnerTests.Assignment(id, person, role, "Submitter"), batch),
            ], pull: false);
            Assert.IsTrue(answer.Arr("results").All(r => r.Str("status") == "accepted"), answer.ToJsonString());
            return id;
        }
        var (toIdea, toNote) = (await SubmitAsync("Invoice recognition"), await SubmitAsync("Invoice notes"));
        await using (var db = app.NewDb())
        {
            await db.Items.Where(i => i.Id == toNote).ExecuteUpdateAsync(i => i.SetProperty(x => x.Description, "Read invoices."));
        }
        await using var client = await ClientAsync(app, write);
        CollectionAssert.Contains((await client.ListToolsAsync()).Select(t => t.Name).ToList(), "convert_item");
        Assert.AreEqual("invalid_argument", (await ErrorAsync(client, "convert_item", new { item = toIdea.ToString(), to = "lead" })).Code());

        var idea = await OkAsync(client, "convert_item", new { item = toIdea.ToString(), to = "idea" });
        var ideaId = Guid.Parse(idea.S("id")!);
        Assert.AreEqual(("idea", "Invoice recognition", toIdea.ToString()), (idea.S("type"), idea.S("title"), idea.GetProperty("origin").S("id")));
        Assert.AreEqual("Typing invoices takes days", FieldOf(idea, problemKey)!.Value.GetProperty("value").GetString(), "the values come along");
        var again = await ErrorAsync(client, "convert_item", new { item = toIdea.ToString(), to = "project" });
        Assert.AreEqual(("already_converted", ideaId.ToString()), (again.Code(), again.GetProperty("item").S("id")), "one conversion (decision #13)");
        await using (var db = app.NewDb())
        {
            var source = await db.Items.AsNoTracking().SingleAsync(i => i.Id == toIdea);
            Assert.AreEqual((ideaId, accepted), (source.ConvertedToItemId!.Value, source.StatusId!.Value), "converted, and Accepted");
            var assignment = await db.Assignments.AsNoTracking().SingleAsync(a => a.ItemId == ideaId && !a.Deleted);
            Assert.AreEqual((person, "Submitter", (Guid?)null), (assignment.PersonId, assignment.Role, assignment.RoleId), "the granting role as its name");
        }

        // Without Initiatives: Triage – a user of the form's group with edit – no conversion.
        var noTriage = await GroupWithRightsAsync(app, "mcp-cvi-plain", (Area.Ideas, Level.Create), (Area.Notes, Level.Create), (Area.Mcp, Level.Use));
        var plain = await SyncKit.UserAsync(app, "mcp-cvi-plain", noTriage, triage);
        await SecondFactorAsync(app, plain);
        await using (var plainClient = await ClientAsync(app, (await TurnOnAsync(app, plain, "write")).Value!))
        {
            Assert.AreEqual("missing_right", (await ErrorAsync(plainClient, "convert_item", new { item = toNote.ToString(), to = "note" })).Code());
        }

        var note = await OkAsync(client, "convert_item", new { item = toNote.ToString(), to = "note" });
        Assert.AreEqual(("note", toNote.ToString()), (note.S("type"), note.GetProperty("origin").S("id")));
        int? number;
        await using (var db = app.NewDb())
        {
            number = await db.Items.Where(i => i.Id == toNote).Select(i => i.Number).SingleAsync();
            Assert.AreEqual(accepted, await db.Items.Where(i => i.Id == toNote).Select(i => i.StatusId).SingleAsync());
        }
        var date = new DateOnly(2026, 12, 1).ToString("d MMM yyyy", System.Globalization.CultureInfo.InvariantCulture);
        Assert.AreEqual($"Read invoices.\n\n## From initiative IN-{number}\n\n- Text: Typing invoices takes days\n- Select: Finance\n- Bool: No\n- Date: {date}\n",
            note.S("description"), "the form's fields as the pages show them – not a value the form doesn't ask for");
        Assert.AreEqual("Submitter", note.Each("persons").Single().S("role"));
    }
}
