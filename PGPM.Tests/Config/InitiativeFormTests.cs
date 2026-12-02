using System.Net;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using PGPM.Config;
using PGPM.Initiatives;
using PGPM.Items;
using PGPM.Lib.Helper;
using PGPM.Tests.Sync;
using static PGPM.Tests.Content.ContentKit;
using static PGPM.Tests.Sync.SyncKit;

namespace PGPM.Tests.Config;

/// <summary>
/// The initiative forms (doc 20 §6.4): the admin endpoints (create, read, update, order, archive, delete only when unused), the
/// audit log, their rows on every device, the rules – only fields any submitter may fill (sections that apply to initiatives, at
/// Normal, without groups; no scores; fields the editor sees), presets, where they go, an initiative status – and the section and
/// field changes that would break a form, refused naming it; a deleted group's rows.
/// </summary>
[TestClass]
public sealed class InitiativeFormTests
{
    private const string Url = "/api/v1/config/initiative-forms";

    private static TestApp app = null!;

    [ClassInitialize]
    public static void Start(TestContext _) => app = new TestApp();

    [ClassCleanup]
    public static void Stop() => app.Dispose();

    private static HttpClient Admin => app.Client(TestUsers.Admin);

    private static JsonObject Field(Guid id, string mode, JsonNode? preset = null) =>
        new() { ["fieldId"] = id.ToString(), ["mode"] = mode, ["presetValue"] = preset };

    private static JsonObject Request(Guid status, (Guid Group, string Access)[] goesTo, JsonArray? fields = null, Guid[]? availableTo = null,
        string? name = null) => new()
    {
        ["name"] = name ?? $"Form {Tag()}",
        ["intro"] = "Describe a task where **AI** could help.",
        ["titleLabel"] = "Name of the use case",
        ["descriptionLabel"] = "What should AI do?",
        ["descriptionRequired"] = true,
        ["allowFiles"] = true,
        ["defaultStatusId"] = status.ToString(),
        ["fields"] = fields ?? [],
        ["goesTo"] = new JsonArray([.. goesTo.Select(g => (JsonNode)new JsonObject { ["groupId"] = g.Group.ToString(), ["access"] = g.Access })]),
        ["availableTo"] = new JsonArray([.. (availableTo ?? []).Select(g => (JsonNode)g.ToString())]),
    };

    private static async Task<(HttpStatusCode Status, JsonObject Body)> SendAsync(HttpClient client, HttpMethod method, string url, JsonNode? body = null)
    {
        using var request = new HttpRequestMessage(method, url);
        if (body is not null)
        {
            request.Content = new StringContent(body.ToJsonString(), System.Text.Encoding.UTF8, "application/json");
        }
        using var response = await client.SendAsync(request);
        var text = await response.Content.ReadAsStringAsync();
        return (response.StatusCode, text.Length == 0 ? [] : JsonNode.Parse(text) as JsonObject ?? new JsonObject { ["items"] = JsonNode.Parse(text) });
    }

    private static string Errors(JsonObject body) => body["errors"]?.ToJsonString() ?? body.ToJsonString();

    /// <summary>A section that applies to initiatives (and ideas), at Normal, without groups, with a text and a select field.</summary>
    private static async Task<(Guid Section, Guid Text, Guid Select)> CatalogueAsync()
    {
        var section = await SectionAsync(app, ["idea", "initiative"]);
        var (text, _) = await FieldAsync(app, section, FieldType.Text);
        var options = new JsonObject { ["options"] = new JsonArray(new JsonObject { ["id"] = "form", ["label"] = "Initiative form" },
            new JsonObject { ["id"] = "workshop", ["label"] = "Workshop" }) };
        var (select, _) = await FieldAsync(app, section, FieldType.Select, options);
        return (section, text, select);
    }

