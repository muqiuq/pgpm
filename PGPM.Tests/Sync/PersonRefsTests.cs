using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using PGPM.Config;
using PGPM.Items;
using PGPM.Lib.Helper;
using PGPM.Persons;
using static PGPM.Tests.Content.ContentKit;
using static PGPM.Tests.Sync.SyncKit;

namespace PGPM.Tests.Sync;

/// <summary>
/// Only the persons one works with on the device (docs/18): <c>person_refs</c> maintained for every kind on every write –
/// assigned (item and milestone), person field values (with their section), person cards on maps, owners, authors (kept),
/// self –, the pull and <c>reconcile</c> by the same rule, a person field of a hidden section never visible.
/// </summary>
[TestClass]
public sealed class PersonRefsTests
{
    private const string Rights = "Notes:Create,Ideas:Create,Projects:Create,Maps:Create";

    private static TestApp app = null!;

    [ClassInitialize]
    public static void Start(TestContext _) => app = new TestApp();

    [ClassCleanup]
    public static void Stop() => app.Dispose();

    /// <summary>A person of the directory (as the directory job writes them: by nobody), with no user.</summary>
    internal static async Task<Guid> DirectoryPersonAsync(TestApp app, string name, string? department = null, string? email = null, bool active = true)
    {
        await using var db = app.NewDb();
        var person = new PersonEntity
        {
            Id = Ids.New(), Source = PersonSource.Microsoft, EntraTenantId = Guid.NewGuid(), EntraObjectId = Guid.NewGuid(), DisplayName = name,
            Email = email ?? $"{Guid.NewGuid():N}@directory.example", Department = department, IsActive = active, UserType = "Member",
        };
        db.Persons.Add(person);
        await db.SaveChangesAsync();
        return person.Id;
    }

    internal static async Task<Guid> PersonOfAsync(TestApp app, Guid user)
    {
        await using var db = app.NewDb();
        return await db.Persons.Where(p => p.UserId == user).Select(p => p.Id).SingleAsync();
    }

    private static async Task<List<string>> RefsAsync(Guid person)
    {
        await using var db = app.NewDb();
        return (await db.PersonRefs.AsNoTracking().Where(r => r.PersonId == person).ToListAsync())
            .Select(r => $"{PGPM.Data.EnumText.Of(r.Kind)}:{Short(r.ItemId)}:{Short(r.MapId)}:{Short(r.SectionId)}:{Short(r.UserId)}").Order().ToList();
    }

    private static string Short(Guid? id) => id is { } g ? g.ToString()[^6..] : "-";

    private static string Ref(string kind, Guid? item = null, Guid? map = null, Guid? section = null, Guid? user = null) =>
        $"{kind}:{Short(item)}:{Short(map)}:{Short(section)}:{Short(user)}";

    private static JsonObject Row(params (string Key, JsonNode? Value)[] values)
    {
        var row = new JsonObject();
        foreach (var (key, value) in values)
        {
            row[key] = value;
        }
        return row;
    }

    private static JsonObject Assignment(Guid item, Guid person, bool milestone = false) =>
        Row((milestone ? "milestoneId" : "itemId", item.ToString()), ("personId", person.ToString()), ("sortOrder", "a0"));

    private static async Task<JsonObject> ReconcileAsync(SyncClient client, Guid[]? have = null, Guid[]? need = null, Guid[]? needUsers = null)
    {
        using var response = await client.Http.PostAsJsonAsync("/api/v1/persons/reconcile", new { have, need, needUsers });
        return await response.JsonAsync();
    }

    private static List<string?> IdsOf(JsonObject answer, string key) =>
        answer.Arr(key).Select(n => n is JsonObject o ? o.Str("id") : n!.GetValue<string>()).ToList();

