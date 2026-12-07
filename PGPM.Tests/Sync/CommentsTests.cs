using System.Net.Http.Json;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using PGPM.Items;
using PGPM.Lib.Helper;
using PGPM.Sharing;
using static PGPM.Tests.Content.ContentKit;
using static PGPM.Tests.Sync.SyncKit;

namespace PGPM.Tests.Sync;

/// <summary>
/// Comments (doc 32 §4.7, server): written with <i>report</i> access at a level up to the writer's clearance, changed by their
/// author, deleted by the author or a manager; a raised level evicts, a lowered one delivers; and a comment above a reader's
/// clearance leaves no trace (§4.2): not the row, not the item's stamp, not the History, not Recent changes, not its author, not
/// an error that differs from a made-up id's. The refusals of strangers are <see cref="SyncSecurityTests"/>'.
/// </summary>
[TestClass]
public sealed class CommentsTests
{
    private static TestApp app = null!;

    [ClassInitialize]
    public static void Start(TestContext _) => app = new TestApp();

    [ClassCleanup]
    public static void Stop() => app.Dispose();

    /// <summary>
    /// An owner's project shared with a reporting group and a reading one; in the reporting group a writer cleared for
    /// <i>Confidential</i> and a colleague who isn't; a reader.
    /// </summary>
    private sealed record Setup(SyncClient Owner, Guid Project, SyncClient Writer, Guid WriterId, SyncClient Colleague, SyncClient Reader);

    private static async Task<Setup> SetupAsync(string prefix)
    {
        var reporters = await GroupAsync(app, $"{prefix}-reporters");
        var readers = await GroupAsync(app, $"{prefix}-readers");
        var cleared = await GroupAsync(app, $"{prefix}-cleared");
        await ClearanceAsync(app, cleared, Confidentiality.Confidential);
        var owner = new SyncClient(app.ClientFor(await UserAsync(app, $"{prefix}-owner"), "Projects:Create,History:View,RecentChanges:View"));
        var (project, batch) = (Ids.New(), Ids.New());
        var created = await owner.SyncAllAsync(
        [
            Insert("items", project, Item("project", "Reviewed project", await StatusAsync(app, ItemType.Project)), batch),
            Insert("item_shares", Ids.New(), Share(project, reporters, "report"), batch),
            Insert("item_shares", Ids.New(), Share(project, readers, "read"), batch),
        ]);
        Assert.IsTrue(created.Arr("results").All(r => r.Str("status") == "accepted"), created["results"]!.ToJsonString());
        var writerId = await UserAsync(app, $"{prefix}-writer", reporters, cleared);
        var writer = new SyncClient(app.ClientFor(writerId, "History:View"));
        var colleague = new SyncClient(app.ClientFor(await UserAsync(app, $"{prefix}-colleague", reporters), ""));
        var reader = new SyncClient(app.ClientFor(await UserAsync(app, $"{prefix}-reader", readers), "History:View,RecentChanges:View"));
        foreach (var client in new[] { owner, writer, colleague, reader })
        {
            await client.SyncAllAsync();
        }
        return new Setup(owner, project, writer, writerId, colleague, reader);
    }

    private static JsonObject Comment(Guid item, string body, short? level = null)
    {
        var row = new JsonObject { ["itemId"] = item.ToString(), ["body"] = body };
        if (level is { } l)
        {
            row["level"] = l;
        }
        return row;
    }

    private static async Task<string> OutcomeAsync(SyncClient client, JsonObject mutation)
    {
        var result = (await client.SyncAllAsync([mutation])).Arr("results")[0]!;
        return result.Str("code") ?? result.Str("status")!;
    }

