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

    /// <summary>The display key's prefix: N, I, L, P, IN (doc 20 decision #12: keys get up to two letters).</summary>
    public static string Prefix(ItemType type) => type switch
    {
        ItemType.Note => "N",
        ItemType.Idea => "I",
        ItemType.Lead => "L",
        ItemType.Project => "P",
        ItemType.Initiative => "IN",
        _ => throw new ArgumentOutOfRangeException(nameof(type), type, "No such item type."),
    };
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