    /// <summary>
    /// An assignment makes the person visible to the item's readers, in the pull and by reconcile; a second source (a milestone)
    /// keeps it when the first goes; the last one gone, the person leaves: <c>gone</c>.
    /// </summary>
    [TestMethod]
    public async Task AssignedRefsFollowTheAssignmentsOfTheItemAndItsMilestones()
    {
        var team = await GroupAsync(app, "assignedrefs");
        var owner = await UserAsync(app, "assigned-owner", team);
        var reader = await UserAsync(app, "assigned-reader", team);
        var stranger = await UserAsync(app, "assigned-stranger");
        var anna = await DirectoryPersonAsync(app, "Anna Assigned");
        var status = await StatusAsync(app, ItemType.Project);
        var ownerClient = new SyncClient(app.ClientFor(owner, Rights));
        var (project, share, milestone, onItem, onMilestone) = (Ids.New(), Ids.New(), Ids.New(), Ids.New(),
            Ids.New());
        var batch = Ids.New();
        var created = await ownerClient.SyncAllAsync(
        [
            Insert("items", project, Item("project", "Assigned", status), batch),
            Insert("item_shares", share, Share(project, team, "read"), batch),
            Insert("milestones", milestone, Row(("itemId", project.ToString()), ("kind", "gate"), ("title", "G1"), ("sortOrder", "a0"))),
            Insert("assignments", onItem, Assignment(project, anna)),
            Insert("assignments", onMilestone, Assignment(milestone, anna, milestone: true)),
        ]);
        Assert.IsTrue(created.Arr("results").All(r => r.Str("status") == "accepted"), created["results"]!.ToJsonString());
        CollectionAssert.AreEqual(new[] { Ref("assigned", project) }, await RefsAsync(anna));

        var readerClient = new SyncClient(app.ClientFor(reader, ""));
        await readerClient.SyncAllAsync();
        Assert.IsNotNull(readerClient.Row("persons", anna), "an item's reader gets its assigned persons");
        var strangerClient = new SyncClient(app.ClientFor(stranger, ""));
        await strangerClient.SyncAllAsync();
        Assert.IsNull(strangerClient.Row("persons", anna));
        Assert.AreEqual(0, IdsOf(await ReconcileAsync(strangerClient, need: [anna]), "rows").Count);

        // The item's assignment goes: the milestone's keeps the ref.
        await ownerClient.SyncAllAsync([Delete("assignments", onItem, ownerClient.Row("assignments", onItem).Int("rev"))]);
        CollectionAssert.AreEqual(new[] { Ref("assigned", project) }, await RefsAsync(anna));
        // The milestone's too: the person leaves the reader's device.
        await ownerClient.SyncAllAsync([Delete("assignments", onMilestone, ownerClient.Row("assignments", onMilestone).Int("rev"))]);
        Assert.AreEqual(0, (await RefsAsync(anna)).Count);
        CollectionAssert.AreEqual(new[] { anna.ToString() }, IdsOf(await ReconcileAsync(readerClient, have: [anna]), "gone"));

        // Assigned again, and the milestone deleted with its assignment: the item's assignment alone remains.
        var again = Ids.New();
        await ownerClient.SyncAllAsync([Insert("assignments", again, Assignment(milestone, anna, milestone: true))]);
        CollectionAssert.AreEqual(new[] { Ref("assigned", project) }, await RefsAsync(anna));
        await ownerClient.SyncAllAsync([Delete("milestones", milestone, ownerClient.Row("milestones", milestone).Int("rev"))]);
        Assert.AreEqual(0, (await RefsAsync(anna)).Count, "a deleted milestone's assignments go with it");
    }

