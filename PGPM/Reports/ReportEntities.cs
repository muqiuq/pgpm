using System.Text.Json.Serialization;
using PGPM.Audit;
using PGPM.Sharing;
using PGPM.Sync;

namespace PGPM.Reports;

/// <summary>
/// A type of status report (doc 16 §2.3, §3 <c>report_types</c>) [S, ro]: what a report is about (a delay, a blocker, a
/// decision needed), where it applies, whether it needs attention, and the template of its long description. Written by
/// <c>/api/v1/config/report-types</c> and the packages; a type in use is archived, never deleted.
/// </summary>
[Audited]
public sealed class ReportTypeEntity : SyncedEntity
{
    /// <summary>Unique among live types, ignoring case.</summary>
    public string Name { get; set; } = "";

    /// <summary>The help in the type picker; at most 500 characters.</summary>
    public string? Description { get; set; }

    /// <summary>PrimeIcons name, <c>pi-clock</c>.</summary>
    public string? Icon { get; set; }

    public string Color { get; set; } = "#64748b";

    /// <summary>⊆ {idea, lead, project}, not empty.</summary>
    public List<string> AppliesTo { get; set; } = [];

    /// <summary>Highlighted, counted and filterable (<i>Needs attention only</i>).</summary>
    public bool NeedsAttention { get; set; }

    /// <summary>Markdown filled into an empty long description when the type is picked; at most 10,000 characters.</summary>
    public string? BodyTemplate { get; set; }

    public int SortOrder { get; set; }

    public bool IsArchived { get; set; }

    /// <summary>
    /// <i>Suggested for milestone reports</i> (doc 20 §4.3): the type a new report on a project gets when a milestone is ticked;
    /// at most one type.
    /// </summary>
    public bool ForMilestones { get; set; }
}

/// <summary>Where a status report's review stands (doc 21 §4.2): every report starts <c>pending</c>; reviewed, it is done.</summary>
public enum ReviewState
{
    [JsonStringEnumMemberName("pending")] Pending,
    [JsonStringEnumMemberName("reviewed")] Reviewed,
}

/// <summary>
/// A status report on an idea, lead or project (doc 16 §3 <c>status_reports</c>) [S]: what happened, by whom (<c>created_by</c>
/// is the author), when (<see cref="OccurredOn"/>), how confidential (<see cref="Level"/>, docs/14). Seen with the item and the
/// level; written with <i>report</i> access (doc 15 §2.1). A project's <see cref="StatusLine"/> is copied to the item when the
/// report is accepted. Every report is reviewed by someone who may edit the item (doc 21 §4): the review applies the milestones
/// and criteria it accepts – of those the author claims, and others – and makes the report done.
/// </summary>
public sealed class StatusReportEntity : SyncedEntity
{
    public Guid ItemId { get; set; }

    public Guid TypeId { get; set; }

    /// <summary>1 to 200 characters, one line.</summary>
    public string Title { get; set; } = "";

    /// <summary>The short description: plain text, 1 to 500 characters, line breaks allowed.</summary>
    public string Summary { get; set; } = "";

    /// <summary>The long description: Markdown, with the report's files.</summary>
    public string? Body { get; set; }

    /// <summary>When it happened, not when it was written.</summary>
    public DateOnly OccurredOn { get; set; }

    /// <summary>The confidentiality level (docs/14 §2.1): at most the author's clearance.</summary>
    public short Level { get; set; } = Confidentiality.Normal;

    /// <summary>A project's status line set with the report (doc 16 §2.4): copied to the item on insert; null: unchanged.</summary>
    public string? StatusLine { get; set; }

    /// <summary>The item's traffic light set with the report (doc 32 §5.1, decision #9): copied to the item on insert; null: unchanged.</summary>
    public Items.ItemHealth? SetsHealth { get; set; }

    /// <summary>
    /// The project's plain milestones the author reports completed (doc 20 §4.3) – their claim, insert-only; applied only by the
    /// review (doc 21 §4.5). At most 50.
    /// </summary>
    public List<Guid> CompletesMilestones { get; set; } = [];

    /// <summary>The Definition-of-Done criteria the author reports met – their claim, as <see cref="CompletesMilestones"/>; at most 200.</summary>
    public List<Guid> MeetsCriteria { get; set; } = [];

    /// <summary><c>pending</c> until a reviewer marks it <c>reviewed</c> (doc 21 §4.2).</summary>
    public ReviewState ReviewState { get; set; }

    /// <summary>The reviewer's note to the author: plain text, at most 2,000 characters.</summary>
    public string? ReviewNote { get; set; }

    /// <summary>Set by the server when the report becomes reviewed; cleared when a manager reopens it.</summary>
    public DateTime? ReviewedAt { get; set; }

    public Guid? ReviewedBy { get; set; }

    /// <summary>
    /// The plain milestones the review accepted as completed – the claims the reviewer kept and those they added –, trimmed to what
    /// the server applied (doc 21 §4.5). At most 50.
    /// </summary>
    public List<Guid> AcceptedMilestones { get; set; } = [];

    /// <summary>The criteria the review accepted as met, trimmed to what was applied; at most 200.</summary>
    public List<Guid> AcceptedCriteria { get; set; } = [];
}
