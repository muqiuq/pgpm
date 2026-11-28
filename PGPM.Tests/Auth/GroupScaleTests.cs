using System.Net;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using PGPM.Api.V1.Contracts;
using PGPM.Audit;
using PGPM.Auth;
using PGPM.Data;
using PGPM.Lib.Helper;
using PGPM.Tests.Sync;
using static PGPM.Tests.Sync.SyncKit;

namespace PGPM.Tests.Auth;

/// <summary>
/// Groups at scale (docs/12): the admin list searched, sorted and paged; members added several at once, resolved from a
/// pasted list and removed one by one; the preselect flag on groups and on the devices; the reach count of the Share
/// dialog. On a database of its own, so that the counts are this class's.
/// </summary>
[TestClass]
public sealed class GroupScaleTests
{
    private static TestApp app = null!;

    [ClassInitialize]
    public static void Start(TestContext _)
    {
        var connection = TestDefaults.CreateDatabase("pgpm_test_groups");
        using (var db = PgpmDbContext.Create(connection))
        {
            DatabaseMigrator.Migrate(db, NullLogger.Instance);
            TestUsers.Seed(db);
        }
        app = new TestApp(new Dictionary<string, string?> { ["Database:ConnectionString"] = connection });
        app.Client().Dispose();
    }

    [ClassCleanup]
    public static void Stop() => app.Dispose();

    private static HttpClient Admin => app.Client(TestUsers.Admin);

    private static string Stamp() => Guid.NewGuid().ToString("N")[..8];

    private static async Task<GroupDetail> GroupAsync(string name, string? description = null, string? role = null, bool? preselect = null)
    {
        using var response = await Admin.PostJsonAsync("/api/v1/groups", new { name, description, entraAppRole = role, preselectForNewItems = preselect });
        Assert.AreEqual(HttpStatusCode.Created, response.StatusCode, await response.Content.ReadAsStringAsync());
        return await response.ReadAsync<GroupDetail>();
    }

    private static async Task<Guid> UserAsync(string username, string? email = null, bool active = true, bool admin = false, params Guid[] groups)
    {
        await using var db = app.NewDb();
        var accounts = new UserAccounts(db);
        var (user, _) = await accounts.CreateAsync(username, username, email, admin, groups, null, AuditWho.Seed);
        if (!active)
        {
            user.IsActive = false;
            await db.SaveChangesAsync();
        }
        return user.Id;
    }

    [TestMethod]
    public async Task GroupsAreSearchedSortedAndPagedOnTheServer()
    {
        var stamp = Stamp();
        var alpha = await GroupAsync($"Scale {stamp} Alpha");
        var beta = await GroupAsync($"Scale {stamp} Beta", description: $"The beta testers {stamp}", preselect: true);
        var gamma = await GroupAsync($"Scale {stamp} Gamma", role: $"PGPM.SCALE{stamp}");
        await UserAsync($"alpha1-{stamp}", null, true, false, alpha.Id);
        await UserAsync($"alpha2-{stamp}", null, true, false, alpha.Id);
        await using (var db = app.NewDb())
        {
            db.UserGroups.Add(new UserGroupEntity { UserId = TestUsers.IdOf(TestUsers.Plain), GroupId = gamma.Id });
            await db.SaveChangesAsync();
        }

        async Task<Paged<GroupItem>> ListAsync(string query) => await (await Admin.GetAsync($"/api/v1/groups?{query}")).ReadAsync<Paged<GroupItem>>();
        var byName = await ListAsync($"search={stamp}");
        Assert.AreEqual(3, byName.TotalCount);
        CollectionAssert.AreEqual(new[] { alpha.Id, beta.Id, gamma.Id }, byName.Items.Select(g => g.Id).ToArray());
        Assert.AreEqual((2, false), (byName.Items[0].Members, byName.Items[0].PreselectForNewItems));
        Assert.AreEqual((0, true), (byName.Items[1].Members, byName.Items[1].PreselectForNewItems));

        CollectionAssert.AreEqual(new[] { alpha.Id, gamma.Id, beta.Id }, (await ListAsync($"search={stamp}&sort=-members")).Items.Select(g => g.Id).ToArray());
        CollectionAssert.AreEqual(new[] { gamma.Id, beta.Id, alpha.Id }, (await ListAsync($"search={stamp}&sort=-name")).Items.Select(g => g.Id).ToArray());
        CollectionAssert.AreEqual(new[] { alpha.Id, beta.Id, gamma.Id }, (await ListAsync($"search={stamp}&sort=created")).Items.Select(g => g.Id).ToArray());
        // The description and the Entra app role are searched too.
        Assert.AreEqual(beta.Id, (await ListAsync($"search=beta testers {stamp}")).Items.Single().Id);
        Assert.AreEqual(gamma.Id, (await ListAsync($"search=pgpm.scale{stamp}")).Items.Single().Id);

        var first = await ListAsync($"search={stamp}&pageSize=2");
        var second = await ListAsync($"search={stamp}&pageSize=2&page=2");
        Assert.AreEqual((2, 3, 1), (first.Items.Count, first.TotalCount, second.Items.Count));
        Assert.AreEqual(gamma.Id, second.Items.Single().Id);
        Assert.AreEqual(HttpStatusCode.BadRequest, (await Admin.GetAsync("/api/v1/groups?sort=rights")).StatusCode);

        // _ and % are taken literally (SearchText's escapes need ILIKE's escape character): "a_b" is no wildcard for "axb".
        var underscore = await GroupAsync($"Lit {stamp} a_b");
        await GroupAsync($"Lit {stamp} axb");
        Assert.AreEqual(underscore.Id, (await ListAsync($"search={stamp} a_b")).Items.Single().Id);
        Assert.AreEqual(0, (await ListAsync($"search={stamp} a%25")).TotalCount);
    }

