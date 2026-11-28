using System.Text.Json.Serialization;
using PGPM.Sync;

namespace PGPM.Requests;

/// <summary>A form request's state (doc 17 §3): open until the requested person submits it, or it is cancelled.</summary>
public enum FormRequestState
{
    [JsonStringEnumMemberName("open")] Open,
    [JsonStringEnumMemberName("submitted")] Submitted,
    [JsonStringEnumMemberName("cancelled")] Cancelled,
}

/// <summary>Why a request was cancelled (doc 17 §2.5): by the requester or a manager, or by the system.</summary>
public enum FormRequestEnding
{
    [JsonStringEnumMemberName("cancelled")] Cancelled,

    /// <summary>The person lost <i>report</i> access to the item, or is no longer on it.</summary>
    [JsonStringEnumMemberName("access_lost")] AccessLost,

    /// <summary>The section was removed from the item.</summary>
    [JsonStringEnumMemberName("section_removed")] SectionRemoved,

    /// <summary>The person can no longer see the section (its level or groups, their clearance or groups).</summary>
    [JsonStringEnumMemberName("section_hidden")] SectionHidden,
}

/// <summary>
/// A request to fill out one section of an idea or project (doc 17 §3 <c>form_requests</c>), for one person on it:
/// <see cref="FieldValuesTable"/> accepts that person's writes of the section's values while it is open. <c>created_by</c> is the
/// requester. Each submission is a revision: the server numbers it per item and section and keeps a snapshot of the section's
/// values (<see cref="SubmittedValues"/>, never delivered; read through the History).
/// </summary>
public sealed class FormRequestEntity : SyncedEntity
{
    public Guid ItemId { get; set; }

    public Guid SectionId { get; set; }

    /// <summary>The requested person.</summary>
    public Guid PersonId { get; set; }

    /// <summary>Plain text, 1 to 1,000 characters; null: none.</summary>
    public string? Message { get; set; }

    public DateOnly? DueOn { get; set; }

    public FormRequestState State { get; set; } = FormRequestState.Open;

    /// <summary>Set by the server at the submission.</summary>
    public DateTime? SubmittedAt { get; set; }

    /// <summary>The user who submitted it. No foreign key (as an item's owner).</summary>
    public Guid? SubmittedBy { get; set; }

    /// <summary>Set by the server when it is cancelled: by whom or why.</summary>
    public FormRequestEnding? EndedWhy { get; set; }

    /// <summary>Set by the server at the submission: 1, 2, … per item and section.</summary>
    public int? Revision { get; set; }

    /// <summary>jsonb <c>{ fieldId: value }</c>: the section's values at the submission, set by the server, server only.</summary>
    public string? SubmittedValues { get; set; }
}