    /// <summary>
    /// A person field's value is visible with its section: a reader who doesn't see the section never gets the person (P5: no
    /// trace), not in the pull, not by reconcile; clearing the value removes the ref.
    /// </summary>
    [TestMethod]
    public async Task APersonFieldCountsOnlyWhereItsSectionIsVisible()
    {
        var team = await GroupAsync(app, "fieldrefs");
        var insiders = await GroupAsync(app, "fieldrefs-insiders");
        var owner = await UserAsync(app, "field-owner", team, insiders);
        var insider = await UserAsync(app, "field-insider", team, insiders);
        var outsider = await UserAsync(app, "field-outsider", team);
        var ben = await DirectoryPersonAsync(app, "Ben Field");
        var hidden = await SectionAsync(app, ["idea"], (insiders, SectionAccess.View));
        var field = await FieldAsync(app, hidden, FieldType.Person);
        var status = await StatusAsync(app, ItemType.Idea);
        var ownerClient = new SyncClient(app.ClientFor(owner, Rights));
        var (idea, value) = (Ids.New(), Ids.New());
        var batch = Ids.New();
        var created = await ownerClient.SyncAllAsync(
        [
            Insert("items", idea, Item("idea", "Hidden owner", status), batch),
            Insert("item_shares", Ids.New(), Share(idea, team, "read"), batch),
            Insert("field_values", value, Row(("itemId", idea.ToString()), ("fieldId", field.Id.ToString()), ("value", new JsonArray(ben.ToString())))),
        ]);
        Assert.IsTrue(created.Arr("results").All(r => r.Str("status") == "accepted"), created["results"]!.ToJsonString());
        var ownerPerson = await PersonOfAsync(app, owner);
        CollectionAssert.AreEqual(new[] { Ref("field", idea, section: hidden) }, await RefsAsync(ben));
        // The owner's change of the hidden value is a section-bound author ref.
        CollectionAssert.Contains(await RefsAsync(ownerPerson), Ref("author", idea, section: hidden));

        var insiderClient = new SyncClient(app.ClientFor(insider, ""));
        await insiderClient.SyncAllAsync();
        Assert.IsNotNull(insiderClient.Row("persons", ben));
        var outsiderClient = new SyncClient(app.ClientFor(outsider, ""));
        await outsiderClient.SyncAllAsync();
        Assert.IsNull(outsiderClient.Row("persons", ben), "a person field of a hidden section leaves no trace");
        Assert.AreEqual(0, IdsOf(await ReconcileAsync(outsiderClient, need: [ben]), "rows").Count);
        CollectionAssert.AreEqual(new[] { ben.ToString() }, IdsOf(await ReconcileAsync(outsiderClient, have: [ben]), "gone"));
        // Admins by the same rule: they see every section.
        var adminClient = new SyncClient(app.ClientFor(await UserAsync(app, "field-admin"), "admin"));
        CollectionAssert.AreEqual(new[] { ben.ToString() }, IdsOf(await ReconcileAsync(adminClient, need: [ben]), "rows"));

        // Cleared: the ref goes.
        await ownerClient.SyncAllAsync([Patch("field_values", value, ownerClient.Row("field_values", value).Int("rev"),
            ("value", new JsonArray(ben.ToString()), new JsonArray()))]);
        Assert.AreEqual(0, (await RefsAsync(ben)).Count);
        CollectionAssert.AreEqual(new[] { ben.ToString() }, IdsOf(await ReconcileAsync(insiderClient, have: [ben]), "gone"));
    }

