using System.Text.Json.Serialization;
using PGPM.Audit;
using PGPM.Items;
using PGPM.Sync;

namespace PGPM.Initiatives;

/// <summary>How a form uses a field (doc 20 §6.4): asked, required, or preset to a value without asking.</summary>
public enum InitiativeFieldMode
{
    [JsonStringEnumMemberName("ask")] Ask,
    [JsonStringEnumMemberName("require")] Require,
    [JsonStringEnumMemberName("preset")] Preset,
}

/// <summary>
/// An initiative form (doc 20 §6.4, §6.9 <c>initiative_forms</c>) [S, ro]: what a submitter fills in – its intro, the labels of
/// title and description, the fields (<see cref="InitiativeFormFieldEntity"/>), who may use it
/// (<see cref="InitiativeFormGroupEntity"/>), where its initiatives go (<see cref="InitiativeFormShareEntity"/>) and with which
/// status they start. Written by <c>/api/v1/config/initiative-forms</c>; a form in use is archived, never deleted.
/// </summary>
[Audited]
public sealed class InitiativeFormEntity : SyncedEntity
{
    /// <summary>1 to 100 characters, unique among the live forms (ignoring case).</summary>
    public string Name { get; set; } = "";

    /// <summary>Short Markdown at the top of the form, at most 2,000 characters.</summary>
    [AuditText]
    public string? Intro { get; set; }

    /// <summary>The title's label (<i>Name of the use case</i>); null: <i>Title</i>.</summary>
    public string? TitleLabel { get; set; }

    /// <summary>The description's label (<i>What should AI do?</i>); null: <i>Description</i>.</summary>
    public string? DescriptionLabel { get; set; }

    public bool DescriptionRequired { get; set; }

    /// <summary>Attachments may come with a submission.</summary>
    public bool AllowFiles { get; set; }

    /// <summary>An initiative status: every initiative of the form starts with it (the server sets it).</summary>
    public Guid DefaultStatusId { get; set; }

    public int SortOrder { get; set; }

    public bool IsArchived { get; set; }
}

/// <summary>
/// A field of an initiative form, in order (doc 20 §6.9 <c>initiative_form_fields</c>) [S, ro]: only fields of sections that apply
/// to initiatives, at level Normal, without group restrictions; never a score. A preset's value is in the shape of
/// <c>field_values.value</c>.
/// </summary>
[Audited]
public sealed class InitiativeFormFieldEntity : SyncedEntity
{
    public Guid FormId { get; set; }

    public Guid FieldId { get; set; }

    public InitiativeFieldMode Mode { get; set; }

    /// <summary>jsonb: the value a preset sets; null unless <see cref="InitiativeFieldMode.Preset"/>.</summary>
    public string? PresetValue { get; set; }

    public int SortOrder { get; set; }
}

/// <summary>
/// Where a form's initiatives go (doc 20 §6.9 <c>initiative_form_shares</c>, <i>Goes to</i>) [S, ro]: every initiative of the form
/// is shared with these groups at their access, exactly – at least one with edit.
/// </summary>
[Audited]
public sealed class InitiativeFormShareEntity : SyncedEntity
{
    public Guid FormId { get; set; }

    public Guid GroupId { get; set; }

    public ItemAccess Access { get; set; } = ItemAccess.Edit;
}

/// <summary>
/// Who may submit with a form (doc 20 §6.9 <c>initiative_form_groups</c>, <i>Available to</i>) [S, ro]: the members of these groups
/// with <i>Initiatives: Create</i>; a form without rows is for everyone with the right (decision #14).
/// </summary>
[Audited]
public sealed class InitiativeFormGroupEntity : SyncedEntity
{
    public Guid FormId { get; set; }

    public Guid GroupId { get; set; }
}

/// <summary>Initiatives:* (doc 20 §6.5).</summary>
public sealed class InitiativesOptions
{
    public const string Section = "Initiatives";

    /// <summary>
    /// The most initiatives a user submits within 24 hours (deleted ones count too): everyone may submit, so a flood stops
    /// here – the next insert is refused with <c>daily_limit</c>.
    /// </summary>
    public int MaxPerUserPerDay { get; set; } = 20;
}