    [TestMethod]
    public async Task AnAdministratorKeepsTheForms()
    {
        var (section, text, select) = await CatalogueAsync();
        var triage = await GroupAsync(app, "if-triage");
        var board = await GroupAsync(app, "if-board");
        var staff = await GroupAsync(app, "if-staff");
        var status = await StatusAsync(app, ItemType.Initiative);
        var name = $"AI use case proposal {Tag()}";

        var (created, form) = await SendAsync(Admin, HttpMethod.Post, Url, Request(status, [(triage, "edit"), (board, "read")],
            [Field(text, "require"), Field(select, "preset", "form")], [staff], name));
        Assert.AreEqual(HttpStatusCode.OK, created, Errors(form));
        var id = Guid.Parse(form.Str("id")!);
        Assert.AreEqual((name, "Name of the use case", "What should AI do?", true, true, status.ToString()),
            (form.Str("name"), form.Str("titleLabel"), form.Str("descriptionLabel"), form.Bool("descriptionRequired"), form.Bool("allowFiles"),
                form.Str("defaultStatusId")));
        CollectionAssert.AreEqual(new[] { $"{text}:require:", $"{select}:preset:\"form\"" },
            form.Arr("fields").Select(f => $"{f.Str("fieldId")}:{f.Str("mode")}:{f!["presetValue"]?.ToJsonString()}").ToArray());
        CollectionAssert.AreEquivalent(new[] { $"{triage}:edit", $"{board}:read" }, form.Arr("goesTo").Select(g => $"{g.Str("groupId")}:{g.Str("access")}").ToArray());
        Assert.AreEqual(staff.ToString(), form.Arr("availableTo").Single().Str("groupId"));
        Assert.AreEqual(0, form.Int("initiatives"));

        // The audit log has it, as every configuration change.
        await using (var db = app.NewDb())
        {
            Assert.IsTrue(await db.AuditLog.AnyAsync(l => l.Event == "config.created" && l.SubjectId == id));
        }

        // Every device gets it: a user without rights pulls the form and its rows.
        var plain = new SyncClient(app.ClientFor(await UserAsync(app, "if-plain"), ""));
        await plain.SyncAllAsync();
        Assert.AreEqual(name, plain.Row("initiative_forms", id).Str("name"));
        Assert.AreEqual(2, plain.Rows("initiative_form_fields").Count(r => r.Str("formId") == id.ToString()));
        Assert.AreEqual("\"form\"", plain.Rows("initiative_form_fields").Single(r => r.Str("fieldId") == select.ToString())["presetValue"]!.ToJsonString());
        Assert.AreEqual(2, plain.Rows("initiative_form_shares").Count(r => r.Str("formId") == id.ToString()));
        Assert.AreEqual(1, plain.Rows("initiative_form_groups").Count(r => r.Str("formId") == id.ToString()));

        // An update replaces the lists: a field gone and one asked now, a share's access changed, the groups none (everyone).
        var update = Request(status, [(triage, "manage")], [Field(select, "ask")], [], name);
        update["intro"] = null;
        var (updated, changed) = await SendAsync(Admin, HttpMethod.Put, $"{Url}/{id}", update);
        Assert.AreEqual(HttpStatusCode.OK, updated, Errors(changed));
        Assert.AreEqual($"{select}:ask", changed.Arr("fields").Select(f => $"{f.Str("fieldId")}:{f.Str("mode")}").Single());
        Assert.AreEqual($"{triage}:manage", changed.Arr("goesTo").Select(g => $"{g.Str("groupId")}:{g.Str("access")}").Single());
        Assert.IsEmpty(changed.Arr("availableTo"));
        Assert.IsNull(changed.Str("intro"));
        await plain.SyncAllAsync();
        Assert.AreEqual(1, plain.Rows("initiative_form_fields").Count(r => r.Str("formId") == id.ToString()), "the removed ones' tombstones arrive");
        Assert.AreEqual(0, plain.Rows("initiative_form_groups").Count(r => r.Str("formId") == id.ToString()));

        // In use: archived, never deleted; unarchived again. Unused: deleted.
        var submitted = Ids.New();
        var answer = await new SyncClient(app.ClientFor(await UserAsync(app, "if-sub"), "Initiatives:Create")).SyncAsync(
            [Insert("items", submitted, InitiativeTests.Initiative("Submitted", id))], pull: false);
        Assert.AreEqual("accepted", Codes(answer).Single(), answer.ToJsonString());
        var list = await SendAsync(Admin, HttpMethod.Get, Url);
        Assert.AreEqual(1, list.Body.Arr("items").Single(f => f.Str("id") == id.ToString()).Int("initiatives"));
        var (refused, inUse) = await SendAsync(Admin, HttpMethod.Delete, $"{Url}/{id}");
        Assert.AreEqual((HttpStatusCode.Conflict, "initiative_form_in_use"), (refused, inUse.Str("code")));
        Assert.IsTrue((await SendAsync(Admin, HttpMethod.Post, $"{Url}/{id}/archive")).Body.Bool("isArchived"));
        Assert.AreEqual("validation_failed", Codes(await new SyncClient(app.ClientFor(await UserAsync(app, "if-late"), "Initiatives:Create")).SyncAsync(
            [Insert("items", Ids.New(), InitiativeTests.Initiative("Too late", id))], pull: false)).Single(), "an archived form takes no initiative");
        Assert.IsFalse((await SendAsync(Admin, HttpMethod.Post, $"{Url}/{id}/unarchive")).Body.Bool("isArchived"));

        var unused = Guid.Parse((await SendAsync(Admin, HttpMethod.Post, Url, Request(status, [(triage, "edit")], [Field(text, "ask")]))).Body.Str("id")!);
        var forms = (await SendAsync(Admin, HttpMethod.Get, Url)).Body.Arr("items").Select(f => Guid.Parse(f.Str("id")!)).ToList();
        forms.Reverse();
        var (ordered, after) = await SendAsync(Admin, HttpMethod.Put, $"{Url}/order", new JsonObject { ["ids"] = new JsonArray([.. forms.Select(f => (JsonNode)f.ToString())]) });
        Assert.AreEqual(HttpStatusCode.OK, ordered, Errors(after));
        Assert.AreEqual(forms[0].ToString(), after.Arr("items")[0].Str("id"));
        Assert.AreEqual(HttpStatusCode.NoContent, (await SendAsync(Admin, HttpMethod.Delete, $"{Url}/{unused}")).Status);
        await using (var db = app.NewDb())
        {
            Assert.IsTrue(await db.InitiativeForms.AnyAsync(f => f.Id == unused && f.Deleted));
            Assert.IsTrue(await db.InitiativeFormFields.Where(f => f.FormId == unused).AllAsync(f => f.Deleted), "its rows with it");
        }
        Assert.AreEqual(HttpStatusCode.NotFound, (await SendAsync(Admin, HttpMethod.Get, $"{Url}/{unused}")).Status);

        // Configuration: Manage only.
        Assert.AreEqual(HttpStatusCode.Forbidden, (await SendAsync(app.ClientWithRights("Initiatives:Triage"), HttpMethod.Get, Url)).Status);
        Assert.AreEqual(HttpStatusCode.OK, (await SendAsync(app.ClientWithRights("Configuration:Manage"), HttpMethod.Get, Url)).Status);
    }

