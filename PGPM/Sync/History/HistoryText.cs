using System.Globalization;
using System.Text.Json;
using System.Text.Json.Nodes;
using PGPM.Api.V1.Contracts;
using PGPM.Items;

namespace PGPM.Sync.History;

/// <summary>
/// The History in plain text (docs/11 §6): an operation's lines for MCP's <c>get_history</c> and the headline of a change.
/// Values as the user knows them – names from the <c>refs</c>, option labels from the field's configuration, ratings
/// <i>4 / 5</i>, texts <i>changed</i> when long – with invariant dates and numbers (the client formats its own,
/// <c>views/items/historyText.ts</c>).
/// </summary>
public static class HistoryText
{
    private const int Short = 80;

    /// <summary>A JSON value as text when it is a string or a number or a boolean; null otherwise.</summary>
    public static string? Text(JsonNode? node) => node is JsonValue v
        ? v.GetValueKind() switch
        {
            JsonValueKind.String => v.GetValue<string>(),
            JsonValueKind.Number => v.ToJsonString(),
            JsonValueKind.True => "true",
            JsonValueKind.False => "false",
            _ => null,
        }
        : null;

    /// <summary>An operation's lines: one per change, one for an entry without (an added section, a deleted file).</summary>
    public static List<string> Lines(IEnumerable<HistoryEntry> entries, IReadOnlyDictionary<string, HistoryRef> refs)
    {
        var lines = new List<string>();
        foreach (var entry in entries)
        {
            if (entry.Entity == "form_requests" && entry.Action is not (ChangeActions.Conflict or ChangeActions.ConflictResolved))
            {
                lines.AddRange(RequestLines(entry, refs));
                continue;
            }
            if (entry.Action == ChangeActions.Create && entry.Entity != "items" || entry.Changes.Count == 0)
            {
                lines.Add(EntryLine(entry, refs));
                continue;
            }
            lines.AddRange(entry.Changes.Select(c => Line(entry, c, refs)));
        }
        return lines;
    }

    /// <summary>
    /// A form request's entry (doc 17 §2.4): <i>Requested Value from Clara Roth (due 2026-12-05)</i>, <i>Submitted Value · revision
    /// 2 for Anna Muster's request</i>, <i>Cancelled the request for …</i> or why the system ended it, else one line per change.
    /// </summary>
    public static List<string> RequestLines(HistoryEntry e, IReadOnlyDictionary<string, HistoryRef> refs)
    {
        var section = e.Request?.Section ?? "A section";
        var person = e.Request?.Person ?? "a person";
        var state = Text(e.Changes.FirstOrDefault(c => c.Field == "state")?.New);
        switch (e.Action)
        {
            case ChangeActions.Create:
                return [$"Requested {section} from {person}"
                    + (e.Changes.FirstOrDefault(c => c.Field == "dueOn") is { New: { } due } d ? $" (due {Value(d, due, refs)})" : "")];
            case ChangeActions.Delete:
                return [$"Request for {section} from {person} removed"];
            case ChangeActions.Restore:
                return [$"Request for {section} from {person} restored"];
        }
        if (state == "submitted")
        {
            return [$"Submitted {section}" + (e.Request?.Revision is { } n ? $" · revision {n}" : "") + $" for {e.Request?.Requester ?? "a"}'s request"];
        }
        if (state == "cancelled")
        {
            return [Text(e.Changes.FirstOrDefault(c => c.Field == "endedWhy")?.New) switch
            {
                "access_lost" => $"Request for {section} from {person} ended: {person} lost access to the item",
                "section_removed" => $"Request for {section} from {person} ended: the section was removed",
                "section_hidden" => $"Request for {section} from {person} ended: {person} can no longer see the section",
                _ => $"Cancelled the request for {section} from {person}",
            }];
        }
        return [.. e.Changes.Where(c => c.Field is "message" or "dueOn").Select(c => c.Field == "message"
            ? $"Request for {section} from {person}: message {(c.Old is null ? "added" : c.New is null ? "removed" : "changed")}"
            : $"Request for {section} from {person}: due {Value(c, c.Old, refs)} → {Value(c, c.New, refs)}")];
    }

