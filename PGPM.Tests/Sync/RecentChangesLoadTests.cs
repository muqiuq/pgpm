using System.Diagnostics;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using PGPM.Lib.Helper;
using PGPM.Sharing;
using PGPM.Sync.History;
using static PGPM.Tests.Sync.SyncKit;

namespace PGPM.Tests.Sync;

/// <summary>
/// Recent changes at scale (docs/35 §2.2, docs/34 §3.6): 500,000 <c>change_log</c> rows in the 14 days over 3,000 items a reader
/// reads through a group, by 20 other users, in operations of five rows. Times <see cref="RecentChangesReader.ListAsync"/> –
/// what every Dashboard asks – as the median of seven runs, for the block (5 lines) and expanded (20).
/// <para><c>PGPM_LOAD=1 dotnet test --project PGPM.Tests/PGPM.Tests.csproj --filter "FullyQualifiedName~RecentChangesLoadTests"</c>
/// (<c>PGPM_LOAD_ROWS</c>: another number of rows)</para>
/// </summary>
[TestClass]
[TestCategory("Load")]
public sealed class RecentChangesLoadTests
{
    public TestContext TestContext { get; set; } = null!;

    private static int Setting(string name, int fallback) => int.TryParse(Environment.GetEnvironmentVariable(name), out var v) ? v : fallback;

    [TestMethod]
    [LoadTest]
    public async Task RecentChangesOverHalfAMillionRows()
    {
        var rows = Setting("PGPM_LOAD_ROWS", 500_000);
        using var app = new TestApp();
        var team = await GroupAsync(app, "recent-load");
        var reader = await UserAsync(app, "recent-load-reader", team);
        var writers = new List<Guid>();
        for (var i = 0; i < 20; i++)
        {
            writers.Add(await UserAsync(app, $"recent-load-writer-{i}", team));
        }
        var owner = new SyncClient(app.ClientFor(writers[0], "Notes:Create"));
        var items = new List<Guid>();
        for (var n = 0; n < 3000; n += 100)
        {
            var mutations = new List<JsonObject>();
            for (var i = n; i < n + 100; i++)
            {
                var (note, batch) = (Ids.New(), Ids.New());
                items.Add(note);
                mutations.Add(Insert("items", note, Note($"Load note {i}"), batch));
                mutations.Add(Insert("item_shares", Ids.New(), Share(note, team, "read"), batch));
            }
            var answer = await owner.SyncAsync(mutations, pull: false);
            Assert.IsTrue(answer.Arr("results").All(r => r.Str("status") == "accepted"));
        }

        var fill = Stopwatch.StartNew();
        await using (var db = app.NewDb())
        {
            db.Database.SetCommandTimeout(TimeSpan.FromMinutes(10));
            await db.Database.ExecuteSqlRawAsync("""
                INSERT INTO change_log (at, user_id, source, entity, entity_id, item_id, action, changes, batch_id)
                SELECT @now - (random() * interval '13 days'), (@users)[1 + g % array_length(@users, 1)], 'ui', 'items',
                    (@items)[1 + (g::bigint * 7919) % array_length(@items, 1)], (@items)[1 + (g::bigint * 7919) % array_length(@items, 1)], 'update',
                    '[{{"field":"title","old":"Before","new":"After"}}]'::jsonb, md5((g / 5)::text)::uuid
                FROM generate_series(1, @rows) AS g
                """,
                new NpgsqlParameter("now", Clock.UtcNow), new NpgsqlParameter("users", writers.ToArray()),
                new NpgsqlParameter("items", items.ToArray()), new NpgsqlParameter("rows", rows));
            await db.Database.ExecuteSqlRawAsync("ANALYZE change_log");
        }
        fill.Stop();

        var viewer = new Viewer(reader, false, [team], PGPM.Auth.Rights.UserRights.None);
        foreach (var take in new[] { RecentChangesReader.DefaultTake, RecentChangesReader.MaxTake })
        {
            var times = new List<double>();
            var total = 0;
            for (var run = 0; run < 8; run++)
            {
                await using var db = app.NewDb();
                var watch = Stopwatch.StartNew();
                var page = await new RecentChangesReader(db, viewer).ListAsync(take, CancellationToken.None);
                watch.Stop();
                Assert.HasCount(take, page.Items);
                total = page.Total;
                if (run > 0)
                {
                    times.Add(watch.Elapsed.TotalMilliseconds);
                }
            }
            times.Sort();
            TestContext.WriteLine($"take {take}: median {times[times.Count / 2]:0} ms, min {times[0]:0}, max {times[^1]:0} ({total} objects changed)");
            Assert.AreEqual(3000, total, "every item changed in the period");
        }
        TestContext.WriteLine($"{rows:N0} change_log rows written in {fill.ElapsedMilliseconds} ms");
    }
}
