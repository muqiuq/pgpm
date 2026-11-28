using System.Net;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using PGPM.Config;
using PGPM.Items;
using PGPM.Lib.Helper;
using PGPM.Requests;
using PGPM.Sharing;
using PGPM.Sync;
using static PGPM.Tests.Content.ContentKit;
using static PGPM.Tests.Sync.SyncKit;

namespace PGPM.Tests.Sync;

/// <summary>
/// Form requests (doc 17 §6): who may ask whom, one open request per item, section and person, the request-aware field-value
/// rule (a <i>report</i> user writes the requested section's values while it is open – the section's edit groups bypassed, its
/// visibility never), the patch rules, the submission with its required fields, revisions and their snapshot, the revision
/// endpoint, the automatic endings, the History's request lines and filter. MCP's tools are <c>McpRequestTests</c>'.
/// </summary>
// It raises a section's level, which rightly resets every user whose view changes (docs/02 §11.5, docs/14 §2.5) – users of other
// classes in the shared database too: run alone, after the parallel classes.
[DoNotParallelize]
[TestClass]
public sealed class FormRequestTests
{
    private const string Rights = "Projects:Create,Ideas:Create,History:View";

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
    /// Anna's project with a section (a required text, an optional number); Clara assigned to it as its project owner (a role
    /// granting report), with a user of her own.
    /// </summary>
    private sealed record Setup(Guid Anna, SyncClient AnnaClient, Guid Clara, Guid ClaraPerson, SyncClient ClaraClient, Guid Project, Guid Section,
        (Guid Id, string Key) Required, (Guid Id, string Key) Optional, Guid ItemSection, Guid Role, Guid Assignment, Guid Status);

    private static async Task<Setup> SetUpAsync(Guid[]? annaGroups = null, Guid[]? claraGroups = null, params (Guid Group, SectionAccess Level)[] sectionAccess)
    {
        var anna = await UserAsync(app, "fr-anna", annaGroups ?? []);
        var annaClient = new SyncClient(app.ClientFor(anna, Rights));
        var clara = await UserAsync(app, "fr-clara", claraGroups ?? []);
        var claraPerson = await ProjectOwnerTests.PersonOfAsync(app, clara);
        var claraClient = new SyncClient(app.ClientFor(clara, "History:View"));
        var role = await ProjectOwnerTests.RoleAsync(app, ItemAccess.Report);
        var section = await SectionAsync(app, ["idea", "project"], sectionAccess);
        var required = await FieldAsync(app, section, FieldType.Text, required: true);
        var optional = await FieldAsync(app, section, FieldType.Number);
        var status = await StatusAsync(app, ItemType.Project);
        var (project, itemSection, assignment) = (Ids.New(), Ids.New(), Ids.New());
        var answer = await annaClient.SyncAllAsync(
        [
            Insert("items", project, Item("project", "Requested project", status)),
            Insert("item_sections", itemSection, Row(("itemId", project.ToString()), ("sectionId", section.ToString()), ("sortOrder", 10))),
            Insert("assignments", assignment, ProjectOwnerTests.Assignment(project, claraPerson, role)),
        ]);
        Assert.IsTrue(answer.Arr("results").All(r => r.Str("status") == "accepted"), answer["results"]!.ToJsonString());
        await claraClient.SyncAllAsync();
        Assert.AreEqual("report", claraClient.Row("items", project).Str("access"));
        return new Setup(anna, annaClient, clara, claraPerson, claraClient, project, section, required, optional, itemSection, role, assignment, status);
    }

    private static JsonObject Request(Guid id, Guid item, Guid section, Guid person, string? message = "Please fill it out", string? due = "2026-12-05")
    {
        var row = Row(("itemId", item.ToString()), ("sectionId", section.ToString()), ("personId", person.ToString()), ("message", message), ("dueOn", due));
        return Insert("form_requests", id, row);
    }

    private static JsonObject Value(Guid id, Guid item, Guid field, JsonNode? value) =>
        Insert("field_values", id, Row(("itemId", item.ToString()), ("fieldId", field.ToString()), ("value", value)));

    private static string Code(JsonObject answer, int index = 0) =>
        answer.Arr("results")[index].Str("code") ?? answer.Arr("results")[index].Str("status")!;

    private static async Task<FormRequestEntity> StoredAsync(Guid id)
    {
        await using var db = app.NewDb();
        return await db.FormRequests.AsNoTracking().SingleAsync(r => r.Id == id);
    }