    /// <summary>A person card puts the person on the devices of the map's readers; the last card deleted takes it off.</summary>
    [TestMethod]
    public async Task APersonCardOnAMapMakesThePersonVisibleToTheMapsReaders()
    {
        var team = await GroupAsync(app, "maprefs");
        var owner = await UserAsync(app, "map-owner", team);
        var reader = await UserAsync(app, "map-reader", team);
        var clara = await DirectoryPersonAsync(app, "Clara Card");
        var ownerClient = new SyncClient(app.ClientFor(owner, Rights));
        var (map, layer, card) = (Ids.New(), Ids.New(), Ids.New());
        var batch = Ids.New();
        var created = await ownerClient.SyncAllAsync(
        [
            Insert("maps", map, Row(("kind", "canvas"), ("name", "Stakeholders"), ("settings", new JsonObject()), ("isTemplate", false)), batch),
            Insert("map_shares", Ids.New(), Row(("mapId", map.ToString()), ("groupId", team.ToString()), ("access", "read")), batch),
            Insert("map_layers", layer, Row(("mapId", map.ToString()), ("name", "Base"), ("sortOrder", "a0"), ("isVisible", true), ("isLocked", false))),
            Insert("map_elements", card, Row(("mapId", map.ToString()), ("layerId", layer.ToString()), ("kind", "person"), ("z", "a0"), ("x", 0), ("y", 0),
                ("width", 100), ("height", 50), ("style", new JsonObject()), ("personId", clara.ToString()))),
        ]);
        Assert.IsTrue(created.Arr("results").All(r => r.Str("status") == "accepted"), created["results"]!.ToJsonString());
        CollectionAssert.AreEqual(new[] { Ref("map", map: map) }, await RefsAsync(clara));
        CollectionAssert.IsSubsetOf(new[] { Ref("owner", map: map), Ref("author", map: map) }, await RefsAsync(await PersonOfAsync(app, owner)));
        var readerClient = new SyncClient(app.ClientFor(reader, ""));
        await readerClient.SyncAllAsync();
        Assert.IsNotNull(readerClient.Row("persons", clara));

        await ownerClient.SyncAllAsync([Delete("map_elements", card, ownerClient.Row("map_elements", card).Int("rev"))]);
        Assert.AreEqual(0, (await RefsAsync(clara)).Count);
        CollectionAssert.AreEqual(new[] { clara.ToString() }, IdsOf(await ReconcileAsync(readerClient, have: [clara]), "gone"));
    }

    /// <summary>
    /// The owner's person is visible to the item's readers; a transfer moves the owner ref. Whoever changed the item is an author:
    /// the ref stays when the access to change it went.
    /// </summary>
    [TestMethod]
    public async Task OwnerRefsFollowTheOwnerAndAuthorRefsStay()
    {
        var team = await GroupAsync(app, "ownerrefs");
        var owner = await UserAsync(app, "owner-old", team);
        var next = await UserAsync(app, "owner-new", team);
        var editor = await UserAsync(app, "owner-editor", team);
        var reader = await UserAsync(app, "owner-reader", team);
        var ownerClient = new SyncClient(app.ClientFor(owner, Rights));
        var (note, share) = (Ids.New(), Ids.New());
        var batch = Ids.New();
        await ownerClient.SyncAllAsync([Insert("items", note, Note("Handed over"), batch), Insert("item_shares", share, Share(note, team, "edit"), batch)]);
        var (ownerPerson, nextPerson, editorPerson) = (await PersonOfAsync(app, owner), await PersonOfAsync(app, next), await PersonOfAsync(app, editor));
        CollectionAssert.AreEqual(new[] { Ref("author", note), Ref("owner", note), Ref("self", user: owner) }, await RefsAsync(ownerPerson));

        var editorClient = new SyncClient(app.ClientFor(editor, ""));
        await editorClient.SyncAllAsync();
        await editorClient.SyncAllAsync([Patch("items", note, editorClient.Row("items", note).Int("rev"), ("title", "Handed over", "Edited"))]);
        CollectionAssert.Contains(await RefsAsync(editorPerson), Ref("author", note));

        using (var moved = await ownerClient.Http.PostAsJsonAsync($"/api/v1/items/{note}/owner", new { userId = next }))
        {
            Assert.AreEqual(HttpStatusCode.NoContent, moved.StatusCode);
        }
        CollectionAssert.AreEqual(new[] { Ref("author", note), Ref("self", user: owner) }, await RefsAsync(ownerPerson), "the old owner stays an author");
        CollectionAssert.AreEqual(new[] { Ref("owner", note), Ref("self", user: next) }, await RefsAsync(nextPerson));

        // The share goes: the editor reads nothing of it any more, the reader still sees the editor (an author of the item).
        using (var shared = await app.ClientFor(next, Rights).PutJsonAsync($"/api/v1/items/{note}/shares", new JsonArray()))
        {
            Assert.AreEqual(HttpStatusCode.OK, shared.StatusCode);
        }
        CollectionAssert.Contains(await RefsAsync(editorPerson), Ref("author", note));
        var readerClient = new SyncClient(app.ClientFor(reader, ""));
        CollectionAssert.AreEqual(new[] { editorPerson.ToString() }, IdsOf(await ReconcileAsync(readerClient, have: [editorPerson]), "gone"),
            "the item is no longer the reader's");
        var nextClient = new SyncClient(app.ClientFor(next, Rights));
        await nextClient.SyncAllAsync();
        Assert.IsNotNull(nextClient.Row("persons", editorPerson), "the new owner sees who changed the item");
        Assert.IsNotNull(nextClient.Row("persons", ownerPerson));
        var byUser = await ReconcileAsync(nextClient, needUsers: [editor, owner, reader]);
        CollectionAssert.AreEquivalent(new[] { editorPerson.ToString(), ownerPerson.ToString() }, IdsOf(byUser, "rows"));
    }