    [TestMethod]
    public async Task MembersAreAddedSeveralAtOnceResolvedFromAPasteAndRemovedOneByOne()
    {
        var stamp = Stamp();
        var group = await GroupAsync($"Paste {stamp}");
        var ana = await UserAsync($"ana-{stamp}", $"Ana.{stamp}@Example.com");
        var ben = await UserAsync($"ben-{stamp}", $"ben.{stamp}@example.com");
        var cleo = await UserAsync($"cleo-{stamp}", $"cleo.{stamp}@example.com", active: false);

        // Lines, an Outlook list and a username; case ignored; who is nobody is reported.
        var paste = $"ana.{stamp}@EXAMPLE.com\n\n ben-{stamp} \nnobody.{stamp}@example.com; Cleo <cleo.{stamp}@example.com>, ana-{stamp}";
        var resolved = await (await Admin.PostJsonAsync($"/api/v1/groups/{group.Id}/members/resolve", new { text = paste }))
            .ReadAsync<GroupMembersResolved>();
        CollectionAssert.AreEqual(new[] { ana, ben, cleo }, resolved.Users.Select(u => u.Id).ToArray());
        Assert.IsFalse(resolved.Users.Any(u => u.IsMember));
        Assert.IsFalse(resolved.Users.Single(u => u.Id == cleo).IsActive);
        CollectionAssert.AreEqual(new[] { $"nobody.{stamp}@example.com" }, resolved.NotFound.ToArray());

        long epoch;
        await using (var db = app.NewDb())
        {
            epoch = await db.Users.Where(u => u.Id == ana).Select(u => u.AccessEpoch).SingleAsync();
        }
        var added = await (await Admin.PostJsonAsync($"/api/v1/groups/{group.Id}/members", new { userIds = resolved.Users.Select(u => u.Id) }))
            .ReadAsync<GroupDetail>();
        Assert.AreEqual(3, added.Members);
        // Members already stay, and nothing is recorded for them.
        Assert.AreEqual(3, (await (await Admin.PostJsonAsync($"/api/v1/groups/{group.Id}/members", new { userIds = new[] { ana } })).ReadAsync<GroupDetail>())
            .Members);
        var again = await (await Admin.PostJsonAsync($"/api/v1/groups/{group.Id}/members/resolve", new { text = $"ben-{stamp}" })).ReadAsync<GroupMembersResolved>();
        Assert.IsTrue(again.Users.Single().IsMember);
        using (var unknown = await Admin.PostJsonAsync($"/api/v1/groups/{group.Id}/members", new { userIds = new[] { Guid.NewGuid() } }))
        {
            Assert.AreEqual(HttpStatusCode.BadRequest, unknown.StatusCode);
        }

        Assert.AreEqual(HttpStatusCode.NoContent, (await Admin.DeleteAsync($"/api/v1/groups/{group.Id}/members/{ben}")).StatusCode);
        Assert.AreEqual(HttpStatusCode.NoContent, (await Admin.DeleteAsync($"/api/v1/groups/{group.Id}/members/{ben}")).StatusCode, "gone already: fine");
        var members = await (await Admin.GetAsync($"/api/v1/users?groupId={group.Id}&sort=username")).ReadAsync<Paged<UserItem>>();
        CollectionAssert.AreEqual(new[] { ana, cleo }, members.Items.Select(u => u.Id).ToArray());
        var searched = await (await Admin.GetAsync($"/api/v1/users?groupId={group.Id}&search=cleo.{stamp}")).ReadAsync<Paged<UserItem>>();
        Assert.AreEqual(cleo, searched.Items.Single().Id);

        await using (var db = app.NewDb())
        {
            Assert.IsTrue(await db.Users.Where(u => u.Id == ana).Select(u => u.AccessEpoch).SingleAsync() > epoch, "her devices reset");
            var entries = await db.AuditLog.Where(l => l.SubjectId == group.Id && l.Event == AuditEvents.GroupMembersChanged).OrderBy(l => l.At).ToListAsync();
            // The requests that changed nothing (or failed) are recorded without a summary.
            CollectionAssert.AreEqual(new[] { $"Paste {stamp}: added ana-{stamp}, ben-{stamp}, cleo-{stamp}", $"Paste {stamp}: removed ben-{stamp}" },
                entries.Select(e => AuditLog.ReadDetail(e.Detail).Summary).Where(t => !string.IsNullOrEmpty(t)).ToArray());
        }

        // An Entra app role's group: its members are Microsoft's.
        var managed = await GroupAsync($"Managed {stamp}", role: $"PGPM.PASTE{stamp}");
        using (var refused = await Admin.PostJsonAsync($"/api/v1/groups/{managed.Id}/members", new { userIds = new[] { ana } }))
        {
            Assert.AreEqual(HttpStatusCode.Conflict, refused.StatusCode);
            Assert.AreEqual("membership_managed_by_entra", await refused.CodeAsync());
        }
        Assert.AreEqual(HttpStatusCode.NotFound,
            (await Admin.PostJsonAsync($"/api/v1/groups/{Guid.NewGuid()}/members/resolve", new { text = "x" })).StatusCode);
        using var tooMany = await Admin.PostJsonAsync($"/api/v1/groups/{group.Id}/members/resolve",
            new { text = string.Join("\n", Enumerable.Range(0, 1001).Select(i => $"u{i}")) });
        Assert.AreEqual(HttpStatusCode.BadRequest, tooMany.StatusCode);
    }

