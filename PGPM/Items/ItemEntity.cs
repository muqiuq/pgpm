using System.Text.Json.Serialization;
using PGPM.Sync;

namespace PGPM.Items;

/// <summary>The kinds of item (docs/02 §6): notes, ideas, leads, projects, and initiatives (doc 20 §6.2).</summary>
public enum ItemType
{
    [JsonStringEnumMemberName("note")] Note,
    [JsonStringEnumMemberName("idea")] Idea,
    [JsonStringEnumMemberName("lead")] Lead,
    [JsonStringEnumMemberName("project")] Project,
    [JsonStringEnumMemberName("initiative")] Initiative,
    [JsonStringEnumMemberName("task")] Task,
    [JsonStringEnumMemberName("meeting")] Meeting,
}

/// <summary>A traffic light's colour (doc 32 §5): on track, needs attention, at risk.</summary>
public enum ItemHealth
{
    [JsonStringEnumMemberName("green")] Green,
    [JsonStringEnumMemberName("yellow")] Yellow,
    [JsonStringEnumMemberName("red")] Red,
}

/// <summary>Who set a traffic light (doc 32 §5.2): by hand, from the milestones' suggestion, by a status report.</summary>
public enum HealthSource
{
    [JsonStringEnumMemberName("manual")] Manual,
    [JsonStringEnumMemberName("milestones")] Milestones,
    [JsonStringEnumMemberName("report")] Report,
}

/// <summary>
/// Access to an item or map (docs/02 §4.1), ordered: read &lt; report &lt; edit &lt; manage – every check compares by this
/// order. <see cref="Report"/> (doc 15 §2.1) reads and may submit status reports and requested sections; items only, never
/// a map (decision #9). Lower case in every JSON.
/// </summary>
public enum ItemAccess
{
    [JsonStringEnumMemberName("none")] None,
    [JsonStringEnumMemberName("read")] Read,
    [JsonStringEnumMemberName("report")] Report,
    [JsonStringEnumMemberName("edit")] Edit,
    [JsonStringEnumMemberName("manage")] Manage,
}

/// <summary>
/// An item (docs/02 §6 <c>items</c>): notes, ideas, leads and projects in one table with the full column set, the
/// discriminator <see cref="Type"/> immutable. One class rather than EF's TPH hierarchy (docs/03 §15): the sync reads and
/// writes rows generically by column. Columns of other types stay null (validated per type).
/// </summary>
public sealed class ItemEntity : SyncedEntity
{
    public ItemType Type { get; set; }

    /// <summary>Per-type running number, assigned by the server at the first insert (key <c>N-12</c>).</summary>
    public int? Number { get; set; }

    public string Title { get; set; } = "";

    /// <summary>Markdown.</summary>
    public string? Description { get; set; }

    /// <summary><c>#rrggbb</c>; null: the type's default.</summary>
    public string? Color { get; set; }

    /// <summary>The cover image (files, phase 3).</summary>
    public Guid? ImageFileId { get; set; }

    /// <summary>The creator; transferable (online, manage). No foreign key: an item outlives its owner's account.</summary>
    public Guid OwnerUserId { get; set; }

    /// <summary>Required for ideas, leads, projects and initiatives (statuses, phase 3).</summary>
    public Guid? StatusId { get; set; }

    /// <summary>Set by the server on every status change (aging).</summary>
    public DateTime? StatusChangedAt { get; set; }

    public List<string> Tags { get; set; } = [];

    /// <summary>A project: the idea or lead it was converted from.</summary>
    public Guid? OriginItemId { get; set; }

    /// <summary>An idea or lead: the project it became.</summary>
    public Guid? ConvertedToItemId { get; set; }

    /// <summary>Notes: pinned notes sort first.</summary>
    public bool Pinned { get; set; }

    public string? LeadOrganisation { get; set; }

    public decimal? LeadValue { get; set; }

    /// <summary>ISO 4217.</summary>
    public string? LeadCurrency { get; set; }

    /// <summary>0–100.</summary>
    public short? LeadProbability { get; set; }

    public DateOnly? LeadDecisionDate { get; set; }

    public string? LeadNextAction { get; set; }

    public DateOnly? LeadNextActionDue { get; set; }

    public string? LeadSource { get; set; }

    public Guid? ProjectTemplateId { get; set; }

    public DateOnly? ProjectStartDate { get; set; }

    public DateOnly? ProjectEndDate { get; set; }

    /// <summary>
    /// A project's status line (doc 10): one line of free text on where it stands, 1 to 200 characters; null: none. Not
    /// the status, which is the lifecycle state.
    /// </summary>
    public string? StatusLine { get; set; }