    /// <summary>
    /// Self: the own person, and a manual person one created – on the creator's device only, until it is assigned. A Persons:
    /// Edit user patches a person that isn't on the device (the whole directory is writable to them).
    /// </summary>
    [TestMethod]
    public async Task OwnPersonsAndManualPersonsOneCreatedAreOnOnesOwnDevice()
    {
        var creator = await UserAsync(app, "self-creator");
        var other = await UserAsync(app, "self-other");
        var creatorClient = new SyncClient(app.ClientFor(creator, "Persons:Edit"));
        var extern1 = Ids.New();
        var created = await creatorClient.SyncAllAsync([Insert("persons", extern1, Row(("displayName", "Eva Extern"), ("companyName", "Partner AG")))]);
        Assert.AreEqual("accepted", Codes(created)[0]);
        CollectionAssert.AreEqual(new[] { Ref("self", user: creator) }, await RefsAsync(extern1));
        Assert.IsNotNull(creatorClient.Row("persons", await PersonOfAsync(app, creator)), "the own person");
        Assert.IsNotNull(creatorClient.Row("persons", extern1));

        var otherClient = new SyncClient(app.ClientFor(other, "Persons:Edit"));
        await otherClient.SyncAllAsync();
        Assert.IsNull(otherClient.Row("persons", extern1));
        Assert.IsNotNull(otherClient.Row("persons", await PersonOfAsync(app, other)));
        // Not on the other's device, yet theirs to patch with Persons: Edit.
        var patched = await otherClient.SyncAllAsync([Patch("persons", extern1, 1, ("notes", null, "Met at the fair"))]);
        Assert.AreEqual("accepted", Codes(patched)[0], patched["results"]!.ToJsonString());
        var noRight = await new SyncClient(app.ClientFor(other, "")).SyncAllAsync([Patch("persons", extern1, 2, ("notes", "Met at the fair", "x"))]);
        Assert.AreEqual("missing_right", Codes(noRight)[0]);
    }

    /// <summary>
    /// A person picked from the directory, not on the writer's device, is assigned as any other (the write rule); the writer's
    /// device asks for it by reconcile, and gets it.
    /// </summary>
    [TestMethod]
    public async Task ADirectoryPersonNotOnTheWritersDeviceIsAssigned()
    {
        var writer = await UserAsync(app, "directory-writer");
        var dora = await DirectoryPersonAsync(app, "Dora Directory");
        var client = new SyncClient(app.ClientFor(writer, Rights));
        await client.SyncAllAsync();
        Assert.IsNull(client.Row("persons", dora));
        Assert.AreEqual(0, IdsOf(await ReconcileAsync(client, need: [dora]), "rows").Count);
        var note = Ids.New();
        var answer = await client.SyncAllAsync([Insert("items", note, Note("With Dora")), Insert("assignments", Ids.New(), Assignment(note, dora))]);
        CollectionAssert.AreEqual(new[] { "accepted", "accepted" }, Codes(answer));
        Assert.IsNull(client.Row("persons", dora), "the person row is older than the cursor: the pull doesn't bring it");
        var reconciled = await ReconcileAsync(client, need: [dora], have: [dora]);
        CollectionAssert.AreEqual(new[] { dora.ToString() }, IdsOf(reconciled, "rows"));
        Assert.AreEqual(0, reconciled.Arr("gone").Count);
        Assert.AreEqual("Dora Directory", reconciled.Arr("rows")[0].Str("displayName"));
    }

