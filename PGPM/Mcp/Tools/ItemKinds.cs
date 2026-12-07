using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using PGPM.Auth.Rights;
using PGPM.Items;

namespace PGPM.Mcp.Tools;

/// <summary>
/// A field the item tools read, set at creation and change (<c>create_*</c>, <c>update_item</c>): its argument, the
/// <c>items</c> wire key it writes through the sync's patch, its JSON Schema, and how an argument becomes the wire value.
/// </summary>
public sealed record ItemField(string Arg, string WireKey, ToolArgs.Field Schema, Func<JsonElement, string, JsonNode?> Parse);

/// <summary>
/// An item type as the MCP tools know it (docs/03 §7.3): its name in the tools (<c>note</c>), the page its links go to, the
/// fields only it has, and whether it has statuses. The tools are generic over these: adding a type is a kind here – and
/// <c>create_{name}</c> appears by itself once the sync accepts the type (<see cref="ItemsTable.Creatable"/>), unless the kind
/// has a create tool of its own (<see cref="OwnCreate"/>: initiatives, <c>create_initiative</c> with a form).
/// </summary>
public sealed record ItemKind(ItemType Type, string Name, string Page, string Description, IReadOnlyList<ItemField> Fields, bool HasStatus,
    bool OwnCreate = false)
{
    public Area Area => ItemsTable.AreaOf(Type);

    public string Key(int? number) => number is { } n ? $"{ItemEntity.Prefix(Type)}-{n}" : ItemEntity.Prefix(Type);

    public bool Creatable => ItemsTable.Creatable.Contains(Type);
}

/// <summary>
/// The item types the tools offer, and the fields they share: notes, ideas, leads (their organisation, value and next
/// action), projects (their dates) and initiatives (submitted with a form, doc 20 §6); <c>HasStatus</c> brings the
/// <c>status</c> filter and argument. The configured fields of the types with sections (ratings, scores) are
/// <see cref="ToolConfig"/>'s.
/// </summary>
public static partial class ItemKinds
{
    public static readonly ItemField Title = new("title", "title", ToolArgs.Text("title", "The title, 1 to 300 characters"),
        (args, name) => JsonValue.Create(ToolArgs.TextOf(args, name, 1, 300)));

    public static readonly ItemField Description = new("description", "description",
        ToolArgs.Text("description", "The text, Markdown; an empty text removes it"),
        (args, name) => ToolArgs.OptionalText(args, name, 1_000_000, trim: false) is { Length: > 0 } text ? JsonValue.Create(text) : null);

    public static readonly ItemField Color = new("color", "color", ToolArgs.Text("color", "A colour #rrggbb; \"none\" for the type's default"),
        (args, name) => ToolArgs.OptionalText(args, name, 16) switch
        {
            null or "" or "none" => null,
            { } c when ColorPattern().IsMatch(c) => JsonValue.Create(c.ToLowerInvariant()),
            _ => throw ToolException.Invalid($"{name} is a colour #rrggbb, or \"none\"."),
        });

    public static readonly ItemField Pinned = new("pinned", "pinned", ToolArgs.Bool("pinned", "Notes: pinned notes come first"),
        (args, name) => JsonValue.Create(ToolArgs.OptionalBool(args, name) ?? false));

    /// <summary>The traffic light (doc 32 §5): green, yellow or red; an empty text clears it.</summary>
    public static readonly ItemField Health = new("health", "health",
        ToolArgs.Text("health", "The traffic light: green (on track), yellow (needs attention), red (at risk); an empty text clears it"),
        (args, name) => ToolArgs.OptionalText(args, name, 16)?.ToLowerInvariant() switch
        {
            null or "" or "none" => null,
            "green" => JsonValue.Create("green"),
            "yellow" => JsonValue.Create("yellow"),
            "red" => JsonValue.Create("red"),
            _ => throw ToolException.Invalid($"{name} is green, yellow or red."),
        });

    /// <summary>The traffic light switched off for the item (doc 32 §5.1).</summary>
    public static readonly ItemField HealthOff = new("healthOff", "healthOff",
        ToolArgs.Bool("healthOff", "Switches the item's traffic light off (true) or on again (false)"),
        (args, name) => JsonValue.Create(ToolArgs.OptionalBool(args, name) ?? false));

