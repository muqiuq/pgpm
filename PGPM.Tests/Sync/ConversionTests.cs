using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using PGPM.Config;
using PGPM.Items;
using PGPM.Lib.Helper;
using PGPM.Sharing;
using static PGPM.Tests.Content.ContentKit;
using static PGPM.Tests.Sync.SyncKit;

namespace PGPM.Tests.Sync;

/// <summary>
/// Conversions through the sync (docs/01 §8, doc 20 §6.7): the origin rules – ideas and leads become projects, initiatives ideas,
/// projects or notes, nothing else –, converting an initiative needs <i>Initiatives: Manage</i> (its submitter, its owner, can't),
/// the origin marked <i>converted to</i>, the sections an idea gets that the converting user can't see (the server's
/// <c>ItemCompletion</c>) and the History's <i>Created idea I-43 from initiative IN-12</i>.
/// </summary>
[TestClass]
public sealed class ConversionTests
{
    /// <summary>What a triage user has: every target's <i>Create</i> and <i>Initiatives: Manage</i>.</summary>
    private const string Triage = "Initiatives:Manage,Ideas:Create,Projects:Create,Notes:Create,Leads:Create,History:View";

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

    private static JsonObject From(Guid origin) => new() { ["originItemId"] = origin.ToString() };

    /// <summary>A triage group a form sends its initiatives to (edit), a submitter of a group without rights and a triager of the group.</summary>
    private sealed record Setup(Guid TriageGroup, Guid Form, Guid Submitter, SyncClient SubmitterClient, Guid Triager, SyncClient TriagerClient);

    private static async Task<Setup> SetUpAsync(string prefix, string triagerRights = Triage, params Guid[] submitterGroups)
    {
        var triage = await GroupAsync(app, $"{prefix}-triage");
        var plain = await GroupAsync(app, $"{prefix}-plain");
        var form = await InitiativeTests.FormAsync(app, await StatusAsync(app, ItemType.Initiative), [(triage, "edit")]);
        var submitter = await UserAsync(app, $"{prefix}-sub", [plain, .. submitterGroups]);
        var triager = await UserAsync(app, $"{prefix}-tri", triage);
        return new Setup(triage, form, submitter, new SyncClient(app.ClientFor(submitter, "Initiatives:Create,Ideas:Create,Notes:Create,Projects:Create")),
            triager, new SyncClient(app.ClientFor(triager, triagerRights)));
    }

    /// <summary>An initiative the submitter submits, with what <paramref name="more"/> adds to it in the batch.</summary>
    private static async Task<Guid> SubmitAsync(Setup s, string title, Func<Guid, Guid, JsonObject[]>? more = null)
    {
        var (id, batch) = (Ids.New(), Ids.New());
        var answer = await s.SubmitterClient.SyncAsync([Insert("items", id, InitiativeTests.Initiative(title, s.Form), batch), .. more?.Invoke(id, batch) ?? []],
            pull: false);
        Assert.IsTrue(answer.Arr("results").All(r => r.Str("status") == "accepted"), answer.ToJsonString());
        return id;
    }

    private static async Task<ItemEntity> StoredAsync(Guid id)
    {
        await using var db = app.NewDb();
        return await db.Items.AsNoTracking().SingleAsync(i => i.Id == id);
    }

    /// <summary>
    /// doc 20 §6.7: a triager converts one initiative into an idea, one into a project and one into a note – each new item keeps its
    /// origin, each initiative is marked converted to it. The idea's History says where it came from.
    /// </summary>
    [TestMethod]
    public async Task AnInitiativeBecomesAnIdeaAProjectOrANote()
    {
        var s = await SetUpAsync("cv-targets");
        var (toIdea, toProject, toNote) = (await SubmitAsync(s, "Into an idea"), await SubmitAsync(s, "Into a project"), await SubmitAsync(s, "Into a note"));
        var (idea, project, note) = (Ids.New(), Ids.New(), Ids.New());
        var answer = await s.TriagerClient.SyncAsync(
        [
            Insert("items", idea, Item("idea", "Into an idea", await StatusAsync(app, ItemType.Idea), From(toIdea))),
            Insert("items", project, Item("project", "Into a project", await StatusAsync(app, ItemType.Project), From(toProject))),
            Insert("items", note, Item("note", "Into a note", null, From(toNote))),
        ], pull: false);
        CollectionAssert.AreEqual(new[] { "accepted", "accepted", "accepted" }, Codes(answer), answer.ToJsonString());
        foreach (var (origin, item) in new[] { (toIdea, idea), (toProject, project), (toNote, note) })
        {
            Assert.AreEqual(item, (await StoredAsync(origin)).ConvertedToItemId, "the initiative is converted to it");
            Assert.AreEqual(origin, (await StoredAsync(item)).OriginItemId);
        }

        using var response = await s.TriagerClient.Http.GetAsync($"/api/v1/history?itemId={idea}&pageSize=10");
        var created = (await response.JsonAsync()).Arr("items").Single(o => o.Str("kind") == "convert");
        var (ideaKey, initiativeKey) = ((await StoredAsync(idea)).Number, (await StoredAsync(toIdea)).Number);
        Assert.AreEqual($"Created idea I-{ideaKey} from initiative IN-{initiativeKey} Into an idea", created.Str("headline"));
    }

