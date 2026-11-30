using System.Text.Json.Nodes;

namespace PGPM.Api.V1.Contracts;

/// <summary>
/// <c>GET /api/v1/persons/search</c> (doc 22 §5): the pickers' search, for every signed-in user. <see cref="Text"/>: at least
/// <see cref="MinLength"/> characters; at most <see cref="Limit"/> active persons, by name, without paging.
/// </summary>
public sealed class PersonSearchQuery
{
    public const int MinLength = 2;

    public const int Limit = 30;

    /// <summary>Words in the name, e-mail, job title, department or company: every one must match.</summary>
    public string? Text { get; set; }

    /// <summary>true: only the persons of active users (the owner transfer).</summary>
    public bool? Users { get; set; }
}

/// <summary>
/// <c>GET /api/v1/persons</c> (docs/18 §5, <i>Persons: View</i>): the whole directory, searched over name, e-mail, job title, department and
/// company (every word), filtered, sorted (<c>name</c> by default, <c>email</c>, <c>jobTitle</c>, <c>department</c>,
/// <c>source</c>), at most 50 per page.
/// </summary>
public sealed class PersonQuery : PageQuery
{
    public const int MaxPersonsPerPage = 50;

    /// <summary><c>microsoft</c> or <c>manual</c>.</summary>
    public string? Source { get; set; }

    /// <summary>true: active persons only; false: inactive ones only; none: both.</summary>
    public bool? Active { get; set; }

    /// <summary><c>Member</c> (a manual person counts as one) or <c>Guest</c>.</summary>
    public string? UserType { get; set; }

    /// <summary>Exactly this department.</summary>
    public string? Department { get; set; }

    /// <summary>true: only the persons of active users (the owner transfer).</summary>
    public bool? Users { get; set; }
}

/// <summary>
/// <c>POST /api/v1/persons/reconcile</c> (docs/18 §5): the persons a device has (<see cref="Have"/>, to learn which went), and
/// the persons and the users' persons it misses (<see cref="Need"/>, <see cref="NeedUsers"/>).
/// </summary>
public sealed class PersonsReconcileRequest
{
    public const int MaxHave = 5000;

    public const int MaxNeed = 1000;

    public List<Guid>? Have { get; set; }

    public List<Guid>? Need { get; set; }

    public List<Guid>? NeedUsers { get; set; }
}

/// <summary>
/// <see cref="Gone"/>: those of <c>have</c> the user may no longer have on the device (deleted ones too); <see cref="Rows"/>:
/// the persons of <c>need</c> and <c>needUsers</c> the user may have, as the pull delivers them.
/// </summary>
public sealed record PersonsReconcileResponse(IReadOnlyList<Guid> Gone, IReadOnlyList<JsonObject> Rows);
