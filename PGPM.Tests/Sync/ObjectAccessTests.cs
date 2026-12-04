using System.Net;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using PGPM.Auth.Rights;
using PGPM.Items;
using PGPM.Sharing;
using PGPM.Lib.Helper;
using static PGPM.Tests.Sync.SyncKit;

namespace PGPM.Tests.Sync;

[TestClass]
public sealed class ObjectAccessTests
{
    private static TestApp app = null!;

    [ClassInitialize]
    public static void Start(TestContext _) => app = new TestApp();

    [ClassCleanup]
    public static void Stop() => app.Dispose();

    private static async Task PutAsync(HttpClient client, string path, JsonNode body, HttpStatusCode expected = HttpStatusCode.NoContent)
    {
        using var response = await client.PutJsonAsync(path, body);
        Assert.AreEqual(expected, response.StatusCode, await response.Content.ReadAsStringAsync());
    }

    private static JsonObject Level(string level) => new() { ["access"] = level };

    /// <summary>A group page's save of its Default Shares: the levels per type, in one request.</summary>
    private static JsonObject Defaults(params (string Area, string Level)[] levels) =>
        new() { ["levels"] = new JsonObject(levels.Select(l => KeyValuePair.Create(l.Area, (JsonNode?)JsonValue.Create(l.Level)))) };

    private static JsonObject Map(string name) => new() { ["name"] = name, ["kind"] = "canvas", ["settings"] = new JsonObject() };

    [TestMethod]
    public async Task DefaultsApplyAcrossCreatorsAndSurviveOldShareSaves()
    {
        var group = await GroupAsync(app, "rights-default");
        var member = await UserAsync(app, "default-member", group);
        var reader = new SyncClient(app.ClientFor(member));
        var owner = new SyncClient(app.ClientFor(await UserAsync(app, "default-owner"), "Notes:Create,Maps:Create"));
        var admin = app.Client(TestUsers.Admin);
        var (old, later, map) = (Ids.New(), Ids.New(), Ids.New());
        await owner.SyncAllAsync([Insert("items", old, Note("Default Share before")), Insert("maps", map, Map("Independent map"))]);
        await reader.SyncAllAsync();
        Assert.IsNull(reader.Row("items", old));
        var policy = $"/api/v1/groups/{group}/default-shares";
        await PutAsync(admin, policy, Defaults(("Notes", "read")));
        await owner.SyncAllAsync([Insert("items", later, Note("Default Share after"))]);
        Assert.AreEqual("read", owner.Row("groups", group)!["defaultShares"]!.Str("Notes"));
        await reader.SyncAllAsync();
        Assert.AreEqual("read", reader.Row("items", old).Str("access"));
        Assert.AreEqual("read", reader.Row("items", later).Str("access"));
        Assert.IsNull(reader.Row("maps", map));
        var groupShares = $"/api/v1/items/{old}/shares";
        await PutAsync(owner.Http, groupShares, new JsonArray(new JsonObject { ["groupId"] = group.ToString(), ["access"] = "edit" }), HttpStatusCode.OK);
        await reader.SyncAllAsync();
        Assert.AreEqual("edit", reader.Row("items", old).Str("access"));
        await PutAsync(owner.Http, groupShares, new JsonArray(), HttpStatusCode.OK);
        await reader.SyncAllAsync();
        Assert.AreEqual("read", reader.Row("items", old).Str("access"));
        await PutAsync(owner.Http, $"/api/v1/sharing/items/{old}/users/{member}", Level("report"));
        await PutAsync(admin, policy, Defaults(("Notes", "none")));
        await reader.SyncAllAsync();
        Assert.AreEqual("report", reader.Row("items", old).Str("access"));
        Assert.IsNull(reader.Row("items", later));
        await PutAsync(admin, policy, Defaults(("Maps", "report")), HttpStatusCode.BadRequest);
    }

    [TestMethod]
    public async Task OneSaveOfSeveralDefaultSharesResetsTheMembersOnce()
    {
        var group = await GroupAsync(app, "defaults-once");
        var member = await UserAsync(app, "defaults-once-member", group);
        var admin = app.Client(TestUsers.Admin);
        var policy = $"/api/v1/groups/{group}/default-shares";
        async Task<int> EpochAsync()
        {
            await using var db = app.NewDb();
            return await db.Users.Where(u => u.Id == member).Select(u => u.AccessEpoch).SingleAsync();
        }
        var epoch = await EpochAsync();
        await PutAsync(admin, policy, Defaults(("Notes", "read"), ("Projects", "report"), ("Maps", "edit")));
        Assert.AreEqual(epoch + 1, await EpochAsync(), "three types in one save: one reset");
        var levels = (await (await admin.GetAsync(policy)).JsonArrayAsync()).ToDictionary(s => s.Str("area")!, s => s.Str("access"));
        Assert.AreEqual("read", levels["Notes"]);
        Assert.AreEqual("report", levels["Projects"]);
        Assert.AreEqual("edit", levels["Maps"]);
        Assert.AreEqual("none", levels["Ideas"]);
        // Nothing changes: no reset; an invalid level among valid ones: nothing saved.
        await PutAsync(admin, policy, Defaults(("Notes", "read")));
        await PutAsync(admin, policy, Defaults(("Notes", "edit"), ("Apps", "report")), HttpStatusCode.BadRequest);
        Assert.AreEqual(epoch + 1, await EpochAsync());
        Assert.AreEqual("read", (await (await admin.GetAsync(policy)).JsonArrayAsync()).Single(s => s.Str("area") == "Notes").Str("access"));
        await PutAsync(admin, policy, Defaults(("Notes", "none"), ("Projects", "none"), ("Maps", "none")));
        Assert.AreEqual(epoch + 2, await EpochAsync());
    }

