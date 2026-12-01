using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using PGPM.Api;
using PGPM.Audit;
using PGPM.Auth.Rights;
using PGPM.Data;
using PGPM.Items;
using PGPM.Lib.Helper;
using PGPM.Sharing;
using PGPM.Sync;

namespace PGPM.Apps;

/// <summary>
/// The server's datasets for apps (docs/25 P37, §11): what a device doesn't hold, online only, each with the right its page
/// needs and the viewer's access — <c>history</c> (History: View; item changes of columns that never reveal a confidential
/// section: status, title, status line, owner; created and deleted), <c>audit</c> (Audit log: View), <c>mcpLog</c> (MCP: View;
/// no arguments or results), <c>aiUsage</c> (AI: View), <c>directory</c> (Persons: View), <c>system</c> (System: View; the
/// tasks' health). The last 90 days, at most <see cref="MaxRows"/> rows, newest first.
/// </summary>
public sealed class AppServerData(PgpmDbContext db)
{
    public const int MaxRows = 5_000;
    private static readonly TimeSpan Window = TimeSpan.FromDays(90);

    public static readonly IReadOnlyDictionary<string, (Area Area, Level Level)> Rights = new Dictionary<string, (Area, Level)>(StringComparer.Ordinal)
    {
        ["history"] = (Area.History, Level.View),
        ["audit"] = (Area.AuditLog, Level.View),
        ["mcpLog"] = (Area.Mcp, Level.View),
        ["aiUsage"] = (Area.Ai, Level.View),
        ["directory"] = (Area.Persons, Level.View),
        ["system"] = (Area.System, Level.View),
    };

    private static readonly string[] SafeColumns = ["statusId", "title", "statusLine", "ownerUserId"];

    public async Task<JsonArray> ReadAsync(Viewer viewer, string dataset, CancellationToken ct)
    {
        if (!Rights.TryGetValue(dataset, out var right))
        {
            throw ApiException.NotFound("Dataset");
        }
        if (!viewer.Rights.Has(right.Area, right.Level))
        {
            throw ApiException.MissingRight(right.Area, right.Level);
        }
        var since = Clock.UtcNow - Window;
        return dataset switch
        {
            "history" => await HistoryAsync(viewer, since, ct),
            "audit" => await AuditAsync(since, ct),
            "mcpLog" => await McpAsync(since, ct),
            "aiUsage" => await AiUsageAsync(ct),
            "directory" => await DirectoryAsync(ct),
            _ => await SystemAsync(ct),
        };
    }

    private async Task<Dictionary<Guid, string>> NamesAsync(IEnumerable<Guid?> ids, CancellationToken ct)
    {
        var list = ids.Where(i => i is not null).Select(i => i!.Value).Distinct().ToList();
        return list.Count == 0 ? [] : await db.Users.AsNoTracking().Where(u => list.Contains(u.Id)).ToDictionaryAsync(u => u.Id, u => u.DisplayName, ct);
    }

    private async Task<JsonArray> HistoryAsync(Viewer viewer, DateTime since, CancellationToken ct)
    {
        var readable = new AccessService(db).ReadableItems(viewer).Select(i => i.Id);
        var rows = await db.ChangeLog.AsNoTracking()
            .Where(c => c.Entity == "items" && c.At >= since && c.ItemId != null && readable.Contains(c.ItemId.Value))
            .OrderByDescending(c => c.Id).Take(MaxRows).ToListAsync(ct);
        var itemIds = rows.Select(r => r.ItemId!.Value).Distinct().ToList();
        var items = await db.Items.IgnoreQueryFilters().AsNoTracking().Where(i => itemIds.Contains(i.Id))
            .Select(i => new { i.Id, i.Type, i.Number, i.Title }).ToDictionaryAsync(i => i.Id, ct);
        var statuses = await db.Statuses.AsNoTracking().ToDictionaryAsync(s => s.Id.ToString(), s => s.Name, ct);
        var names = await NamesAsync(rows.Select(r => r.UserId), ct);
        var result = new JsonArray();
        foreach (var r in rows)
        {
            var item = items.GetValueOrDefault(r.ItemId!.Value);
            var changes = new JsonObject();
            if (JsonNode.Parse(r.Changes) is JsonArray list)
            {
                foreach (var change in list.OfType<JsonObject>())
                {
                    var field = change["field"]?.ToString() ?? change["key"]?.ToString();
                    if (field is null || !SafeColumns.Contains(field))
                    {
                        continue;
                    }
                    JsonNode? Show(JsonNode? value) => field switch
                    {
                        "statusId" => value?.ToString() is { } s ? statuses.GetValueOrDefault(s, s) : null,
                        "ownerUserId" => value?.ToString() is { } u && Guid.TryParse(u, out var uid) ? names.GetValueOrDefault(uid) ?? u : null,
                        _ => value?.DeepClone(),
                    };
                    changes[field == "statusId" ? "status" : field == "ownerUserId" ? "owner" : field] =
                        new JsonObject { ["old"] = Show(change["old"]), ["new"] = Show(change["new"]) };
                }
            }
            if (r.Action == ChangeActions.Update && changes.Count == 0)
            {
                continue;
            }
            result.Add(new JsonObject
            {
                ["at"] = r.At,
                ["user"] = new JsonObject { ["id"] = r.UserId?.ToString(), ["name"] = r.UserId is { } id ? names.GetValueOrDefault(id) : null },
                ["source"] = EnumText.Of(r.Source),
                ["action"] = r.Action,
                ["item"] = item is null ? null : new JsonObject
                {
                    ["id"] = item.Id.ToString(), ["key"] = $"{ItemEntity.Prefix(item.Type)}-{item.Number}", ["type"] = EnumText.Of(item.Type), ["title"] = item.Title,
                },
                ["changes"] = changes,
            });
        }
        return result;
    }