    /// <summary>
    /// The insert rules (doc 17 §4): edit on the item and the section editable for the requester; the person on the item, with an
    /// account that has at least report and sees the section; the section on the item. A reader, a report user or an editor the
    /// section's edit groups leave out can't ask.
    /// </summary>
    [TestMethod]
    public async Task OnlyAnEditorAsksAndOnlyAnEligiblePerson()
    {
        var editors = await GroupAsync(app, "fr-editors");
        var hidden = await GroupAsync(app, "fr-hidden");
        var s = await SetUpAsync();
        // Ben has no account, Dora reads nothing (a role granting nothing, no share), Emil can't see the secret section.
        var ben = Ids.New();
        var dora = await UserAsync(app, "fr-dora");
        var doraPerson = await ProjectOwnerTests.PersonOfAsync(app, dora);
        var emil = await UserAsync(app, "fr-emil");
        var emilPerson = await ProjectOwnerTests.PersonOfAsync(app, emil);
        var stranger = await UserAsync(app, "fr-stranger");
        var strangerPerson = await ProjectOwnerTests.PersonOfAsync(app, stranger);
        // Anna sees neither the secret section (a view group she isn't in) nor may she edit the edit-only one.
        var secret = await SectionAsync(app, ["project"], (hidden, SectionAccess.View));
        var editOnly = await SectionAsync(app, ["project"], (editors, SectionAccess.Edit));
        var notShown = await SectionAsync(app, ["project"]);
        var editor = await UserAsync(app, "fr-editor", hidden);
        var editorClient = new SyncClient(app.ClientFor(editor, Rights));
        await using (var db = app.NewDb())
        {
            db.Persons.Add(new Persons.PersonEntity { Id = ben, DisplayName = "Ben Manual", Source = Persons.PersonSource.Manual });
            db.ItemSections.Add(new ItemSectionEntity { Id = Ids.New(), ItemId = s.Project, SectionId = secret, SortOrder = 20 });
            await db.SaveChangesAsync();
        }
        var setup = await s.AnnaClient.SyncAllAsync(
        [
            Insert("item_sections", Ids.New(), Row(("itemId", s.Project.ToString()), ("sectionId", editOnly.ToString()), ("sortOrder", 30))),
            Insert("assignments", Ids.New(), ProjectOwnerTests.Assignment(s.Project, ben, null, "Contact", "a1")),
            Insert("assignments", Ids.New(), ProjectOwnerTests.Assignment(s.Project, doraPerson, null, "Contributor", "a2")),
            Insert("assignments", Ids.New(), ProjectOwnerTests.Assignment(s.Project, emilPerson, s.Role, "Project owner", "a3")),
        ]);
        Assert.IsTrue(setup.Arr("results").All(r => r.Str("status") == "accepted"), setup["results"]!.ToJsonString());
        var refused = await s.AnnaClient.SyncAllAsync(
        [
            Request(Ids.New(), s.Project, s.Section, ben),
            Request(Ids.New(), s.Project, s.Section, doraPerson),
            Request(Ids.New(), s.Project, s.Section, strangerPerson),
            Request(Ids.New(), s.Project, notShown, s.ClaraPerson),
            Request(Ids.New(), s.Project, secret, s.ClaraPerson),
            Request(Ids.New(), s.Project, editOnly, s.ClaraPerson),
        ]);
        CollectionAssert.AreEqual(new[] { "validation_failed", "validation_failed", "validation_failed", "validation_failed", "parent_missing", "missing_access" },
            Codes(refused), refused["results"]!.ToJsonString());
        var errors = refused.Arr("results").Take(3).Select(r => r!["errors"]!["personId"]![0]!.GetValue<string>()).ToList();
        StringAssert.Contains(errors[0], "has no account");
        StringAssert.Contains(errors[1], "less than report access");
        StringAssert.Contains(errors[2], "not on the item");

        // The dialog's online check says the same per person on the item; only to who may ask, for a section they see.
        using var list = await s.AnnaClient.Http.GetAsync($"/api/v1/items/{s.Project}/sections/{s.Section}/requestable");
        Assert.AreEqual(HttpStatusCode.OK, list.StatusCode);
        var requestable = JsonNode.Parse(await list.Content.ReadAsStringAsync())!.AsArray();
        var reasons = requestable.ToDictionary(p => p.Str("personId")!, p => p.Str("reason"));
        Assert.AreEqual((null, "no_account", "no_access", null), (reasons[s.ClaraPerson.ToString()], reasons[ben.ToString()], reasons[doraPerson.ToString()],
            reasons[emilPerson.ToString()]));
        Assert.IsFalse(reasons.ContainsKey(strangerPerson.ToString()), "only the persons on the item");
        Assert.AreEqual(HttpStatusCode.Forbidden, (await s.ClaraClient.Http.GetAsync($"/api/v1/items/{s.Project}/sections/{s.Section}/requestable")).StatusCode);
        Assert.AreEqual(HttpStatusCode.NotFound, (await s.AnnaClient.Http.GetAsync($"/api/v1/items/{s.Project}/sections/{secret}/requestable")).StatusCode);
        Assert.AreEqual(HttpStatusCode.Forbidden, (await s.AnnaClient.Http.GetAsync($"/api/v1/items/{s.Project}/sections/{editOnly}/requestable")).StatusCode);

        // An editor of the item who sees the secret section asks Emil, who doesn't see it: refused; Clara for the open one: accepted.
        var shared = await s.AnnaClient.Http.PutJsonAsync($"/api/v1/items/{s.Project}/shares",
            new JsonArray(new JsonObject { ["groupId"] = hidden.ToString(), ["access"] = "edit" }));
        Assert.AreEqual(HttpStatusCode.OK, shared.StatusCode);
        await editorClient.SyncAllAsync();
        var asked = Ids.New();
        var answer = await editorClient.SyncAllAsync([Request(Ids.New(), s.Project, secret, emilPerson), Request(asked, s.Project, s.Section, s.ClaraPerson)]);
        Assert.AreEqual("validation_failed", Code(answer));
        StringAssert.Contains(answer.Arr("results")[0]!["errors"]!["personId"]![0]!.GetValue<string>(), "can't see this section");
        Assert.AreEqual("accepted", Code(answer, 1), "an editor asks for a section they may edit");

        // Clara (report) and a stranger ask nobody.
        Assert.AreEqual("missing_access", Code(await s.ClaraClient.SyncAllAsync([Request(Ids.New(), s.Project, s.Section, emilPerson)])));
        var strangerClient = new SyncClient(app.ClientFor(stranger, Rights));
        Assert.AreEqual("parent_missing", Code(await strangerClient.SyncAllAsync([Request(Ids.New(), s.Project, s.Section, s.ClaraPerson)])));
        var request = await StoredAsync(asked);
        Assert.AreEqual((FormRequestState.Open, (Guid?)editor, (int?)null), (request.State, request.CreatedBy, request.Revision));
    }