    [TestMethod]
    public async Task DirectAndRoleSourcesAppearOnceAndOnlyManagersCanInspectThem()
    {
        var group = await GroupAsync(app, "matrix-members");
        var user = await UserAsync(app, "direct-user", group);
        var reader = new SyncClient(app.ClientFor(user));
        var owner = new SyncClient(app.ClientFor(await UserAsync(app, "direct-owner"), "Notes:Create,Maps:Create"));
        var (item, map) = (Ids.New(), Ids.New());
        var title = $"Matrix-{item:N}";
        var role = await ProjectOwnerTests.RoleAsync(app, ItemAccess.Report);
        await owner.SyncAllAsync([Insert("items", item, Note(title)), Insert("maps", map, Map(title)),
            Insert("assignments", Ids.New(), ProjectOwnerTests.Assignment(item, await ProjectOwnerTests.PersonOfAsync(app, user), role))]);
        var direct = $"/api/v1/sharing/items/{item}/users/{user}";
        await PutAsync(owner.Http, direct, Level("edit"));
        await PutAsync(owner.Http, $"/api/v1/items/{item}/shares", new JsonArray(), HttpStatusCode.OK);
        await reader.SyncAllAsync();
        Assert.AreEqual("edit", reader.Row("items", item).Str("access"));
        var audience = $"/api/v1/sharing/items/{item}/audience?search=direct-user";
        var page = await (await owner.Http.GetAsync(audience)).JsonAsync();
        var row = page.Arr("items").Single()!;
        Assert.AreEqual(user.ToString(), row.Str("userId"));
        CollectionAssert.AreEquivalent(new[] { "direct", "role" }, row.Arr("sources").Select(s => s.Str("source")).ToArray());
        Assert.AreEqual(HttpStatusCode.Forbidden, (await reader.Http.GetAsync(audience)).StatusCode);
        Assert.AreEqual(HttpStatusCode.Forbidden, (await reader.Http.GetAsync($"/api/v1/items/{item}/shares/reach")).StatusCode);
        await PutAsync(reader.Http, direct, Level("manage"), HttpStatusCode.Forbidden);
        var admin = app.Client(TestUsers.Admin);
        var matrix = $"/api/v1/groups/matrix?axis=Notes&groupSearch=matrix-members&columnSearch={title}";
        var grid = await (await admin.GetAsync(matrix)).JsonAsync();
        Assert.AreEqual(0, grid.Arr("cells").Count);
        Assert.AreEqual(item.ToString(), grid["columns"]!.Arr("items").Single().Str("id"));
        Assert.AreEqual(HttpStatusCode.Forbidden, (await reader.Http.GetAsync(matrix)).StatusCode);
        await PutAsync(owner.Http, direct, Level("none"));
        await reader.SyncAllAsync();
        Assert.AreEqual("report", reader.Row("items", item).Str("access"));
        var mapShare = $"/api/v1/sharing/maps/{map}/users/{user}";
        await PutAsync(owner.Http, mapShare, Level("report"), HttpStatusCode.BadRequest);
        await PutAsync(owner.Http, mapShare, Level("manage"));
        await reader.SyncAllAsync();
        Assert.AreEqual("manage", reader.Row("maps", map).Str("access"));
        Assert.AreEqual(HttpStatusCode.OK, (await reader.Http.GetAsync($"/api/v1/sharing/maps/{map}/audience")).StatusCode);
        await PutAsync(owner.Http, mapShare, Level("none"));
        var evicted = await reader.SyncAllAsync();
        Assert.IsTrue(evicted.Arr("evictions").Any(e => e.Str("kind") == "map" && e.Str("id") == map.ToString()));
        var fresh = new SyncClient(reader.Http);
        await fresh.SyncAllAsync();
        Assert.IsNull(fresh.Row("maps", map));
    }

