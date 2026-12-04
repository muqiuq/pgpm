using System.Net;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using NpgsqlTypes;
using PGPM.Api.V1.Contracts;
using PGPM.Apps;
using PGPM.Auth.Rights;
using PGPM.Lib.Helper;
using PGPM.Sharing;
using PGPM.Sync;
using PGPM.Tests.Sync;
using static PGPM.Tests.Sync.SyncKit;

namespace PGPM.Tests.Content;

/// <summary>
/// An app's storage (docs/29 §4–§6, <c>app_records</c>): the shared entries of the apps a user may use and their own entries, never
/// another user's (admins included); the guard on shared entries of an app that reads PGPM data; <i>Manage</i> clears them anyway;
/// the AI and MCP never write; the checks and the limits, also for two batches at once; a duplicate key merged per row (shared:
/// may conflict, own: the later wins), a patch compare-and-set for shared and last-writer-wins for own entries; the app's version
/// stamped; the Trash and losing access with the app.
/// </summary>
[TestClass]
public sealed class AppStorageTests
{
    private const string Create = "Apps:Create";
    private static TestApp app = null!;

    [ClassInitialize]
    public static void Start(TestContext _) => app = new TestApp();

    [ClassCleanup]
    public static void Stop() => app.Dispose();

    private static JsonObject Entry(Guid appId, Guid? user, string collection, string key, JsonNode? value) => new()
    {
        ["appId"] = appId.ToString(), ["userId"] = user?.ToString(), ["collection"] = collection, ["key"] = key, ["value"] = value,
    };

    /// <summary>A new app of a new user, with these datasets (none: only <c>catalogue</c> and <c>me</c>).</summary>
    private static async Task<(SyncClient Owner, Guid App, Guid User)> AppAsync(string[]? datasets = null, string rights = Create, bool write = false)
    {
        var user = await UserAsync(app, "storage");
        var owner = new SyncClient(app.ClientFor(user, rights));
        var id = Ids.New();
        var answer = await owner.SyncAllAsync([Insert("apps", id, new JsonObject
        {
            ["name"] = $"Storage {Guid.NewGuid():N}"[..16], ["code"] = "pgpm.ui([])", ["datasets"] = new JsonArray([.. (datasets ?? []).Select(d => (JsonNode)d)]),
            ["settings"] = new JsonObject(), ["write"] = write,
        })]);
        Assert.AreEqual("accepted", answer.Arr("results")[0].Str("status"), answer.ToJsonString());
        return (owner, id, user);
    }

    private static async Task<(SyncClient Device, Guid User)> SharedWithAsync(SyncClient owner, Guid appId, string access = "read", string rights = "")
    {
        var user = await UserAsync(app, "storage-user");
        using var shared = await owner.Http.PutJsonAsync($"/api/v1/apps/{appId}/shares", new object[] { new { userId = user, access } });
        Assert.AreEqual(HttpStatusCode.OK, shared.StatusCode, await shared.Content.ReadAsStringAsync());
        var device = new SyncClient(app.ClientFor(user, rights));
        await device.SyncAllAsync();
        return (device, user);
    }

    private static JsonNode Result(JsonObject answer, int i = 0) => answer.Arr("results")[i]!;