    [TestMethod]
    public async Task ThePreselectFlagIsSetOnAGroupAndReachesTheDevicesWithTheMicrosoftFlag()
    {
        var stamp = Stamp();
        var group = await GroupAsync($"Preselect {stamp}", preselect: true);
        Assert.IsTrue(group.PreselectForNewItems);
        var kept = await (await Admin.PutJsonAsync($"/api/v1/groups/{group.Id}", new { name = group.Name })).ReadAsync<GroupDetail>();
        Assert.IsTrue(kept.PreselectForNewItems, "not in the request: unchanged");
        var off = await (await Admin.PutJsonAsync($"/api/v1/groups/{group.Id}", new { name = group.Name, preselectForNewItems = false }))
            .ReadAsync<GroupDetail>();
        Assert.IsFalse(off.PreselectForNewItems);
        await (await Admin.PutJsonAsync($"/api/v1/groups/{group.Id}", new { name = group.Name, preselectForNewItems = true })).ReadAsync<GroupDetail>();
        var managed = await GroupAsync($"Microsoft {stamp}", role: $"PGPM.PRE{stamp}");
        await using (var db = app.NewDb())
        {
            var summaries = (await db.AuditLog.Where(l => l.SubjectId == group.Id).OrderBy(l => l.At).ToListAsync())
                .Select(e => AuditLog.ReadDetail(e.Detail).Summary).Where(t => !string.IsNullOrEmpty(t)).ToList();
            CollectionAssert.AreEqual(new[]
            {
                $"Preselect {stamp}: no rights, preselected for new items", $"Preselect {stamp}: no longer preselected for new items",
                $"Preselect {stamp}: preselected for new items",
            }, summaries);
        }

        var device = new SyncClient(app.ClientFor(TestUsers.IdOf(TestUsers.Plain)));
        await device.SyncAllAsync();
        var row = device.Row("groups", group.Id)!;
        Assert.IsTrue(row.Bool("preselectForNewItems"));
        Assert.IsFalse(row.Bool("managedByEntra"));
        var microsoft = device.Row("groups", managed.Id)!;
        Assert.IsTrue(microsoft.Bool("managedByEntra"));
        Assert.IsFalse(microsoft.ContainsKey("entraAppRole"), "the app role itself stays on the server");
    }

