using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using PGPM.Api;
using PGPM.Api.V1.Contracts;
using PGPM.Auth;
using PGPM.Config;
using PGPM.Data;
using PGPM.Items;
using PGPM.Sharing;
using PGPM.Sync;

namespace PGPM.Requests;

/// <summary>Why a person can't be asked to fill out a section (doc 17 §2.1): the dialog's greyed-out reasons, the push's refusals.</summary>
public static class FormRequestReasons
{
    /// <summary>The person isn't assigned to the item (the dialog lists only those who are).</summary>
    public const string NotOnItem = "not_on_item";

    /// <summary>No user, or a deactivated one: nobody could sign in to answer.</summary>
    public const string NoAccount = "no_account";

    /// <summary>The user has less than <i>report</i> on the item.</summary>
    public const string NoAccess = "no_access";

    /// <summary>The user can't see the section (its groups or level, docs/14): a request never makes it visible (decision #2).</summary>
    public const string Hidden = "hidden";

    public static string Text(string reason, string person) => reason switch
    {
        NotOnItem => $"{person} is not on the item: assign them first.",
        NoAccount => $"{person} has no account.",
        NoAccess => $"{person} has less than report access to the item.",
        _ => $"{person} can't see this section.",
    };
}

/// <summary>
/// What form requests (doc 17) share between the sync table, MCP, the History and the endings: who may be asked, the users'
/// viewers, the section's required fields, a submission's snapshot.
/// </summary>
public static class FormRequests
{
    /// <summary>
    /// A user as the server sees them on a request of theirs (UI rules: no MCP cap): rights, groups, clearance and person, read
    /// now. Null for a user who doesn't exist or is deactivated.
    /// </summary>
    public static async Task<Viewer?> ViewerOfAsync(PgpmDbContext db, Guid userId, CancellationToken ct)
    {
        var entry = await SessionCache.LoadAsync(db, userId, ct);
        if (entry is not { IsActive: true })
        {
            return null;
        }
        return new Viewer(userId, entry.Rights.IsAdmin, entry.GroupIds, entry.Rights)
        {
            Clearance = entry.Rights.IsAdmin ? Confidentiality.StrictlyConfidential : entry.Clearance,
            PersonId = entry.PersonId,
        };
    }

    /// <summary>
    /// Why the person can't be asked to fill out the section of the item, null when they can (doc 17 §2.1, §4): assigned to the
    /// item, with an active user who has at least <i>report</i> on it and sees the section (groups and level).
    /// </summary>
    public static async Task<string?> WhyNotAsync(PgpmDbContext db, Guid itemId, Guid sectionId, Guid personId, CancellationToken ct)
    {
        var person = await db.Persons.AsNoTracking().Where(p => p.Id == personId && !p.Deleted).Select(p => new { p.UserId }).FirstOrDefaultAsync(ct);
        if (person is null || !await db.Assignments.AnyAsync(a => a.ItemId == itemId && a.PersonId == personId && !a.Deleted, ct))
        {
            return FormRequestReasons.NotOnItem;
        }
        if (person.UserId is not { } userId || await ViewerOfAsync(db, userId, ct) is not { } viewer)
        {
            return FormRequestReasons.NoAccount;
        }
        var access = new AccessService(db);
        if (await access.ItemAccessAsync(viewer with { PersonId = personId }, itemId, ct) < ItemAccess.Report)
        {
            return FormRequestReasons.NoAccess;
        }
        return await access.VisibleSections(db.Sections.AsNoTracking(), viewer).AnyAsync(s => s.Id == sectionId, ct) ? null : FormRequestReasons.Hidden;
    }