    [TestMethod]
    public async Task SharedEntriesAreEveryUsersOwnEntriesOnlyTheirs()
    {
        var (owner, appId, ownerId) = await AppAsync();
        var (friend, friendId) = await SharedWithAsync(owner, appId);
        var (vote, prefs, friendPrefs) = (Ids.New(), Ids.New(), Ids.New());
        var written = await owner.SyncAllAsync([
            Insert("app_records", vote, Entry(appId, null, "votes", "q1", new JsonObject { ["choice"] = "B" })),
            Insert("app_records", prefs, Entry(appId, ownerId, "prefs", "sort", "due")),
        ]);
        Assert.IsTrue(written.Arr("results").All(r => r.Str("status") == "accepted"), written.ToJsonString());
        var row = owner.Row("app_records", vote)!;
        Assert.AreEqual(1, row.Int("appVersion"), "the app's version stamped");
        Assert.AreEqual("B", row["value"]!["choice"]!.ToString());
        Assert.AreEqual(ownerId.ToString(), row.Str("createdBy"));
        Assert.IsNull(row["valueSize"], "the size stays on the server");

        await friend.SyncAllAsync([Insert("app_records", friendPrefs, Entry(appId, friendId, "prefs", "sort", "title"))]);
        Assert.IsNotNull(friend.Row("app_records", vote), "a shared entry reaches every user of the app");
        Assert.IsNull(friend.Row("app_records", prefs), "never another user's own entry");
        Assert.IsNotNull(friend.Row("app_records", friendPrefs), "the same key is the friend's own entry");
        await owner.SyncAllAsync();
        Assert.IsNull(owner.Row("app_records", friendPrefs));

        var admin = new SyncClient(app.Client(TestUsers.Admin));
        await admin.SyncAllAsync();
        Assert.IsNotNull(admin.Row("app_records", vote), "an admin sees the shared entries");
        Assert.IsNull(admin.Row("app_records", prefs), "never a user's own entries");
        Assert.IsNull(admin.Row("app_records", friendPrefs));

        var stranger = new SyncClient(app.ClientFor(await UserAsync(app, "storage-stranger")));
        await stranger.SyncAllAsync();
        Assert.IsNull(stranger.Row("app_records", vote), "nothing of an app one can't use");
        var refused = await stranger.SyncAsync([Insert("app_records", Ids.New(), Entry(appId, null, "votes", "q2", 1))]);
        Assert.AreEqual("parent_missing", Result(refused).Str("code"));

        var asOwner = await friend.SyncAsync([Insert("app_records", Ids.New(), Entry(appId, ownerId, "prefs", "sort", "x"))]);
        Assert.AreEqual("missing_access", Result(asOwner).Str("code"), "never as another user");
        var patchOther = await friend.SyncAsync([Patch("app_records", prefs, 1, ("value", "due", "x"))]);
        Assert.AreEqual("missing_access", Result(patchOther).Str("code"));
        var deleteOther = await friend.SyncAsync([Delete("app_records", prefs, 1, force: true)]);
        Assert.AreEqual("missing_access", Result(deleteOther).Str("code"));

        var via = Insert("app_records", Ids.New(), Entry(appId, null, "votes", "q3", 1));
        via["via"] = new JsonObject { ["app"] = appId.ToString(), ["version"] = 1 };
        Assert.AreEqual("not_supported", Result(await owner.SyncAsync([via])).Str("code"), "storage goes without via");

        // The friend's code deletes a shared entry (Use, an app without PGPM data) and its own.
        var deleted = await friend.SyncAllAsync([Delete("app_records", vote, 1), Delete("app_records", friendPrefs, 1)]);
        Assert.IsTrue(deleted.Arr("results").All(r => r.Str("status") == "accepted"), deleted.ToJsonString());
        await owner.SyncAllAsync();
        Assert.IsNull(owner.Row("app_records", vote));
    }

