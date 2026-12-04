using System.Net;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using PGPM.Apps;
using PGPM.Lib.Helper;
using PGPM.Sharing;
using PGPM.Sync;
using PGPM.Tests.Sync;
using static PGPM.Tests.Sync.SyncKit;

namespace PGPM.Tests.Content;

/// <summary>
/// Apps (docs/25 §7, §8): created with <i>Apps: Create</i>, personal until shared with a group or a single user, evicted when the
/// access goes; every change of the code, datasets or flags a version, a version restored as a new one; the flags guarded by
/// <i>Apps that write</i> and never the AI's; a change an app proposes accepted only with the flag and the right, and the app's in
/// the History; the Trash. The mode (docs/30 §4): run or live, versioned, restored with its version; <c>settings.background</c> a
/// boolean.
/// </summary>
[TestClass]
public sealed class AppTests
{
    private const string Create = "Apps:Create";
    private const string Writes = "Apps:Create,AppWrites:Create";
    private static TestApp app = null!;

    [ClassInitialize]
    public static void Start(TestContext _) => app = new TestApp();

    [ClassCleanup]
    public static void Stop() => app.Dispose();

    private static JsonObject AppRow(string name, string code = "pgpm.ui([pgpm.heading('Hi')])", bool write = false) => new()
    {
        ["name"] = name, ["code"] = code, ["datasets"] = new JsonArray("items"), ["contexts"] = new JsonArray(), ["settings"] = new JsonObject(),
        ["write"] = write, ["saveNew"] = false, ["delete"] = false, ["ai"] = false,
    };

    private static async Task<(SyncClient Owner, Guid Id, Guid User)> NewAppAsync(string rights = Create, bool write = false)
    {
        var user = await UserAsync(app, "apps");
        var owner = new SyncClient(app.ClientFor(user, rights));
        var id = Ids.New();
        var answer = await owner.SyncAllAsync([Insert("apps", id, AppRow($"App {Guid.NewGuid():N}"[..12], write: write))]);
        Assert.AreEqual("accepted", answer.Arr("results")[0].Str("status"), answer.ToJsonString());
        return (owner, id, user);
    }

    [TestMethod]
    public async Task AnAppNeedsTheRightAndStartsAsVersionOne()
    {
        var user = await UserAsync(app, "apps");
        var without = new SyncClient(app.ClientFor(user, ""));
        var refused = await without.SyncAsync([Insert("apps", Ids.New(), AppRow("No right"))]);
        Assert.AreEqual("missing_right", refused.Arr("results")[0].Str("code"));

        var (owner, id, me) = await NewAppAsync();
        var row = owner.Row("apps", id)!;
        Assert.AreEqual(1, row.Int("version"));
        Assert.AreEqual("manage", row.Str("access"));
        Assert.AreEqual("ui", row.Str("codeChangedVia"));
        Assert.AreEqual(me.ToString(), row.Str("ownerUserId"));
        var versions = await (await owner.Http.GetAsync($"/api/v1/apps/{id}/versions")).ReadAsync<List<AppVersionItem>>();
        Assert.AreEqual("Created", versions.Single().Summary);
    }

    [TestMethod]
    public async Task AnAppIsPersonalUntilSharedWithAUserOrAGroup()
    {
        var (owner, id, _) = await NewAppAsync();
        var group = await GroupAsync(app, "app-group");
        var friend = await UserAsync(app, "friend");
        var member = await UserAsync(app, "member", group);
        var friendDevice = new SyncClient(app.ClientFor(friend));
        var memberDevice = new SyncClient(app.ClientFor(member));
        await friendDevice.SyncAllAsync();
        await memberDevice.SyncAllAsync();
        Assert.IsNull(friendDevice.Row("apps", id), "personal");

        var shares = await (await owner.Http.PutJsonAsync($"/api/v1/apps/{id}/shares", new object[]
        {
            new { userId = friend, access = "read" }, new { groupId = group, access = "edit" },
        })).ReadAsync<List<AppShareItem>>();
        Assert.HasCount(2, shares);
        await friendDevice.SyncAllAsync();
        await memberDevice.SyncAllAsync();
        Assert.AreEqual("read", friendDevice.Row("apps", id).Str("access"), "shared with one user");
        Assert.AreEqual("edit", memberDevice.Row("apps", id).Str("access"), "shared with a group");
        // The owner, the friend and the member, plus the database's admins (an admin manages every app).
        Assert.IsGreaterThanOrEqualTo(3, (await (await owner.Http.GetAsync($"/api/v1/apps/{id}/shares/reach")).ReadAsync<Api.V1.Contracts.ShareReachItem>()).Users);

        Assert.AreEqual(HttpStatusCode.Forbidden, (await friendDevice.Http.PutJsonAsync($"/api/v1/apps/{id}/shares", Array.Empty<object>())).StatusCode);
        await owner.Http.PutJsonAsync($"/api/v1/apps/{id}/shares", new object[] { new { groupId = group, access = "edit" } });
        await friendDevice.SyncAllAsync();
        Assert.IsNull(friendDevice.Row("apps", id), "evicted when the share went");
    }