    /// <summary>
    /// A duplicate (doc 23 §5): everything of the form – fields with modes and presets, <i>Goes to</i>, <i>Available to</i> – as a
    /// new, disabled form <i>Copy of …</i> without initiatives, on every device; audited. Its name needn't be unique while it is
    /// disabled: enabling it checks, by the switch and by the request's <c>enabled</c>.
    /// </summary>
    [TestMethod]
    public async Task AFormIsDuplicatedDisabled()
    {
        var (_, text, select) = await CatalogueAsync();
        var triage = await GroupAsync(app, "if-dup-triage");
        var staff = await GroupAsync(app, "if-dup-staff");
        var status = await StatusAsync(app, ItemType.Initiative);
        var name = $"Proposal {Tag()}";
        var (_, form) = await SendAsync(Admin, HttpMethod.Post, Url, Request(status, [(triage, "edit")],
            [Field(text, "require"), Field(select, "preset", "workshop")], [staff], name));
        var id = form.Str("id")!;

        var (duplicated, copy) = await SendAsync(Admin, HttpMethod.Post, $"{Url}/{id}/duplicate");
        Assert.AreEqual(HttpStatusCode.OK, duplicated, Errors(copy));
        var copyId = Guid.Parse(copy.Str("id")!);
        Assert.AreEqual(($"Copy of {name}", true, 0), (copy.Str("name"), copy.Bool("isArchived"), copy.Int("initiatives")));
        foreach (var key in new[] { "intro", "titleLabel", "descriptionLabel", "descriptionRequired", "allowFiles", "defaultStatusId", "fields", "goesTo", "availableTo" })
        {
            Assert.AreEqual(form[key]?.ToJsonString(), copy[key]?.ToJsonString(), key);
        }
        Assert.IsGreaterThan(form.Int("sortOrder"), copy.Int("sortOrder"));
        await using (var db = app.NewDb())
        {
            Assert.IsTrue(await db.AuditLog.AnyAsync(l => l.Event == "config.created" && l.SubjectId == copyId));
        }
        var plain = new SyncClient(app.ClientFor(await UserAsync(app, "if-dup-plain"), ""));
        await plain.SyncAllAsync();
        Assert.IsTrue(plain.Row("initiative_forms", copyId).Bool("isArchived"));
        Assert.AreEqual(2, plain.Rows("initiative_form_fields").Count(r => r.Str("formId") == copyId.ToString()));

        // A disabled form may share an enabled one's name; enabling it then is refused, by the switch and by the request.
        var same = Request(status, [(triage, "edit")], [Field(text, "ask")], name: name);
        same["enabled"] = false;
        Assert.AreEqual(HttpStatusCode.OK, (await SendAsync(Admin, HttpMethod.Put, $"{Url}/{copyId}", same)).Status, "disabled: the name may be taken");
        Assert.AreEqual((HttpStatusCode.Conflict, "duplicate_name"), await CodeAsync(HttpMethod.Post, $"{Url}/{copyId}/unarchive"));
        same["enabled"] = true;
        Assert.AreEqual((HttpStatusCode.Conflict, "duplicate_name"), await CodeAsync(HttpMethod.Put, $"{Url}/{copyId}", same));
        same["name"] = $"Proposal for the board {Tag()}";
        var (enabled, ready) = await SendAsync(Admin, HttpMethod.Put, $"{Url}/{copyId}", same);
        Assert.AreEqual(HttpStatusCode.OK, enabled, Errors(ready));
        Assert.IsFalse(ready.Bool("isArchived"));
        same.Remove("enabled");
        Assert.IsFalse((await SendAsync(Admin, HttpMethod.Put, $"{Url}/{copyId}", same)).Body.Bool("isArchived"), "unchanged without enabled");

        // A new form created disabled.
        var draft = Request(status, [(triage, "edit")], name: name);
        draft["enabled"] = false;
        var (createdDraft, drafted) = await SendAsync(Admin, HttpMethod.Post, Url, draft);
        Assert.AreEqual(HttpStatusCode.OK, createdDraft, Errors(drafted));
        Assert.IsTrue(drafted.Bool("isArchived"));

        Assert.AreEqual(HttpStatusCode.Forbidden, (await SendAsync(app.ClientWithRights("Initiatives:Triage"), HttpMethod.Post, $"{Url}/{id}/duplicate")).Status);
        Assert.AreEqual(HttpStatusCode.NotFound, (await SendAsync(Admin, HttpMethod.Post, $"{Url}/{Ids.New()}/duplicate")).Status);

        static async Task<(HttpStatusCode, string?)> CodeAsync(HttpMethod method, string url, JsonNode? body = null)
        {
            var (status, answer) = await SendAsync(Admin, method, url, body);
            return (status, answer.Str("code"));
        }
    }