    /// <summary>
    /// One open request per item, section and person: asking again edits it (message and due date, merged into the open one); a
    /// submitted request doesn't count, so asking after a submission is a new request. The server sets state and stamps.
    /// </summary>
    [TestMethod]
    public async Task AskingAgainWhileOpenEditsTheRequest()
    {
        var s = await SetUpAsync();
        var (first, second) = (Ids.New(), Ids.New());
        var forged = Request(first, s.Project, s.Section, s.ClaraPerson);
        forged["row"]!["state"] = "submitted";
        forged["row"]!["revision"] = 9;
        forged["row"]!["submittedValues"] = new JsonObject { ["x"] = 1 };
        Assert.AreEqual("accepted", Code(await s.AnnaClient.SyncAllAsync([forged])));
        var stored = await StoredAsync(first);
        Assert.AreEqual((FormRequestState.Open, (int?)null, (string?)null), (stored.State, stored.Revision, stored.SubmittedValues), "an insert sets none of it");

        var again = await s.AnnaClient.SyncAllAsync([Request(second, s.Project, s.Section, s.ClaraPerson, "Now with the 2027 figures", "2026-12-09")]);
        Assert.AreEqual(first.ToString(), again.Arr("results")[0].Str("mergedInto"));
        stored = await StoredAsync(first);
        Assert.AreEqual(("Now with the 2027 figures", new DateOnly(2026, 12, 9)), (stored.Message, stored.DueOn));
        await using (var db = app.NewDb())
        {
            Assert.AreEqual(1, await db.FormRequests.CountAsync(r => r.ItemId == s.Project));
        }
        Assert.IsNull(s.AnnaClient.Row("form_requests", first)!["submittedValues"], "the snapshot is never delivered");
        Assert.IsFalse(s.AnnaClient.Row("form_requests", first)!.ContainsKey("submittedValues"));
    }

    /// <summary>
    /// The field-value rule (doc 17 §4): Clara (report) writes the requested section's values while the request is open – insert,
    /// patch, comment, delete – and nothing else: not without a request, not another section, not after the submission.
    /// </summary>
    [TestMethod]
    public async Task AReportUserWritesTheRequestedSectionWhileOpen()
    {
        var s = await SetUpAsync();
        var other = await SectionAsync(app, ["project"]);
        var otherField = await FieldAsync(app, other, FieldType.Text);
        var commented = await FieldAsync(app, s.Section, FieldType.Text, new JsonObject { ["allowComment"] = true });
        await s.AnnaClient.SyncAllAsync([Insert("item_sections", Ids.New(), Row(("itemId", s.Project.ToString()), ("sectionId", other.ToString()),
            ("sortOrder", 20)))]);
        var (before, value) = (Ids.New(), Ids.New());
        Assert.AreEqual("missing_access", Code(await s.ClaraClient.SyncAllAsync([Value(before, s.Project, s.Required.Id, "too early")])),
            "without a request");

        var editing = new JsonObject { ["itemId"] = s.Project.ToString(), ["target"] = $"field:{s.Required.Key}" };
        Assert.AreEqual(HttpStatusCode.Forbidden, (await s.ClaraClient.Http.PostJsonNodeAsync("/api/v1/editing", editing)).StatusCode);

        var request = Ids.New();
        Assert.AreEqual("accepted", Code(await s.AnnaClient.SyncAllAsync([Request(request, s.Project, s.Section, s.ClaraPerson)])));
        await s.ClaraClient.SyncAllAsync();
        Assert.IsNotNull(s.ClaraClient.Row("form_requests", request), "the requested person has the request");
        Assert.AreEqual(HttpStatusCode.NoContent, (await s.ClaraClient.Http.PostJsonNodeAsync("/api/v1/editing", editing)).StatusCode,
            "… is editing, for the requested section's fields");
        Assert.AreEqual(HttpStatusCode.Forbidden, (await s.ClaraClient.Http.PostJsonNodeAsync("/api/v1/editing",
            new JsonObject { ["itemId"] = s.Project.ToString(), ["target"] = "title" })).StatusCode);
        var comment = Ids.New();
        var filled = await s.ClaraClient.SyncAllAsync(
        [
            Value(value, s.Project, s.Required.Id, "Savings of 120,000"),
            Value(Ids.New(), s.Project, s.Optional.Id, 4),
            Insert("field_values", comment, Row(("itemId", s.Project.ToString()), ("fieldId", commented.Id.ToString()), ("comment", "From the 2026 budget"))),
            Value(Ids.New(), s.Project, otherField.Id, "elsewhere"),
            Patch("items", s.Project, 1, ("title", "Requested project", "Mine")),
        ]);
        CollectionAssert.AreEqual(new[] { "accepted", "accepted", "accepted", "missing_access", "missing_access" }, Codes(filled),
            filled["results"]!.ToJsonString());
        var patched = await s.ClaraClient.SyncAllAsync([Patch("field_values", value, 1, ("value", "Savings of 120,000", "Savings of 125,000")),
            Delete("field_values", comment, 1)]);
        CollectionAssert.AreEqual(new[] { "accepted", "accepted" }, Codes(patched), patched["results"]!.ToJsonString());

        // Submitted: read-only for her again.
        Assert.AreEqual("accepted", Code(await s.ClaraClient.SyncAllAsync([Patch("form_requests", request, 1, ("state", "open", "submitted"))])));
        var after = await s.ClaraClient.SyncAllAsync([Patch("field_values", value, 2, ("value", "Savings of 125,000", "Savings of 130,000"))]);
        Assert.AreEqual("missing_access", Code(after));
        await using var db = app.NewDb();
        Assert.AreEqual("\"Savings of 125,000\"", await db.FieldValues.Where(v => v.Id == value).Select(v => v.Value).SingleAsync());
    }