    /// <summary>
    /// The origins are the types that convert into the new item's (docs/01 §8, doc 20 §6.9): ideas and leads into projects, initiatives
    /// into ideas, projects and notes – every other pair is refused, as before for projects.
    /// </summary>
    [TestMethod]
    public async Task OnlyTheTypesThatConvertAreOrigins()
    {
        var s = await SetUpAsync("cv-origins");
        var initiative = await SubmitAsync(s, "An initiative");
        var (idea, lead, note, project) = (Ids.New(), Ids.New(), Ids.New(), Ids.New());
        var (ideaStatus, leadStatus, projectStatus) =
            (await StatusAsync(app, ItemType.Idea), await StatusAsync(app, ItemType.Lead), await StatusAsync(app, ItemType.Project));
        await s.TriagerClient.SyncAsync(
        [
            Insert("items", idea, Item("idea", "An idea", ideaStatus)),
            Insert("items", lead, Item("lead", "A lead", leadStatus)),
            Insert("items", note, Item("note", "A note", null)),
            Insert("items", project, Item("project", "A project", projectStatus)),
        ], pull: false);

        var cases = new (string Type, Guid? Status, Guid Origin, string Expected)[]
        {
            ("project", projectStatus, idea, "accepted"),
            ("project", projectStatus, lead, "accepted"),
            ("idea", ideaStatus, idea, "validation_failed"),
            ("note", null, idea, "validation_failed"),
            ("note", null, lead, "validation_failed"),
            ("lead", leadStatus, initiative, "validation_failed"),
            ("project", projectStatus, note, "validation_failed"),
            ("idea", ideaStatus, project, "validation_failed"),
            ("idea", ideaStatus, Ids.New(), "validation_failed"),
        };
        var answer = await s.TriagerClient.SyncAsync(cases.Select(c => Insert("items", Ids.New(), Item(c.Type, $"From {c.Origin}", c.Status, From(c.Origin)))),
            pull: false);
        CollectionAssert.AreEqual(cases.Select(c => c.Expected).ToArray(), Codes(answer).ToArray(), answer.ToJsonString());
        Assert.IsNull((await StoredAsync(initiative)).ConvertedToItemId, "a refused lead marks nothing");
    }

    /// <summary>
    /// doc 20 §6.5, decision #9: converting an initiative is triage. Its submitter – its owner, with manage access – and a user of the
    /// form's group with edit but without <i>Initiatives: Manage</i> are refused (<c>missing_right</c>) whatever the target's right;
    /// nothing is marked converted.
    /// </summary>
    [TestMethod]
    public async Task ConvertingAnInitiativeTakesInitiativesManage()
    {
        var s = await SetUpAsync("cv-manage", "Ideas:Create,Projects:Create,Notes:Create");
        var initiative = await SubmitAsync(s, "Not theirs to convert");
        var ideaStatus = await StatusAsync(app, ItemType.Idea);
        foreach (var client in new[] { s.SubmitterClient, s.TriagerClient })
        {
            var answer = await client.SyncAsync(
            [
                Insert("items", Ids.New(), Item("idea", "Converted", ideaStatus, From(initiative))),
                Insert("items", Ids.New(), Item("note", "Converted", null, From(initiative))),
            ], pull: false);
            CollectionAssert.AreEqual(new[] { "missing_right", "missing_right" }, Codes(answer), answer.ToJsonString());
        }
        Assert.IsNull((await StoredAsync(initiative)).ConvertedToItemId);

        var manager = new SyncClient(app.ClientFor(s.Triager, Triage));
        Assert.AreEqual("accepted", Codes(await manager.SyncAsync([Insert("items", Ids.New(), Item("idea", "Converted", ideaStatus, From(initiative)))],
            pull: false))[0]);
    }

