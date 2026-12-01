using System.Text.Json.Nodes;
using System.Text.Json.Serialization;

namespace PGPM.Api.V1.Contracts;

/// <summary>
/// <c>GET /api/v1/history?itemId=</c> (docs/11 §4): a page of operations, newest first, with the filters of docs/11 §2.4 –
/// <see cref="What"/> one of <c>content</c>, <c>status</c>, <c>fields</c>, <c>persons</c>, <c>milestones</c>, <c>files</c>,
/// <c>links</c>, <c>sharing</c>, <c>conflicts</c>, <c>requests</c> (doc 17); <see cref="UserId"/> who; <see cref="From"/> (inclusive) and
/// <see cref="To"/> (exclusive) the period. <see cref="Operation"/>: the page that holds that operation (the timeline's jump).
/// </summary>
public sealed class HistoryQuery : PageQuery
{
    public Guid? ItemId { get; set; }

    public string? What { get; set; }

    public Guid? UserId { get; set; }

    public DateTime? From { get; set; }

    public DateTime? To { get; set; }

    public string? Operation { get; set; }
}

/// <summary>Who did it: null for the system (seeds, background tasks).</summary>
public sealed record HistoryUser(Guid Id, string Name);

/// <summary>
/// One change of an entry (docs/11 §2.2): the wire key, its label, how to read the raw values (<c>Type</c>: <c>text</c>,
/// <c>longtext</c>, <c>markdown</c>, <c>date</c>, <c>number</c>, <c>percent</c>, <c>bool</c>, <c>tags</c>, <c>color</c>,
/// <c>changed</c>, <c>access</c>, <c>milestone_status</c>, <c>gate_decision</c>, <c>dod_state</c>, the references
/// <c>status</c>, <c>user</c>, <c>template</c>, <c>item</c> named by the operation's <c>refs</c>, a field value's field type
/// with its <see cref="Config"/>, or <c>raw</c>), old and new. A conflict has their value as old, yours as new and
/// <see cref="By"/>; a resolution its <see cref="Resolution"/> (<c>mine</c>, <c>theirs</c>, <c>edited</c>; field null: the
/// whole row).
/// </summary>
public sealed record HistoryChange(string? Field, string Label, string Type, JsonNode? Old, JsonNode? New)
{
    /// <summary>A field value's: the field's configuration (options, scale, unit), to show the values as the field does.</summary>
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public JsonNode? Config { get; init; }

    /// <summary>A status change: the whole days the item was in the previous status.</summary>
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public int? AfterDays { get; init; }

    /// <summary>A gate decision: the days after the gate's due date it came.</summary>
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public int? LateDays { get; init; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? By { get; init; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? Resolution { get; init; }
}

/// <summary>
/// What one row did (<c>create</c>, <c>update</c>, <c>delete</c>, <c>restore</c>, <c>share</c>, <c>conflict</c>,
/// <c>conflict_resolved</c>) to what: <see cref="Subject"/> names it (<i>Section › Field</i>, a milestone, a file, a
/// person; null for the item itself), never by id. <see cref="Detail"/>: a file's purpose, a milestone's kind.
/// </summary>
public sealed record HistoryEntry(string Entity, Guid EntityId, string Action, string? Subject, IReadOnlyList<HistoryChange> Changes)
{
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? Detail { get; init; }

    /// <summary>A field value's field (doc 17 §2.4: <i>Restore this value</i> writes the old value back to it).</summary>
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public Guid? FieldId { get; init; }

    /// <summary>A form request's entry, or a field value's entered for one (<i>for Anna Muster's request</i>, doc 17 §2.4).</summary>
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public HistoryRequest? Request { get; init; }

    /// <summary>A milestone completed, a criterion met by the status report of the same operation (doc 20 §4.4): <i>by report</i>.</summary>
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public bool? ByReport { get; init; }
}

/// <summary>
/// A form request as the History names it (doc 17 §2.4): its id (<c>GET /api/v1/history/revisions/{id}</c>), the section, the
/// requested person, the requester, and its revision once submitted.
/// </summary>
public sealed record HistoryRequest(Guid Id, string Section, string Person, string Requester, int? Revision);

/// <summary>A field of a revision's section (doc 17 §2.4): how to show its values, as a History change's field.</summary>
public sealed record RevisionField(Guid Id, string Key, string Label, string Type, JsonNode? Config, int SortOrder, bool Archived, bool Deleted);

/// <summary>One submission of a section: its revision number, who submitted it when, for whose request, the values by field id.</summary>
public sealed record RevisionItem(Guid RequestId, int Revision, DateTime SubmittedAt, HistoryUser? SubmittedBy, string Person, string Requester,
    JsonObject Values);

/// <summary>
/// <c>GET /api/v1/history/revisions/{requestId}</c> (doc 17 §2.4): a submitted revision of a section and the one before it (of any
/// request of the item and section; null for the first), for <i>Show revision</i> and <i>Compare with …</i>; persons in values
/// named by <see cref="Refs"/>.
/// </summary>
public sealed record HistoryRevision(Guid ItemId, Guid SectionId, string Section, IReadOnlyList<RevisionField> Fields, RevisionItem Revision,
    RevisionItem? Previous, IReadOnlyDictionary<string, HistoryRef> Refs);

/// <summary>What an id in a value names: a status, user, person, template, item, group, file or milestone, as the viewer may see it.</summary>
public sealed record HistoryRef(string Kind, string Name, bool Archived, bool Deleted);

/// <summary>
/// One operation (docs/11 §2.1): the rows of one outbox batch, else of one request. <see cref="At"/> when the server took it,
/// <see cref="ClientChangedAt"/> when the device made it; <see cref="Kind"/> <c>create</c>, <c>convert</c>, <c>delete</c>,
/// <c>restore</c>, <c>share</c>, <c>conflict</c> or <c>change</c>; <see cref="Headline"/> one line of plain text (the UI
/// shows it for the first five, and builds the change lines itself), <see cref="Summary"/> a create's counts.
/// </summary>
public sealed record HistoryOperation(string Id, DateTime At, DateTime? ClientChangedAt, HistoryUser? User, string Source, string Kind, string Headline,
    string? Summary, IReadOnlyList<HistoryEntry> Entries, IReadOnlyDictionary<string, HistoryRef> Refs)
{
    /// <summary>The app whose proposal the change was (docs/25 §8.3, <c>source = app</c>): "via the app <i>Weekly review</i>".</summary>
    public HistoryRef? App { get; init; }
}

/// <summary>A point of the timeline strip (docs/11 §2.3): <c>status</c>, <c>decision</c> or <c>done</c>, and its operation.</summary>
public sealed record HistoryTimelineItem(DateTime At, string Kind, string Label, string Operation);

/// <summary>
/// <c>GET /api/v1/history/overview?itemId=</c>: since when the item exists, who changed it (the <i>Who</i> filter), and the
/// timeline's points, oldest first.
/// </summary>
public sealed record HistoryOverview(DateTime Start, IReadOnlyList<HistoryUser> Users, IReadOnlyList<HistoryTimelineItem> Timeline);