    /// <summary>
    /// Decision #3: the section's <i>editable for groups</i> doesn't apply to the requested person while the request is open;
    /// visibility always does – a section Clara can't see can't be requested from her, and when it becomes hidden to her the
    /// request ends and her writes are refused.
    /// </summary>
    [TestMethod]
    public async Task TheEditGroupsAreBypassedButNeverTheVisibility()
    {
        var editors = await GroupAsync(app, "fr-sectioneditors");
        // Anna is one of the section's editors; Clara isn't.
        var s = await SetUpAsync([editors], null, (editors, SectionAccess.Edit));
        var request = Ids.New();
        Assert.AreEqual("accepted", Code(await s.AnnaClient.SyncAllAsync([Request(request, s.Project, s.Section, s.ClaraPerson)])));
        await s.ClaraClient.SyncAllAsync();
        Assert.IsFalse(s.ClaraClient.Rows("sections").Single(r => r.Str("id") == s.Section.ToString()).Bool("canEdit"), "the section's own rule");
        var value = Ids.New();
        Assert.AreEqual("accepted", Code(await s.ClaraClient.SyncAllAsync([Value(value, s.Project, s.Required.Id, "Bypassed")])));

        // The section is now Confidential: Clara isn't cleared, the request ends, her writes are refused (as if it didn't exist).
        var admin = app.Client(TestUsers.Admin);
        var section = await (await admin.GetAsync($"/api/v1/config/sections/{s.Section}")).JsonAsync();
        section["level"] = 2;
        Assert.AreEqual(HttpStatusCode.OK, (await admin.PutJsonAsync($"/api/v1/config/sections/{s.Section}", section)).StatusCode);
        var stored = await StoredAsync(request);
        Assert.AreEqual((FormRequestState.Cancelled, FormRequestEnding.SectionHidden), (stored.State, stored.EndedWhy!.Value));
        var refused = await s.ClaraClient.SyncAllAsync([Value(Ids.New(), s.Project, s.Optional.Id, 3)]);
        Assert.AreEqual("parent_missing", Code(refused));
    }