    /// <summary><i> for Anna Muster's request</i>: a value entered for a form request (doc 17 §2.4).</summary>
    private static string ForRequest(HistoryEntry e) => e.Entity == "field_values" && e.Request is { } r ? $" for {r.Requester}'s request" : "";

    /// <summary>An entry as one line: what was added, removed, restored.</summary>
    public static string EntryLine(HistoryEntry e, IReadOnlyDictionary<string, HistoryRef> refs)
    {
        var s = e.Subject ?? "It";
        var change = e.Changes.FirstOrDefault();
        return (e.Action, e.Entity) switch
        {
            (ChangeActions.Create, "item_sections") => $"Section {s} added",
            (ChangeActions.Create, "field_values") => (change is null ? $"{s} set" : $"{s}: {Value(change, change.New, refs)}") + ForRequest(e),
            (ChangeActions.Create, "assignments") => (e.Changes.FirstOrDefault(c => c.Field == "role") is { } role
                ? $"{s} assigned as {Value(role, role.New, refs)}" : $"{s} assigned")
                + (e.Changes.FirstOrDefault(c => c.Field == "roleId") is { New: { } level } ? $" → {Text(level)} access" : ""),
            (ChangeActions.Create, "milestones") => $"{Kind(e)} {s} added"
                + (e.Changes.FirstOrDefault(c => c.Field == "dueDate") is { New: { } due } d ? $" (due {Value(d, due, refs)})" : ""),
            (ChangeActions.Create, "dod_items") => $"Criterion {s} added",
            (ChangeActions.Create, "files") => e.Detail switch
            {
                "cover" => $"Cover image {s} added",
                "embedded" => $"Image {s} added to the description",
                _ => $"{s} attached",
            },
            (ChangeActions.Create, "item_links") => $"Link {s} added",
            // doc 16 §2.6: Report: Delay – "Vendor contract signed two weeks late".
            (ChangeActions.Create, "status_reports") => $"Report: {s}",
            (ChangeActions.Create, "comments") => "Commented",
            (ChangeActions.Create, _) => $"{s} added",
            (ChangeActions.Delete, "items") => "Deleted",
            (ChangeActions.Delete, "item_sections") => $"Section {s} removed",
            (ChangeActions.Delete, "field_values") => $"{s} cleared{ForRequest(e)}",
            (ChangeActions.Delete, "assignments") => $"{s} removed",
            (ChangeActions.Delete, "milestones") => $"{Kind(e)} {s} removed",
            (ChangeActions.Delete, "dod_items") => $"Criterion {s} removed",
            (ChangeActions.Delete, "item_links") => $"Link {s} removed",
            (ChangeActions.Delete, "status_reports") => $"Report {s} deleted",
            (ChangeActions.Delete, "comments") => "Comment deleted",
            (ChangeActions.Delete, _) => $"{s} deleted",
            (ChangeActions.Restore, "items") => "Restored",
            (ChangeActions.Restore, "status_reports") => $"Report {s} restored",
            (ChangeActions.Restore, _) => $"{s} restored",
            _ => $"{s} changed",
        };
    }