    [TestMethod]
    public async Task ReportAccessCommentsTheAuthorChangesItAndTheAuthorOrAManagerDeletesIt()
    {
        var s = await SetupAsync("cm-rules");
        var (mine, theirs) = (Ids.New(), Ids.New());
        Assert.AreEqual("missing_access", await OutcomeAsync(s.Reader, Insert("comments", Ids.New(), Comment(s.Project, "Read only"))), "readers read");
        Assert.AreEqual("accepted", await OutcomeAsync(s.Colleague, Insert("comments", mine, Comment(s.Project, "Report access comments"))));
        Assert.AreEqual("accepted", await OutcomeAsync(s.Writer, Insert("comments", theirs, Comment(s.Project, "Another"))));
        Assert.AreEqual("validation_failed", await OutcomeAsync(s.Colleague, Insert("comments", Ids.New(), Comment(s.Project, "  "))));
        Assert.AreEqual("validation_failed", await OutcomeAsync(s.Colleague, Insert("comments", Ids.New(), Comment(s.Project, new string('x', 10_001)))));
        await s.Colleague.SyncAllAsync();
        // Its author edits it (edited stamped); the others don't.
        var rev = s.Colleague.Row("comments", mine).Int("rev");
        Assert.AreEqual("accepted", await OutcomeAsync(s.Colleague, Patch("comments", mine, rev, ("body", "Report access comments", "Edited"))));
        await s.Owner.SyncAllAsync();
        Assert.IsNotNull(s.Owner.Row("comments", mine).Str("editedAt"), "edited");
        Assert.AreEqual(s.Colleague.Row("comments", mine).Str("createdBy"), s.Owner.Row("comments", mine).Str("createdBy"));
        Assert.AreEqual("missing_access", await OutcomeAsync(s.Owner, Patch("comments", mine, s.Owner.Row("comments", mine).Int("rev"),
            ("body", "Edited", "The owner's words"))), "not even a manager rewrites it");
        Assert.AreEqual("missing_access", await OutcomeAsync(s.Writer, Delete("comments", mine, null)), "nor deletes another's");
        // Deleted by a manager of the item; by its author.
        Assert.AreEqual("accepted", await OutcomeAsync(s.Owner, Delete("comments", mine, null)));
        Assert.AreEqual("accepted", await OutcomeAsync(s.Writer, Delete("comments", theirs, null)));
        await s.Reader.SyncAllAsync();
        Assert.IsTrue(s.Reader.Rows("comments").All(c => c.Bool("deleted")), "gone for everyone");
    }

    [TestMethod]
    public async Task ALevelIsAtMostTheWritersClearanceAndARaiseEvictsWhileALoweringDelivers()
    {
        var s = await SetupAsync("cm-level");
        Assert.AreEqual("validation_failed", await OutcomeAsync(s.Colleague, Insert("comments", Ids.New(), Comment(s.Project, "Above", 2))),
            "above one's clearance");
        Assert.AreEqual("validation_failed", await OutcomeAsync(s.Writer, Insert("comments", Ids.New(), Comment(s.Project, "Above", 3))));
        var open = Ids.New();
        Assert.AreEqual("accepted", await OutcomeAsync(s.Writer, Insert("comments", open, Comment(s.Project, "Open words", 1))));
        await s.Reader.SyncAllAsync();
        Assert.IsNotNull(s.Reader.Row("comments", open));

        // Raised: the reader below loses it from the device, by an eviction; the writer keeps it.
        await s.Writer.SyncAllAsync();
        Assert.AreEqual("accepted", await OutcomeAsync(s.Writer, Patch("comments", open, s.Writer.Row("comments", open).Int("rev"), ("level", 1, 2))));
        var pulled = await s.Reader.SyncAsync();
        Assert.IsTrue(pulled.Arr("evictions").Any(e => e.Str("kind") == "comment" && e.Str("id") == open.ToString()), pulled.ToJsonString());
        Assert.IsNull(s.Reader.Row("comments", open));
        await using (var db = app.NewDb())
        {
            Assert.IsFalse(await db.SyncEvictions.AnyAsync(e => e.RootId == open && e.UserId == s.WriterId), "the cleared keep it");
        }
        // Lowered again: delivered by its new seq.
        await s.Writer.SyncAllAsync();
        Assert.AreEqual("accepted", await OutcomeAsync(s.Writer, Patch("comments", open, s.Writer.Row("comments", open).Int("rev"), ("level", 2, 1))));
        await s.Reader.SyncAllAsync();
        Assert.AreEqual(1, s.Reader.Row("comments", open).Int("level"));
        // Never above one's own clearance, not even a manager's.
        await s.Owner.SyncAllAsync();
        Assert.AreEqual("missing_access", await OutcomeAsync(s.Owner, Patch("comments", open, s.Owner.Row("comments", open).Int("rev"), ("level", 1, 3))),
            "and only its author changes it");
    }

