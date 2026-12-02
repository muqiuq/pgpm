using System.Net;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using PGPM.Auth.Rights;
using PGPM.Config;
using PGPM.Initiatives;
using PGPM.Items;
using PGPM.Lib.Helper;
using PGPM.Mcp;
using PGPM.Mcp.Tools;
using PGPM.Sharing;
using PGPM.Sync;
using PGPM.Sync.History;
using static PGPM.Tests.Content.ContentKit;
using static PGPM.Tests.Sync.SyncKit;

namespace PGPM.Tests.Sync;

/// <summary>
/// Initiatives (doc 20 §6): the item type (key <c>IN-12</c>, its rights area), the submission's rules in the items table – the
/// right, a live form available to the user, the form's status and exactly its shares, the daily limit –, status changes with
/// <i>Initiatives: Triage</i> only, no reports nor milestones, sections, values and form requests as on ideas, and who pulls
/// what. The forms' endpoints and rules (and the section changes they refuse) are <see cref="InitiativeFormTests"/>', the
/// upgrade <see cref="InitiativeUpgradeTests"/>'.
/// </summary>
[TestClass]
public sealed class InitiativeTests
{
    private const string Submit = "Initiatives:Create";
    private const string Triage = "Initiatives:Triage";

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

    /// <summary>An initiative row with its form; the status is what the client claims (the server sets the form's).</summary>
    internal static JsonObject Initiative(string title, Guid form, Guid? status = null) =>
        Item("initiative", title, status, new JsonObject { ["initiativeFormId"] = form.ToString() });

    private static string Code(JsonObject answer, int index = 0) =>
        answer.Arr("results")[index].Str("code") ?? answer.Arr("results")[index].Str("status")!;

    /// <summary>A form through the admin endpoint (doc 20 §6.4): the request's members as given.</summary>
    internal static async Task<Guid> FormAsync(TestApp app, Guid defaultStatus, (Guid Group, string Access)[] goesTo, Guid[]? availableTo = null,
        JsonArray? fields = null, string? name = null, bool allowFiles = true)
    {
        var body = new JsonObject
        {
            ["name"] = name ?? $"Form {Tag()}", ["intro"] = "Tell us.", ["titleLabel"] = "Name of it", ["defaultStatusId"] = defaultStatus.ToString(),
            ["allowFiles"] = allowFiles, ["fields"] = fields ?? [],
            ["goesTo"] = new JsonArray([.. goesTo.Select(g => (JsonNode)new JsonObject { ["groupId"] = g.Group.ToString(), ["access"] = g.Access })]),
            ["availableTo"] = new JsonArray([.. (availableTo ?? []).Select(g => (JsonNode)g.ToString())]),
        };
        var form = await (await app.Client(TestUsers.Admin).PostJsonNodeAsync("/api/v1/config/initiative-forms", body)).JsonAsync();
        return Guid.Parse(form.Str("id")!);
    }

    /// <summary>
    /// A triage group the form sends its initiatives to (edit), a submitter in a group without rights who may only submit, a
    /// triager of the triage group with <i>Initiatives: Triage</i>, and two initiative statuses (the form's default first).
    /// </summary>
    private sealed record Setup(Guid TriageGroup, Guid Form, Guid Submitted, Guid InReview, Guid Submitter, SyncClient SubmitterClient, Guid Triager,
        SyncClient TriagerClient);

    private static async Task<Setup> SetUpAsync(string prefix)
    {
        var triage = await GroupAsync(app, $"{prefix}-triage");
        var plain = await GroupAsync(app, $"{prefix}-plain");
        var submitted = await StatusAsync(app, ItemType.Initiative);
        var review = await StatusAsync(app, ItemType.Initiative);
        var form = await FormAsync(app, submitted, [(triage, "edit")]);
        var submitter = await UserAsync(app, $"{prefix}-sub", plain);
        var triager = await UserAsync(app, $"{prefix}-tri", triage);
        return new Setup(triage, form, submitted, review, submitter, new SyncClient(app.ClientFor(submitter, Submit)), triager,
            new SyncClient(app.ClientFor(triager, Triage)));
    }

    private static async Task<ItemEntity> StoredAsync(Guid id)
    {
        await using var db = app.NewDb();
        return await db.Items.AsNoTracking().SingleAsync(i => i.Id == id);
    }