    /// <summary>One change as a line: <i>Status: Preparing test → Prototype / PoC (after 12 days)</i>.</summary>
    public static string Line(HistoryEntry e, HistoryChange c, IReadOnlyDictionary<string, HistoryRef> refs)
    {
        var on = e.Subject is { } subject ? $"{subject} " : "";
        if (e.Action == ChangeActions.Conflict)
        {
            return $"Conflict on {on}{c.Label}: yours {Value(c, c.New, refs)}, theirs {Value(c, c.Old, refs)}" + (c.By is { } by ? $" (by {by})" : "");
        }
        if (e.Action == ChangeActions.ConflictResolved)
        {
            var kept = c.Resolution switch { "mine" => "kept mine", "theirs" => "kept theirs", "edited" => "edited", _ => "resolved" };
            return $"Conflict on {on}{c.Label}: {kept}";
        }
        if (e.Action == ChangeActions.Create)
        {
            return $"{c.Label}: {Value(c, c.New, refs)}";
        }
        var what = e.Entity switch
        {
            "field_values" when c.Field == "value" => e.Subject ?? c.Label,
            "field_values" => $"{on}{c.Label.ToLowerInvariant()}",
            "files" when c.Field == "fileName" => null,
            "items" => c.Label,
            "milestones" => $"{Kind(e)} {on}{c.Label.ToLowerInvariant()}",
            "dod_items" when c.Field == "state" => e.Subject ?? c.Label,
            "status_reports" => $"Report {on}{c.Label.ToLowerInvariant()}",
            "comments" when c.Field == "body" => "Comment",
            "comments" => $"Comment's {c.Label.ToLowerInvariant()}",
            _ => $"{on}{c.Label.ToLowerInvariant()}",
        };
        if (what is null)
        {
            return $"{Value(c, c.Old, refs)} renamed to {Value(c, c.New, refs)}";
        }
        string text;
        if (c.Type is HistoryTypes.Markdown or HistoryTypes.Changed || Long(c))
        {
            text = $"{what} {(c.Old is null ? "added" : c.New is null ? "removed" : "changed")}";
        }
        else
        {
            text = $"{what}: {Value(c, c.Old, refs)} → {Value(c, c.New, refs)}";
        }
        if (c.AfterDays is { } days)
        {
            text += $" (after {days} day{(days == 1 ? "" : "s")})";
        }
        if (c.LateDays is { } late)
        {
            text += $" ({late} day{(late == 1 ? "" : "s")} late)";
        }
        // doc 20 §4.4: Milestone Prototype built status: In progress → Done (by report).
        if (e.ByReport == true)
        {
            text += " (by report)";
        }
        return text + ForRequest(e);
    }

    private static string Kind(HistoryEntry e) => e.Detail == "gate" ? "Gate" : "Milestone";

    private static bool Long(HistoryChange c) =>
        c.Type is HistoryTypes.LongText or "textarea" && (Text(c.Old)?.Length > Short || Text(c.New)?.Length > Short);

    /// <summary>A value as the user knows it; "–" for none.</summary>
    public static string Value(HistoryChange c, JsonNode? value, IReadOnlyDictionary<string, HistoryRef> refs)
    {
        if (value is null || value is JsonValue e && e.GetValueKind() == JsonValueKind.Null || Text(value) is "")
        {
            return c.Type == "bool" ? "No" : "–";
        }
        string Ref(JsonNode? node) => Text(node) is { } id && refs.TryGetValue(id, out var r)
            ? r.Deleted ? $"{r.Name} (deleted)" : r.Archived ? $"{r.Name} (archived)" : r.Name : "–";
        switch (c.Type)
        {
            case HistoryTypes.Status or HistoryTypes.User or HistoryTypes.Template or HistoryTypes.Item or HistoryTypes.ReportType:
                return Ref(value);
            case HistoryTypes.Level:
                return value.GetValueKind() == JsonValueKind.Number && value.GetValue<short>() is var level ? Sharing.Confidentiality.Name(level) : "–";
            case "person":
                return string.Join(", ", (value as JsonArray ?? [value]).Select(Ref));
            case HistoryTypes.Markdown:
            case HistoryTypes.Changed:
                return "changed";
            case HistoryTypes.Bool:
                return value.GetValueKind() == JsonValueKind.True ? "Yes" : "No";
            case HistoryTypes.Tags:
                return value is JsonArray tags ? string.Join(", ", tags.Select(Text)) : Text(value) ?? "–";
            case HistoryTypes.Percent:
                return $"{Text(value)} %";
            case HistoryTypes.Access:
                return Text(value) ?? "no access";
            case HistoryTypes.MilestoneStatus or HistoryTypes.GateDecision or HistoryTypes.DodState or HistoryTypes.RequestState or HistoryTypes.RequestEnding
                or HistoryTypes.ReviewState:
                return Choice(c.Type, Text(value) ?? "");
            case "select":
                return Option(c.Config, Text(value));
            case "multiselect":
                return string.Join(", ", (value as JsonArray ?? [value]).Select(v => Option(c.Config, Text(v))));
            case "rating":
            {
                if (Text(value) == "na")
                {
                    return "n/a";
                }
                var max = c.Config?["max"] is JsonValue m && m.GetValueKind() == JsonValueKind.Number ? m.ToJsonString() : "5";
                var label = c.Config?["labels"]?[Text(value) ?? ""] is { } l ? $" ({Text(l)})" : "";
                return $"{Text(value)} / {max}{label}";
            }
            case "number":
                return Text(c.Config?["unit"]) is { Length: > 0 } unit ? $"{Text(value)} {unit}" : Text(value) ?? "–";
            default:
            {
                var text = Text(value) ?? value.ToJsonString();
                return text.Length > Short ? text[..(Short - 1)] + "…" : text;
            }
        }
    }