    [TestMethod]
    public async Task SharedEntriesOfAnAppThatReadsPgpmDataNeedWriteAndTheRight()
    {
        const string message = "Saving to this app's shared storage needs Apps that write: Use: the app reads PGPM data.";
        var (owner, reading, ownerId) = await AppAsync(["items"], $"{Create},AppWrites:Use");
        var shared = await owner.SyncAsync([Insert("app_records", Ids.New(), Entry(reading, null, "notes", "a", "x"))]);
        Assert.AreEqual("missing_right", Result(shared).Str("code"), "no Write flag");
        Assert.AreEqual(message, Result(shared).Str("message"));
        var own = await owner.SyncAsync([Insert("app_records", Ids.New(), Entry(reading, ownerId, "notes", "a", "x"))]);
        Assert.AreEqual("accepted", Result(own).Str("status"), "own entries are not guarded");

        var (writer, writing, _) = await AppAsync(["items"], $"{Create},AppWrites:Create,AppWrites:Use", write: true);
        var entry = Ids.New();
        Assert.AreEqual("accepted", Result(await writer.SyncAllAsync([Insert("app_records", entry, Entry(writing, null, "notes", "a", "x"))])).Str("status"),
            "the Write flag and the right");
        var (user, _) = await SharedWithAsync(writer, writing);
        var withoutRight = await user.SyncAsync([Insert("app_records", Ids.New(), Entry(writing, null, "notes", "b", "y"))]);
        Assert.AreEqual(message, Result(withoutRight).Str("message"), "the user's right too");
        var patch = await user.SyncAsync([Patch("app_records", entry, 1, ("value", "x", "y"))]);
        Assert.AreEqual("missing_right", Result(patch).Str("code"));
        var delete = await user.SyncAsync([Delete("app_records", entry, 1)]);
        Assert.AreEqual("missing_right", Result(delete).Str("code"));

        // Entries written while the app read nothing stay guarded once it reads items; Manage clears them anyway.
        var (clearer, appId, _) = await AppAsync();
        var (friend, _) = await SharedWithAsync(clearer, appId);
        var (a, b) = (Ids.New(), Ids.New());
        await clearer.SyncAllAsync([Insert("app_records", a, Entry(appId, null, "notes", "a", 1)), Insert("app_records", b, Entry(appId, null, "notes", "b", 2))]);
        var appRow = clearer.Row("apps", appId)!;
        await clearer.SyncAllAsync([Patch("apps", appId, appRow.Int("rev"), ("datasets", new JsonArray(), new JsonArray("items")))]);
        await friend.SyncAllAsync();
        Assert.AreEqual("missing_right", Result(await friend.SyncAsync([Delete("app_records", a, 1)])).Str("code"), "Use: guarded");
        Assert.AreEqual("missing_right", Result(await clearer.SyncAsync([Patch("app_records", a, 1, ("value", 1, 3))])).Str("code"),
            "Manage writes no shared entry past the guard");
        var cleared = await clearer.SyncAllAsync([Delete("app_records", a, 1), Delete("app_records", b, 1)]);
        Assert.IsTrue(cleared.Arr("results").All(r => r.Str("status") == "accepted"), cleared.ToJsonString());
    }

    [TestMethod]
    public async Task TheAiAndMcpNeverWriteStorage()
    {
        var (_, appId, user) = await AppAsync();
        var viewer = new Viewer(user, false, [], new UserRights(false, new Dictionary<Area, Level> { [Area.Apps] = Level.Create }));
        foreach (var (source, code) in new[] { (ChangeSource.Ai, "missing_right"), (ChangeSource.Mcp, "not_supported") })
        {
            using var scope = app.Services.CreateScope();
            var writer = scope.ServiceProvider.GetRequiredService<SyncWriter>();
            await using var write = await writer.BeginAsync(viewer, source, null, CancellationToken.None);
            var result = await write.ApplyAsync(new SyncMutationIn
            {
                MutationId = Ids.New(), Table = "app_records", Id = Ids.New(), Op = SyncOp.Insert, Row = Entry(appId, user, "prefs", "sort", "due"),
            }, null, CancellationToken.None);
            await write.CommitAsync(CancellationToken.None);
            Assert.AreEqual(code, result.Code, source.ToString());
        }
    }

    [TestMethod]
    public async Task EntriesAreChecked()
    {
        var (owner, appId, user) = await AppAsync();
        var cases = new (JsonObject Row, string Field)[]
        {
            (Entry(appId, user, "Votes", "a", 1), "collection"),
            (Entry(appId, user, new string('c', 65), "a", 1), "collection"),
            (Entry(appId, user, "", "a", 1), "collection"),
            (Entry(appId, user, "votes", "", 1), "key"),
            (Entry(appId, user, "votes", new string('k', 201), 1), "key"),
            (Entry(appId, user, "votes", "big", new string('v', AppStorageLimits.ValueChars)), "value"),
        };
        var answer = await owner.SyncAsync(cases.Select(c => Insert("app_records", Ids.New(), c.Row)));
        for (var i = 0; i < cases.Length; i++)
        {
            Assert.AreEqual("validation_failed", Result(answer, i).Str("code"), cases[i].Field);
            Assert.IsNotNull(Result(answer, i)["errors"]?[cases[i].Field], $"{cases[i].Field}: {Result(answer, i).ToJsonString()}");
        }
        var fits = await owner.SyncAsync([Insert("app_records", Ids.New(), Entry(appId, user, "a-b_9", new string('k', 200),
            new string('v', AppStorageLimits.ValueChars - 2)))]);
        Assert.AreEqual("accepted", Result(fits).Str("status"), "64 KiB of JSON with its quotes");
        var gone = await owner.SyncAsync([Insert("app_records", Ids.New(), Entry(Ids.New(), user, "votes", "a", 1))]);
        Assert.AreEqual("parent_missing", Result(gone).Str("code"));
    }