    /// <summary>
    /// doc 20 §6.4, W16: a form asks only what every submitter may see and fill – fields of sections that apply to initiatives, at
    /// Normal, without groups for viewing or editing; no scores, no archived fields, none the editor can't see; presets with a valid
    /// value; at least one group that edits; an initiative status; a name of its own.
    /// </summary>
    [TestMethod]
    public async Task AFormAsksOnlyWhatEverySubmitterMaySee()
    {
        var (section, text, select) = await CatalogueAsync();
        var triage = await GroupAsync(app, "if-rules");
        var status = await StatusAsync(app, ItemType.Initiative);
        var ideas = await SectionAsync(app, ["idea"]);
        var (ofIdeas, _) = await FieldAsync(app, ideas, FieldType.Text);
        var confidential = await SectionAsync(app, ["initiative"]);
        await LevelAsync(app, confidential, Sharing.Confidentiality.Confidential);
        var (secret, _) = await FieldAsync(app, confidential, FieldType.Text);
        var restricted = await SectionAsync(app, ["initiative"], (triage, SectionAccess.Edit));
        var (editOnly, _) = await FieldAsync(app, restricted, FieldType.Text);
        var hidden = await SectionAsync(app, ["initiative"], (triage, SectionAccess.View));
        var (unseen, _) = await FieldAsync(app, hidden, FieldType.Text);
        var (score, _) = await FieldAsync(app, section, FieldType.Score, new JsonObject { ["method"] = "weighted_mean", ["inputs"] = new JsonArray() });
        var (person, _) = await FieldAsync(app, section, FieldType.Person);
        var (archived, _) = await FieldAsync(app, section, FieldType.Text);
        await using (var db = app.NewDb())
        {
            await db.FieldDefinitions.Where(f => f.Id == archived).ExecuteUpdateAsync(f => f.SetProperty(x => x.IsArchived, true));
        }
        var ideaStatus = await StatusAsync(app, ItemType.Idea);
        var archivedStatus = await StatusAsync(app, ItemType.Initiative, archived: true);

        async Task Refused(JsonObject request, string field, string because, HttpClient? client = null)
        {
            var (code, body) = await SendAsync(client ?? Admin, HttpMethod.Post, Url, request);
            Assert.AreEqual(HttpStatusCode.BadRequest, code, $"{because}: {body.ToJsonString()}");
            Assert.IsNotNull(body["errors"]?[field], $"{because}: {Errors(body)}");
        }
        (Guid, string)[] goesTo = [(triage, "edit")];
        await Refused(Request(status, goesTo, [Field(ofIdeas, "ask")]), "fields", "a section of ideas only");
        await Refused(Request(status, goesTo, [Field(secret, "ask")]), "fields", "a confidential section");
        await Refused(Request(status, goesTo, [Field(editOnly, "ask")]), "fields", "groups edit the section");
        await Refused(Request(status, goesTo, [Field(unseen, "ask")]), "fields", "groups see the section");
        await Refused(Request(status, goesTo, [Field(unseen, "ask")]), "fields", "a field the editor can't see", app.ClientWithRights("Configuration:Manage"));
        await Refused(Request(status, goesTo, [Field(score, "ask")]), "fields", "a score");
        await Refused(Request(status, goesTo, [Field(archived, "ask")]), "fields", "an archived field");
        await Refused(Request(status, goesTo, [Field(Ids.New(), "ask")]), "fields", "an unknown field");
        await Refused(Request(status, goesTo, [Field(text, "ask"), Field(text, "require")]), "fields", "a field twice");
        await Refused(Request(status, goesTo, [Field(select, "preset")]), "fields", "a preset without its value");
        await Refused(Request(status, goesTo, [Field(select, "preset", "nonsense")]), "fields", "a preset the field refuses");
        await Refused(Request(status, goesTo, [Field(text, "ask", "given")]), "fields", "a value without preset");
        await Refused(Request(status, goesTo, [Field(person, "preset", new JsonArray(Ids.New().ToString()))]), "fields", "a person preset");
        await Refused(Request(status, [(triage, "read")]), "goesTo", "nobody edits");
        await Refused(Request(status, [(triage, "edit"), (triage, "read")]), "goesTo", "a group twice");
        await Refused(Request(status, [(Ids.New(), "edit")]), "goesTo", "an unknown group");
        await Refused(Request(status, goesTo, availableTo: [Ids.New()]), "availableTo", "an unknown group");
        await Refused(Request(ideaStatus, goesTo), "defaultStatusId", "an idea's status");
        await Refused(Request(archivedStatus, goesTo), "defaultStatusId", "an archived status");
        var tooLong = Request(status, goesTo);
        tooLong["intro"] = new string('x', 2001);
        await Refused(tooLong, "intro", "a long intro");

        var name = $"Unique {Tag()}";
        Assert.AreEqual(HttpStatusCode.OK, (await SendAsync(Admin, HttpMethod.Post, Url, Request(status, goesTo, [Field(text, "ask")], name: name))).Status);
        var (duplicate, body) = await SendAsync(Admin, HttpMethod.Post, Url, Request(status, goesTo, name: name.ToUpperInvariant()));
        Assert.AreEqual((HttpStatusCode.Conflict, "duplicate_name"), (duplicate, body.Str("code")));
    }