    /// <summary>What every item has.</summary>
    public static readonly IReadOnlyList<ItemField> Common = [Title, Description, Color];

    /// <summary>A text field of a type (at most 500 characters); an empty text removes it.</summary>
    private static ItemField TextField(string arg, string wireKey, string description) => new(arg, wireKey, ToolArgs.Text(arg, description),
        (args, name) => ToolArgs.OptionalText(args, name, 500) is { Length: > 0 } text ? JsonValue.Create(text) : null);

    private static ItemField DateField(string arg, string wireKey, string description) => new(arg, wireKey,
        ToolArgs.Text(arg, description + ", yyyy-MM-dd; an empty text removes it"),
        (args, name) => ToolArgs.OptionalText(args, name, 32) is { Length: > 0 }
            ? JsonValue.Create(ToolArgs.OptionalDate(args, name)!.Value.ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture))
            : null);

    public static readonly ItemKind Note = new(ItemType.Note, "note", "notes",
        "A note: a quick capture or a learning, with a Markdown text; pinned notes come first.", [Pinned], HasStatus: false);

    public static readonly ItemKind Idea = new(ItemType.Idea, "idea", "ideas",
        "An idea: a candidate use case with a status, assessed in its sections (ratings, scores) and decided by a review board; " +
        "convert_to_project turns it into a project.", [Health, HealthOff], HasStatus: true);

    public static readonly ItemKind Lead = new(ItemType.Lead, "lead", "leads",
        "A lead: an external opportunity with a status, its organisation, value, probability and next action.",
        [
            TextField("organisation", "leadOrganisation", "The organisation"),
            new("value", "leadValue", ToolArgs.Number("value", "The expected value (at most two decimals); null removes it"),
                (args, name) => ToolArgs.OptionalNumber(args, name) is { } n ? JsonValue.Create(n) : null),
            new("currency", "leadCurrency", ToolArgs.Text("currency", "The value's currency, ISO 4217 (CHF); an empty text removes it"),
                (args, name) => ToolArgs.OptionalText(args, name, 8) is { Length: > 0 } c
                    ? JsonValue.Create(c.ToUpperInvariant()) : null),
            new("probability", "leadProbability", ToolArgs.Int("probability", "The probability of winning it, 0 to 100 (%)"),
                (args, name) => ToolArgs.OptionalInt(args, name) is { } p
                    ? p is >= 0 and <= 100 ? JsonValue.Create(p) : throw ToolException.Invalid($"{name} is 0 to 100.") : null),
            DateField("decisionDate", "leadDecisionDate", "When the customer decides"),
            TextField("nextAction", "leadNextAction", "The next action"),
            DateField("nextActionDue", "leadNextActionDue", "When the next action is due"),
            TextField("source", "leadSource", "Where the lead came from"),
            Health,
            HealthOff,
        ], HasStatus: true);

    /// <summary>A project's status line (doc 10): one line of free text; an empty text or null removes it.</summary>
    public static readonly ItemField StatusLine = new("statusLine", "statusLine",
        ToolArgs.Text("statusLine", "Projects: where it stands, one line of free text (1 to 200 characters, no line breaks) such as " +
            "\"Waiting for the vendor's contract, PoC starts on 3 Dec\" – not the status, which is the lifecycle state; an empty text or " +
            "null removes it"),
        (args, name) => ToolArgs.OptionalText(args, name, 200) switch
        {
            null or "" => null,
            { } text when ItemsTable.IsStatusLine(text) => JsonValue.Create(text),
            _ => throw ToolException.Invalid($"{name} is one line, without line breaks."),
        });

    public static readonly ItemKind Project = new(ItemType.Project, "project", "projects",
        "A project with a status, from a project template (its sections, field defaults, milestones and gates, default shares) or blank. " +
        "Its status line (statusLine) says in one line where it stands, written by the people running it; the status is its lifecycle state.",
        [
            DateField("startDate", "projectStartDate", "The planned start"),
            DateField("endDate", "projectEndDate", "The planned end"),
            StatusLine,
            Health,
            HealthOff,
        ], HasStatus: true);

    public static readonly ItemKind Initiative = new(ItemType.Initiative, "initiative", "initiatives",
        "An initiative: a proposal anyone may submit with an initiative form (list_config include=initiativeForms), which asks for its " +
        "fields and sends it to the form's groups. Its submitter owns it; its status (from the form's default on) changes with Initiatives: " +
        "Manage only, and so does convert_item, which turns it into an idea, a project or a note. No status reports and no milestones.", [Health, HealthOff],
        HasStatus: true, OwnCreate: true);

    /// <summary>A task's item it sits below (doc 32 §6): an id (get_item, search_items).</summary>
    public static readonly ItemField Parent = new("parent", "parentItemId",
        ToolArgs.Text("parent", "The item it sits below: a project, idea, lead, initiative or note with tasks switched on, or a task (a subtask); its id"),
        (args, name) => ToolArgs.OptionalText(args, name, 64) is { Length: > 0 } text
            ? Guid.TryParse(text, out var id) ? JsonValue.Create(id.ToString()) : throw ToolException.Invalid($"{name} is an item's id.")
            : null);

    public static readonly ItemKind Task = new(ItemType.Task, "task", "tasks",
        "A task: done or not, with a due date and someone assigned (assign_person with the role Assignee); below an item whose tasks are " +
        "switched on – on its board, in a column (column, a key of the board's columns) – or below another task as a subtask, or on its own.",
        [
            Parent,
            new("done", "taskDone", ToolArgs.Bool("done", "Done (true) or open (false)"),
                (args, name) => JsonValue.Create(ToolArgs.OptionalBool(args, name) ?? false)),
            DateField("due", "taskDue", "When it is due"),
            new("column", "taskColumn", ToolArgs.Text("column", "Its column on its item's board: the column's key (todo, doing, done unless the board has others)"),
                (args, name) => ToolArgs.OptionalText(args, name, 12) is { Length: > 0 } key ? JsonValue.Create(key) : null),
        ], HasStatus: false);

    private static ItemField TimeField(string arg, string wireKey, string description) => new(arg, wireKey,
        ToolArgs.Text(arg, description + ", ISO 8601 with its zone (2026-12-03T14:00:00+01:00)"),
        (args, name) => ToolArgs.OptionalText(args, name, 40) is { Length: > 0 } text
            ? DateTimeOffset.TryParse(text, System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.None, out var at)
                ? JsonValue.Create(at.UtcDateTime) : throw ToolException.Invalid($"{name} is a date and time with its zone.")
            : null);

    public static readonly ItemKind Meeting = new(ItemType.Meeting, "meeting", "meetings",
        "A meeting note: when it began and ended, where, the note itself (description, Markdown), its attendees (assign_person with the " +
        "role Attendee), attachments and comments; below a project, idea, lead, initiative or note, or on its own.",
        [
            Parent,
            TimeField("start", "meetingStart", "When the meeting began (required)"),
            TimeField("end", "meetingEnd", "When it ended"),
            TextField("place", "meetingPlace", "Where: a room or a link"),
        ], HasStatus: false);

    /// <summary>Every kind the tools know.</summary>
    public static readonly IReadOnlyList<ItemKind> All = [Note, Idea, Lead, Project, Initiative, Task, Meeting];

    /// <summary>The types whose items have sections and field values (docs/01 §6, doc 20 §6.2).</summary>
    public static bool HasSections(ItemType type) => Config.SectionTypes.Has(type);

    public static IReadOnlyList<string> Names => [.. All.Select(k => k.Name)];

    public static ItemKind? Of(ItemType type) => All.FirstOrDefault(k => k.Type == type);

    public static ItemKind? Find(string? name) => All.FirstOrDefault(k => string.Equals(k.Name, name, StringComparison.OrdinalIgnoreCase));

    /// <summary>Every field an <c>update_item</c> may change: the common ones and each kind's (a field once, for every kind that has it).</summary>
    public static IReadOnlyList<ItemField> Updatable => [.. Common, .. All.SelectMany(k => k.Fields).DistinctBy(f => f.Arg)];

    public static bool AnyStatus => All.Any(k => k.HasStatus);

    [GeneratedRegex("^#[0-9a-fA-F]{6}$")]
    private static partial Regex ColorPattern();

    /// <summary>"N-12" → (Note, 12), "IN-3" → (Initiative, 3): a prefix of one or two letters, matched whole.</summary>
    [GeneratedRegex("^([A-Za-z]{1,2})-([0-9]{1,9})$")]
    public static partial Regex KeyPattern();
}