    /// <summary>Entries written straight into the database (the limits' numbers), with seqs from the counter.</summary>
    private static async Task FillAsync(Guid appId, Guid? user, int count, int collections = 1, int size = 1, string prefix = "c")
    {
        await using var db = app.NewDb();
        await using var transaction = await db.Database.BeginTransactionAsync();
        var first = await SyncCounter.NextAsync(db, count, CancellationToken.None) - count + 1;
        await db.Database.ExecuteSqlRawAsync("""
            INSERT INTO app_records (id, app_id, user_id, collection, key, value, app_version, value_size, seq, rev, deleted, created_at, updated_at)
            SELECT gen_random_uuid(), @app, @user, @prefix || (g % @collections), 'k' || g, '1'::jsonb, 1, @size, @first + g - 1, 1, false, now(), now()
            FROM generate_series(1, @count) AS g
            """,
            new NpgsqlParameter("app", appId), new NpgsqlParameter("user", NpgsqlDbType.Uuid) { Value = (object?)user ?? DBNull.Value },
            new NpgsqlParameter("prefix", prefix), new NpgsqlParameter("collections", collections), new NpgsqlParameter("size", size),
            new NpgsqlParameter("first", first), new NpgsqlParameter("count", count));
        await transaction.CommitAsync();
    }

    [TestMethod]
    public async Task TheLimitsHoldPerScope()
    {
        var (owner, appId, user) = await AppAsync();
        await FillAsync(appId, null, AppStorageLimits.SharedEntries - 1);
        JsonObject shared;
        try
        {
            shared = await owner.SyncAsync([
                Insert("app_records", Ids.New(), Entry(appId, null, "c0", "last", 1)),
                Insert("app_records", Ids.New(), Entry(appId, null, "c0", "one too many", 1)),
                Insert("app_records", Ids.New(), Entry(appId, user, "c0", "own", 1)),
            ], pull: false, apply: false);
        }
        finally
        {
            // 10,000 shared entries are pulled by every admin's device of the other tests: gone again.
            await using var db = app.NewDb();
            await db.Database.ExecuteSqlAsync($"DELETE FROM app_records WHERE app_id = {appId}");
        }
        Assert.AreEqual("accepted", Result(shared, 0).Str("status"));
        Assert.AreEqual("storage_full", Result(shared, 1).Str("code"));
        Assert.AreEqual("The app's shared storage is full (10,000 entries): delete entries first.", Result(shared, 1).Str("message"));
        Assert.AreEqual("accepted", Result(shared, 2).Str("status"), "the own scope counts on its own");

        // Size: the own storage nearly full; a value that grows past it is refused, one that shrinks always passes.
        var (sized, sizedApp, sizedUser) = await AppAsync();
        await FillAsync(sizedApp, sizedUser, 1, size: (int)AppStorageLimits.OwnChars - 20);
        var small = Ids.New();
        Assert.AreEqual("accepted", Result(await sized.SyncAllAsync([Insert("app_records", small, Entry(sizedApp, sizedUser, "c", "small", "12345678"))])).Str("status"));
        var grown = await sized.SyncAsync([Patch("app_records", small, 1, ("value", "12345678", new string('x', 30)))]);
        Assert.AreEqual("Your storage in this app is full (2 MB): delete entries first.", Result(grown).Str("message"));
        Assert.AreEqual("accepted", Result(await sized.SyncAsync([Patch("app_records", small, 1, ("value", "12345678", "1"))])).Str("status"));

        // Collections: 50 per scope; a new key in a known one passes.
        var (many, manyApp, manyUser) = await AppAsync();
        await FillAsync(manyApp, manyUser, AppStorageLimits.Collections, collections: AppStorageLimits.Collections);
        var collections = await many.SyncAsync([
            Insert("app_records", Ids.New(), Entry(manyApp, manyUser, "new", "a", 1)),
            Insert("app_records", Ids.New(), Entry(manyApp, manyUser, "c7", "another", 1)),
            Insert("app_records", Ids.New(), Entry(manyApp, null, "new", "a", 1)),
        ], pull: false, apply: false);
        Assert.AreEqual("At most 50 collections in your storage in this app: delete one first.", Result(collections, 0).Str("message"));
        Assert.AreEqual("accepted", Result(collections, 1).Str("status"));
        Assert.AreEqual("accepted", Result(collections, 2).Str("status"), "the shared scope has its own 50");
    }