    private static async Task<List<(Guid Group, ItemAccess Access)>> SharesAsync(Guid item)
    {
        await using var db = app.NewDb();
        return [.. (await db.ItemShares.AsNoTracking().Where(s => s.ItemId == item && !s.Deleted).ToListAsync()).Select(s => (s.GroupId, s.Access))];
    }

    [TestMethod]
    public void TheTypeHasItsKeyItsRightsAreaAndSections()
    {
        Assert.AreEqual("IN", ItemEntity.Prefix(ItemType.Initiative));
        Assert.AreEqual("IN-7", HistoryPresenter.ItemKey(ItemType.Initiative, 7));
        Assert.AreEqual(Area.Initiatives, ItemsTable.AreaOf(ItemType.Initiative));
        // An unknown type is an error, never the project's prefix or right in disguise.
        Assert.ThrowsExactly<ArgumentOutOfRangeException>(() => ItemEntity.Prefix((ItemType)99));
        Assert.ThrowsExactly<ArgumentOutOfRangeException>(() => ItemsTable.AreaOf((ItemType)99));
        Assert.Contains(ItemType.Initiative, ItemsTable.Creatable);
        CollectionAssert.AreEqual(new[] { Level.Create, Level.Triage, Level.ManageAll }, RightsCatalog.Of(Area.Initiatives).Levels.Select(l => l.Level).ToArray());

        // Keys of one or two letters, the whole prefix: IN is an initiative's, I an idea's.
        var key = ItemKinds.KeyPattern().Match("IN-12");
        Assert.AreEqual(("IN", "12"), (key.Groups[1].Value, key.Groups[2].Value));
        Assert.AreEqual("I", ItemKinds.KeyPattern().Match("I-3").Groups[1].Value);
        Assert.IsFalse(ItemKinds.KeyPattern().IsMatch("INI-3"));
        Assert.AreEqual(ItemType.Initiative, ItemKinds.All.Single(k => ItemEntity.Prefix(k.Type) == "IN").Type);

        CollectionAssert.AreEqual(new[] { "idea", "project", "initiative" }, SectionTypes.Names.ToArray());
        Assert.IsTrue(ItemKinds.HasSections(ItemType.Initiative));
        Assert.IsFalse(ItemKinds.HasSections(ItemType.Lead));
        Assert.AreEqual(Level.Triage, McpRights.For(new UserRights(false, new Dictionary<Area, Level> { [Area.Initiatives] = Level.Triage }),
            McpTokenKind.Write).Levels[Area.Initiatives]);
    }

    /// <summary>
    /// doc 20 §6.5: a user of a group without rights submits with only <i>Initiatives: Create</i>. The status is the form's
    /// default whatever the client sends, the shares exactly the form's (the batch's share merges into the server's), the submitter
    /// the owner. The triage group edits it; a colleague of another group sees nothing of it, but every user receives the form.
    /// </summary>
    [TestMethod]
    public async Task ASubmitterWithOnlyTheRightSubmitsToTheFormsGroups()
    {
        var s = await SetUpAsync("in-flow");
        var colleague = await UserAsync(app, "in-flow-col", await GroupAsync(app, "in-flow-other"));
        var colleagueClient = new SyncClient(app.ClientFor(colleague, Submit));
        var (id, batch) = (Ids.New(), Ids.New());

        var answer = await s.SubmitterClient.SyncAllAsync(
        [
            Insert("items", id, Initiative("Automated invoice recognition", s.Form, s.InReview), batch),
            Insert("item_shares", Ids.New(), Share(id, s.TriageGroup, "edit"), batch),
        ]);
        CollectionAssert.AreEqual(new[] { "accepted", "accepted" }, Codes(answer), answer.ToJsonString());
        Assert.IsNotNull(answer.Arr("results")[1].Str("mergedInto"), "the batch's share is the server's");

        var item = await StoredAsync(id);
        Assert.AreEqual((ItemType.Initiative, s.Submitted, s.Submitter, s.Form), (item.Type, item.StatusId, item.OwnerUserId, item.InitiativeFormId));
        Assert.IsNotNull(item.Number);
        Assert.IsNotNull(item.StatusChangedAt);
        CollectionAssert.AreEquivalent(new[] { (s.TriageGroup, ItemAccess.Edit) }, await SharesAsync(id));

        var mine = s.SubmitterClient.Row("items", id);
        Assert.AreEqual(("manage", s.Form.ToString(), s.Submitted.ToString()), (mine.Str("access"), mine.Str("initiativeFormId"), mine.Str("statusId")));
        await s.TriagerClient.SyncAllAsync();
        Assert.AreEqual("edit", s.TriagerClient.Row("items", id).Str("access"));
        await colleagueClient.SyncAllAsync();
        Assert.IsNull(colleagueClient.Row("items", id), "another group's colleague");
        Assert.IsNotNull(colleagueClient.Row("initiative_forms", s.Form), "the forms are configuration every user receives");
        Assert.AreEqual(1, colleagueClient.Rows("initiative_form_shares").Count(r => r.Str("formId") == s.Form.ToString()));

        await using var db = app.NewDb();
        var (operations, _) = await new HistoryPresenter(db, new Viewer(s.Submitter, false, [], TestUsers.Parse(Submit)))
            .ReadAsync(id, new HistoryFilter(), 0, 10, CancellationToken.None);
        StringAssert.StartsWith(operations.Single().Headline, $"Created initiative IN-{item.Number}");
    }