    /// <summary>
    /// Hidden sections (docs/14 §2.4, doc 20 §6.7): the initiative's values in a section the triager can't see – it applies to
    /// initiatives and ideas, only the submitter's group views it – are carried by the server on the idea's insert, with the section;
    /// a section of initiatives only stays behind. The triager's device never receives them.
    /// </summary>
    [TestMethod]
    public async Task TheIdeaGetsTheSectionsTheConverterCantSee()
    {
        var staff = await GroupAsync(app, "cv-hidden-staff");
        var s = await SetUpAsync("cv-hidden", Triage, staff);
        var hidden = await SectionAsync(app, ["initiative", "idea"], (staff, SectionAccess.View));
        var (secret, _) = await FieldAsync(app, hidden, FieldType.Text, new JsonObject { ["allowComment"] = true });
        var shared = await SectionAsync(app, ["initiative", "idea"]);
        var (open, _) = await FieldAsync(app, shared, FieldType.Text);
        var initiativesOnly = await SectionAsync(app, ["initiative"], (staff, SectionAccess.View));
        var (internalNote, _) = await FieldAsync(app, initiativesOnly, FieldType.Text);
        var initiative = await SubmitAsync(s, "With a hidden section", (id, batch) =>
        [
            Insert("item_sections", Ids.New(), Row(("itemId", id.ToString()), ("sectionId", shared.ToString()), ("sortOrder", 10)), batch),
            Insert("item_sections", Ids.New(), Row(("itemId", id.ToString()), ("sectionId", hidden.ToString()), ("sortOrder", 20)), batch),
            Insert("item_sections", Ids.New(), Row(("itemId", id.ToString()), ("sectionId", initiativesOnly.ToString()), ("sortOrder", 30)), batch),
            Insert("field_values", Ids.New(), Row(("itemId", id.ToString()), ("fieldId", open.ToString()), ("value", "Everyone sees this")), batch),
            Insert("field_values", Ids.New(), Row(("itemId", id.ToString()), ("fieldId", secret.ToString()), ("value", "Only staff"),
                ("comment", "From the pilot")), batch),
            Insert("field_values", Ids.New(), Row(("itemId", id.ToString()), ("fieldId", internalNote.ToString()), ("value", "Stays")), batch),
        ]);

        // The triager's device carries what it sees: the shared section and its value.
        var (idea, batch) = (Ids.New(), Ids.New());
        var answer = await s.TriagerClient.SyncAsync(
        [
            Insert("items", idea, Item("idea", "With a hidden section", await StatusAsync(app, ItemType.Idea), From(initiative)), batch),
            Insert("item_sections", Ids.New(), Row(("itemId", idea.ToString()), ("sectionId", shared.ToString()), ("sortOrder", 10)), batch),
            Insert("field_values", Ids.New(), Row(("itemId", idea.ToString()), ("fieldId", open.ToString()), ("value", "Everyone sees this")), batch),
        ], pull: false);
        Assert.IsTrue(answer.Arr("results").All(r => r.Str("status") == "accepted"), answer.ToJsonString());
        await using (var db = app.NewDb())
        {
            var sections = await db.ItemSections.AsNoTracking().Where(x => x.ItemId == idea && !x.Deleted).Select(x => x.SectionId).ToListAsync();
            CollectionAssert.IsSubsetOf(new[] { shared, hidden }, sections);
            CollectionAssert.DoesNotContain(sections, initiativesOnly, "a section of initiatives only stays behind");
            var values = await db.FieldValues.AsNoTracking().Where(v => v.ItemId == idea && !v.Deleted).ToDictionaryAsync(v => v.FieldId);
            Assert.AreEqual(("\"Only staff\"", "From the pilot"), (values[secret].Value, values[secret].Comment), "carried by the server");
            Assert.AreEqual("\"Everyone sees this\"", values[open].Value);
            Assert.IsFalse(values.ContainsKey(internalNote));
            Assert.IsNull(await db.ItemSections.AsNoTracking().Where(x => x.ItemId == idea && x.SectionId == hidden).Select(x => x.CreatedBy).SingleAsync(),
                "as the system");
        }
        await s.TriagerClient.SyncAllAsync();
        Assert.IsFalse(s.TriagerClient.Rows("field_values").Any(v => v.Str("itemId") == idea.ToString() && v.Str("fieldId") == secret.ToString()));
    }
}