    [TestMethod]
    public async Task TwoBatchesAtOnceDontBothPassTheLimit()
    {
        var (_, appId, user) = await AppAsync();
        await FillAsync(appId, user, AppStorageLimits.OwnEntries - 1);
        var devices = Enumerable.Range(0, 4).Select(_ => new SyncClient(app.ClientFor(user, Create))).ToList();
        var answers = await Task.WhenAll(devices.Select((d, i) => d.SyncAsync([Insert("app_records", Ids.New(), Entry(appId, user, "c0", $"device {i}", i))], pull: false, apply: false)));
        var statuses = answers.Select(a => Result(a).Str("status") == "accepted" ? "accepted" : Result(a).Str("code")).ToList();
        Assert.AreEqual(1, statuses.Count(s => s == "accepted"), string.Join(", ", statuses));
        Assert.AreEqual(3, statuses.Count(s => s == "storage_full"), string.Join(", ", statuses));
        await using var db = app.NewDb();
        Assert.AreEqual(AppStorageLimits.OwnEntries, await db.AppRecords.CountAsync(r => r.AppId == appId && r.UserId == user && !r.Deleted));
    }

    [TestMethod]
    public async Task ADuplicateKeyMergesPerRow()
    {
        var (owner, appId, user) = await AppAsync();
        var (first, second) = (Ids.New(), Ids.New());
        await owner.SyncAllAsync([Insert("app_records", first, Entry(appId, null, "board", "question", "Which?"))]);
        // Another device wrote the same shared key offline: a conflict on value, their value kept.
        var shared = await owner.SyncAsync([Insert("app_records", second, Entry(appId, null, "board", "question", "Why?"))]);
        Assert.AreEqual("conflict", Result(shared).Str("status"), shared.ToJsonString());
        Assert.AreEqual(first.ToString(), Result(shared).Str("mergedInto"));
        Assert.AreEqual("value", Result(shared).Arr("conflictFields")[0]!.ToString());
        Assert.AreEqual("Which?", owner.Row("app_records", first).Str("value"));
        var same = await owner.SyncAsync([Insert("app_records", Ids.New(), Entry(appId, null, "board", "question", "Which?"))]);
        Assert.AreEqual("accepted", Result(same).Str("status"), "the same value is no conflict");

        var (mine, again) = (Ids.New(), Ids.New());
        await owner.SyncAllAsync([Insert("app_records", mine, Entry(appId, user, "prefs", "sort", "due"))]);
        var own = await owner.SyncAllAsync([Insert("app_records", again, Entry(appId, user, "prefs", "sort", "title"))]);
        Assert.AreEqual("accepted", Result(own).Str("status"), own.ToJsonString());
        Assert.AreEqual(mine.ToString(), Result(own).Str("mergedInto"));
        Assert.AreEqual("title", owner.Row("app_records", mine).Str("value"), "the later write wins");
    }

