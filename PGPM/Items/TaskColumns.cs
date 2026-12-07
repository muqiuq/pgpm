using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace PGPM.Items;

/// <summary>A column of a task board (doc 32 §7.2): its key (what a task stores), name, colour, and whether it is the done column.</summary>
public sealed record TaskColumn(string Key, string Name, string? Color, bool Done);

/// <summary>
/// The columns of an item's task board (doc 32 §7.2): a field of the item (<c>items.task_columns</c>), the built-in three when
/// none. 1–12 columns, names 1–40 characters and unique on the board, keys 1–12 of <c>[a-z0-9_-]</c> and unique, at most one done
/// column. The client's <c>domain/taskColumns.ts</c> has the same rules.
/// </summary>
public static partial class TaskColumns
{
    public const int MaxColumns = 12;

    public static readonly IReadOnlyList<TaskColumn> BuiltIn =
        [new("todo", "To do", null, false), new("doing", "In progress", null, false), new("done", "Done", null, true)];

    [GeneratedRegex("^[a-z0-9_-]{1,12}$")]
    private static partial Regex KeyPattern();

    [GeneratedRegex("^#[0-9a-fA-F]{6}$")]
    private static partial Regex ColorPattern();

    /// <summary>The columns of a stored value: the built-in three for none, null for one that breaks a rule.</summary>
    public static IReadOnlyList<TaskColumn>? Parse(string? json)
    {
        if (json is null)
        {
            return BuiltIn;
        }
        try
        {
            if (JsonNode.Parse(json) is not JsonArray array || array.Count is < 1 or > MaxColumns)
            {
                return null;
            }
            var columns = new List<TaskColumn>();
            foreach (var node in array)
            {
                if (node is not JsonObject o || o["key"] is not JsonValue k || !k.TryGetValue<string>(out var key) || !KeyPattern().IsMatch(key)
                    || o["name"] is not JsonValue n || !n.TryGetValue<string>(out var name) || name.Trim().Length is < 1 or > 40)
                {
                    return null;
                }
                string? color = null;
                if (o["color"] is JsonValue c && (!c.TryGetValue(out color) || !ColorPattern().IsMatch(color!)))
                {
                    return null;
                }
                var done = o["done"] is JsonValue d && d.TryGetValue<bool>(out var flag) && flag;
                columns.Add(new TaskColumn(key, name.Trim(), color, done));
            }
            return columns.Select(c => c.Key).Distinct().Count() == columns.Count
                && columns.Select(c => c.Name.ToLowerInvariant()).Distinct().Count() == columns.Count
                && columns.Count(c => c.Done) <= 1 ? columns : null;
        }
        catch (JsonException)
        {
            return null;
        }
    }

    /// <summary>The column a task shows in: its own when the board has it, else the first.</summary>
    public static TaskColumn Of(IReadOnlyList<TaskColumn> columns, string? key) => columns.FirstOrDefault(c => c.Key == key) ?? columns[0];
}
