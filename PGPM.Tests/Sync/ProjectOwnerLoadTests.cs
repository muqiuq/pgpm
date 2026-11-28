using System.Diagnostics;
using Microsoft.EntityFrameworkCore;
using PGPM.Config;
using PGPM.Items;
using PGPM.Lib.Helper;
using static PGPM.Tests.Sync.SyncKit;

namespace PGPM.Tests.Sync;

/// <summary>
/// What the pull's roles term costs (doc 15 §6, docs/07 §1.1): the first sync of 10,000 notes shared with a team, for a
/// teammate whose person is assigned with an access-granting role to a hundred of them – <c>Readable</c> with its extra
/// <c>EXISTS</c> – and for one without a person (no roles term at all), alternating, the median of each. The live feed's
/// counterpart is <see cref="LiveLoadTests"/> with and without <c>PGPM_LOAD_UNLINKED=1</c>.
/// <para><c>PGPM_LOAD=1 [PGPM_LOAD_ITEMS=10000] dotnet test --project PGPM.Tests/PGPM.Tests.csproj --filter TestCategory=Load</c></para>
/// </summary>
[TestClass]
[TestCategory("Load")]
public sealed class ProjectOwnerLoadTests
{
    public TestContext TestContext { get; set; } = null!;

    [TestMethod]
    [LoadTest]
    public async Task TheRolesTermCostsLittleInAFirstSync()
    {
        var count = int.TryParse(Environment.GetEnvironmentVariable("PGPM_LOAD_ITEMS"), out var n) && n > 0 ? n : 10_000;
        using var app = new TestApp();
        var team = await GroupAsync(app, "po-load");
        var owner = await UserAsync(app, "po-load-owner");
        var withRoles = await UserAsync(app, "po-load-roles", team);
        var withoutPerson = await UserAsync(app, "po-load-plain", team);
        var notes = Enumerable.Range(0, count).Select(_ => Ids.New()).ToList();
        await using (var db = app.NewDb())
        {
            db.ChangeTracker.AutoDetectChangesEnabled = false;
            var number = 0;
            foreach (var chunk in notes.Chunk(1000))
            {
                db.Items.AddRange(chunk.Select(id => new ItemEntity { Id = id, Type = ItemType.Note, Title = $"Load {id}", OwnerUserId = owner, Number = ++number }));
                db.ItemShares.AddRange(chunk.Select(id => new ItemShareEntity { Id = Ids.New(), ItemId = id, GroupId = team, Access = ItemAccess.Edit }));
                await db.SaveChangesAsync();
                db.ChangeTracker.Clear();
            }
            var role = new AssignmentRoleEntity { Id = Ids.New(), Name = $"Load owner {Guid.NewGuid():N}", Grants = ItemAccess.Report };
            db.AssignmentRoles.Add(role);
            await db.SaveChangesAsync();
            var person = await db.Persons.Where(p => p.UserId == withRoles).Select(p => p.Id).SingleAsync();
            db.Assignments.AddRange(notes.Take(100).Select(id => new AssignmentEntity { Id = Ids.New(), ItemId = id, PersonId = person, RoleId = role.Id }));
            await db.SaveChangesAsync();
            // The baseline: a user without a person – Readable without its roles term.
            await db.Persons.Where(p => p.UserId == withoutPerson).ExecuteUpdateAsync(s => s.SetProperty(p => p.UserId, (Guid?)null));
        }

        async Task<double> FirstSyncAsync(Guid user)
        {
            var client = new SyncClient(app.ClientFor(user));
            var clock = Stopwatch.StartNew();
            await client.SyncAllAsync();
            var ms = clock.Elapsed.TotalMilliseconds;
            Assert.AreEqual(count, client.Rows("items").Count(r => r.Str("ownerUserId") == owner.ToString()));
            return ms;
        }
        // Warm-up, then alternating rounds.
        await FirstSyncAsync(withoutPerson);
        await FirstSyncAsync(withRoles);
        var (roles, plain) = (new List<double>(), new List<double>());
        for (var round = 0; round < 5; round++)
        {
            plain.Add(await FirstSyncAsync(withoutPerson));
            roles.Add(await FirstSyncAsync(withRoles));
        }
        // The pull's own queries, without the HTTP and JSON around them: a page of items (the visibility predicate) and their
        // computed access, from cursors all over the history, 200 times per variant, alternating.
        var (rolesQuery, plainQuery) = (new List<double>(), new List<double>());
        await using (var db = app.NewDb())
        {
            var access = new global::PGPM.Sharing.AccessService(db);
            async Task<global::PGPM.Sharing.Viewer> ViewerAsync(Guid user)
            {
                var entry = await global::PGPM.Auth.SessionCache.LoadAsync(db, user);
                return new global::PGPM.Sharing.Viewer(user, false, entry!.GroupIds, entry.Rights) { PersonId = entry.PersonId };
            }
            var (rolesViewer, plainViewer) = (await ViewerAsync(withRoles), await ViewerAsync(withoutPerson));
            var seqs = await db.Items.Where(i => i.OwnerUserId == owner).OrderBy(i => i.Seq).Select(i => i.Seq).ToListAsync();
            async Task<double> PageAsync(global::PGPM.Sharing.Viewer viewer, long since)
            {
                var clock = Stopwatch.StartNew();
                var page = await access.Readable(db.Items.IgnoreQueryFilters().AsNoTracking(), viewer).Where(i => i.Seq > since).OrderBy(i => i.Seq)
                    .Take(500).Select(i => i.Id).ToListAsync();
                await access.ItemAccessAsync(viewer, page, CancellationToken.None);
                return clock.Elapsed.TotalMilliseconds;
            }
            var random = new Random(15);
            for (var i = 0; i < 220; i++)
            {
                var since = seqs[random.Next(seqs.Count - 500)];
                var (a, b) = (await PageAsync(plainViewer, since), await PageAsync(rolesViewer, since));
                if (i >= 20)
                {
                    plainQuery.Add(a);
                    rolesQuery.Add(b);
                }
            }
        }
        static double Median(List<double> list) => list.Order().ElementAt(list.Count / 2);
        var report = $"""
            first sync of {count} shared notes, 5 rounds each (ms): without the roles term {string.Join(" / ", plain.Select(m => $"{m:0}"))} → median {Median(plain):0}
            with the roles term (100 of them through a report role) {string.Join(" / ", roles.Select(m => $"{m:0}"))} → median {Median(roles):0}
            ratio {Median(roles) / Median(plain):0.00}
            a pull's page of 500 items and their access, 200 times each (ms): without the roles term median {Median(plainQuery):0.00}, with it {Median(rolesQuery):0.00}, ratio {Median(rolesQuery) / Median(plainQuery):0.00}
            """;
        TestContext.WriteLine(report);
        Console.WriteLine(report);
        Assert.IsLessThanOrEqualTo(1.10, Median(roles) / Median(plain), report);
    }
}