    /// <summary>Set by the server whenever the status line changes (null with it).</summary>
    public DateTime? StatusLineChangedAt { get; set; }

    /// <summary>Who wrote the status line, set with <see cref="StatusLineChangedAt"/>. No foreign key (as the owner).</summary>
    public Guid? StatusLineChangedBy { get; set; }

    /// <summary>An initiative's form (doc 20 §6.4): set exactly for initiatives, at the insert; never changes.</summary>
    public Guid? InitiativeFormId { get; set; }

    /// <summary>The traffic light (doc 32 §5): green, yellow, red; null: not set. Types with one only (<see cref="ItemTypeInfo.HasHealth"/>).</summary>
    public ItemHealth? Health { get; set; }

    /// <summary>The traffic light switched off for this item: shown nowhere.</summary>
    public bool HealthOff { get; set; }

    /// <summary>Set by the server whenever <see cref="Health"/> changes.</summary>
    public DateTime? HealthChangedAt { get; set; }

    /// <summary>Who set it, with <see cref="HealthChangedAt"/>.</summary>
    public Guid? HealthChangedBy { get; set; }

    /// <summary>How it was set: by hand, from the milestones, by a report.</summary>
    public HealthSource? HealthSource { get; set; }

    /// <summary>The report that set it (<see cref="HealthSource.Report"/>): named only to who has the report (doc 32 §4.2 #15).</summary>
    public Guid? HealthReportId { get; set; }

    /// <summary>
    /// The item this one sits below (doc 32 §6): a task below a project or another task, a meeting note below an item. Only types
    /// with <see cref="ItemTypeInfo.Parents"/>; null: a top-level item with its own sharing.
    /// </summary>
    public Guid? ParentItemId { get; set; }

    /// <summary>Tasks are switched on for this item (doc 32 §7.1): its Tasks tab, new tasks below it. Off by default.</summary>
    public bool TasksEnabled { get; set; }

    /// <summary>
    /// The columns of the item's task board (doc 32 §7.2), JSON <c>[{key, name, color, done}]</c>; null: the built-in three
    /// (<see cref="TaskColumns.BuiltIn"/>).
    /// </summary>
    public string? TaskColumns { get; set; }

    /// <summary>A task is done (doc 32 §7.1).</summary>
    public bool TaskDone { get; set; }

    /// <summary>Set by the server when <see cref="TaskDone"/> changes (null while open).</summary>
    public DateTime? TaskDoneAt { get; set; }

    public Guid? TaskDoneBy { get; set; }

    /// <summary>A top-level task's column on its board (a key of its parent's columns); null or unknown: the first.</summary>
    public string? TaskColumn { get; set; }

    public DateOnly? TaskDue { get; set; }

    /// <summary>A task's place in its column and among its siblings (fractional, docs/02 §10).</summary>
    public string? SortKey { get; set; }

    /// <summary>When a meeting began (doc 32 §9.2); required on meeting notes.</summary>
    public DateTime? MeetingStart { get; set; }

    /// <summary>When it ended: not before it began.</summary>
    public DateTime? MeetingEnd { get; set; }

    /// <summary>Where: a room or a link, one line of at most 200 characters.</summary>
    public string? MeetingPlace { get; set; }

    /// <summary>
    /// The topmost ancestor (server-set; null for a top-level item): a child has no shares of its own and is read with its root's
    /// access (the <c>object_grants</c> view copies the root's grants).
    /// </summary>
    public Guid? RootItemId { get; set; }

    /// <summary>The display key's prefix: N, I, L, P, IN (doc 20 decision #12: keys get up to two letters).</summary>
    public static string Prefix(ItemType type) => ItemTypeCatalog.Of(type).Prefix;
}

/// <summary>
/// An item shared with a group (docs/02 §4 <c>item_shares</c>): read-only for clients once created – a client inserts
/// shares only with a new item in the same batch; later changes go through <c>PUT /api/v1/items/{id}/shares</c>.
/// Deleting an item keeps its shares: they say who sees the tombstone and who may restore it.
/// </summary>
public sealed class ItemShareEntity : SyncedEntity
{
    public Guid ItemId { get; set; }

    public Guid GroupId { get; set; }

    public ItemAccess Access { get; set; } = ItemAccess.Read;
}

/// <summary>The next display number per item type (docs/02 §6), incremented in the push transaction.</summary>
public sealed class NumberCounterEntity
{
    public string Type { get; set; } = "";

    public int NextValue { get; set; }
}
