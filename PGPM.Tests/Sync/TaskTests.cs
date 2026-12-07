using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using PGPM.Items;
using PGPM.Lib.Helper;
using static PGPM.Tests.Content.ContentKit;
using static PGPM.Tests.Sync.SyncKit;

namespace PGPM.Tests.Sync;

/// <summary>
/// Items inside items and tasks (doc 32 §6.4, §7.5, server): a task below an item reads with the item's access and has no shares
/// of its own; losing the item's access takes its tasks from the device; the Trash takes and restores the subtree; parents of the
/// right type only, at most three levels, no cycles, moves within the same root; tasks switched on per item (off by default); a
/// tick and the done column go together; report access ticks and moves; standalone tasks need <i>Tasks: Create</i>.
/// </summary>
[TestClass]
public sealed class TaskTests
{
    private static TestApp app = null!;

    [ClassInitialize]
    public static void Start(TestContext _) => app = new TestApp();

    [ClassCleanup]
    public static void Stop() => app.Dispose();

    private sealed record Setup(SyncClient Owner, Guid Project, Guid Share, Guid Team, SyncClient Member, SyncClient Reporter, SyncClient Stranger);

    /// <summary>An owner's project with tasks switched on, shared with a team (edit) and a reporting group; a stranger.</summary>
    private static async Task<Setup> SetupAsync(string prefix, bool tasksOn = true)
    {
        var team = await GroupAsync(app, $"{prefix}-team");
        var reporters = await GroupAsync(app, $"{prefix}-reporters");
        var owner = new SyncClient(app.ClientFor(await UserAsync(app, $"{prefix}-owner"), "Projects:Create,Tasks:Create,Notes:Create"));
        var (project, share, batch) = (Ids.New(), Ids.New(), Ids.New());
        var row = Item("project", "Tasked project", await StatusAsync(app, ItemType.Project));
        row["tasksEnabled"] = tasksOn;
        var created = await owner.SyncAllAsync(
        [
            Insert("items", project, row, batch),
            Insert("item_shares", share, Share(project, team, "edit"), batch),
            Insert("item_shares", Ids.New(), Share(project, reporters, "report"), batch),
        ]);
        Assert.IsTrue(created.Arr("results").All(r => r.Str("status") == "accepted"), created["results"]!.ToJsonString());
        var member = new SyncClient(app.ClientFor(await UserAsync(app, $"{prefix}-member", team), ""));
        var reporter = new SyncClient(app.ClientFor(await UserAsync(app, $"{prefix}-reporter", reporters), ""));
        var stranger = new SyncClient(app.ClientFor(await UserAsync(app, $"{prefix}-stranger"), "Tasks:Create"));
        foreach (var c in new[] { member, reporter, stranger })
        {
            await c.SyncAllAsync();
        }
        return new Setup(owner, project, share, team, member, reporter, stranger);
    }

    private static JsonObject Task(Guid? parent, string title, JsonObject? more = null)
    {
        var row = new JsonObject { ["type"] = "task", ["title"] = title, ["parentItemId"] = parent?.ToString() };
        foreach (var (k, v) in more ?? [])
        {
            row[k] = v?.DeepClone();
        }
        return row;
    }

    private static async Task<string> OutcomeAsync(SyncClient client, JsonObject mutation)
    {
        var result = (await client.SyncAllAsync([mutation])).Arr("results")[0]!;
        return result.Str("code") ?? result.Str("status")!;
    }

