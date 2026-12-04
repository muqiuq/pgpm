using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Options;
using PGPM.Api.V1.Contracts;
using PGPM.Audit;
using PGPM.Auth;
using PGPM.Auth.Microsoft;
using PGPM.Auth.Rights;
using PGPM.Data;
using PGPM.Persons;
using PGPM.Sharing;
using PGPM.Sync;

namespace PGPM.Api.V1;

/// <summary>
/// The directory online (docs/18 §3.2, §5; doc 22). For every signed-in user: the search behind the person pickers' <i>From
/// the directory</i> and the owner transfer, and the reconcile that keeps a device's persons to those of the data its user
/// sees. With <i>Persons: View</i>: the Persons page's list and departments, and a person's page. Changes of persons go
/// through the sync (<c>persons</c>).
/// </summary>
[Route("api/v1/persons")]
public sealed class PersonsController(PgpmDbContext db) : V1ControllerBase
{
    private PersonDirectory Directory => new(db);

    /// <summary>
    /// The pickers' search, for every signed-in user: every word of <c>text</c> (at least 2 characters) in the name, e-mail,
    /// job title, department or company; active persons only, with <c>users</c> those of active users (the owner transfer). At
    /// most 30, by name, without paging. Rows as the pull delivers them.
    /// </summary>
    [HttpGet("search")]
    public async Task<IReadOnlyList<JsonObject>> Search([FromQuery] PersonSearchQuery query, CancellationToken ct) =>
        await Directory.SearchAsync(query.Text, query.Users == true, ct);

    /// <summary>
    /// Search (every word in the name, e-mail, job title, department or company), filters <c>source</c>, <c>active</c>,
    /// <c>userType</c>, <c>department</c>, <c>users</c>; sort: name (default), email, jobTitle, department, source; at most
    /// 50 per page. Rows as the pull delivers them.
    /// </summary>
    [HttpGet]
    [RequireRight(Area.Persons, Level.View)]
    public async Task<Paged<JsonObject>> List([FromQuery] PersonQuery query, CancellationToken ct) => await Directory.ListAsync(query, ct);

    /// <summary>The departments of the directory's active persons (the Persons page's filter).</summary>
    [HttpGet("departments")]
    [RequireRight(Area.Persons, Level.View)]
    public async Task<IReadOnlyList<string>> Departments(CancellationToken ct) => await Directory.DepartmentsAsync(ct);

    /// <summary>A person of the directory, as the pull delivers it. 404 for one that doesn't exist or was deleted.</summary>
    [HttpGet("{id:guid}")]
    [RequireRight(Area.Persons, Level.View)]
    public async Task<JsonObject> Get(Guid id, CancellationToken ct) => await Directory.GetAsync(id, ct);

    /// <summary>
    /// <i>Create user</i> on a Microsoft person (doc 33): the colleague's user before their first sign-in, so that one can
    /// share with them. Admins; while Microsoft sign-in and <c>Entra:AutoProvision</c> are on, also <i>Persons: View</i>.
    /// 201 with the person as the pull delivers it (now with its <c>userId</c>); 404 for an unknown person (before the 403 of
    /// the condition: <i>Persons: View</i> reads persons anyway); 409 <c>not_microsoft</c>, <c>duplicate_key</c>.
    /// </summary>
    [HttpPost("{id:guid}/user")]
    [RequireRight(Area.Persons, Level.View)]
    [Audit(AuditEvents.UserCreated)]
    public async Task<ActionResult<JsonObject>> CreateUser(Guid id, [FromServices] UserAccounts accounts, [FromServices] IOptions<EntraOptions> entra,
        CancellationToken ct)
    {
        var refusal = UserAccounts.MayCreateFromPerson(User.Rights(), entra.Value) ? null
            : ApiException.Forbidden("Only admins create users while Microsoft sign-in or its automatic accounts (Entra:AutoProvision) are off.");
        var (_, person) = await accounts.CreateFromPersonAsync(id, AuditWho.From(HttpContext), refusal, ct);
        return CreatedAtAction(nameof(Get), new { id }, SyncTables.Get("persons").ToWire(db, person));
    }

    /// <summary>
    /// Which of the device's persons went (<c>have</c> → <c>gone</c>), and the persons it misses (<c>need</c>, and by user
    /// <c>needUsers</c> → <c>rows</c>), by what the user may see now (docs/18 §5). At most 5,000 <c>have</c> and 1,000 of
    /// each other per request.
    /// </summary>
    [HttpPost("reconcile")]
    [NotAudited("A lookup: it changes nothing.")]
    public async Task<PersonsReconcileResponse> Reconcile(PersonsReconcileRequest request, CancellationToken ct) =>
        await Directory.ReconcileAsync(await Viewer.OfAsync(HttpContext, ct), request, ct);
}
