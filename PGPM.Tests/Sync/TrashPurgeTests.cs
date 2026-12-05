using System.Security.Cryptography;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using PGPM.Audit;
using PGPM.Lib.Helper;
using PGPM.Sync;
using static PGPM.Tests.Sync.SyncKit;

namespace PGPM.Tests.Sync;

/// <summary>
/// The Trash emptied on its own (docs/35 §6.3, Sync:TrashDays): batches older than the days are purged with their rows,
/// younger and restored ones stay, 0 purges nothing, each purge audited as the system's. Alone, as the admin's purge test:
/// a purge raises the tombstone horizon, which resets the devices of tests running at the same time.
/// </summary>
[TestClass]
public sealed class TrashPurgeTests
{
    private const string Notes = "Notes:Create";

    /// <summary>Far beyond anything another test of the run deletes.</summary>
    private const int Days = 3650;

    private static TestApp app = null!;

    [ClassInitialize]
    public static void Start(TestContext _) => app = new TestApp();

    [ClassCleanup]
    public static void Stop() => app.Dispose();

    private static async Task<int> PurgeExpiredAsync(int days)
    {
        await using var scope = app.Services.CreateAsyncScope();
        return await scope.ServiceProvider.GetRequiredService<TrashService>().PurgeExpiredAsync(days, CancellationToken.None);
    }

    /// <summary>A note with an attachment's row, deleted (in the Trash); its batch.</summary>
    private static async Task<(Guid Note, Guid File, Guid Batch)> DeletedNoteAsync(SyncClient client, string title)
    {
        var (note, file) = (Ids.New(), Ids.New());
        var bytes = "minutes"u8.ToArray();
        await client.SyncAllAsync(
        [
            Insert("items", note, Note(title)),
            Insert("files", file, new JsonObject
            {
                ["itemId"] = note.ToString(), ["purpose"] = "attachment", ["fileName"] = "minutes.txt", ["contentType"] = "text/plain",
                ["sizeBytes"] = bytes.Length, ["sha256"] = Convert.ToHexStringLower(SHA256.HashData(bytes)),
            }),
        ]);
        await client.SyncAllAsync([Delete("items", note, client.Row("items", note).Int("rev"))]);
        await using var db = app.NewDb();
        var batch = await db.Items.Where(i => i.Id == note).Select(i => i.DeleteBatchId!.Value).SingleAsync();
        Assert.AreEqual(batch, await db.Files.Where(f => f.Id == file).Select(f => f.DeleteBatchId).SingleAsync(), "the file went with its item");
        return (note, file, batch);
    }

    private static async Task AgeAsync(Guid batch, int days)
    {
        await using var db = app.NewDb();
        await db.DeleteBatches.Where(b => b.Id == batch).ExecuteUpdateAsync(s => s.SetProperty(b => b.DeletedAt, Clock.UtcNow.AddDays(-days)));
    }

    [TestMethod]
    [DoNotParallelize]
    public async Task OldTrashEntriesArePurgedYoungAndRestoredOnesStay()
    {
        var client = new SyncClient(app.ClientFor(await UserAsync(app, "trash"), Notes));
        var old = await DeletedNoteAsync(client, "Old");
        var young = await DeletedNoteAsync(client, "Young");
        var restored = await DeletedNoteAsync(client, "Restored");
        await AgeAsync(old.Batch, Days + 1);
        await AgeAsync(young.Batch, Days - 1);
        using (var restore = await client.Http.PostEmptyAsync($"/api/v1/trash/{restored.Batch}/restore"))
        {
            Assert.IsGreaterThan(0, (await restore.JsonAsync()).Int("restored"));
        }
        await AgeAsync(restored.Batch, Days + 1);

        Assert.AreEqual(0, await PurgeExpiredAsync(0), "0: never");
        await using (var db = app.NewDb())
        {
            Assert.IsTrue(await db.Items.AnyAsync(i => i.Id == old.Note));
        }

        Assert.AreEqual(1, await PurgeExpiredAsync(Days));
        await using (var db = app.NewDb())
        {
            Assert.IsFalse(await db.Items.AnyAsync(i => i.Id == old.Note), "the old one is gone");
            Assert.IsFalse(await db.Files.AnyAsync(f => f.Id == old.File), "with its file's row");
            var batch = await db.DeleteBatches.SingleAsync(b => b.Id == old.Batch);
            Assert.IsNotNull(batch.PurgedAt);
            Assert.IsNull(batch.PurgedBy, "no user purged it");
            Assert.IsTrue(await db.Items.AnyAsync(i => i.Id == young.Note && i.Deleted), "the young one stays in the Trash");
            Assert.IsTrue(await db.Files.AnyAsync(f => f.Id == young.File));
            Assert.IsTrue(await db.Items.AnyAsync(i => i.Id == restored.Note && !i.Deleted), "the restored one stays");

            var audit = await db.AuditLog.AsNoTracking().Where(a => a.Event == AuditEvents.TrashPurged && a.SubjectId == old.Note).ToListAsync();
            Assert.HasCount(1, audit);
            Assert.AreEqual(AuditActor.System, audit[0].Actor);
            Assert.IsNull(audit[0].ActorUserId);
            StringAssert.Contains(AuditLog.ReadDetail(audit[0].Detail).Summary, "Old");
        }
        Assert.AreEqual(0, await PurgeExpiredAsync(Days), "nothing left to purge");
    }
}
