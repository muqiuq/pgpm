using Microsoft.EntityFrameworkCore;
using PGPM.Api.V1.Contracts;
using PGPM.Auth.Rights;
using PGPM.Data;
using PGPM.Lib.Helper;
using PGPM.Sharing;

namespace PGPM.Sync.History;

/// <summary>
/// Recent changes (doc 31): which of the items and maps the viewer can read now others changed in the last 14 days – one
/// line per object, placed by its newest change, with who changed it and whether its newest operation created it, reported on
/// it or updated it. Never what changed: no <c>changes</c> are read. Only the rows the viewer would see in the History count
/// (<see cref="HistoryPresenter.Visible"/>), so an item changed only where they can't look has no line. Left out: the viewer's
/// own changes, those without a user (system jobs), conflict rows, map templates and what is in the Trash. The Dashboard's block
/// and MCP's <c>list_recent_changes</c> read it alike.
/// </summary>
public sealed class RecentChangesReader(PgpmDbContext db, Viewer viewer)
{
    /// <summary>The period (doc 31 decision #10).</summary>
    public static readonly TimeSpan Window = TimeSpan.FromDays(14);

    /// <summary>The most lines one asks for (the block expanded, decision #10).</summary>
    public const int MaxTake = 20;

    /// <summary>The block's lines before <i>Show more</i>.</summary>
    public const int DefaultTake = 5;

    /// <summary>The users a line names (<i>A and B</i>, <i>A and 2 others</i> with the others in a tooltip).</summary>
    public const int NamedUsers = 3;

    public const string Created = "created";
    public const string Reported = "reported";
    public const string Commented = "commented";
    public const string Updated = "updated";

    /// <summary>The rows that count: in the period, by someone else, on a readable live item or map that is no template.</summary>
    private IQueryable<ChangeLogEntity> Rows(DateTime since)
    {
        var access = new AccessService(db);
        var me = viewer.UserId;
        var items = access.Readable(db.Items, viewer).Where(i => !i.Deleted).Select(i => i.Id);
        var maps = access.ReadableMaps(db.Maps, viewer).Where(m => !m.IsTemplate && !m.Deleted).Select(m => m.Id);
        var rows = db.ChangeLog.AsNoTracking().Where(c => c.At >= since && c.UserId != null && c.UserId != me
            && c.Action != ChangeActions.Conflict && c.Action != ChangeActions.ConflictResolved
            && ((c.ItemId != null && items.Contains(c.ItemId.Value)) || (c.ItemId == null && c.MapId != null && maps.Contains(c.MapId.Value))));
        return new HistoryPresenter(db, viewer).Visible(rows);
    }

    public async Task<RecentChangesPage> ListAsync(int take, CancellationToken ct)
    {
        take = Math.Clamp(take, 1, MaxTake);
        var since = Clock.UtcNow - Window;
        var rows = Rows(since);
        // An item's rows carry its id, a map's (layers, elements, files) only the map's.
        var objects = rows.GroupBy(c => c.ItemId ?? c.MapId!.Value)
            .Select(g => new { Id = g.Key, Last = g.Max(c => c.Id), Users = g.Select(c => c.UserId).Distinct().Count() });
        var total = await objects.CountAsync(ct);
        var page = await objects.OrderByDescending(o => o.Last).Take(take).ToListAsync(ct);
        if (page.Count == 0)
        {
            return new RecentChangesPage([], total, since);
        }

        var ids = page.Select(o => o.Id).ToList();
        var lastIds = page.Select(o => o.Last).ToList();
        var newest = await db.ChangeLog.AsNoTracking().Where(c => lastIds.Contains(c.Id)).ToDictionaryAsync(c => c.Id, ct);
        // The newest operation of each object: its rows decide created and reported.
        var batches = newest.Values.Where(c => c.BatchId != null).Select(c => c.BatchId!.Value).Distinct().ToList();
        var requests = newest.Values.Where(c => c.BatchId == null && c.CorrelationId != null).Select(c => c.CorrelationId!).Distinct().ToList();
        var operations = await rows.Where(c => ids.Contains(c.ItemId ?? c.MapId!.Value)
                && ((c.BatchId != null && batches.Contains(c.BatchId.Value)) || (c.BatchId == null && c.CorrelationId != null && requests.Contains(c.CorrelationId))))
            .Select(c => new { Object = c.ItemId ?? c.MapId!.Value, c.Id, c.BatchId, c.CorrelationId, c.Entity, c.EntityId, c.Action })
            .ToListAsync(ct);
        var users = await rows.Where(c => ids.Contains(c.ItemId ?? c.MapId!.Value))
            .GroupBy(c => new { Object = c.ItemId ?? c.MapId!.Value, User = c.UserId!.Value })
            .Select(g => new { g.Key.Object, g.Key.User, Last = g.Max(c => c.Id) })
            .ToListAsync(ct);
        var named = users.GroupBy(u => u.Object)
            .ToDictionary(g => g.Key, g => g.OrderByDescending(u => u.Last).Take(NamedUsers).Select(u => u.User).ToList());
        var userIds = named.Values.SelectMany(u => u).Distinct().ToList();
        var names = await db.Users.AsNoTracking().Where(u => userIds.Contains(u.Id)).ToDictionaryAsync(u => u.Id, u => u.DisplayName, ct);
        var items = await db.Items.AsNoTracking().Where(i => ids.Contains(i.Id))
            .Select(i => new { i.Id, i.Type, i.Number, i.Title }).ToDictionaryAsync(i => i.Id, ct);
        var maps = await db.Maps.AsNoTracking().Where(m => ids.Contains(m.Id))
            .Select(m => new { m.Id, m.Kind, m.Name }).ToDictionaryAsync(m => m.Id, ct);
        var history = viewer.Rights.Has(Area.History, Level.View);

        var result = new List<RecentChange>();
        foreach (var o in page)
        {
            var last = newest[o.Last];
            var key = HistoryPresenter.KeyOf(last);
            var operation = operations.Where(r => r.Object == o.Id
                && (r.BatchId?.ToString() ?? r.CorrelationId ?? "e" + r.Id) == key).ToList();
            var kind = operation.Any(r => r.Action == ChangeActions.Create && r.EntityId == o.Id && r.Entity is "items" or "maps") ? Created
                : operation.Any(r => r.Entity == "status_reports") || last.Entity == "status_reports" ? Reported
                : operation.Any(r => r.Entity == "comments") || last.Entity == "comments" ? Commented
                : Updated;
            RecentObject target;
            if (items.TryGetValue(o.Id, out var item))
            {
                target = new RecentObject("item", item.Id, EnumText.Of(item.Type), item.Number, item.Title, null);
            }
            else if (maps.TryGetValue(o.Id, out var map))
            {
                target = new RecentObject("map", map.Id, null, null, map.Name, EnumText.Of(map.Kind));
            }
            else
            {
                continue;
            }
            var people = named.GetValueOrDefault(o.Id) ?? [];
            result.Add(new RecentChange(last.At, kind, target,
                [.. people.Select(u => new HistoryUser(u, names.GetValueOrDefault(u, HistoryPresenter.FormerUser)))], o.Users,
                history && target.Kind == "item" ? key : null));
        }
        return new RecentChangesPage(result, total, since);
    }
}