    [TestMethod]
    public async Task SharedPatchesCompareAndSetOwnOnesTheLaterWins()
    {
        var (owner, appId, user) = await AppAsync();
        var (friend, friendId) = await SharedWithAsync(owner, appId);
        var (shared, own) = (Ids.New(), Ids.New());
        await owner.SyncAllAsync([Insert("app_records", shared, Entry(appId, null, "board", "question", "Which?")),
            Insert("app_records", own, Entry(appId, user, "prefs", "sort", "due"))]);
        await friend.SyncAllAsync();
        Assert.AreEqual("accepted", Result(await friend.SyncAllAsync([Patch("app_records", shared, 1, ("value", "Which?", "Why?"))])).Str("status"));

        // The owner's run read "Which?": their set is refused, the friend's value stays, and who changed it comes along.
        var stale = await owner.SyncAsync([Patch("app_records", shared, 1, ("value", "Which?", "When?"))]);
        Assert.AreEqual("conflict", Result(stale).Str("status"), stale.ToJsonString());
        Assert.AreEqual("Why?", Result(stale)["current"]!.Str("value"));
        var conflict = stale.Arr("conflicts").Single()!;
        Assert.AreEqual("Why?", conflict.Str("theirs"));
        Assert.AreEqual(await DisplayNameAsync(app, friendId), conflict.Str("by"));

        await owner.SyncAllAsync([Patch("app_records", own, 1, ("value", "due", "title"))]);
        var lastWins = await owner.SyncAllAsync([Patch("app_records", own, 1, ("value", "due", "status"))]);
        Assert.AreEqual("accepted", Result(lastWins).Str("status"), "an own entry is the later write's");
        Assert.AreEqual("status", owner.Row("app_records", own).Str("value"));
    }

    [TestMethod]
    public async Task TheStorageGoesToTheTrashAndAwayWithTheApp()
    {
        var (owner, appId, user) = await AppAsync();
        var (friend, friendId) = await SharedWithAsync(owner, appId);
        var (shared, own, theirs) = (Ids.New(), Ids.New(), Ids.New());
        await owner.SyncAllAsync([Insert("app_records", shared, Entry(appId, null, "votes", "a", 1)), Insert("app_records", own, Entry(appId, user, "prefs", "a", 1))]);
        await friend.SyncAllAsync([Insert("app_records", theirs, Entry(appId, friendId, "prefs", "a", 2))]);
        Assert.IsNotNull(friend.Row("app_records", shared));

        await owner.SyncAllAsync([Delete("apps", appId, owner.Row("apps", appId).Int("rev"))]);
        await friend.SyncAllAsync();
        Assert.IsNull(friend.Row("app_records", shared), "deleted with the app");
        Assert.IsNull(friend.Row("app_records", theirs), "the friend's own entry too");
        await using (var db = app.NewDb())
        {
            Assert.IsTrue(await db.AppRecords.Where(r => r.AppId == appId).AllAsync(r => r.Deleted));
            var write = await owner.SyncAsync([Insert("app_records", Ids.New(), Entry(appId, user, "prefs", "b", 1))]);
            Assert.AreEqual("parent_missing", Result(write).Str("code"), "no entry for a deleted app");
        }

        var trash = await (await owner.Http.GetAsync("/api/v1/trash")).JsonAsync();
        var entry = trash.Arr("items").Single(i => i.Str("rootId") == appId.ToString())!;
        using var restored = await owner.Http.PostEmptyAsync($"/api/v1/trash/{entry.Str("batchId")}/restore");
        Assert.AreEqual(HttpStatusCode.OK, restored.StatusCode, await restored.Content.ReadAsStringAsync());
        await friend.SyncAllAsync();
        Assert.IsNotNull(friend.Row("app_records", shared), "restored with the app");
        Assert.IsNotNull(friend.Row("app_records", theirs));
        Assert.IsNull(friend.Row("app_records", own));

        // Losing the app evicts it with its storage; the server keeps the user's own entries for when it comes back.
        using (var unshared = await owner.Http.PutJsonAsync($"/api/v1/apps/{appId}/shares", Array.Empty<object>()))
        {
            Assert.AreEqual(HttpStatusCode.OK, unshared.StatusCode);
        }
        var evicted = await friend.SyncAsync();
        Assert.IsTrue(evicted.Arr("evictions").Any(e => e.Str("kind") == "app" && e.Str("id") == appId.ToString()), evicted.ToJsonString());
        Assert.IsNull(friend.Row("app_records", theirs));
        var fresh = new SyncClient(app.ClientFor(friendId));
        await fresh.SyncAllAsync();
        Assert.IsFalse(fresh.Rows("app_records").Any(r => r.Str("appId") == appId.ToString()));
        await owner.Http.PutJsonAsync($"/api/v1/apps/{appId}/shares", new object[] { new { userId = friendId, access = "read" } });
        await friend.SyncAllAsync();
        Assert.IsNotNull(friend.Row("app_records", theirs), "back with the app");
        Assert.IsNotNull(friend.Row("app_records", shared));
    }
}