    [TestMethod]
    public async Task TheWriteFlagNeedsItsRightAndManage()
    {
        var (owner, id, _) = await NewAppAsync(Create);
        var row = owner.Row("apps", id)!;
        var refused = await owner.SyncAsync([Patch("apps", id, row.Int("rev"), ("write", false, true))]);
        Assert.AreEqual("missing_right", refused.Arr("results")[0].Str("code"), "Apps that write: Create");

        var (writer, writing, _) = await NewAppAsync(Writes, write: true);
        Assert.IsTrue(writer.Row("apps", writing).Bool("write"));
        var editor = await UserAsync(app, "editor");
        await writer.Http.PutJsonAsync($"/api/v1/apps/{writing}/shares", new object[] { new { userId = editor, access = "edit" } });
        var editorDevice = new SyncClient(app.ClientFor(editor, Create));
        await editorDevice.SyncAllAsync();
        var seen = editorDevice.Row("apps", writing)!;
        var code = await editorDevice.SyncAsync([Patch("apps", writing, seen.Int("rev"), ("code", seen["code"], "pgpm.ui([])"))]);
        Assert.AreEqual("missing_right", code.Arr("results")[0].Str("code"), "the code of an app that writes");
        var flag = await editorDevice.SyncAsync([Patch("apps", writing, seen.Int("rev"), ("ai", false, true))]);
        Assert.AreEqual("missing_access", flag.Arr("results")[0].Str("code"), "flags need manage");
        var name = await editorDevice.SyncAsync([Patch("apps", writing, seen.Int("rev"), ("name", seen["name"], "Renamed"))]);
        Assert.AreEqual("accepted", name.Arr("results")[0].Str("status"));

        var both = await owner.SyncAsync([Patch("apps", id, row.Int("rev"), ("saveNew", false, true))]);
        Assert.AreEqual("missing_right", both.Arr("results")[0].Str("code"));
    }

    [TestMethod]
    public async Task EveryCodeChangeIsAVersionAndARestoreIsANewOne()
    {
        var (owner, id, user) = await NewAppAsync();
        var row = owner.Row("apps", id)!;
        await owner.SyncAllAsync([Patch("apps", id, row.Int("rev"), ("code", row["code"], "pgpm.ui([pgpm.text('v2')])"))]);
        Assert.AreEqual(2, owner.Row("apps", id).Int("version"));

        var restored = await (await owner.Http.PostEmptyAsync($"/api/v1/apps/{id}/versions/1/restore")).ReadAsync<AppVersionItem>();
        Assert.AreEqual(3, restored.N);
        Assert.AreEqual(AppChangeVia.Restore, restored.Source);
        Assert.AreEqual("Restored v1", restored.Summary);
        await owner.SyncAllAsync();
        Assert.AreEqual("pgpm.ui([pgpm.heading('Hi')])", owner.Row("apps", id).Str("code"));
        Assert.AreEqual("restore", owner.Row("apps", id).Str("codeChangedVia"));
        var v2 = await (await owner.Http.GetAsync($"/api/v1/apps/{id}/versions/2")).ReadAsync<AppVersionDetail>();
        Assert.AreEqual("pgpm.ui([pgpm.text('v2')])", v2.Code);

        using var scope = app.Services.CreateScope();
        var service = scope.ServiceProvider.GetRequiredService<AppService>();
        var viewer = new Viewer(user, false, [], new PGPM.Auth.Rights.UserRights(false, new Dictionary<PGPM.Auth.Rights.Area, PGPM.Auth.Rights.Level>
        {
            [PGPM.Auth.Rights.Area.Apps] = PGPM.Auth.Rights.Level.Create,
        }));
        var stale = await Assert.ThrowsAsync<Api.ApiException>(() =>
            service.ChangeAsync(viewer, id, 2, new AppCodeChange("pgpm.ui([])"), ChangeSource.Ai, CancellationToken.None));
        Assert.AreEqual("changed_meanwhile", stale.Code);
        using (AppVersionNote.Use(new AppVersionNote(null, "Added a KPI")))
        {
            var changed = await service.ChangeAsync(viewer, id, 3, new AppCodeChange("pgpm.ui([pgpm.stat({label:'n', value: 1})])", ["items", "milestones"]),
                ChangeSource.Ai, CancellationToken.None);
            Assert.AreEqual(4, changed.Version);
            Assert.AreEqual(AppChangeVia.Ai, changed.App.CodeChangedVia);
        }
        await using var db = app.NewDb();
        var v4 = await db.AppVersions.SingleAsync(v => v.AppId == id && v.N == 4);
        Assert.AreEqual("Added a KPI", v4.Summary);
        CollectionAssert.AreEqual(new[] { "items", "milestones" }, v4.Datasets);
    }