    /// <summary>The insert's preconditions: the right, a form – live, not archived, available to the user (an admin may use any).</summary>
    [TestMethod]
    public async Task WithoutTheRightOrAnAvailableFormNothingIsSubmitted()
    {
        var s = await SetUpAsync("in-pre");
        var insiders = await GroupAsync(app, "in-pre-insiders");
        var insider = await UserAsync(app, "in-pre-insider", insiders);
        var closed = await FormAsync(app, s.Submitted, [(s.TriageGroup, "edit")], availableTo: [insiders]);
        var archived = await FormAsync(app, s.Submitted, [(s.TriageGroup, "edit")]);
        (await app.Client(TestUsers.Admin).PostEmptyAsync($"/api/v1/config/initiative-forms/{archived}/archive")).EnsureSuccessStatusCode();
        var noRight = new SyncClient(app.ClientFor(s.Submitter, ""));

        Assert.AreEqual("missing_right", Code(await noRight.SyncAsync([Insert("items", Ids.New(), Initiative("No right", s.Form))], pull: false)));
        var answer = await s.SubmitterClient.SyncAsync(
        [
            Insert("items", Ids.New(), Item("initiative", "Without a form", null)),
            Insert("items", Ids.New(), Initiative("Unknown form", Ids.New())),
            Insert("items", Ids.New(), Initiative("Archived form", archived)),
            Insert("items", Ids.New(), Initiative("Not for me", closed)),
        ], pull: false);
        CollectionAssert.AreEqual(new[] { "validation_failed", "validation_failed", "validation_failed", "missing_access" }, Codes(answer),
            answer.ToJsonString());
        var note = await new SyncClient(app.ClientFor(s.Submitter, $"{Submit},Notes:Create")).SyncAsync(
            [Insert("items", Ids.New(), Item("note", "A note with a form", null, new JsonObject { ["initiativeFormId"] = s.Form.ToString() }))], pull: false);
        Assert.AreEqual("validation_failed", Code(note), "only initiatives have a form");

        var mine = Ids.New();
        Assert.AreEqual("accepted", Code(await new SyncClient(app.ClientFor(insider, Submit)).SyncAsync([Insert("items", mine, Initiative("For us", closed))],
            pull: false)));
        Assert.AreEqual(closed, (await StoredAsync(mine)).InitiativeFormId);
        Assert.AreEqual("accepted", Code(await new SyncClient(app.ClientWithRights("admin")).SyncAsync(
            [Insert("items", Ids.New(), Initiative("An admin's", closed))], pull: false)));
        // The form never changes.
        var row = await StoredAsync(mine);
        var patch = await new SyncClient(app.ClientFor(insider, Submit)).SyncAsync(
            [Patch("items", mine, row.Rev, ("initiativeFormId", closed.ToString(), s.Form.ToString()))], pull: false);
        Assert.AreEqual("not_patchable", Code(patch));
    }