    private static string Option(JsonNode? config, string? id) =>
        (config?["options"] as JsonArray)?.OfType<JsonObject>().FirstOrDefault(o => Text(o["id"]) == id) is { } option
            ? Text(option["label"]) ?? id ?? "–" : "(removed option)";

    /// <summary>The words of a milestone's status, a gate's decision, a criterion's state.</summary>
    public static string Choice(string type, string value) => (type, value) switch
    {
        (HistoryTypes.MilestoneStatus, "planned") => "Planned",
        (HistoryTypes.MilestoneStatus, "in_progress") => "In progress",
        (HistoryTypes.MilestoneStatus, "done") => "Done",
        (HistoryTypes.MilestoneStatus, "cancelled") => "Cancelled",
        (HistoryTypes.GateDecision, "pending") => "Pending",
        (HistoryTypes.GateDecision, "go") => "Go",
        (HistoryTypes.GateDecision, "no_go") => "No-go",
        (HistoryTypes.GateDecision, "iterate") => "Iterate",
        (HistoryTypes.GateDecision, "pivot") => "Pivot",
        (HistoryTypes.GateDecision, "park") => "Park",
        (HistoryTypes.DodState, "open") => "Open",
        (HistoryTypes.DodState, "done") => "Done",
        (HistoryTypes.DodState, "na") => "n/a",
        (HistoryTypes.ReviewState, "pending") => "To review",
        (HistoryTypes.ReviewState, "reviewed") => "Reviewed",
        (HistoryTypes.RequestState, "open") => "Open",
        (HistoryTypes.RequestState, "submitted") => "Submitted",
        (HistoryTypes.RequestState, "cancelled") => "Cancelled",
        (HistoryTypes.RequestEnding, "cancelled") => "Cancelled",
        (HistoryTypes.RequestEnding, "access_lost") => "Access lost",
        (HistoryTypes.RequestEnding, "section_removed") => "Section removed",
        (HistoryTypes.RequestEnding, "section_hidden") => "Section hidden",
        _ => value,
    };

    /// <summary>A link's relation as the Links tab says it.</summary>
    public static string Relation(LinkRelation relation) => relation switch
    {
        LinkRelation.ContributesTo => "contributes to",
        LinkRelation.LearningOf => "is learning of",
        LinkRelation.DependsOn => "depends on",
        _ => "related to",
    };

    /// <summary>
    /// An operation as one line for MCP: <i>2026-11-28 14:32 UTC · Anna Muster · Status: Preparing test → Prototype / PoC (after
    /// 12 days)</i>; a create with its counts, offline work with when it was made.
    /// </summary>
    public static string Operation(HistoryOperation op)
    {
        var who = op.User?.Name ?? "PGPM";
        var source = op.Source is "ui" ? "" : $" ({op.Source})";
        var text = op.Kind is "create" or "convert" or "delete" or "restore" ? op.Headline + (op.Summary is { } s ? $" ({s})" : "")
            : string.Join("; ", Lines(op.Entries, op.Refs));
        var offline = op.ClientChangedAt is { } made && op.At - made > TimeSpan.FromMinutes(1)
            ? $" – made offline at {made.ToString("yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture)} UTC" : "";
        return $"{op.At.ToString("yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture)} UTC · {who}{source} · {(text.Length == 0 ? op.Headline : text)}{offline}";
    }
}