    /// <summary>
    /// The persons on the item (its assignments, in their order), each with why they can't be asked to fill out the section or
    /// null: for a user with edit on the item who may edit the section (403 otherwise; 404 for a section they can't see).
    /// </summary>
    public static async Task<List<RequestablePerson>> RequestableAsync(PgpmDbContext db, Viewer viewer, Guid itemId, Guid sectionId, CancellationToken ct)
    {
        var access = new AccessService(db);
        await access.RequireItemAsync(viewer, itemId, ItemAccess.Edit, ct);
        if (!await access.VisibleSections(db.Sections.AsNoTracking(), viewer).AnyAsync(s => s.Id == sectionId && !s.Deleted, ct))
        {
            throw ApiException.NotFound("Section");
        }
        if (!(await access.EditableSectionsAsync(viewer, [sectionId], ct)).Contains(sectionId))
        {
            throw AccessService.MissingAccess(ItemAccess.Edit);
        }
        var persons = (await db.Assignments.AsNoTracking().Where(a => a.ItemId == itemId && !a.Deleted).ToListAsync(ct))
            .OrderBy(a => a.SortOrder, StringComparer.Ordinal).Select(a => a.PersonId).Distinct().ToList();
        var result = new List<RequestablePerson>();
        foreach (var person in persons)
        {
            result.Add(new RequestablePerson(person, await WhyNotAsync(db, itemId, sectionId, person, ct)));
        }
        return result;
    }

    /// <summary>The section is on the item (a live <c>item_sections</c> row).</summary>
    public static Task<bool> SectionOnItemAsync(PgpmDbContext db, Guid itemId, Guid sectionId, CancellationToken ct) =>
        db.ItemSections.AnyAsync(s => s.ItemId == itemId && s.SectionId == sectionId && !s.Deleted, ct);

    /// <summary>The section's fields a submission checks: required, live, not archived, not computed – in their order.</summary>
    public static Task<List<FieldDefinitionEntity>> RequiredFieldsAsync(PgpmDbContext db, Guid sectionId, CancellationToken ct) =>
        db.FieldDefinitions.AsNoTracking().Where(f => f.SectionId == sectionId && f.Required && !f.Deleted && !f.IsArchived && f.Type != FieldType.Score)
            .OrderBy(f => f.SortOrder).ThenBy(f => f.Id).ToListAsync(ct);

    /// <summary>The live values of the item's fields of the section, by field id (values of deleted fields too: they are gone).</summary>
    public static async Task<Dictionary<Guid, JsonNode?>> SectionValuesAsync(PgpmDbContext db, Guid itemId, Guid sectionId, CancellationToken ct)
    {
        var fields = db.FieldDefinitions.Where(f => f.SectionId == sectionId && !f.Deleted && f.Type != FieldType.Score).Select(f => f.Id);
        var rows = await db.FieldValues.AsNoTracking().Where(v => v.ItemId == itemId && !v.Deleted && fields.Contains(v.FieldId))
            .OrderBy(v => v.CreatedAt).ThenBy(v => v.Id).Select(v => new { v.FieldId, v.Value }).ToListAsync(ct);
        var values = new Dictionary<Guid, JsonNode?>();
        foreach (var row in rows)
        {
            values.TryAdd(row.FieldId, JsonNode.Parse(row.Value));
        }
        return values;
    }

    /// <summary>The required fields without a value (null, an empty text, an empty list): their labels, in order.</summary>
    public static async Task<List<string>> MissingAsync(PgpmDbContext db, Guid itemId, Guid sectionId, CancellationToken ct)
    {
        var required = await RequiredFieldsAsync(db, sectionId, ct);
        if (required.Count == 0)
        {
            return [];
        }
        var values = await SectionValuesAsync(db, itemId, sectionId, ct);
        return [.. required.Where(f => IsEmpty(values.GetValueOrDefault(f.Id))).Select(f => f.Label)];
    }

    public static bool IsEmpty(JsonNode? value) =>
        value is null || value.GetValueKind() == JsonValueKind.Null
        || value is JsonValue s && s.GetValueKind() == JsonValueKind.String && s.GetValue<string>().Trim().Length == 0
        || value is JsonArray { Count: 0 };

    /// <summary>The snapshot of a submission (decision #11): the section's values as <c>{ fieldId: value }</c>, jsonb text.</summary>
    public static async Task<string> SnapshotAsync(PgpmDbContext db, Guid itemId, Guid sectionId, CancellationToken ct)
    {
        var snapshot = new JsonObject();
        foreach (var (fieldId, value) in await SectionValuesAsync(db, itemId, sectionId, ct))
        {
            if (!IsEmpty(value))
            {
                snapshot[fieldId.ToString()] = value?.DeepClone();
            }
        }
        return snapshot.ToJsonString(WireJson.Options);
    }