    [TestMethod]
    public async Task ATaskBelowAnItemReadsWithItsAccessAndHasNoSharesOfItsOwn()
    {
        var s = await SetupAsync("tk-access");
        var (task, sub) = (Ids.New(), Ids.New());
        Assert.AreEqual("accepted", await OutcomeAsync(s.Member, Insert("items", Ids.New(), Task(s.Project, "The member's"))),
            "edit access on the item makes a task below it, without Tasks: Create");
        Assert.AreEqual("accepted", await OutcomeAsync(s.Owner, Insert("items", task, Task(s.Project, "Draft the contract"))));
        Assert.AreEqual("accepted", await OutcomeAsync(s.Owner, Insert("items", sub, Task(task, "Legal review"))));
        foreach (var c in new[] { s.Member, s.Reporter, s.Stranger })
        {
            await c.SyncAllAsync();
        }
        Assert.IsNotNull(s.Member.Row("items", sub), "the root's team reads its subtasks");
        Assert.AreEqual(s.Project.ToString(), s.Reporter.Row("items", sub).Str("rootItemId"), "the root, set by the server");
        Assert.AreEqual("report", s.Reporter.Row("items", sub).Str("access"), "the root's level");
        Assert.IsNull(s.Stranger.Row("items", task), "nobody else");
        // No shares of its own: neither with it nor later.
        Assert.AreEqual("missing_access", await OutcomeAsync(s.Member, Insert("item_shares", Ids.New(), Share(task, s.Team, "read"))));
        using (var put = await s.Owner.Http.PutAsJsonAsync($"/api/v1/items/{task}/shares", Array.Empty<object>()))
        {
            Assert.AreEqual(HttpStatusCode.Conflict, put.StatusCode);
        }
        // The team loses the project: its devices lose the tasks with it.
        using (var put = await s.Owner.Http.PutAsJsonAsync($"/api/v1/items/{s.Project}/shares", Array.Empty<object>()))
        {
            Assert.AreEqual(HttpStatusCode.OK, put.StatusCode);
        }
        var pulled = await s.Member.SyncAsync();
        Assert.IsTrue(pulled.Arr("evictions").Any(e => e.Str("kind") == "item" && e.Str("id") == s.Project.ToString()), pulled.ToJsonString());
        await using var db = app.NewDb();
        var member = await db.Users.Where(u => u.Username.StartsWith("tk-access-member")).Select(u => u.Id).SingleAsync();
        var groups = await db.UserGroups.Where(g => g.UserId == member).Select(g => g.GroupId).ToListAsync();
        var viewer = new PGPM.Sharing.Viewer(member, false, groups, PGPM.Auth.Rights.UserRights.None);
        Assert.IsFalse(await new PGPM.Sharing.AccessService(db).ReadableItems(viewer).AnyAsync(i => i.Id == sub), "nor reads them on the server");
    }

    [TestMethod]
    public async Task ParentsAreOfTheRightTypeAtMostThreeLevelsDeepAndMovesStayBelowTheRoot()
    {
        var s = await SetupAsync("tk-parents");
        var other = await SetupAsync("tk-parents2");
        var (t1, t2, t3, t4, standalone) = (Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New());
        Assert.AreEqual("accepted", await OutcomeAsync(s.Owner, Insert("items", t1, Task(s.Project, "Level 1"))));
        Assert.AreEqual("accepted", await OutcomeAsync(s.Owner, Insert("items", t2, Task(t1, "Level 2"))));
        Assert.AreEqual("accepted", await OutcomeAsync(s.Owner, Insert("items", t3, Task(t2, "Level 3"))));
        Assert.AreEqual("validation_failed", await OutcomeAsync(s.Owner, Insert("items", t4, Task(t3, "Level 4"))), "three levels at most");
        Assert.AreEqual("validation_failed", await OutcomeAsync(s.Owner, Insert("items", Ids.New(),
            new JsonObject { ["type"] = "note", ["title"] = "A note below", ["parentItemId"] = s.Project.ToString() })), "notes sit below nothing");
        Assert.AreEqual("accepted", await OutcomeAsync(s.Stranger, Insert("items", standalone, Task(null, "On its own"))), "standalone with the right");
        Assert.AreEqual("missing_right", await OutcomeAsync(s.Member, Insert("items", Ids.New(), Task(null, "No right"))));
        // Moves: within the root, never below itself, never to another root.
        await s.Owner.SyncAllAsync();
        Assert.AreEqual("accepted", await OutcomeAsync(s.Owner, Patch("items", t3, s.Owner.Row("items", t3).Int("rev"),
            ("parentItemId", t2.ToString(), t1.ToString()))));
        await s.Owner.SyncAllAsync();
        Assert.AreEqual("validation_failed", await OutcomeAsync(s.Owner, Patch("items", t1, s.Owner.Row("items", t1).Int("rev"),
            ("parentItemId", s.Project.ToString(), t2.ToString()))), "not below itself");
        var otherTask = Ids.New();
        Assert.AreEqual("accepted", await OutcomeAsync(other.Owner, Insert("items", otherTask, Task(other.Project, "Elsewhere"))));
        await using (var db = app.NewDb())
        {
            await db.ItemShares.Where(x => x.ItemId == other.Project).ExecuteDeleteAsync();
        }
        Assert.AreEqual("validation_failed", await OutcomeAsync(s.Owner, Patch("items", t1, s.Owner.Row("items", t1).Int("rev"),
            ("parentItemId", s.Project.ToString(), other.Project.ToString()))), "not to another root (nor one it can't see)");
    }