    /// <summary>
    /// The patch rules: the message and due date by the requester (or manage) while open – not by another editor, not by the
    /// requested person; <c>submitted</c> only by the requested person, with every required field filled (refused naming those
    /// that aren't); <c>cancelled</c> by the requester or manage; nothing after the end, never back to open; no client deletes.
    /// </summary>
    [TestMethod]
    public async Task OnlyTheRequesterEditsAndOnlyTheRequestedPersonSubmits()
    {
        var team = await GroupAsync(app, "fr-team");
        var s = await SetUpAsync();
        var editor = await UserAsync(app, "fr-coeditor", team);
        var editorClient = new SyncClient(app.ClientFor(editor, Rights));
        await s.AnnaClient.Http.PutJsonAsync($"/api/v1/items/{s.Project}/shares", new JsonArray(new JsonObject { ["groupId"] = team.ToString(), ["access"] = "edit" }));
        var request = Ids.New();
        await s.AnnaClient.SyncAllAsync([Request(request, s.Project, s.Section, s.ClaraPerson)]);
        await editorClient.SyncAllAsync();
        await s.ClaraClient.SyncAllAsync();

        Assert.AreEqual("missing_access", Code(await editorClient.SyncAllAsync([Patch("form_requests", request, 1, ("message", "Please fill it out", "Mine"))])));
        Assert.AreEqual("missing_access", Code(await s.ClaraClient.SyncAllAsync([Patch("form_requests", request, 1, ("dueOn", "2026-12-05", "2027-01-31"))])));
        Assert.AreEqual("missing_access", Code(await s.AnnaClient.SyncAllAsync([Patch("form_requests", request, 1, ("state", "open", "submitted"))])),
            "the requester doesn't submit for her");
        Assert.AreEqual("missing_access", Code(await editorClient.SyncAllAsync([Patch("form_requests", request, 1, ("state", "open", "cancelled"))])));
        Assert.AreEqual("accepted", Code(await s.AnnaClient.SyncAllAsync([Patch("form_requests", request, 1, ("message", "Please fill it out", "By Friday"))])));

        var missing = await s.ClaraClient.SyncAllAsync([Patch("form_requests", request, 2, ("state", "open", "submitted"))]);
        Assert.AreEqual("validation_failed", Code(missing));
        StringAssert.Contains(missing.Arr("results")[0]!["errors"]!["state"]![0]!.GetValue<string>(), "Text");
        Assert.AreEqual(FormRequestState.Open, (await StoredAsync(request)).State);
        Assert.AreEqual("validation_failed", Code(await s.ClaraClient.SyncAllAsync([Value(Ids.New(), s.Project, s.Required.Id, "  ")])),
            "an empty required value is refused anyway");
        Assert.AreEqual("accepted", Code(await s.ClaraClient.SyncAllAsync([Value(Ids.New(), s.Project, s.Required.Id, "Done")])));
        Assert.AreEqual("accepted", Code(await s.ClaraClient.SyncAllAsync([Patch("form_requests", request, 2, ("state", "open", "submitted"))])));
        var submitted = await StoredAsync(request);
        Assert.AreEqual((FormRequestState.Submitted, s.Clara, 1), (submitted.State, submitted.SubmittedBy, submitted.Revision!.Value));
        Assert.IsNotNull(submitted.SubmittedAt);

        // Ended: nothing changes it any more – a cancel (whatever its old value says), a reopen, a message; no client deletes it.
        var late = await s.AnnaClient.SyncAllAsync(
        [
            Patch("form_requests", request, 3, ("state", "open", "cancelled")),
            Patch("form_requests", request, 3, ("state", "submitted", "open")),
            Patch("form_requests", request, 3, ("message", "By Friday", "Again")),
            Delete("form_requests", request, 3),
        ]);
        CollectionAssert.AreEqual(new[] { "validation_failed", "validation_failed", "validation_failed", "not_supported" }, Codes(late),
            late["results"]!.ToJsonString());

        // A cancel by the requester; the manager (owner) may too.
        var (second, third) = (Ids.New(), Ids.New());
        var asked = await editorClient.SyncAllAsync([Request(second, s.Project, s.Section, s.ClaraPerson)]);
        Assert.AreEqual("accepted", Code(asked));
        Assert.AreEqual("accepted", Code(await editorClient.SyncAllAsync([Patch("form_requests", second, 1, ("state", "open", "cancelled"))])));
        Assert.AreEqual(FormRequestEnding.Cancelled, (await StoredAsync(second)).EndedWhy);
        await editorClient.SyncAllAsync([Request(third, s.Project, s.Section, s.ClaraPerson)]);
        Assert.AreEqual("accepted", Code(await s.AnnaClient.SyncAllAsync([Patch("form_requests", third, 1, ("state", "open", "cancelled"))])));
    }