    private async Task<JsonArray> AuditAsync(DateTime since, CancellationToken ct)
    {
        var rows = await db.AuditLog.AsNoTracking().Where(a => a.At >= since).OrderByDescending(a => a.At).Take(MaxRows).ToListAsync(ct);
        var names = await NamesAsync(rows.Select(r => r.ActorUserId), ct);
        return [.. rows.Select(a =>
        {
            var detail = AuditLog.ReadDetail(a.Detail);
            return (JsonNode)new JsonObject
            {
                ["at"] = a.At, ["event"] = a.Event, ["label"] = AuditCatalog.Get(a.Event).Label, ["actor"] = EnumText.Of(a.Actor),
                ["user"] = a.ActorUserId is { } u ? names.GetValueOrDefault(u) : a.ActorRef, ["summary"] = detail.Summary,
                ["subjectType"] = a.SubjectType, ["subject"] = detail.SubjectName,
            };
        })];
    }

    private async Task<JsonArray> McpAsync(DateTime since, CancellationToken ct)
    {
        var rows = await db.McpLog.AsNoTracking().Where(l => l.At >= since).OrderByDescending(l => l.Id).Take(MaxRows)
            .Select(l => new { l.At, l.Username, l.Method, l.Tool, l.ToolKind, l.Outcome, l.DurationMs, l.Client }).ToListAsync(ct);
        return [.. rows.Select(l => (JsonNode)new JsonObject
        {
            ["at"] = l.At, ["user"] = l.Username, ["method"] = l.Method, ["tool"] = l.Tool, ["kind"] = l.ToolKind, ["outcome"] = l.Outcome,
            ["durationMs"] = l.DurationMs, ["client"] = l.Client,
        })];
    }

    private async Task<JsonArray> AiUsageAsync(CancellationToken ct)
    {
        var since = DateOnly.FromDateTime(Clock.ToLocal(Clock.UtcNow)).AddDays(-90);
        var rows = await db.AiSpending.AsNoTracking().Where(s => s.Day >= since).OrderByDescending(s => s.Day).Take(MaxRows).ToListAsync(ct);
        var names = await NamesAsync(rows.Select(r => (Guid?)r.UserId), ct);
        return [.. rows.Select(s => (JsonNode)new JsonObject
        {
            ["day"] = s.Day.ToString("yyyy-MM-dd"), ["purpose"] = s.Purpose, ["model"] = s.Model,
            ["user"] = s.UserId == Guid.Empty ? null : names.GetValueOrDefault(s.UserId), ["requests"] = s.Requests, ["cost"] = s.Cost,
        })];
    }

    private async Task<JsonArray> DirectoryAsync(CancellationToken ct)
    {
        var rows = await db.Persons.AsNoTracking().Where(p => !p.Deleted).OrderBy(p => p.DisplayName).Take(10_000)
            .Select(p => new { p.Id, p.DisplayName, p.Email, p.Department, p.Source, p.IsActive }).ToListAsync(ct);
        return [.. rows.Select(p => (JsonNode)new JsonObject
        {
            ["id"] = p.Id.ToString(), ["name"] = p.DisplayName, ["email"] = p.Email, ["department"] = p.Department,
            ["isExternal"] = p.Source == Persons.PersonSource.Manual, ["active"] = p.IsActive,
        })];
    }

    private async Task<JsonArray> SystemAsync(CancellationToken ct)
    {
        var tasks = await db.KeyValues.AsNoTracking().Where(k => k.Key.StartsWith("task.")).OrderBy(k => k.Key).ToListAsync(ct);
        return [.. tasks.Select(k => (JsonNode)new JsonObject { ["task"] = k.Key[5..], ["at"] = k.UpdatedAt, ["summary"] = k.Value })];
    }
}
