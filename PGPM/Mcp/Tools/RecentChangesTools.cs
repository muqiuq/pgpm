using System.Globalization;
using System.Text.Json;
using System.Text.Json.Nodes;
using PGPM.Api.V1.Contracts;
using PGPM.Auth.Rights;
using PGPM.Data;
using PGPM.Items;
using PGPM.Sync.History;
using static PGPM.Mcp.Tools.ToolArgs;

namespace PGPM.Mcp.Tools;

/// <summary>
/// <c>list_recent_changes</c> (doc 31 §6.6): the Dashboard's Recent changes as text – which of the items and maps the token's
/// user can read others changed in the last 14 days, one line per object, newest first; who and when, never what
/// (<see cref="RecentChangesReader"/>). Needs <i>Recent changes: View</i> (both tokens may have it).
/// </summary>
public static class RecentChangesTools
{
    public static IReadOnlyList<ToolSpec> All =>
    [
        new("list_recent_changes", "List recent changes",
            "Which items and maps you may see other people changed in the last 14 days, newest first: one line per object with who changed " +
            "it (created, updated or reported on it) and when (UTC). It never says what changed – get_history on an item does. Your own " +
            "changes are left out.",
            Schema(Int("limit", $"How many objects, 1 to {RecentChangesReader.MaxTake}; {RecentChangesReader.MaxTake} when left out")),
            Area.RecentChanges, Level.View, ToolKind.Read, ListAsync),
    ];

    private static async Task<object> ListAsync(JsonElement args, ToolContext ctx, PgpmDbContext db, CancellationToken ct)
    {
        var limit = Math.Clamp(OptionalInt(args, "limit") ?? RecentChangesReader.MaxTake, 1, RecentChangesReader.MaxTake);
        var page = await new RecentChangesReader(db, ctx.Viewer).ListAsync(limit, ct);
        ctx.Summary = $"Recent changes: {page.Items.Count} of {page.Total}";
        return new JsonObject
        {
            ["since"] = page.Since.ToString("yyyy-MM-ddTHH:mm:ssZ", CultureInfo.InvariantCulture),
            ["lines"] = new JsonArray([.. page.Items.Select(c => (JsonNode)new JsonObject
            {
                ["text"] = Line(c),
                ["id"] = c.Object.Id.ToString(),
                ["kind"] = c.Object.Kind,
                ["url"] = ctx.Link(Path(c.Object)),
            })]),
            ["total"] = page.Total,
        };
    }

    /// <summary><i>Ben Keller updated project P-42 Invoice capture – 2026-12-04 14:32 UTC</i>.</summary>
    internal static string Line(RecentChange change)
    {
        var who = Who(change);
        var verb = change.Kind switch
        {
            RecentChangesReader.Created => "created",
            RecentChangesReader.Reported => "reported on",
            _ => "updated",
        };
        return $"{who} {verb} {What(change.Object)} – {change.At.ToString("yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture)} UTC";
    }

    /// <summary><i>A</i>, <i>A and B</i>, <i>A and 2 others</i>.</summary>
    internal static string Who(RecentChange change)
    {
        var first = change.Users.FirstOrDefault()?.Name ?? HistoryPresenter.FormerUser;
        return change.UserCount switch
        {
            <= 1 => first,
            2 => $"{first} and {(change.Users.Count > 1 ? change.Users[1].Name : HistoryPresenter.FormerUser)}",
            _ => $"{first} and {change.UserCount - 1} others",
        };
    }

    private static string What(RecentObject target)
    {
        if (target.Kind == "map")
        {
            return $"map {target.Title}";
        }
        var type = EnumText.Parse<ItemType>(target.Type!);
        return $"{ItemKinds.Of(type)?.Name ?? target.Type} {ItemViews.KeyOf(type, target.Number)} {target.Title}";
    }

    private static string Path(RecentObject target) =>
        target.Kind == "map" ? $"maps/{target.Id}" : $"{ItemKinds.Of(EnumText.Parse<ItemType>(target.Type!))!.Page}/{target.Id}";
}