    /// <summary>
    /// doc 20 §6.4: a change that would break a form is refused with the forms' names (409 <c>used_by_initiative_form</c>, as matrix
    /// maps refuse level changes): raising its section's level, restricting it to groups, removing <i>initiative</i> from its applies
    /// to, moving a form's field to a section that doesn't fit. A section no form uses changes freely.
    /// </summary>
    [TestMethod]
    public async Task ChangesThatWouldBreakAFormAreRefused()
    {
        var (section, text, _) = await CatalogueAsync();
        var triage = await GroupAsync(app, "if-break");
        var status = await StatusAsync(app, ItemType.Initiative);
        var name = $"Breakable {Tag()}";
        Assert.AreEqual(HttpStatusCode.OK, (await SendAsync(Admin, HttpMethod.Post, Url, Request(status, [(triage, "edit")], [Field(text, "ask")], name: name))).Status);
        await using var db = app.NewDb();
        var stored = await db.Sections.AsNoTracking().SingleAsync(s => s.Id == section);

        JsonObject Section(string[] appliesTo, short? level = null, JsonArray? access = null) => new()
        {
            ["name"] = stored.Name, ["appliesTo"] = new JsonArray([.. appliesTo.Select(a => (JsonNode)a)]), ["defaultFor"] = new JsonArray(),
            ["level"] = level, ["access"] = access,
        };
        async Task RefusedAsync(HttpMethod method, string url, JsonObject request, string because)
        {
            var (code, body) = await SendAsync(Admin, method, url, request);
            Assert.AreEqual((HttpStatusCode.Conflict, "used_by_initiative_form"), (code, body.Str("code")), $"{because}: {body.ToJsonString()}");
            CollectionAssert.Contains(body.Arr("forms").Select(f => f!.GetValue<string>()).ToList(), name, because);
            StringAssert.Contains(body.Str("detail"), name);
        }
        await RefusedAsync(HttpMethod.Put, $"/api/v1/config/sections/{section}", Section(["idea", "initiative"], level: 2), "a higher level");
        await RefusedAsync(HttpMethod.Put, $"/api/v1/config/sections/{section}",
            Section(["idea", "initiative"], access: [new JsonObject { ["groupId"] = triage.ToString(), ["level"] = "edit" }]), "groups edit it");
        await RefusedAsync(HttpMethod.Put, $"/api/v1/config/sections/{section}", Section(["idea"]), "no longer for initiatives");
        var ideas = await SectionAsync(app, ["idea"]);
        var field = await db.FieldDefinitions.AsNoTracking().SingleAsync(f => f.Id == text);
        await RefusedAsync(HttpMethod.Put, $"/api/v1/config/fields/{text}", new JsonObject
        {
            ["sectionId"] = ideas.ToString(), ["label"] = field.Label, ["config"] = new JsonObject(),
        }, "its field moved to ideas");
        var after = await db.Sections.AsNoTracking().SingleAsync(s => s.Id == section);
        Assert.AreEqual((Sharing.Confidentiality.Normal, 2), (after.Level, after.AppliesTo.Count), "nothing changed");
        Assert.IsFalse(await db.SectionGroups.AnyAsync(g => g.SectionId == section));

        // A section no form uses.
        var (free, _, _) = await CatalogueAsync();
        var freeName = await db.Sections.Where(s => s.Id == free).Select(s => s.Name).SingleAsync();
        var (ok, changed) = await SendAsync(Admin, HttpMethod.Put, $"/api/v1/config/sections/{free}", new JsonObject
        {
            ["name"] = freeName, ["appliesTo"] = new JsonArray("idea"), ["defaultFor"] = new JsonArray(),
        });
        Assert.AreEqual(HttpStatusCode.OK, ok, changed.ToJsonString());
    }

