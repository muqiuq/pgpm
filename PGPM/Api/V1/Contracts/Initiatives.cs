using System.Text.Json.Nodes;
using PGPM.Initiatives;
using PGPM.Items;

namespace PGPM.Api.V1.Contracts;

/// <summary>A field of a form, in the request's order: asked, required, or preset to <see cref="PresetValue"/> (doc 20 §6.4).</summary>
public sealed class InitiativeFormFieldRequest
{
    public Guid? FieldId { get; set; }

    public InitiativeFieldMode? Mode { get; set; }

    /// <summary>A preset's value, in the shape of <c>field_values.value</c>; none for the other modes.</summary>
    public JsonNode? PresetValue { get; set; }
}

/// <summary>A group a form's initiatives go to, at read, report, edit or manage.</summary>
public sealed class InitiativeFormShareRequest
{
    public Guid? GroupId { get; set; }

    public ItemAccess? Access { get; set; }
}

/// <summary>
/// <c>POST</c> / <c>PUT /api/v1/config/initiative-forms[/{id}]</c> (doc 20 §6.4): the whole form – its lists replace the stored ones.
/// </summary>
public sealed class InitiativeFormRequest
{
    /// <summary>1 to 100 characters, unique among the live forms (ignoring case).</summary>
    public string? Name { get; set; }

    /// <summary>Short Markdown at the top of the form, at most 2,000 characters.</summary>
    public string? Intro { get; set; }

    /// <summary>The title's label, at most 100 characters; none: <i>Title</i>.</summary>
    public string? TitleLabel { get; set; }

    /// <summary>The description's label, at most 100 characters; none: <i>Description</i>.</summary>
    public string? DescriptionLabel { get; set; }

    public bool? DescriptionRequired { get; set; }

    /// <summary>Attachments may come with a submission.</summary>
    public bool? AllowFiles { get; set; }

    /// <summary>An initiative status (not archived): every initiative of the form starts with it.</summary>
    public Guid? DefaultStatusId { get; set; }

    /// <summary>
    /// The fields, in order, each once: of sections that apply to initiatives, at level Normal, without group restrictions; no
    /// scores; fields the editor sees.
    /// </summary>
    public List<InitiativeFormFieldRequest>? Fields { get; set; }

    /// <summary><i>Goes to</i>: the shares every initiative of the form gets, each group once, at least one with edit or manage.</summary>
    public List<InitiativeFormShareRequest>? GoesTo { get; set; }

    /// <summary><i>Available to</i>: the groups whose members may use it; none: everyone with <i>Initiatives: Create</i>.</summary>
    public List<Guid>? AvailableTo { get; set; }

    /// <summary>
    /// Offered for new initiatives (doc 23 §5); stored as not archived. Null: enabled when created, unchanged when updated. An
    /// enabled form's name is unique among the enabled ones.
    /// </summary>
    public bool? Enabled { get; set; }
}

public sealed record InitiativeFormFieldItem(Guid FieldId, InitiativeFieldMode Mode, JsonNode? PresetValue);

public sealed record InitiativeFormShareItem(Guid GroupId, string GroupName, ItemAccess Access);

public sealed record InitiativeFormGroupItem(Guid GroupId, string GroupName);

/// <summary>A form as the administration lists it: <see cref="Initiatives"/> counts the initiatives submitted with it (in use: archive, don't delete).</summary>
public sealed record InitiativeFormItem(Guid Id, string Name, string? Intro, string? TitleLabel, string? DescriptionLabel, bool DescriptionRequired,
    bool AllowFiles, Guid DefaultStatusId, IReadOnlyList<InitiativeFormFieldItem> Fields, IReadOnlyList<InitiativeFormShareItem> GoesTo,
    IReadOnlyList<InitiativeFormGroupItem> AvailableTo, int SortOrder, bool IsArchived, int Rev, int Initiatives);

/// <summary><c>PUT /api/v1/config/initiative-forms/order</c>: every form's id, in the new order.</summary>
public sealed class InitiativeFormOrderRequest
{
    public List<Guid>? Ids { get; set; }
}