    [TestMethod]
    public async Task TheReachCountsEveryActiveUserWithAccessOnce()
    {
        var stamp = Stamp();
        var readers = await GroupAsync($"Readers {stamp}");
        var editors = await GroupAsync($"Editors {stamp}");
        var owner = await UserAsync($"owner-{stamp}", null, true, false, readers.Id);
        await UserAsync($"both-{stamp}", null, true, false, readers.Id, editors.Id);
        var editor = await UserAsync($"editor-{stamp}", null, true, false, editors.Id);
        await UserAsync($"gone-{stamp}", null, active: false, admin: false, readers.Id);
        await UserAsync($"boss-{stamp}", null, true, true, readers.Id);
        await UserAsync($"retired-{stamp}", null, active: false, admin: true);
        int admins;
        await using (var db = app.NewDb())
        {
            admins = await db.Users.CountAsync(u => u.IsAdmin && u.IsActive);
        }

        var device = new SyncClient(app.ClientFor(owner, "Notes:Create,Maps:Create"));
        var note = Ids.New();
        var map = Ids.New();
        var batch = Ids.New();
        var mapBatch = Ids.New();
        var pushed = await device.SyncAllAsync([
            Insert("items", note, Note("Reach"), batch),
            Insert("item_shares", Ids.New(), Share(note, readers.Id, "read"), batch),
            Insert("item_shares", Ids.New(), Share(note, editors.Id, "edit"), batch),
            Insert("maps", map, new JsonObject
            {
                ["kind"] = "canvas", ["name"] = "Reach map", ["settings"] = new JsonObject { ["grid"] = true }, ["matrix"] = null, ["isTemplate"] = false,
            }, mapBatch),
            Insert("map_shares", Ids.New(), new JsonObject { ["mapId"] = map.ToString(), ["groupId"] = editors.Id.ToString(), ["access"] = "read" }, mapBatch),
        ]);
        Assert.IsTrue(pushed.Arr("results").All(r => r.Str("status") == "accepted"), pushed.ToJsonString());

        // The owner, both, the editor and the admins (boss among them, once); not the inactive ones.
        var reach = await (await device.Http.GetAsync($"/api/v1/items/{note}/shares/reach")).ReadAsync<ShareReachItem>();
        Assert.AreEqual(admins + 3, reach.Users);
        // The map, shared with the editors only: the owner, both, the editor, the admins.
        var mapReach = await (await device.Http.GetAsync($"/api/v1/maps/{map}/shares/reach")).ReadAsync<ShareReachItem>();
        Assert.AreEqual(admins + 3, mapReach.Users);

        // Manage only: the editor may edit, not manage.
        using var refused = await app.ClientFor(editor).GetAsync($"/api/v1/items/{note}/shares/reach");
        Assert.AreEqual(HttpStatusCode.Forbidden, refused.StatusCode);
        Assert.AreEqual("missing_access", await refused.CodeAsync());
        Assert.AreEqual(HttpStatusCode.NotFound, (await Admin.GetAsync($"/api/v1/items/{Guid.NewGuid()}/shares/reach")).StatusCode);
    }
}
