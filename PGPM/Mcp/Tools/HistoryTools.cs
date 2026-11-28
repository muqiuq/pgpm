using System.Globalization;
using System.Text.Json;
using System.Text.Json.Nodes;
using PGPM.Auth.Rights;
using PGPM.Data;
using PGPM.Sync.History;
using static PGPM.Mcp.Tools.ToolArgs;

namespace PGPM.Mcp.Tools;

/// <summary>
/// <c>get_history</c> (docs/11 §6): an item's History as text lines, one per operation, newest first – what the History tab
/// shows, with the same visibility (<see cref="HistoryPresenter"/>). Needs <i>History: View</i> (both tokens may have it) and
/// read access to the item.
/// </summary>
public static class HistoryTools
{
    public static IReadOnlyList<ToolSpec> All =>
    [
        new("get_history", "Get an item's History",
            "What happened to an item you may see, newest first: one line per operation with when (UTC), who and what changed, in words " +
            "(status changes with how long the item was in the previous status, gate decisions, field values, persons, milestones, files, " +
            "links, sharing, form requests with their revisions). Narrow it with what and since.",
            Schema([
                Text("id", ItemTools.ItemArg, required: true),
                Choice("what", "Only these changes: content (title, description, status line), status, fields, persons, milestones (and gates), " +
                    "files, links, sharing, conflicts, requests (form requests: asked, the values entered for them, submitted, cancelled), " +
                    "reports (status reports: written, changed, deleted)", HistoryWhat.All),
                Text("since", "Only from this date (yyyy-MM-dd) or time (ISO 8601) on"),
                .. PageArgs,
            ]),
            Area.History, Level.View, ToolKind.Read, GetAsync),
    ];

    private static async Task<object> GetAsync(JsonElement args, ToolContext ctx, PgpmDbContext db, CancellationToken ct)
    {
        var item = await ItemViews.FindAsync(args, ctx, db, ct);
        var what = OptionalChoice(args, "what", HistoryWhat.All);
        var since = OptionalText(args, "since", 40) is { } text ? Since(text) : (DateTime?)null;
        var paging = ToolPaging.From(args);
        var (operations, total) = await new HistoryPresenter(db, ctx.Viewer).ReadAsync(item.Id, new HistoryFilter(what, From: since), paging.Offset,
            paging.Limit, ct);
        var key = ItemViews.KeyOf(item);
        ctx.Summary = $"History of {key} {item.Title}: {operations.Count} of {total}";
        ctx.Target("item", item.Id, item.Title);
        var more = paging.Offset + operations.Count < total;
        return new JsonObject
        {
            ["item"] = new JsonObject
            {
                ["id"] = item.Id.ToString(), ["key"] = key, ["title"] = item.Title, ["url"] = ctx.Link($"{ItemKinds.Of(item.Type)!.Page}/{item.Id}/history"),
            },
            ["lines"] = new JsonArray([.. operations.Select(o => (JsonNode)HistoryText.Operation(o))]),
            ["total"] = total,
            ["nextCursor"] = more ? ToolPaging.Cursor(paging.Offset + paging.Limit) : null,
        };
    }

    /// <summary>A date (its start in the server's zone) or an instant.</summary>
    private static DateTime Since(string text)
    {
        if (DateOnly.TryParseExact(text, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var date))
        {
            return Lib.Helper.Clock.ToUtc(date.ToDateTime(TimeOnly.MinValue));
        }
        return DateTimeOffset.TryParse(text, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var at) ? at.UtcDateTime
            : throw ToolException.Invalid("since is a date yyyy-MM-dd or a time in ISO 8601.");
    }
}