    /// <summary>
    /// Each submission is a revision (decision #11): numbered per item and section – the next request of the section is revision 2,
    /// another section starts at 1 –, with a snapshot of the section's values. The revision endpoint answers it and the one before
    /// it, with <i>History: View</i> only, and as not found for a section the viewer can't see.
    /// </summary>
    [TestMethod]
    public async Task ASubmissionIsARevisionWithItsSnapshot()
    {
        var hidden = await GroupAsync(app, "fr-revhidden");
        var s = await SetUpAsync();
        var (first, second, value, number) = (Ids.New(), Ids.New(), Ids.New(), Ids.New());
        await s.AnnaClient.SyncAllAsync([Request(first, s.Project, s.Section, s.ClaraPerson)]);
        await s.ClaraClient.SyncAllAsync();
        await s.ClaraClient.SyncAllAsync([Value(value, s.Project, s.Required.Id, "Savings of 90,000"), Value(number, s.Project, s.Optional.Id, 3),
            Patch("form_requests", first, 1, ("state", "open", "submitted"))]);
        await s.AnnaClient.SyncAllAsync([Request(second, s.Project, s.Section, s.ClaraPerson, "Again, please")]);
        await s.ClaraClient.SyncAllAsync();
        var answer = await s.ClaraClient.SyncAllAsync([Patch("field_values", value, 1, ("value", "Savings of 90,000", "Savings of 120,000")),
            Patch("form_requests", second, 1, ("state", "open", "submitted"))]);
        CollectionAssert.AreEqual(new[] { "accepted", "accepted" }, Codes(answer), answer["results"]!.ToJsonString());
        Assert.AreEqual((1, 2), ((await StoredAsync(first)).Revision!.Value, (await StoredAsync(second)).Revision!.Value));
        var snapshot = JsonNode.Parse((await StoredAsync(first)).SubmittedValues!)!.AsObject();
        Assert.AreEqual("Savings of 90,000", snapshot[s.Required.Id.ToString()]!.GetValue<string>());
        Assert.AreEqual(3, snapshot[s.Optional.Id.ToString()]!.GetValue<int>());
        await using (var db = app.NewDb())
        {
            var logged = await db.ChangeLog.Where(c => c.EntityId == first).Select(c => c.Changes).ToListAsync();
            Assert.IsFalse(logged.Any(c => c.Contains("Savings", StringComparison.Ordinal)), "the snapshot is not in the History's rows");
        }

        // Another section of the same item starts at 1.
        var otherSection = await SectionAsync(app, ["project"]);
        var otherRequest = Ids.New();
        await s.AnnaClient.SyncAllAsync([Insert("item_sections", Ids.New(), Row(("itemId", s.Project.ToString()), ("sectionId", otherSection.ToString()),
            ("sortOrder", 20))), Request(otherRequest, s.Project, otherSection, s.ClaraPerson)]);
        await s.ClaraClient.SyncAllAsync();
        await s.ClaraClient.SyncAllAsync([Patch("form_requests", otherRequest, 1, ("state", "open", "submitted"))]);
        Assert.AreEqual(1, (await StoredAsync(otherRequest)).Revision);

        // The endpoint: revision 2 with revision 1 before it; revision 1 with none.
        var revision = await (await s.AnnaClient.Http.GetAsync($"/api/v1/history/revisions/{second}")).JsonAsync();
        Assert.AreEqual(2, revision["revision"]!.Int("revision"));
        Assert.AreEqual(1, revision["previous"]!.Int("revision"));
        Assert.AreEqual("Savings of 120,000", revision["revision"]!["values"]![s.Required.Id.ToString()]!.GetValue<string>());
        Assert.AreEqual("Savings of 90,000", revision["previous"]!["values"]![s.Required.Id.ToString()]!.GetValue<string>());
        CollectionAssert.AreEqual(new[] { s.Required.Id.ToString(), s.Optional.Id.ToString() },
            revision.Arr("fields").Select(f => f.Str("id")).ToList());
        Assert.AreEqual(await DisplayNameAsync(app, s.Anna), revision["revision"].Str("requester"));
        var firstRevision = await (await s.AnnaClient.Http.GetAsync($"/api/v1/history/revisions/{first}")).JsonAsync();
        Assert.IsNull(firstRevision["previous"]);

        var noRight = app.ClientFor(s.Anna, "Projects:Create");
        Assert.AreEqual(HttpStatusCode.Forbidden, (await noRight.GetAsync($"/api/v1/history/revisions/{second}")).StatusCode);
        Assert.AreEqual(HttpStatusCode.NotFound, (await s.AnnaClient.Http.GetAsync($"/api/v1/history/revisions/{Ids.New()}")).StatusCode);
        var open = Ids.New();
        await s.AnnaClient.SyncAllAsync([Request(open, s.Project, s.Section, s.ClaraPerson)]);
        Assert.AreEqual(HttpStatusCode.NotFound, (await s.AnnaClient.Http.GetAsync($"/api/v1/history/revisions/{open}")).StatusCode, "not submitted");
        var stranger = app.ClientFor(await UserAsync(app, "fr-revstranger"), "History:View");
        Assert.AreEqual(HttpStatusCode.NotFound, (await stranger.GetAsync($"/api/v1/history/revisions/{second}")).StatusCode);
        // The section hidden from Anna (a view group she isn't in): not found for her.
        await using (var db = app.NewDb())
        {
            db.SectionGroups.Add(new SectionGroupEntity { SectionId = s.Section, GroupId = hidden, Access = SectionAccess.View });
            await db.SaveChangesAsync();
        }
        Assert.AreEqual(HttpStatusCode.NotFound, (await s.AnnaClient.Http.GetAsync($"/api/v1/history/revisions/{second}")).StatusCode);
    }