    /// <summary>The next revision of the item's section: 1 + the highest so far (deleted requests count, so a number is never reused).</summary>
    public static async Task<int> NextRevisionAsync(PgpmDbContext db, Guid itemId, Guid sectionId, CancellationToken ct) =>
        (await db.FormRequests.AsNoTracking().Where(r => r.ItemId == itemId && r.SectionId == sectionId && r.Revision != null)
            .MaxAsync(r => r.Revision, ct) ?? 0) + 1;
}

/// <summary>
/// The automatic endings (doc 17 §2.5): an open request is cancelled by the system, with its History line, when its person
/// no longer qualifies – they lost <i>report</i> access to the item or are no longer on it (<c>access_lost</c>), the section was
/// removed from the item (<c>section_removed</c>), or they can no longer see it (<c>section_hidden</c>). Checked by the
/// services that change access – shares, roles' assignments, group memberships and clearances, a section's groups and level,
/// what a role grants – and every few minutes for the rest (<see cref="FormRequestEndingsTask"/>); the field-value rule asks
/// the same at every write in any case, so an unchecked request never writes.
/// </summary>
public static class FormRequestEndings
{
    /// <summary>The open requests on the item.</summary>
    public static Task<int> CheckItemAsync(PgpmDbContext db, Guid itemId, CancellationToken ct) =>
        CheckAsync(db, db.FormRequests.Where(r => r.ItemId == itemId), ct);

    /// <summary>The open requests for the persons of these users.</summary>
    public static Task<int> CheckUsersAsync(PgpmDbContext db, IReadOnlyCollection<Guid> userIds, CancellationToken ct)
    {
        var ids = userIds.Distinct().ToList();
        return ids.Count == 0 ? Task.FromResult(0)
            : CheckAsync(db, db.FormRequests.Where(r => db.Persons.Any(p => p.Id == r.PersonId && p.UserId != null && ids.Contains(p.UserId.Value))), ct);
    }

    /// <summary>The open requests for a section (its groups or level changed).</summary>
    public static Task<int> CheckSectionAsync(PgpmDbContext db, Guid sectionId, CancellationToken ct) =>
        CheckAsync(db, db.FormRequests.Where(r => r.SectionId == sectionId), ct);

    /// <summary>Every open request (the task's sweep).</summary>
    public static Task<int> CheckAllAsync(PgpmDbContext db, CancellationToken ct) => CheckAsync(db, db.FormRequests, ct);

    /// <summary>Why an open request ends now; null while its person qualifies.</summary>
    public static async Task<FormRequestEnding?> EndingAsync(PgpmDbContext db, FormRequestEntity request, CancellationToken ct)
    {
        if (!await FormRequests.SectionOnItemAsync(db, request.ItemId, request.SectionId, ct))
        {
            return FormRequestEnding.SectionRemoved;
        }
        return await FormRequests.WhyNotAsync(db, request.ItemId, request.SectionId, request.PersonId, ct) switch
        {
            null => null,
            FormRequestReasons.Hidden => FormRequestEnding.SectionHidden,
            _ => FormRequestEnding.AccessLost,
        };
    }

    /// <summary>Ends the candidates that no longer qualify, as the system (each its own History line). Answers how many.</summary>
    private static async Task<int> CheckAsync(PgpmDbContext db, IQueryable<FormRequestEntity> candidates, CancellationToken ct)
    {
        var open = await candidates.Where(r => r.State == FormRequestState.Open && !r.Deleted).ToListAsync(ct);
        var ended = 0;
        foreach (var request in open)
        {
            if (await EndingAsync(db, request, ct) is { } why)
            {
                request.State = FormRequestState.Cancelled;
                request.EndedWhy = why;
                ended++;
            }
        }
        if (ended > 0)
        {
            using var _ = ChangeContext.Use(ChangeContext.System);
            await db.SaveChangesAsync(ct);
        }
        return ended;
    }
}

/// <summary><see cref="FormRequestEndings"/> every ten minutes: what no service checks at once (a sign-in's app roles, a person's link).</summary>
public sealed class FormRequestEndingsTask(IDbContextFactory<PgpmDbContext> dbs, ILogger<FormRequestEndingsTask> logger)
    : PeriodicSyncTask(HealthKey, TimeSpan.FromMinutes(10), dbs, logger)
{
    public const string HealthKey = "task.form_request_endings";

    protected override async Task<string> RunAsync(PgpmDbContext db, CancellationToken ct) =>
        $"{await FormRequestEndings.CheckAllAsync(db, ct)} form requests ended";
}