    /// <summary>
    /// doc 20 §6.5: the shares in the batch are exactly the form's – another group or another access is refused, none sent still
    /// gives the form's; later changes are the Share dialog's (a share in a later batch is refused, as for every item).
    /// </summary>
    [TestMethod]
    public async Task TheSharesInTheBatchAreExactlyTheForms()
    {
        var s = await SetUpAsync("in-shares");
        var elsewhere = await GroupAsync(app, "in-shares-elsewhere");
        var (id, batch) = (Ids.New(), Ids.New());
        var answer = await s.SubmitterClient.SyncAsync(
        [
            Insert("items", id, Initiative("Routed elsewhere", s.Form), batch),
            Insert("item_shares", Ids.New(), Share(id, elsewhere, "edit"), batch),
            Insert("item_shares", Ids.New(), Share(id, s.TriageGroup, "read"), batch),
            Insert("item_shares", Ids.New(), Share(id, s.TriageGroup, "manage"), batch),
        ], pull: false);
        CollectionAssert.AreEqual(new[] { "accepted", "missing_access", "missing_access", "missing_access" }, Codes(answer), answer.ToJsonString());
        CollectionAssert.AreEquivalent(new[] { (s.TriageGroup, ItemAccess.Edit) }, await SharesAsync(id));

        var bare = Ids.New();
        Assert.AreEqual("accepted", Code(await s.SubmitterClient.SyncAsync([Insert("items", bare, Initiative("No shares sent", s.Form))], pull: false)));
        CollectionAssert.AreEquivalent(new[] { (s.TriageGroup, ItemAccess.Edit) }, await SharesAsync(bare));
        Assert.AreEqual("missing_access", Code(await s.SubmitterClient.SyncAsync([Insert("item_shares", Ids.New(), Share(bare, elsewhere, "read"))],
            pull: false)));

        // As its owner, the submitter shares it further afterwards (online).
        using var shared = await app.ClientFor(s.Submitter, Submit).PutJsonAsync($"/api/v1/items/{bare}/shares", new JsonArray(
            new JsonObject { ["groupId"] = s.TriageGroup.ToString(), ["access"] = "edit" }, new JsonObject { ["groupId"] = elsewhere.ToString(), ["access"] = "read" }));
        Assert.AreEqual(HttpStatusCode.OK, shared.StatusCode, await shared.Content.ReadAsStringAsync());
        Assert.HasCount(2, await SharesAsync(bare));
    }

    /// <summary>doc 20 §6.5: the status changes with <i>Initiatives: Triage</i> and edit – never its submitter's, though they own it.</summary>
    [TestMethod]
    public async Task OnlyInitiativesManageChangesTheStatus()
    {
        var s = await SetUpAsync("in-status");
        var readers = await GroupAsync(app, "in-status-readers");
        var form = await FormAsync(app, s.Submitted, [(s.TriageGroup, "edit"), (readers, "read")]);
        var helper = await UserAsync(app, "in-status-helper", s.TriageGroup);
        var reader = await UserAsync(app, "in-status-reader", readers);
        var id = Ids.New();
        Assert.AreEqual("accepted", Code(await s.SubmitterClient.SyncAsync([Insert("items", id, Initiative("Status rules", form))], pull: false)));
        JsonObject StatusPatch(int rev, Guid to) => Patch("items", id, rev, ("statusId", s.Submitted.ToString(), to.ToString()));
        var rev = (await StoredAsync(id)).Rev;

        Assert.AreEqual("missing_right", Code(await s.SubmitterClient.SyncAsync([StatusPatch(rev, s.InReview)], pull: false)), "its owner");
        Assert.AreEqual("accepted", Code(await s.SubmitterClient.SyncAsync([Patch("items", id, rev, ("title", "Status rules", "Status rules, edited"))],
            pull: false)), "but its fields");
        rev = (await StoredAsync(id)).Rev;
        Assert.AreEqual("missing_right", Code(await new SyncClient(app.ClientFor(helper, Submit)).SyncAsync([StatusPatch(rev, s.InReview)], pull: false)),
            "edit without Manage");
        Assert.AreEqual("missing_access", Code(await new SyncClient(app.ClientFor(reader, Triage)).SyncAsync([StatusPatch(rev, s.InReview)], pull: false)),
            "Manage with read access");
        var before = (await StoredAsync(id)).StatusChangedAt;
        Assert.AreEqual("accepted", Code(await s.TriagerClient.SyncAsync([StatusPatch(rev, s.InReview)], pull: false)));
        var item = await StoredAsync(id);
        Assert.AreEqual(s.InReview, item.StatusId);
        Assert.IsTrue(item.StatusChangedAt >= before);
        // A status of another type stays refused.
        var idea = await StatusAsync(app, ItemType.Idea);
        Assert.AreEqual("validation_failed", Code(await s.TriagerClient.SyncAsync(
            [Patch("items", id, item.Rev, ("statusId", s.InReview.ToString(), idea.ToString()))], pull: false)));
    }