    /// <summary>
    /// The automatic endings (doc 17 §2.5), each with a History line of the system's: the role's assignment removed, the share
    /// removed, the section removed from the item, the person removed from a group that let her see the section, her group's
    /// clearance lowered.
    /// </summary>
    [TestMethod]
    public async Task ARequestEndsWhenItsPersonNoLongerQualifies()
    {
        // The assignment (with its granting role) removed: access lost.
        var s = await SetUpAsync();
        var request = Ids.New();
        await s.AnnaClient.SyncAllAsync([Request(request, s.Project, s.Section, s.ClaraPerson)]);
        var assignment = s.AnnaClient.Row("assignments", s.Assignment)!;
        Assert.AreEqual("accepted", Code(await s.AnnaClient.SyncAllAsync([Delete("assignments", s.Assignment, assignment.Int("rev"))])));
        Assert.AreEqual(FormRequestEnding.AccessLost, (await StoredAsync(request)).EndedWhy);
        await using (var db = app.NewDb())
        {
            var line = await db.ChangeLog.Where(c => c.EntityId == request && c.Action == ChangeActions.Update).SingleAsync();
            Assert.AreEqual((ChangeSource.System, (Guid?)null), (line.Source, line.UserId), "ended by the system");
        }

        // The share removed (Clara with report through her group, no role).
        var team = await GroupAsync(app, "fr-sharers");
        var t = await SetUpAsync(null, [team]);
        await t.AnnaClient.SyncAllAsync([Patch("assignments", t.Assignment, 1, ("roleId", t.Role.ToString(), null))]);
        await t.AnnaClient.Http.PutJsonAsync($"/api/v1/items/{t.Project}/shares", new JsonArray(new JsonObject { ["groupId"] = team.ToString(), ["access"] = "report" }));
        var shared = Ids.New();
        Assert.AreEqual("accepted", Code(await t.AnnaClient.SyncAllAsync([Request(shared, t.Project, t.Section, t.ClaraPerson)])));
        await t.AnnaClient.Http.PutJsonAsync($"/api/v1/items/{t.Project}/shares", new JsonArray(new JsonObject { ["groupId"] = team.ToString(), ["access"] = "read" }));
        Assert.AreEqual(FormRequestEnding.AccessLost, (await StoredAsync(shared)).EndedWhy, "report lowered to read");

        // The section removed from the item.
        var u = await SetUpAsync();
        var removed = Ids.New();
        await u.AnnaClient.SyncAllAsync([Request(removed, u.Project, u.Section, u.ClaraPerson)]);
        Assert.AreEqual("accepted", Code(await u.AnnaClient.SyncAllAsync([Delete("item_sections", u.ItemSection, 1)])));
        Assert.AreEqual(FormRequestEnding.SectionRemoved, (await StoredAsync(removed)).EndedWhy);

        // Her group that let her see the section: she leaves it.
        var viewers = await GroupAsync(app, "fr-viewers");
        var v = await SetUpAsync([viewers], [viewers], (viewers, SectionAccess.View));
        var admin = app.Client(TestUsers.Admin);
        var grouped = Ids.New();
        Assert.AreEqual("accepted", Code(await v.AnnaClient.SyncAllAsync([Request(grouped, v.Project, v.Section, v.ClaraPerson)])));
        Assert.AreEqual(HttpStatusCode.OK, (await admin.PutJsonAsync($"/api/v1/groups/{viewers}/members",
            new JsonObject { ["userIds"] = new JsonArray(v.Anna.ToString()) })).StatusCode);
        Assert.AreEqual(FormRequestEnding.SectionHidden, (await StoredAsync(grouped)).EndedWhy);

        // Her group's clearance lowered below the section's level.
        var cleared = await GroupAsync(app, "fr-cleared");
        await ClearanceAsync(app, cleared, 2);
        var w = await SetUpAsync([cleared], [cleared]);
        await LevelAsync(app, w.Section, 2);
        var leveled = Ids.New();
        Assert.AreEqual("accepted", Code(await w.AnnaClient.SyncAllAsync([Request(leveled, w.Project, w.Section, w.ClaraPerson)])));
        var group = await (await admin.GetAsync($"/api/v1/groups/{cleared}")).JsonAsync();
        Assert.AreEqual(HttpStatusCode.OK, (await admin.PutJsonAsync($"/api/v1/groups/{cleared}", new JsonObject
        {
            ["name"] = group.Str("name"), ["description"] = group["description"]?.DeepClone(), ["clearance"] = 1,
        })).StatusCode);
        Assert.AreEqual(FormRequestEnding.SectionHidden, (await StoredAsync(leveled)).EndedWhy);

        // What no service checks at once (a person whose user is deactivated elsewhere) the item's check – the sweep's – ends.
        var x = await SetUpAsync();
        var swept = Ids.New();
        await x.AnnaClient.SyncAllAsync([Request(swept, x.Project, x.Section, x.ClaraPerson)]);
        await using (var db = app.NewDb())
        {
            await db.Users.Where(u => u.Id == x.Clara).ExecuteUpdateAsync(u => u.SetProperty(p => p.IsActive, false));
            Assert.AreEqual(1, await FormRequestEndings.CheckItemAsync(db, x.Project, default));
        }
        Assert.AreEqual(FormRequestEnding.AccessLost, (await StoredAsync(swept)).EndedWhy);
    }