    [TestMethod]
    public async Task TheModeIsRunOrLiveVersionedAndRestored()
    {
        var (owner, id, _) = await NewAppAsync();
        var row = owner.Row("apps", id)!;
        Assert.AreEqual("run", row.Str("mode"), "a run app by default");

        var odd = await owner.SyncAsync([Patch("apps", id, row.Int("rev"), ("mode", "run", "fast"))]);
        Assert.AreNotEqual("accepted", odd.Arr("results")[0].Str("status"), "run or live");
        var noBool = await owner.SyncAsync([Patch("apps", id, row.Int("rev"), ("settings.background", null, "yes"))]);
        Assert.AreNotEqual("accepted", noBool.Arr("results")[0].Str("status"), "background is true or false");

        var live = await owner.SyncAllAsync([Patch("apps", id, row.Int("rev"), ("mode", "run", "live"), ("settings.background", null, true))]);
        Assert.AreEqual("accepted", live.Arr("results")[0].Str("status"), live.ToJsonString());
        row = owner.Row("apps", id)!;
        Assert.AreEqual("live", row.Str("mode"));
        Assert.AreEqual(2, row.Int("version"), "a change of the mode is a version");
        var v2 = await (await owner.Http.GetAsync($"/api/v1/apps/{id}/versions/2")).ReadAsync<AppVersionDetail>();
        Assert.AreEqual("live", v2.Mode);
        Assert.AreEqual("live", v2.Version.Mode);

        await owner.Http.PostEmptyAsync($"/api/v1/apps/{id}/versions/1/restore");
        await owner.SyncAllAsync();
        row = owner.Row("apps", id)!;
        Assert.AreEqual("run", row.Str("mode"), "a restore brings the version's mode back");
        Assert.IsTrue(row["settings"]!["background"]!.GetValue<bool>(), "the settings stay as they are");
        var versions = await (await owner.Http.GetAsync($"/api/v1/apps/{id}/versions")).ReadAsync<List<AppVersionItem>>();
        CollectionAssert.AreEqual(new[] { "run", "live", "run" }, versions.OrderBy(v => v.N).Select(v => v.Mode).ToList());
    }

