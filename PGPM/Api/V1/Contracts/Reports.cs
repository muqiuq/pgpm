namespace PGPM.Api.V1.Contracts;

/// <summary><c>POST</c> / <c>PUT /api/v1/config/report-types[/{id}]</c>: a type of status report (doc 16 §2.3).</summary>
public sealed class ReportTypeRequest
{
    /// <summary>1 to 100 characters, unique among the live types (ignoring case).</summary>
    public string? Name { get; set; }

    /// <summary>The help in the type picker; at most 500 characters.</summary>
    public string? Description { get; set; }

    /// <summary>PrimeIcons name (<c>pi-clock</c>), or none.</summary>
    public string? Icon { get; set; }

    /// <summary>#rrggbb.</summary>
    public string? Color { get; set; }

    /// <summary>The item types it applies to: idea, lead, project; at least one.</summary>
    public List<string>? AppliesTo { get; set; }

    /// <summary>Highlighted, counted and filterable.</summary>
    public bool? NeedsAttention { get; set; }

    /// <summary>Markdown filled into an empty long description; at most 10,000 characters, or none.</summary>
    public string? BodyTemplate { get; set; }

    /// <summary>
    /// <i>Suggested for milestone reports</i> (doc 20 §4.3): picked for a new report on a project when a milestone is ticked; only a
    /// type for projects. At most one type has it: setting it takes it from the other.
    /// </summary>
    public bool? ForMilestones { get; set; }
}

/// <summary>A report type as the administration lists it: <see cref="Reports"/> counts the reports of the type (in use: archive, don't delete).</summary>
public sealed record ReportTypeItem(Guid Id, string Name, string? Description, string? Icon, string Color, IReadOnlyList<string> AppliesTo,
    bool NeedsAttention, string? BodyTemplate, int SortOrder, bool IsArchived, int Rev, int Reports)
{
    /// <summary><i>Suggested for milestone reports</i> (doc 20 §4.3).</summary>
    public bool ForMilestones { get; init; }
}

/// <summary><c>PUT /api/v1/config/report-types/order</c>: every type's id, in the new order.</summary>
public sealed class ReportTypeOrderRequest
{
    public List<Guid>? Ids { get; set; }
}