    /// <summary>§4.2: for a reader below its level, a confidential comment doesn't exist – by any path a client can take.</summary>
    [TestMethod]
    public async Task AHiddenCommentLeavesNoTrace()
    {
        var s = await SetupAsync("cm-trace");
        await s.Owner.SyncAllAsync();
        var itemBefore = s.Owner.Row("items", s.Project)!.DeepClone();
        var secret = Ids.New();
        Assert.AreEqual("accepted", await OutcomeAsync(s.Writer, Insert("comments", secret, Comment(s.Project, "Board approved the budget", 2))));

        // #1 the pull: neither the owner (not cleared) nor the reader gets it.
        await s.Owner.SyncAllAsync();
        await s.Reader.SyncAllAsync();
        Assert.IsNull(s.Owner.Row("comments", secret));
        Assert.IsNull(s.Reader.Row("comments", secret));
        // #3 the item's own row is untouched.
        Assert.AreEqual(itemBefore.Int("rev"), s.Owner.Row("items", s.Project).Int("rev"), "no new rev");
        Assert.AreEqual(itemBefore.Str("updatedAt"), s.Owner.Row("items", s.Project).Str("updatedAt"), "no new Updated");
        // #4 the History: no line; the cleared writer has one.
        var history = await (await s.Reader.Http.GetAsync($"/api/v1/history?itemId={s.Project}&pageSize=100")).JsonAsync();
        Assert.IsFalse(history.ToJsonString().Contains("omment", StringComparison.Ordinal), history.ToJsonString());
        var writerHistory = await (await s.Writer.Http.GetAsync($"/api/v1/history?itemId={s.Project}&pageSize=100")).JsonAsync();
        StringAssert.Contains(writerHistory.ToJsonString(), "Commented");
        // #5 Recent changes: the writer is the only other user who changed the project lately, through the comment only.
        var recent = await (await s.Reader.Http.GetAsync("/api/v1/recent-changes?take=20")).JsonAsync();
        Assert.IsFalse(recent.Arr("items").Any(r => r!["object"].Str("id") == s.Project.ToString() && r!.Str("kind") == "commented"),
            recent.ToJsonString());
        Assert.IsFalse(recent.ToJsonString().Contains(await DisplayNameAsync(app, s.WriterId), StringComparison.Ordinal), "nor its author");
        // #6 its author isn't a person of the reader's: the reconcile doesn't give them.
        Guid person;
        await using (var db = app.NewDb())
        {
            person = await db.Persons.Where(p => p.UserId == s.WriterId).Select(p => p.Id).SingleAsync();
            Assert.IsTrue(await db.PersonRefs.AnyAsync(r => r.PersonId == person && r.ItemId == s.Project && r.Level == 2), "a ref at its level");
        }
        using (var response = await s.Reader.Http.PostAsJsonAsync("/api/v1/persons/reconcile", new { needUsers = new[] { s.WriterId } }))
        {
            var answer = await response.JsonAsync();
            Assert.IsFalse(answer.Arr("rows").Any(r => r!.Str("id") == person.ToString()), answer.ToJsonString());
        }
        using (var response = await s.Writer.Http.PostAsJsonAsync("/api/v1/persons/reconcile", new { needUsers = new[] { s.WriterId } }))
        {
            var answer = await response.JsonAsync();
            Assert.IsTrue(answer.Arr("rows").Any(r => r!.Str("id") == person.ToString()), "the cleared see the author");
        }
        // #7 errors: a patch or delete of it answers as one of a made-up id.
        var hidden = await OutcomeAsync(s.Owner, Patch("comments", secret, 1, ("body", "Board approved the budget", "x")));
        var madeUp = await OutcomeAsync(s.Owner, Patch("comments", Ids.New(), 1, ("body", "Board approved the budget", "x")));
        Assert.AreEqual(madeUp, hidden);
        Assert.AreEqual(await OutcomeAsync(s.Owner, Delete("comments", Ids.New(), 1)), await OutcomeAsync(s.Owner, Delete("comments", secret, 1)),
            "not even its item's manager can tell it exists");
    }
}
