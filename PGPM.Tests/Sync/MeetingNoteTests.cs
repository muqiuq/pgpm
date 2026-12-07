using System.Text.Json.Nodes;
using PGPM.Items;
using PGPM.Lib.Helper;
using static PGPM.Tests.Content.ContentKit;
using static PGPM.Tests.Sync.SyncKit;

namespace PGPM.Tests.Sync;

/// <summary>
/// Meeting notes (doc 32 §9.4, server): when it began is required, its end not before; below a project, idea, lead, initiative or
/// note – never below a task or another meeting note –, read with that item's access; on its own with <i>Meeting notes: Create</i>;
/// a task below it (its action items) when its tasks are switched on.
/// </summary>
[TestClass]
public sealed class MeetingNoteTests
{
    private static TestApp app = null!;

    [ClassInitialize]
    public static void Start(TestContext _) => app = new TestApp();

    [ClassCleanup]
    public static void Stop() => app.Dispose();

    private static JsonObject Meeting(Guid? parent, string title, string? start = "2026-12-03T13:00:00Z", string? end = null) => new()
    {
        ["type"] = "meeting", ["title"] = title, ["parentItemId"] = parent?.ToString(), ["meetingStart"] = start, ["meetingEnd"] = end,
    };

    private static async Task<string> OutcomeAsync(SyncClient client, JsonObject mutation)
    {
        var result = (await client.SyncAllAsync([mutation])).Arr("results")[0]!;
        return result.Str("code") ?? result.Str("status")!;
    }

    [TestMethod]
    public async Task AMeetingNoteSitsBelowAnItemAndReadsWithItsAccess()
    {
        var team = await GroupAsync(app, "mn-team");
        var owner = new SyncClient(app.ClientFor(await UserAsync(app, "mn-owner"), "Projects:Create,Meetings:Create,Notes:Create"));
        var member = new SyncClient(app.ClientFor(await UserAsync(app, "mn-member", team), ""));
        var (project, batch, meeting, task) = (Ids.New(), Ids.New(), Ids.New(), Ids.New());
        await owner.SyncAllAsync(
        [
            Insert("items", project, Item("project", "Met project", await StatusAsync(app, ItemType.Project)), batch),
            Insert("item_shares", Ids.New(), Share(project, team, "read"), batch),
        ]);
        Assert.AreEqual("accepted", await OutcomeAsync(owner, Insert("items", meeting,
            Meeting(project, "Steering committee", end: "2026-12-03T14:00:00Z"))));
        Assert.AreEqual("validation_failed", await OutcomeAsync(owner, Insert("items", Ids.New(), Meeting(project, "No start", start: null))));
        Assert.AreEqual("validation_failed", await OutcomeAsync(owner, Insert("items", Ids.New(),
            Meeting(project, "Ends first", end: "2026-12-03T12:00:00Z"))));
        Assert.AreEqual("validation_failed", await OutcomeAsync(owner, Insert("items", Ids.New(), Meeting(meeting, "Inside a meeting"))),
            "never below another meeting note");
        Assert.AreEqual("accepted", await OutcomeAsync(owner, Insert("items", Ids.New(), Meeting(null, "On its own"))), "with its right");
        Assert.AreEqual("missing_right", await OutcomeAsync(member, Insert("items", Ids.New(), Meeting(null, "No right"))));
        await member.SyncAllAsync();
        Assert.AreEqual("read", member.Row("items", meeting).Str("access"), "the project's access");
        // Action items: a task below the meeting note once its tasks are switched on.
        Assert.AreEqual("validation_failed", await OutcomeAsync(owner, Insert("items", task,
            new JsonObject { ["type"] = "task", ["title"] = "Send the minutes", ["parentItemId"] = meeting.ToString() })));
        await owner.SyncAllAsync();
        Assert.AreEqual("accepted", await OutcomeAsync(owner, Patch("items", meeting, owner.Row("items", meeting).Int("rev"), ("tasksEnabled", false, true))));
        Assert.AreEqual("accepted", await OutcomeAsync(owner, Insert("items", task,
            new JsonObject { ["type"] = "task", ["title"] = "Send the minutes", ["parentItemId"] = meeting.ToString() })));
        Assert.AreEqual("validation_failed", await OutcomeAsync(owner, Insert("items", Ids.New(),
            new JsonObject { ["type"] = "note", ["title"] = "A note", ["meetingPlace"] = "Room 4" })), "meeting fields on meeting notes only");
    }
}