    [TestMethod]
    public async Task TasksAreSwitchedOnPerItemOffByDefault()
    {
        var s = await SetupAsync("tk-switch", tasksOn: false);
        Assert.AreEqual("validation_failed", await OutcomeAsync(s.Owner, Insert("items", Ids.New(), Task(s.Project, "Not yet"))));
        await s.Owner.SyncAllAsync();
        Assert.IsFalse(s.Owner.Row("items", s.Project).Bool("tasksEnabled"));
        Assert.AreEqual("accepted", await OutcomeAsync(s.Owner, Patch("items", s.Project, s.Owner.Row("items", s.Project).Int("rev"),
            ("tasksEnabled", false, true))));
        var task = Ids.New();
        Assert.AreEqual("accepted", await OutcomeAsync(s.Owner, Insert("items", task, Task(s.Project, "Now"))));
        // Off again: the tasks stay (decision #28).
        await s.Owner.SyncAllAsync();
        Assert.AreEqual("accepted", await OutcomeAsync(s.Owner, Patch("items", s.Project, s.Owner.Row("items", s.Project).Int("rev"),
            ("tasksEnabled", true, false))));
        await s.Owner.SyncAllAsync();
        Assert.IsFalse(s.Owner.Row("items", task).Bool("deleted"));
    }

    [TestMethod]
    public async Task ATickAndTheDoneColumnGoTogetherAndReportAccessTicksAndMoves()
    {
        var s = await SetupAsync("tk-done");
        var columns = new JsonArray(
            new JsonObject { ["key"] = "open", ["name"] = "Open" },
            new JsonObject { ["key"] = "review", ["name"] = "Review", ["color"] = "#7c3aed" },
            new JsonObject { ["key"] = "shipped", ["name"] = "Shipped", ["done"] = true });
        await s.Owner.SyncAllAsync();
        Assert.AreEqual("accepted", await OutcomeAsync(s.Owner, Patch("items", s.Project, s.Owner.Row("items", s.Project).Int("rev"),
            ("taskColumns", null, columns.ToJsonString()))));
        var task = Ids.New();
        Assert.AreEqual("accepted", await OutcomeAsync(s.Member, Insert("items", task, Task(s.Project, "Ship it"))));
        await s.Reporter.SyncAllAsync();
        Assert.AreEqual("accepted", await OutcomeAsync(s.Reporter, Patch("items", task, s.Reporter.Row("items", task).Int("rev"),
            ("taskDone", false, true))), "report access ticks it");
        await s.Reporter.SyncAllAsync();
        var row = s.Reporter.Row("items", task)!;
        Assert.AreEqual(("shipped", true), (row.Str("taskColumn"), row.Bool("taskDone")), "ticked: in the done column");
        Assert.IsNotNull(row.Str("taskDoneAt"));
        Assert.AreEqual("accepted", await OutcomeAsync(s.Reporter, Patch("items", task, row.Int("rev"), ("taskColumn", "shipped", "review"))),
            "and moves it");
        await s.Reporter.SyncAllAsync();
        Assert.IsFalse(s.Reporter.Row("items", task).Bool("taskDone"), "moved out of the done column: open again");
        Assert.AreEqual("missing_access", await OutcomeAsync(s.Reporter, Patch("items", task, s.Reporter.Row("items", task).Int("rev"),
            ("title", "Ship it", "Rename"))), "but nothing else");
        Assert.AreEqual("validation_failed", await OutcomeAsync(s.Owner, Patch("items", s.Project, s.Owner.Row("items", s.Project).Int("rev"),
            ("taskColumns", columns.ToJsonString(), "[{\"key\":\"a\",\"name\":\"A\",\"done\":true},{\"key\":\"b\",\"name\":\"B\",\"done\":true}]"))),
            "one done column at most");
    }

    [TestMethod]
    public async Task TheTrashTakesAndRestoresTheSubtree()
    {
        var s = await SetupAsync("tk-trash");
        var (task, sub) = (Ids.New(), Ids.New());
        var made = await s.Owner.SyncAllAsync([Insert("items", task, Task(s.Project, "Below")), Insert("items", sub, Task(task, "Further below"))]);
        Assert.IsTrue(made.Arr("results").All(r => r.Str("status") == "accepted"), made["results"]!.ToJsonString());
        await s.Owner.SyncAllAsync();
        Assert.AreEqual("accepted", await OutcomeAsync(s.Owner, Delete("items", s.Project, s.Owner.Row("items", s.Project).Int("rev"))));
        await s.Owner.SyncAllAsync();
        Assert.IsNull(s.Owner.Row("items", sub), "with the project (the test client drops tombstones)");
        Guid batch;
        await using (var db = app.NewDb())
        {
            batch = (await db.Items.IgnoreQueryFilters().SingleAsync(i => i.Id == s.Project)).DeleteBatchId!.Value;
            Assert.AreEqual(batch, (await db.Items.IgnoreQueryFilters().SingleAsync(i => i.Id == sub)).DeleteBatchId, "one batch");
        }
        using (var restore = await s.Owner.Http.PostAsync($"/api/v1/trash/{batch}/restore", null))
        {
            Assert.AreEqual(HttpStatusCode.OK, restore.StatusCode, await restore.Content.ReadAsStringAsync());
        }
        await s.Owner.SyncAllAsync();
        Assert.IsNotNull(s.Owner.Row("items", sub), "restored with it, parent first");
    }
}
