using PGPM.Auth.Rights;

namespace PGPM.Items;

/// <summary>
/// What an item type is and has (doc 32 §3.1): the one place these facts live on the server. Every list of item types
/// – the key prefixes, the create rights, the types with statuses, sections, reports or milestones, the conversions,
/// the MCP caps, the rights matrix – reads it, so a new type is one entry here (and its enum value).
/// </summary>
/// <param name="Prefix">The display key's prefix (<c>P</c> → <c>P-42</c>; doc 20 decision #12: up to two letters).</param>
/// <param name="Area">The rights area whose <i>Create</i> creates items of the type.</param>
/// <param name="McpCap">The highest level of <see cref="Area"/> an MCP token may use (docs/03 §7.1).</param>
/// <param name="HasStatuses">Items carry a configured status (<c>statuses.item_type</c>).</param>
/// <param name="HasSections">Items have sections and field values (docs/01 §6): what a section's <c>applies_to</c> may name.</param>
/// <param name="HasReports">Items take status reports (doc 16; not notes and initiatives, doc 20 decision #11).</param>
/// <param name="HasMilestones">Items have milestones and gates (docs/02 §8).</param>
/// <param name="HasStatusLine">Items have a status line (doc 10).</param>
/// <param name="HasHealth">Items may have a traffic light (doc 32 §5; on by default, switched per type in the settings).</param>
/// <param name="ConvertsTo">The types an item of this type converts into (docs/01 §8, doc 20 §6.7).</param>
/// <param name="Parents">The types an item of this type may sit below (doc 32 §6.1); empty: top-level only.</param>
public sealed record ItemTypeInfo(
    ItemType Type,
    string Prefix,
    Area Area,
    Level McpCap,
    bool HasStatuses,
    bool HasSections,
    bool HasReports,
    bool HasMilestones,
    bool HasStatusLine,
    bool HasHealth,
    IReadOnlyList<ItemType> ConvertsTo,
    IReadOnlyList<ItemType>? Parents = null)
{
    /// <summary>The types an item of this type may sit below.</summary>
    public IReadOnlyList<ItemType> ParentTypes => Parents ?? [];
}

/// <summary>The item types (doc 32 §3.1), in their order of the menu and the rights catalogue.</summary>
public static class ItemTypeCatalog
{
    public static readonly IReadOnlyList<ItemTypeInfo> All =
    [
        new(ItemType.Note, "N", Area.Notes, Level.Create,
            HasStatuses: false, HasSections: false, HasReports: false, HasMilestones: false, HasStatusLine: false, HasHealth: false, ConvertsTo: []),
        new(ItemType.Idea, "I", Area.Ideas, Level.Create,
            HasStatuses: true, HasSections: true, HasReports: true, HasMilestones: false, HasStatusLine: false, HasHealth: true, ConvertsTo: [ItemType.Project]),
        new(ItemType.Lead, "L", Area.Leads, Level.Create,
            HasStatuses: true, HasSections: false, HasReports: true, HasMilestones: false, HasStatusLine: false, HasHealth: true, ConvertsTo: [ItemType.Project]),
        new(ItemType.Project, "P", Area.Projects, Level.Create,
            HasStatuses: true, HasSections: true, HasReports: true, HasMilestones: true, HasStatusLine: true, HasHealth: true, ConvertsTo: []),
        new(ItemType.Initiative, "IN", Area.Initiatives, Level.Triage,
            HasStatuses: true, HasSections: true, HasReports: false, HasMilestones: false, HasStatusLine: false, HasHealth: true,
            ConvertsTo: [ItemType.Idea, ItemType.Project, ItemType.Note]),
        // doc 32 §7: below any item (where tasks are switched on) or another task; a board's own columns, no statuses.
        new(ItemType.Task, "T", Area.Tasks, Level.Create,
            HasStatuses: false, HasSections: false, HasReports: false, HasMilestones: false, HasStatusLine: false, HasHealth: false, ConvertsTo: [],
            Parents: [ItemType.Note, ItemType.Idea, ItemType.Lead, ItemType.Project, ItemType.Initiative, ItemType.Task, ItemType.Meeting]),
        // doc 32 §9: below any item but tasks and meeting notes, or on its own; its note is the description.
        new(ItemType.Meeting, "M", Area.Meetings, Level.Create,
            HasStatuses: false, HasSections: false, HasReports: false, HasMilestones: false, HasStatusLine: false, HasHealth: false, ConvertsTo: [],
            Parents: [ItemType.Note, ItemType.Idea, ItemType.Lead, ItemType.Project, ItemType.Initiative]),
    ];

    private static readonly Dictionary<ItemType, ItemTypeInfo> ByType = All.ToDictionary(i => i.Type);

    public static ItemTypeInfo Of(ItemType type) =>
        ByType.TryGetValue(type, out var info) ? info : throw new ArgumentOutOfRangeException(nameof(type), type, "No such item type.");

    /// <summary>The types whose items carry a configured status.</summary>
    public static readonly IReadOnlyList<ItemType> WithStatuses = [.. All.Where(i => i.HasStatuses).Select(i => i.Type)];

    /// <summary>The types whose items take status reports.</summary>
    public static readonly IReadOnlyList<ItemType> WithReports = [.. All.Where(i => i.HasReports).Select(i => i.Type)];

    /// <summary>The types whose items have sections and field values.</summary>
    public static readonly IReadOnlyList<ItemType> WithSections = [.. All.Where(i => i.HasSections).Select(i => i.Type)];

    /// <summary>The types whose items may have a traffic light (doc 32 §5.1): the settings' default.</summary>
    public static readonly IReadOnlyList<ItemType> WithHealth = [.. All.Where(i => i.HasHealth).Select(i => i.Type)];

    /// <summary>How deep items sit below their root (doc 32 decision #13): project → task → subtask → sub-subtask.</summary>
    public const int MaxDepth = 3;

    /// <summary>The rights areas of the item types.</summary>
    public static readonly IReadOnlyList<Area> Areas = [.. All.Select(i => i.Area)];
}