    [TestMethod]
    public async Task AChangeAnAppProposesNeedsTheFlagAndTheRight()
    {
        var (owner, writing, user) = await NewAppAsync($"{Writes},AppWrites:Use,Notes:Create", write: true);
        var note = Ids.New();
        await owner.SyncAllAsync([Insert("items", note, Note("Review me"))]);
        var row = owner.Row("items", note)!;

        JsonObject ViaApp(JsonObject m, Guid appId)
        {
            m["via"] = new JsonObject { ["app"] = appId.ToString(), ["version"] = 1 };
            return m;
        }

        var accepted = await owner.SyncAsync([ViaApp(Patch("items", note, row.Int("rev"), ("title", "Review me", "Reviewed")), writing)]);
        Assert.AreEqual("accepted", accepted.Arr("results")[0].Str("status"), accepted.ToJsonString());
        await using (var db = app.NewDb())
        {
            var entry = await db.ChangeLog.Where(c => c.EntityId == note && c.Action == "update").OrderByDescending(c => c.Id).FirstAsync();
            Assert.AreEqual(ChangeSource.App, entry.Source);
            Assert.AreEqual(writing, entry.AppId);
        }

        var withoutRight = new SyncClient(app.ClientFor(user, "Notes:Create"));
        await withoutRight.SyncAllAsync();
        var current = withoutRight.Row("items", note)!;
        var refused = await withoutRight.SyncAsync([ViaApp(Patch("items", note, current.Int("rev"), ("title", "Reviewed", "Again")), writing)]);
        Assert.AreEqual("missing_right", refused.Arr("results")[0].Str("code"), "Apps that write: Use");

        var (_, reading, _) = await NewAppAsync();
        var notWriting = await owner.SyncAsync([ViaApp(Patch("items", note, current.Int("rev"), ("title", "Reviewed", "Again")), reading)]);
        Assert.AreEqual("missing_access", notWriting.Arr("results")[0].Str("code"), "another user's app is no app of this user's");
        var deletion = await owner.SyncAsync([ViaApp(Delete("items", note, current.Int("rev")), writing)]);
        Assert.AreEqual("missing_right", deletion.Arr("results")[0].Str("code"), "deleting needs the Delete flag");
        var settings = await owner.SyncAsync([ViaApp(Insert("user_settings", Ids.New(), new JsonObject { ["key"] = "x", ["value"] = new JsonObject() }), writing)]);
        Assert.AreEqual("not_supported", settings.Arr("results")[0].Str("code"), "only an item's tables");
    }

    [TestMethod]
    public async Task TheServersDatasetsNeedTheirRightsAndShowNoHiddenValues()
    {
        var user = await UserAsync(app, "data");
        var device = new SyncClient(app.ClientFor(user, "Notes:Create,History:View"));
        var note = Ids.New();
        await device.SyncAllAsync([Insert("items", note, Note("Before"))]);
        var row = device.Row("items", note)!;
        await device.SyncAllAsync([Patch("items", note, row.Int("rev"), ("title", "Before", "After"))]);

        var history = await (await device.Http.GetAsync("/api/v1/apps/data/history")).JsonArrayAsync();
        var change = history.OfType<JsonObject>().First(h => h["item"]?["id"]?.ToString() == note.ToString() && h["action"]?.ToString() == "update");
        Assert.AreEqual("After", change["changes"]!["title"]!["new"]!.ToString());
        Assert.IsNotNull(change["user"]!["name"]);

        using var refused = await app.ClientFor(user, "Notes:Create").GetAsync("/api/v1/apps/data/history");
        Assert.AreEqual(HttpStatusCode.Forbidden, refused.StatusCode, "History: View");
        using var audit = await app.ClientFor(user, "").GetAsync("/api/v1/apps/data/audit");
        Assert.AreEqual(HttpStatusCode.Forbidden, audit.StatusCode, "Audit log: View");
        using var unknown = await app.ClientFor(user, "History:View").GetAsync("/api/v1/apps/data/secrets");
        Assert.AreEqual(HttpStatusCode.NotFound, unknown.StatusCode);
        Assert.IsGreaterThanOrEqualTo(0, (await (await app.Client(TestUsers.Admin).GetAsync("/api/v1/apps/data/system")).JsonArrayAsync()).Count);
    }

    [TestMethod]
    public async Task ADeletedAppIsInTheTrashAndComesBack()
    {
        var (owner, id, _) = await NewAppAsync();
        var row = owner.Row("apps", id)!;
        await owner.SyncAllAsync([Delete("apps", id, row.Int("rev"))]);
        var trash = await (await owner.Http.GetAsync("/api/v1/trash")).JsonAsync();
        var entry = trash.Arr("items").Single(i => i.Str("rootId") == id.ToString())!;
        Assert.AreEqual("app", entry.Str("rootKind"));
        using var restored = await owner.Http.PostEmptyAsync($"/api/v1/trash/{entry.Str("batchId")}/restore");
        Assert.AreEqual(HttpStatusCode.OK, restored.StatusCode, await restored.Content.ReadAsStringAsync());
        await owner.SyncAllAsync();
        Assert.IsFalse(owner.Row("apps", id).Bool("deleted"));
    }
}