    [TestMethod]
    [DoNotParallelize] // Seeds a large assignment set under the shared sync counter.
    public async Task PullIncludesEveryRoleGrantForPeopleWithManyAssignments()
    {
        var owner = await UserAsync(app, "many-roles-owner");
        var user = await UserAsync(app, "many-roles-reader");
        var person = await ProjectOwnerTests.PersonOfAsync(app, user);
        var role = await ProjectOwnerTests.RoleAsync(app, ItemAccess.Report);
        var viewer = new Viewer(user, false, [], UserRights.None) { PersonId = person };
        await using var db = app.NewDb();
        await using var transaction = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.RepeatableRead);
        var items = Enumerable.Range(0, 1025).Select(n => new ItemEntity
        {
            Id = Ids.New(), OwnerUserId = owner, Title = $"Assigned {n}", Type = ItemType.Note,
        }).ToList();
        db.Items.AddRange(items);
        db.Assignments.AddRange(items.Select(i => new AssignmentEntity { Id = Ids.New(), ItemId = i.Id, PersonId = person, RoleId = role }));
        await db.SaveChangesAsync();
        var access = await AccessService.ForPullAsync(db, viewer, default);
        Assert.AreEqual(items.Count, await access.ReadableItems(viewer).CountAsync(i => i.OwnerUserId == owner));
        var levels = await access.ItemAccessAsync(viewer, items.Select(i => i.Id).ToList(), default);
        Assert.AreEqual(items.Count, levels.Count(v => v.Value == ItemAccess.Report));
    }

    [TestMethod]
    public async Task AppDefaultCoexistsWithDirectUserShare()
    {
        var group = await GroupAsync(app, "app-default");
        var user = await UserAsync(app, "app-default-reader", group);
        var reader = new SyncClient(app.ClientFor(user));
        var owner = new SyncClient(app.ClientFor(await UserAsync(app, "app-default-owner"), "Apps:Create"));
        var id = Ids.New();
        await owner.SyncAllAsync([Insert("apps", id, new JsonObject
        {
            ["name"] = "Shared app", ["code"] = "", ["datasets"] = new JsonArray("items"),
            ["contexts"] = new JsonArray(), ["settings"] = new JsonObject(),
        })]);
        var policy = $"/api/v1/groups/{group}/default-shares";
        var admin = app.Client(TestUsers.Admin);
        await PutAsync(admin, policy, Defaults(("Apps", "read")));
        await reader.SyncAllAsync();
        Assert.AreEqual("read", reader.Row("apps", id).Str("access"));
        await PutAsync(owner.Http, $"/api/v1/apps/{id}/shares", new JsonArray(new JsonObject { ["userId"] = user.ToString(), ["access"] = "edit" }), HttpStatusCode.OK);
        var page = await (await owner.Http.GetAsync($"/api/v1/sharing/apps/{id}/audience?search=app-default-reader")).JsonAsync();
        CollectionAssert.AreEquivalent(new[] { "direct", "default" }, page.Arr("items").Single()!.Arr("sources").Select(s => s.Str("source")).ToArray());
        await PutAsync(admin, policy, Defaults(("Apps", "none")));
        await reader.SyncAllAsync();
        Assert.AreEqual("edit", reader.Row("apps", id).Str("access"));
    }

    [TestMethod]
    public async Task ManageAllReachesUnsharedObjectsOfItsTypeAndRevocationResetsDevices()
    {
        var group = await GroupAsync(app, "global-notes");
        var reader = new SyncClient(app.ClientFor(await UserAsync(app, "global-user", group)));
        var owner = new SyncClient(app.ClientFor(await UserAsync(app, "global-owner"), "Notes:Create,Maps:Create"));
        var (item, map) = (Ids.New(), Ids.New());
        var title = $"Global-{item:N}";
        await owner.SyncAllAsync([Insert("items", item, Note(title)), Insert("maps", map, Map(title))]);
        await reader.SyncAllAsync();
        var admin = app.Client(TestUsers.Admin);
        var path = $"/api/v1/groups/{group}/rights";
        await PutAsync(admin, path, new JsonObject { ["rights"] = new JsonObject { ["Notes"] = "ManageAll" } }, HttpStatusCode.OK);
        await reader.SyncAllAsync();
        Assert.AreEqual("manage", reader.Row("items", item).Str("access"));
        Assert.IsNull(reader.Row("maps", map));
        var grid = await (await admin.GetAsync($"/api/v1/groups/matrix?axis=Notes&groupSearch=global-notes&columnSearch={title}")).JsonAsync();
        Assert.AreEqual("manageAll", grid.Arr("cells").Single().Str("source"));
        var memberships = await (await admin.GetAsync("/api/v1/groups/matrix?axis=Users&groupSearch=global-notes&columnSearch=global-user")).JsonAsync();
        Assert.AreEqual("member", memberships.Arr("cells").Single().Str("source"));
        await PutAsync(admin, path, new JsonObject { ["rights"] = new JsonObject { ["Notes"] = "Create" } }, HttpStatusCode.OK);
        await reader.SyncAllAsync();
        Assert.IsNull(reader.Row("items", item));
    }
}