    /// <summary>
    /// A deleted group: the forms no longer go to it nor are available to it (its rows in the group's delete batch); a form that was
    /// only for its members is archived rather than opened to everyone.
    /// </summary>
    [TestMethod]
    public async Task ADeletedGroupLeavesTheForms()
    {
        var triage = await GroupAsync(app, "if-del-triage");
        var gone = await GroupAsync(app, "if-del-gone");
        var stays = await GroupAsync(app, "if-del-stays");
        var status = await StatusAsync(app, ItemType.Initiative);
        var only = Guid.Parse((await SendAsync(Admin, HttpMethod.Post, Url, Request(status, [(triage, "edit"), (gone, "read")], availableTo: [gone])))
            .Body.Str("id")!);
        var both = Guid.Parse((await SendAsync(Admin, HttpMethod.Post, Url, Request(status, [(triage, "edit")], availableTo: [gone, stays]))).Body.Str("id")!);

        Assert.AreEqual(HttpStatusCode.NoContent, (await SendAsync(Admin, HttpMethod.Delete, $"/api/v1/groups/{gone}")).Status);
        await using var db = app.NewDb();
        var forms = await db.InitiativeForms.AsNoTracking().Where(f => f.Id == only || f.Id == both).ToDictionaryAsync(f => f.Id, f => f.IsArchived);
        Assert.AreEqual((true, false), (forms[only], forms[both]));
        Assert.IsFalse(await db.InitiativeFormShares.AnyAsync(s => s.GroupId == gone && !s.Deleted));
        Assert.IsFalse(await db.InitiativeFormGroups.AnyAsync(g => g.GroupId == gone && !g.Deleted));
        Assert.AreEqual(stays, await db.InitiativeFormGroups.Where(g => g.FormId == both && !g.Deleted).Select(g => g.GroupId).SingleAsync());
        var batch = await db.Groups.IgnoreQueryFilters().Where(g => g.Id == gone).Select(g => g.DeleteBatchId).SingleAsync();
        Assert.IsTrue(await db.InitiativeFormShares.Where(s => s.GroupId == gone).AllAsync(s => s.DeleteBatchId == batch));
    }

    /// <summary>The rule of <see cref="InitiativeForms.Fits"/>, by itself.</summary>
    [TestMethod]
    public void OnlyNormalUnrestrictedInitiativeSectionsFit()
    {
        var section = new SectionEntity { Name = "Profile", AppliesTo = ["idea", "initiative"] };
        var field = new FieldDefinitionEntity { Key = "problem", Type = FieldType.Text };
        Assert.IsNull(InitiativeForms.Fits(field, section, restricted: false));
        Assert.IsNotNull(InitiativeForms.Fits(field, section, restricted: true));
        Assert.IsNotNull(InitiativeForms.Fits(field, new SectionEntity { Name = "Profile", AppliesTo = ["idea"] }, false));
        Assert.IsNotNull(InitiativeForms.Fits(field, new SectionEntity { Name = "Profile", AppliesTo = ["initiative"], Level = 2 }, false));
        Assert.IsNotNull(InitiativeForms.Fits(field, new SectionEntity { Name = "Profile", AppliesTo = ["initiative"], IsArchived = true }, false));
        Assert.IsNotNull(InitiativeForms.Fits(new FieldDefinitionEntity { Key = "index", Type = FieldType.Score }, section, false));
    }
}