    /// <summary>
    /// The History (doc 17 §2.4): the request, the values entered for it marked with it, the submission with its revision, the
    /// cancellation – in words, for the tab and MCP alike; the filter <i>Requests</i> shows only those, not the requester's own
    /// edits of the section; the field lines carry their field (<i>Restore this value</i>).
    /// </summary>
    [TestMethod]
    public async Task TheHistoryTellsTheRequestAndItsRevisions()
    {
        var s = await SetUpAsync();
        var (request, value, again) = (Ids.New(), Ids.New(), Ids.New());
        await s.AnnaClient.SyncAllAsync([Request(request, s.Project, s.Section, s.ClaraPerson)]);
        await s.ClaraClient.SyncAllAsync();
        await s.ClaraClient.SyncAllAsync([Value(value, s.Project, s.Required.Id, "Saving")]);
        await s.ClaraClient.SyncAllAsync([Patch("field_values", value, 1, ("value", "Saving", "Savings"))]);
        await s.ClaraClient.SyncAllAsync([Patch("form_requests", request, 1, ("state", "open", "submitted"))]);
        await s.AnnaClient.SyncAllAsync();
        await s.AnnaClient.SyncAllAsync([Patch("field_values", value, 2, ("value", "Savings", "Savings (checked)"))]);
        await s.AnnaClient.SyncAllAsync([Request(again, s.Project, s.Section, s.ClaraPerson, null, null)]);
        await s.AnnaClient.SyncAllAsync([Patch("form_requests", again, 1, ("state", "open", "cancelled"))]);

        var page = await (await s.AnnaClient.Http.GetAsync($"/api/v1/history?itemId={s.Project}&pageSize=100")).JsonAsync();
        var entries = page.Arr("items").SelectMany(o => o.Arr("entries")).ToList();
        var requestEntries = entries.Where(e => e.Str("entity") == "form_requests").ToList();
        Assert.AreEqual(4, requestEntries.Count, string.Join("\n", requestEntries.Select(e => e!.ToJsonString())));
        var section = await SectionNameAsync(s.Section);
        var clara = await DisplayNameAsync(app, s.Clara);
        var anna = await DisplayNameAsync(app, s.Anna);
        Assert.IsTrue(requestEntries.All(e => e.Str("subject") == $"{section} from {clara}"), requestEntries[0]!.ToJsonString());
        var submittedEntry = requestEntries.Single(e => e.Arr("changes").Any(c => c.Str("field") == "state" && c.Str("new") == "submitted"))!;
        Assert.AreEqual(1, submittedEntry["request"]!.Int("revision"));
        Assert.AreEqual(request.ToString(), submittedEntry["request"].Str("id"));
        Assert.AreEqual(anna, submittedEntry["request"].Str("requester"));
        var claras = entries.Single(e => e.Str("entity") == "field_values" && e.Str("action") == "create")!;
        Assert.AreEqual(request.ToString(), claras["request"].Str("id"), "Clara's value was entered for the request");
        Assert.AreEqual(s.Required.Id.ToString(), claras.Str("fieldId"));
        var updates = entries.Where(e => e.Str("entity") == "field_values" && e.Str("action") == "update").ToList();
        Assert.AreEqual(2, updates.Count);
        Assert.IsTrue(updates.Any(e => e!["request"]?.Str("id") == request.ToString()), "nor Clara's change");
        Assert.IsTrue(updates.Any(e => e!["request"] is null), "Anna's own edit isn't");

        var mcpText = string.Join("\n", page.Arr("items").Select(o => o.Str("headline")));
        StringAssert.Contains(mcpText, $"Requested {section} from {clara} (due 2026-12-05)");
        StringAssert.Contains(mcpText, $"Submitted {section} · revision 1 for {anna}'s request");
        StringAssert.Contains(mcpText, $"for {anna}'s request");
        StringAssert.Contains(mcpText, $"Cancelled the request for {section} from {clara}");

        var filtered = await (await s.AnnaClient.Http.GetAsync($"/api/v1/history?itemId={s.Project}&pageSize=100&what=requests")).JsonAsync();
        var shown = filtered.Arr("items").SelectMany(o => o.Arr("entries")).ToList();
        Assert.AreEqual(6, shown.Count, string.Join("\n", shown.Select(e => e!.ToJsonString())));
        var changed = shown.Single(e => e.Str("entity") == "field_values" && e.Str("action") == "update")!;
        Assert.AreEqual(request.ToString(), changed["request"].Str("id"), "Clara's change, with its old and new value; not the requester's edit");
        Assert.AreEqual(("Saving", "Savings"), (changed.Arr("changes")[0].Str("old"), changed.Arr("changes")[0].Str("new")));
        Assert.IsTrue(shown.All(e => e.Str("entity") is "form_requests" or "field_values"));
    }

    private static async Task<string> SectionNameAsync(Guid section)
    {
        await using var db = app.NewDb();
        return await db.Sections.Where(s => s.Id == section).Select(s => s.Name).SingleAsync();
    }

    /// <summary>A role's flag (doc 17 §3) through the roles endpoint; <c>core</c>'s Project owner receives requests (and grants report).</summary>
    [TestMethod]
    public async Task ARoleReceivesRequestsWhenFlagged()
    {
        var admin = app.Client(TestUsers.Admin);
        var name = $"Requested role {Tag()}";
        var created = await (await admin.PostJsonNodeAsync("/api/v1/config/roles", new JsonObject { ["name"] = name, ["receivesRequests"] = true }))
            .JsonAsync();
        Assert.IsTrue(created.Bool("receivesRequests"));
        var id = created.Str("id");
        var updated = await (await admin.PutJsonAsync($"/api/v1/config/roles/{id}", new JsonObject { ["name"] = name })).JsonAsync();
        Assert.IsTrue(updated.Bool("receivesRequests"), "unchanged when left out");
        // A role granting read fills out nothing: refused as the package checkers refuse it.
        using (var refused = await admin.PutJsonAsync($"/api/v1/config/roles/{id}", new JsonObject { ["name"] = name, ["grants"] = "read" }))
        {
            Assert.AreEqual(HttpStatusCode.BadRequest, refused.StatusCode);
            StringAssert.Contains(await refused.Content.ReadAsStringAsync(), "receivesRequests");
        }
        using (var refused = await admin.PostJsonNodeAsync("/api/v1/config/roles",
            new JsonObject { ["name"] = $"{name} 2", ["grants"] = "read", ["receivesRequests"] = true }))
        {
            Assert.AreEqual(HttpStatusCode.BadRequest, refused.StatusCode);
        }
        updated = await (await admin.PutJsonAsync($"/api/v1/config/roles/{id}", new JsonObject { ["name"] = name, ["receivesRequests"] = false })).JsonAsync();
        Assert.IsFalse(updated.Bool("receivesRequests"));
        var owner = PGPM.Packages.BuiltInPackages.Load("core")["roles"]!["role:project_owner"]!;
        Assert.AreEqual((true, "report"), (owner.Bool("receivesRequests"), owner.Str("grants")));
    }
}
