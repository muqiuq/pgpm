using PGPM.Items;
using PGPM.Sharing;
using PGPM.Tests.Content;
using static PGPM.Tests.Mcp.McpKit;
using static PGPM.Tests.Mcp.McpToolKit;

namespace PGPM.Tests.Mcp;

/// <summary>
/// The comment tools (doc 32 §4.6): <c>add_comment</c> writes at the user's clearance unless lower is asked, never above it;
/// <c>list_comments</c> lists what the user is cleared for; a comment above it is <c>not_found</c> for <c>delete_comment</c>, as a
/// made-up id (§4.2 #7); <c>get_item</c> counts the visible ones.
/// </summary>
[TestClass]
public sealed class McpCommentToolTests
{
    private static TestApp app = null!;

    [ClassInitialize]
    public static void Start(TestContext _) => app = new TestApp();

    [ClassCleanup]
    public static void Stop() => app.Dispose();

    [TestMethod]
    public async Task CommentsAreWrittenAtTheClearanceAndHiddenAboveIt()
    {
        var reporters = await Sync.SyncKit.GroupAsync(app, "mcp-cm");
        var cleared = await Sync.SyncKit.GroupAsync(app, "mcp-cm-cleared");
        await ContentKit.ClearanceAsync(app, cleared, Confidentiality.Confidential);
        var owner = await MemberAsync(app, "mcp-cm-owner");
        var (_, _, write) = await WriterAsync(app, "mcp-cm", reporters);
        var (_, _, staffWrite) = await WriterAsync(app, "mcp-cm-staff", reporters, cleared);
        var project = await ItemAsync(app, owner, "project", "Discussed project", await ContentKit.StatusAsync(app, ItemType.Project), "report", reporters);

        string secret;
        await using (var staff = await ClientAsync(app, staffWrite))
        {
            var added = await OkAsync(staff, "add_comment", new { item = project.ToString(), text = "The board said yes." });
            Assert.AreEqual("Confidential", added.GetProperty("comment").S("level"), "the user's clearance by default");
            secret = added.GetProperty("comment").S("id")!;
            var open = await OkAsync(staff, "add_comment", new { item = project.ToString(), text = "Kick-off on Monday.", level = 1 });
            Assert.AreEqual("Normal", open.GetProperty("comment").S("level"));
            Assert.AreEqual(2, (await OkAsync(staff, "list_comments", new { item = project.ToString() })).GetProperty("total").GetInt32());
        }
        await using var client = await ClientAsync(app, write);
        Assert.AreEqual("invalid_argument", (await ErrorAsync(client, "add_comment", new { item = project.ToString(), text = "Above", level = 2 })).Code());
        var listed = await OkAsync(client, "list_comments", new { item = project.ToString() });
        Assert.AreEqual(1, listed.GetProperty("total").GetInt32(), "only what the user is cleared for");
        Assert.IsFalse(listed.ToString().Contains("board", StringComparison.Ordinal));
        Assert.AreEqual(1, (await OkAsync(client, "get_item", new { id = project.ToString() })).GetProperty("comments").GetInt32());
        var hidden = await ErrorAsync(client, "delete_comment", new { comment = secret });
        var madeUp = await ErrorAsync(client, "delete_comment", new { comment = Guid.NewGuid().ToString() });
        Assert.AreEqual(("not_found", madeUp.S("message")), (hidden.Code(), hidden.S("message")), "as if it didn't exist");
    }
}
