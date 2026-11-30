using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using PGPM.Api;
using PGPM.Api.V1.Contracts;
using PGPM.Data;
using PGPM.Sharing;
using PGPM.Sync;

namespace PGPM.Persons;

/// <summary>
/// The directory online (docs/18 §3.2, §3.3, §5; doc 22): every signed-in user searches the whole directory when picking a
/// person (<see cref="SearchAsync"/>); browsing it – the list, its departments, a person – needs <i>Persons: View</i>, which
/// the controller checks. Rows go out as the pull delivers them, so a device can keep one it picks.
/// <see cref="ReconcileAsync"/> tells a device which of its persons went and brings the ones it misses, by
/// <see cref="PersonRefs.Visible"/>.
/// </summary>
public sealed class PersonDirectory(PgpmDbContext db)
{
    /// <summary>The sort fields; <c>displayName</c> is <c>name</c> (the list's column).</summary>
    private static readonly string[] SortFields = ["name", "displayname", "email", "jobtitle", "department", "source"];

    private static SyncTable Table => SyncTables.Get("persons");

    public async Task<Paged<JsonObject>> ListAsync(PersonQuery query, CancellationToken ct)
    {
        var (field, descending) = Paging.Sort(query.Sort, "name", SortFields);
        new ApiValidator()
            .Check(query.Source is null or "microsoft" or "manual", "source", "microsoft or manual.")
            .Check(query.UserType is null or "Member" or "Guest", "userType", "Member or Guest.")
            .ThrowIfInvalid();
        var persons = db.Persons.AsNoTracking().Where(p => !p.Deleted);
        foreach (var word in (query.Search ?? "").Split(' ', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).Take(10))
        {
            var pattern = SearchText.Pattern(word)!;
            persons = persons.Where(p => EF.Functions.ILike(p.DisplayName, pattern, @"\") || (p.Email != null && EF.Functions.ILike(p.Email, pattern, @"\"))
                || (p.JobTitle != null && EF.Functions.ILike(p.JobTitle, pattern, @"\")) || (p.Department != null && EF.Functions.ILike(p.Department, pattern, @"\"))
                || (p.CompanyName != null && EF.Functions.ILike(p.CompanyName, pattern, @"\")));
        }
        if (query.Source is { } source)
        {
            var wanted = source == "manual" ? PersonSource.Manual : PersonSource.Microsoft;
            persons = persons.Where(p => p.Source == wanted);
        }
        if (query.Active is { } active)
        {
            persons = persons.Where(p => p.IsActive == active);
        }
        if (query.UserType == "Guest")
        {
            persons = persons.Where(p => p.UserType == "Guest");
        }
        else if (query.UserType == "Member")
        {
            persons = persons.Where(p => p.UserType == null || p.UserType != "Guest");
        }
        if (!string.IsNullOrWhiteSpace(query.Department))
        {
            var department = query.Department.Trim();
            persons = persons.Where(p => p.Department == department);
        }
        if (query.Users == true)
        {
            persons = persons.Where(p => p.UserId != null && db.Users.Any(u => u.Id == p.UserId && u.IsActive));
        }
        persons = (field, descending) switch
        {
            ("email", false) => persons.OrderBy(p => p.Email).ThenBy(p => p.DisplayName).ThenBy(p => p.Id),
            ("email", true) => persons.OrderByDescending(p => p.Email).ThenBy(p => p.DisplayName).ThenBy(p => p.Id),
            ("jobtitle", false) => persons.OrderBy(p => p.JobTitle).ThenBy(p => p.DisplayName).ThenBy(p => p.Id),
            ("jobtitle", true) => persons.OrderByDescending(p => p.JobTitle).ThenBy(p => p.DisplayName).ThenBy(p => p.Id),
            ("department", false) => persons.OrderBy(p => p.Department).ThenBy(p => p.DisplayName).ThenBy(p => p.Id),
            ("department", true) => persons.OrderByDescending(p => p.Department).ThenBy(p => p.DisplayName).ThenBy(p => p.Id),
            ("source", false) => persons.OrderBy(p => p.Source).ThenBy(p => p.DisplayName).ThenBy(p => p.Id),
            ("source", true) => persons.OrderByDescending(p => p.Source).ThenBy(p => p.DisplayName).ThenBy(p => p.Id),
            (_, true) => persons.OrderByDescending(p => p.DisplayName).ThenBy(p => p.Id),
            _ => persons.OrderBy(p => p.DisplayName).ThenBy(p => p.Id),
        };
        var page = await Paging.PageAsync(persons, new PageQuery
        {
            Page = query.Page, PageSize = Math.Clamp(query.PageSize, 1, PersonQuery.MaxPersonsPerPage),
        }, ct);
        return new Paged<JsonObject>(page.Items.Select(p => Table.ToWire(db, p)).ToList(), page.Page, page.PageSize, page.TotalCount);
    }

    /// <summary>
    /// The pickers' search (doc 22 §5): every word of <paramref name="text"/> (at least <see cref="PersonSearchQuery.MinLength"/>
    /// characters) as the list matches it, active persons only, with <paramref name="users"/> those of active users; at most
    /// <see cref="PersonSearchQuery.Limit"/> by name, and no further page – one finds a person, one doesn't page through all.
    /// </summary>
    public async Task<IReadOnlyList<JsonObject>> SearchAsync(string? text, bool users, CancellationToken ct)
    {
        var search = (text ?? "").Trim();
        new ApiValidator().Check(search.Length >= PersonSearchQuery.MinLength, "text", $"At least {PersonSearchQuery.MinLength} characters.")
            .ThrowIfInvalid();
        var page = await ListAsync(new PersonQuery
        {
            Search = search, Active = true, Users = users ? true : null, PageSize = PersonSearchQuery.Limit,
        }, ct);
        return page.Items;
    }

    /// <summary>A live person of the directory, as the pull delivers it; 404 otherwise.</summary>
    public async Task<JsonObject> GetAsync(Guid id, CancellationToken ct) =>
        Table.ToWire(db, await db.Persons.AsNoTracking().FirstOrDefaultAsync(p => p.Id == id && !p.Deleted, ct) ?? throw ApiException.NotFound("Person"));

    /// <summary>The departments of the directory's active persons, for the Persons page's filter.</summary>
    public async Task<IReadOnlyList<string>> DepartmentsAsync(CancellationToken ct) =>
        await db.Persons.AsNoTracking().Where(p => !p.Deleted && p.IsActive && p.Department != null && p.Department != "")
            .Select(p => p.Department!).Distinct().OrderBy(d => d).Take(1000).ToListAsync(ct);

    /// <summary>
    /// docs/18 §5: <c>gone</c> – the persons of <c>have</c> the user may not have (any more), deleted ones included; <c>rows</c>
    /// – the live persons of <c>need</c> and the persons of the users of <c>needUsers</c> the user may have.
    /// </summary>
    public async Task<PersonsReconcileResponse> ReconcileAsync(Viewer viewer, PersonsReconcileRequest request, CancellationToken ct)
    {
        var have = (request.Have ?? []).Distinct().ToList();
        var need = (request.Need ?? []).Distinct().ToList();
        var needUsers = (request.NeedUsers ?? []).Distinct().ToList();
        new ApiValidator()
            .Check(have.Count <= PersonsReconcileRequest.MaxHave, "have", $"At most {PersonsReconcileRequest.MaxHave} per request.")
            .Check(need.Count <= PersonsReconcileRequest.MaxNeed, "need", $"At most {PersonsReconcileRequest.MaxNeed} per request.")
            .Check(needUsers.Count <= PersonsReconcileRequest.MaxNeed, "needUsers", $"At most {PersonsReconcileRequest.MaxNeed} per request.")
            .ThrowIfInvalid();
        var visible = PersonRefs.Visible(db.Persons.AsNoTracking(), viewer, new AccessService(db)).Where(p => !p.Deleted);
        await using var read = await db.Database.BeginTransactionAsync(ct);
        await PersonRefs.WithoutJitAsync(db, ct);
        var kept = have.Count == 0 ? [] : (await visible.Where(p => have.Contains(p.Id)).Select(p => p.Id).ToListAsync(ct)).ToHashSet();
        var rows = need.Count + needUsers.Count == 0 ? []
            : await visible.Where(p => need.Contains(p.Id) || (p.UserId != null && needUsers.Contains(p.UserId.Value))).OrderBy(p => p.Seq).ToListAsync(ct);
        await read.CommitAsync(ct);
        return new PersonsReconcileResponse(have.Where(id => !kept.Contains(id)).ToList(), rows.Select(p => Table.ToWire(db, p)).ToList());
    }
}