    /// <summary>Initiatives:MaxPerUserPerDay: everyone may submit, so the next one beyond it within 24 hours is refused – deleted ones count.</summary>
    [TestMethod]
    public async Task TheDailyLimitStopsAFlood()
    {
        var s = await SetUpAsync("in-limit");
        using var limited = new TestApp(new Dictionary<string, string?> { ["Initiatives:MaxPerUserPerDay"] = "2" });
        var client = new SyncClient(limited.ClientFor(s.Submitter, Submit));
        var (first, second) = (Ids.New(), Ids.New());
        Assert.AreEqual("accepted", Code(await client.SyncAsync([Insert("items", first, Initiative("One", s.Form))], pull: false)));
        Assert.AreEqual("accepted", Code(await client.SyncAsync([Insert("items", second, Initiative("Two", s.Form))], pull: false)));
        Assert.AreEqual("accepted", Code(await client.SyncAsync([Delete("items", second, (await StoredAsync(second)).Rev)], pull: false)));
        var third = await client.SyncAsync([Insert("items", Ids.New(), Initiative("Three", s.Form))], pull: false);
        Assert.AreEqual(SyncCodes.DailyLimit, Code(third));
        StringAssert.Contains(third.Arr("results")[0].Str("message"), "2 initiatives within the last 24 hours");
        // Other types and other users aren't counted.
        var other = await UserAsync(app, "in-limit-other");
        Assert.AreEqual("accepted", Code(await new SyncClient(limited.ClientFor(other, Submit)).SyncAsync(
            [Insert("items", Ids.New(), Initiative("Someone else's", s.Form))], pull: false)));
        Assert.AreEqual("accepted", Code(await new SyncClient(limited.ClientFor(s.Submitter, "Notes:Create")).SyncAsync(
            [Insert("items", Ids.New(), Note("A note"))], pull: false)));
    }

    /// <summary>Decision #11: no status reports and no milestones on initiatives – reporting starts once it is an idea or a project.</summary>
    [TestMethod]
    public async Task InitiativesHaveNoReportsAndNoMilestones()
    {
        var s = await SetUpAsync("in-noreport");
        var id = Ids.New();
        Assert.AreEqual("accepted", Code(await s.SubmitterClient.SyncAsync([Insert("items", id, Initiative("No reports", s.Form))], pull: false)));
        var type = await Content.ReportKit.ReportTypeAsync(app, "project");
        var answer = await s.TriagerClient.SyncAsync(
        [
            Insert("status_reports", Ids.New(), Row(("itemId", id.ToString()), ("typeId", type.ToString()), ("title", "Report"), ("summary", "Done"),
                ("occurredOn", "2026-11-29"), ("level", 1))),
            Insert("milestones", Ids.New(), Row(("itemId", id.ToString()), ("kind", "milestone"), ("title", "M1"), ("sortOrder", "a0"))),
        ], pull: false);
        CollectionAssert.AreEqual(new[] { "validation_failed", "validation_failed" }, Codes(answer), answer.ToJsonString());
        Assert.AreEqual("Notes and initiatives have no reports.", answer.Arr("results")[0]!["errors"]!["itemId"]![0]!.GetValue<string>());
        Assert.AreEqual("Milestones belong to projects.", answer.Arr("results")[1]!["errors"]!["itemId"]![0]!.GetValue<string>());
    }

