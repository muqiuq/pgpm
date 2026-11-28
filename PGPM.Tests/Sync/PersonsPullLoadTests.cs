using System.Diagnostics;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using PGPM.Lib.Helper;
using PGPM.Persons;
using PGPM.Sharing;
using PGPM.Sync;
using static PGPM.Tests.Sync.SyncKit;

namespace PGPM.Tests.Sync;

/// <summary>
/// The first sync with persons on the device (docs/18 §8 "Performance", docs/07 §2.3): a tenant of 5,000 directory persons
/// and 2,000 notes shared with a team, 500 of them with an assigned person. A teammate's first sync, its size and time, and
/// what the whole directory would have added (every person, as 1.0 delivered them); the persons' pull with its
/// <c>EXISTS</c> against a plain page of the table.
/// <para><c>PGPM_LOAD=1 dotnet test --project PGPM.Tests/PGPM.Tests.csproj --filter "FullyQualifiedName~PersonsPullLoadTests"</c></para>
/// </summary>
[TestClass]
[TestCategory("Load")]
public sealed class PersonsPullLoadTests
{
    public TestContext TestContext { get; set; } = null!;

    [TestMethod]
    [LoadTest]
    public async Task AFirstSyncHoldsThePersonsOfTheUsersItemsOnly()
    {
        using var app = new TestApp();
        var team = await GroupAsync(app, "persons-load");
        var owner = await UserAsync(app, "persons-load-owner", team);
        var reader = await UserAsync(app, "persons-load-reader", team);
        var directory = new List<Guid>();
        await using (var db = app.NewDb())
        {
            for (var i = 0; i < 5000; i++)
            {
                var person = new PersonEntity
                {
                    Id = Ids.New(), Source = PersonSource.Microsoft, EntraTenantId = Guid.NewGuid(), EntraObjectId = Guid.NewGuid(),
                    DisplayName = $"Load Person {i:0000}", Email = $"load.{i}.{Guid.NewGuid():N}@example.com", JobTitle = "Engineer",
                    Department = $"Department {i % 40}", Phone = "+41 44 000 00 00", IsActive = true, UserType = "Member",
                };
                db.Persons.Add(person);
                directory.Add(person.Id);
            }
            await db.SaveChangesAsync();
        }
        var ownerClient = new SyncClient(app.ClientFor(owner, "Notes:Create"));
        for (var n = 0; n < 2000; n += 50)
        {
            var mutations = new List<JsonObject>();
            for (var i = n; i < n + 50; i++)
            {
                var (note, batch) = (Ids.New(), Ids.New());
                mutations.Add(Insert("items", note, Note($"Load note {i}"), batch));
                mutations.Add(Insert("item_shares", Ids.New(), Share(note, team, "read"), batch));
                if (i % 4 == 0)
                {
                    mutations.Add(Insert("assignments", Ids.New(), new JsonObject
                    {
                        ["itemId"] = note.ToString(), ["personId"] = directory[i].ToString(), ["sortOrder"] = "a0",
                    }));
                }
            }
            var answer = await ownerClient.SyncAsync(mutations, pull: false);
            Assert.IsTrue(answer.Arr("results").All(r => r.Str("status") == "accepted"));
        }

        var device = new SyncClient(app.ClientFor(reader, ""));
        var bytes = 0L;
        var watch = Stopwatch.StartNew();
        var pages = 0;
        do
        {
            var answer = await device.SyncAsync(limit: 500);
            bytes += answer.ToJsonString().Length;
            pages++;
            if (!answer.Bool("more"))
            {
                break;
            }
        }
        while (pages < 1000);
        watch.Stop();
        var persons = device.Rows("persons").Count();
        Assert.AreEqual(500 + 2, persons, "the assigned, the owner and the reader's own");

        await using var check = app.NewDb();
        var table = SyncTables.Get("persons");
        var everyone = await check.Persons.AsNoTracking().Where(p => !p.Deleted).ToListAsync();
        var directoryBytes = everyone.Sum(p => (long)table.ToWire(check, p).ToJsonString().Length);
        var viewer = new Viewer(reader, false, [team], PGPM.Auth.Rights.UserRights.None);
        var scope = new PullScope(check, viewer, new AccessService(check));
        // As the pull reads it: in a transaction of its own.
        var read = await check.Database.BeginTransactionAsync();
        var visible = Stopwatch.StartNew();
        var rows = 0;
        for (var since = 0L; ;)
        {
            var page = await table.PageAsync(scope, since, 500, CancellationToken.None);
            rows += page.Count;
            if (page.Count < 500)
            {
                break;
            }
            since = page[^1].Seq;
        }
        visible.Stop();
        await read.CommitAsync();
        await read.DisposeAsync();
        var plain = Stopwatch.StartNew();
        var all = 0;
        for (var since = 0L; ;)
        {
            var page = await check.Persons.AsNoTracking().Where(p => p.Seq > since).OrderBy(p => p.Seq).Take(500).ToListAsync();
            all += page.Count;
            if (page.Count < 500)
            {
                break;
            }
            since = page[^1].Seq;
        }
        plain.Stop();
        TestContext.WriteLine($"first sync: {pages} pages, {bytes / 1024} KB, {watch.ElapsedMilliseconds} ms, {persons} persons on the device");
        TestContext.WriteLine($"the whole directory would add {everyone.Count - persons} persons, {(directoryBytes - (directoryBytes * persons / everyone.Count)) / 1024} KB");
        TestContext.WriteLine($"persons' pull: {rows} rows in {visible.ElapsedMilliseconds} ms with the EXISTS; {all} rows in {plain.ElapsedMilliseconds} ms without");
    }
}