    /// <summary>A restored item brings its refs' persons back; a deleted item's don't count (they're not on any device).</summary>
    [TestMethod]
    public async Task ADeletedItemsPersonsLeaveAndComeBackWithTheRestore()
    {
        var owner = await UserAsync(app, "trash-owner");
        var eric = await DirectoryPersonAsync(app, "Eric Trash");
        var client = new SyncClient(app.ClientFor(owner, Rights));
        var note = Ids.New();
        await client.SyncAllAsync([Insert("items", note, Note("Trashed")), Insert("assignments", Ids.New(), Assignment(note, eric))]);
        CollectionAssert.AreEqual(new[] { eric.ToString() }, IdsOf(await ReconcileAsync(client, need: [eric]), "rows"));
        await client.SyncAllAsync([Delete("items", note, client.Row("items", note).Int("rev"))]);
        CollectionAssert.AreEqual(new[] { eric.ToString() }, IdsOf(await ReconcileAsync(client, have: [eric]), "gone"));
        await using var db = app.NewDb();
        var batch = await db.Items.Where(i => i.Id == note).Select(i => i.DeleteBatchId).SingleAsync();
        using var restored = await client.Http.PostEmptyAsync($"/api/v1/trash/{batch}/restore");
        Assert.AreEqual(HttpStatusCode.OK, restored.StatusCode);
        CollectionAssert.AreEqual(new[] { eric.ToString() }, IdsOf(await ReconcileAsync(client, need: [eric]), "rows"));
    }

    /// <summary>
    /// A Microsoft sign-in links the user to the directory's person (docs/03 §5.3): that person becomes the user's own, the owner
    /// of their items, and an author wherever their earlier person was – so their names keep showing.
    /// </summary>
    [TestMethod]
    public async Task APersonThatBecomesAUsersTakesOverTheUsersRefs()
    {
        var user = await UserAsync(app, "linked-user");
        var manual = await PersonOfAsync(app, user);
        var client = new SyncClient(app.ClientFor(user, Rights));
        var note = Ids.New();
        await client.SyncAllAsync([Insert("items", note, Note("Before the link"))]);
        var (tenant, objectId) = (Guid.NewGuid(), Guid.NewGuid());
        Guid directory;
        await using (var db = app.NewDb())
        {
            var person = new PersonEntity
            {
                Id = Ids.New(), Source = PersonSource.Microsoft, EntraTenantId = tenant, EntraObjectId = objectId, DisplayName = "Linked In", IsActive = true,
            };
            db.Persons.Add(person);
            await db.SaveChangesAsync();
            directory = person.Id;
            var account = await db.Users.SingleAsync(u => u.Id == user);
            await UserPersons.LinkMicrosoftAsync(db, account, tenant, objectId, "Linked In", null, null, Audit.AuditWho.Seed, CancellationToken.None);
            await db.SaveChangesAsync();
        }
        CollectionAssert.AreEqual(new[] { Ref("author", note), Ref("owner", note), Ref("self", user: user) }, await RefsAsync(directory));
        CollectionAssert.AreEqual(new[] { Ref("author", note), Ref("self", user: user) }, await RefsAsync(manual), "the old person stays where it was");
    }

    [TestMethod]
    public async Task ReconcileRefusesTooManyIds()
    {
        var client = new SyncClient(app.ClientFor(await UserAsync(app, "reconcile-limits"), ""));
        using var response = await client.Http.PostAsJsonAsync("/api/v1/persons/reconcile",
            new { need = Enumerable.Range(0, 1001).Select(_ => Guid.NewGuid()).ToArray() });
        Assert.AreEqual(HttpStatusCode.BadRequest, response.StatusCode);
    }
}