    /// <summary>
    /// doc 20 §6.2, §6.3: the submission's batch carries the form's sections, their values and the <i>Submitter</i> assignment of the
    /// user's own person; a section default for initiatives that the submitter can't see comes from the server; a section of ideas
    /// only is refused. The triage team asks the submitter for more in a section (P8's form requests work on initiatives).
    /// </summary>
    [TestMethod]
    public async Task SectionsValuesAndFormRequestsWorkOnInitiatives()
    {
        var s = await SetUpAsync("in-sections");
        var proposal = await SectionAsync(app, ["idea", "initiative"]);
        var (text, _) = await FieldAsync(app, proposal, FieldType.Text);
        var ideasOnly = await SectionAsync(app, ["idea"]);
        // Triage: default for initiatives, only the triage group sees it.
        Guid triage;
        await using (var db = app.NewDb())
        {
            var section = new SectionEntity { Id = Ids.New(), Name = $"Triage {Tag()}", AppliesTo = ["initiative"], DefaultFor = ["initiative"] };
            db.Sections.Add(section);
            await db.SaveChangesAsync();
            db.SectionGroups.Add(new SectionGroupEntity { SectionId = section.Id, GroupId = s.TriageGroup, Access = SectionAccess.View });
            await db.SaveChangesAsync();
            triage = section.Id;
        }
        var submitterRole = await ProjectOwnerTests.RoleAsync(app, ItemAccess.Report, $"Submitter {Tag()}");
        var person = await ProjectOwnerTests.PersonOfAsync(app, s.Submitter);
        var (id, batch, itemSection, assignment) = (Ids.New(), Ids.New(), Ids.New(), Ids.New());

        var answer = await s.SubmitterClient.SyncAsync(
        [
            Insert("items", id, Initiative("With sections", s.Form), batch),
            Insert("item_shares", Ids.New(), Share(id, s.TriageGroup, "edit"), batch),
            Insert("item_sections", itemSection, Row(("itemId", id.ToString()), ("sectionId", proposal.ToString()), ("sortOrder", 10)), batch),
            Insert("field_values", Ids.New(), Row(("itemId", id.ToString()), ("fieldId", text.ToString()), ("value", "The problem")), batch),
            Insert("assignments", assignment, ProjectOwnerTests.Assignment(id, person, submitterRole, "Submitter"), batch),
            Insert("item_sections", Ids.New(), Row(("itemId", id.ToString()), ("sectionId", ideasOnly.ToString()), ("sortOrder", 20)), batch),
        ], pull: false);
        CollectionAssert.AreEqual(new[] { "accepted", "accepted", "accepted", "accepted", "accepted", "validation_failed" }, Codes(answer),
            answer.ToJsonString());
        await using (var db = app.NewDb())
        {
            CollectionAssert.AreEquivalent(new[] { proposal, triage },
                await db.ItemSections.Where(x => x.ItemId == id && !x.Deleted).Select(x => x.SectionId).ToListAsync(), "the hidden Triage by the server");
        }

        var request = await s.TriagerClient.SyncAsync([Insert("form_requests", Ids.New(), Row(("itemId", id.ToString()),
            ("sectionId", proposal.ToString()), ("personId", person.ToString()), ("message", "More, please"), ("dueOn", "2026-12-15")))], pull: false);
        Assert.AreEqual("accepted", Code(request), request.ToJsonString());
        await s.SubmitterClient.SyncAllAsync();
        Assert.AreEqual(1, s.SubmitterClient.Rows("form_requests").Count(r => r.Str("itemId") == id.ToString()), "it reaches them");
    }

    /// <summary>As <c>SyncSecurityTests</c>: a submitter's pull holds their own initiatives, never another submitter's of the same form.</summary>
    [TestMethod]
    public async Task ASubmittersPullHoldsTheirOwnInitiativesOnly()
    {
        var s = await SetUpAsync("in-pull");
        var other = await UserAsync(app, "in-pull-other", await GroupAsync(app, "in-pull-plain"));
        var otherClient = new SyncClient(app.ClientFor(other, Submit));
        var (mine, theirs) = (Ids.New(), Ids.New());
        Assert.AreEqual("accepted", Code(await s.SubmitterClient.SyncAsync([Insert("items", mine, Initiative("Mine", s.Form))], pull: false)));
        Assert.AreEqual("accepted", Code(await otherClient.SyncAsync([Insert("items", theirs, Initiative("Theirs", s.Form))], pull: false)));

        await s.SubmitterClient.SyncAllAsync();
        await otherClient.SyncAllAsync();
        var submitterInitiatives = s.SubmitterClient.Rows("items").Where(r => r.Str("type") == "initiative").Select(r => r.Str("id")).ToList();
        CollectionAssert.Contains(submitterInitiatives, mine.ToString());
        CollectionAssert.DoesNotContain(submitterInitiatives, theirs.ToString());
        Assert.IsFalse(s.SubmitterClient.Rows("item_shares").Any(r => r.Str("itemId") == theirs.ToString()));
        Assert.IsNull(otherClient.Row("items", mine));
        await s.TriagerClient.SyncAllAsync();
        Assert.IsNotNull(s.TriagerClient.Row("items", mine));
        Assert.IsNotNull(s.TriagerClient.Row("items", theirs));
    }
}
