using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using PGPM.Auth.Rights;
using PGPM.Data;
using PGPM.Items;
using PGPM.Lib.Helper;
using PGPM.Sharing;
using PGPM.Sync;

namespace PGPM.Initiatives;

/// <summary>
/// The server's rules for initiatives (doc 20 §6.5), which <c>ItemsTable</c> and <c>ItemSharesTable</c> apply: a submission
/// needs <i>Initiatives: Create</i> (checked with the type's area), a live form available to the user and room under the daily
/// limit; its status is the form's default and its shares are exactly the form's (the server adds them with the item, a share
/// the batch carries must be one of them); its status changes with <i>Initiatives: Manage</i> only. The submitter owns it.
/// </summary>
public static class InitiativeRules
{
    private static SyncRejection Invalid(string field, string message) =>
        new(SyncCodes.ValidationFailed, "One or more fields are invalid.", null, new Dictionary<string, string[]> { [field] = [message] });

    /// <summary>
    /// A form the user may submit with: live, not archived, and without <i>available to</i> groups or with one of the user's (an
    /// admin may use every live form).
    /// </summary>
    public static IQueryable<InitiativeFormEntity> AvailableForms(PgpmDbContext db, Viewer viewer)
    {
        var forms = db.InitiativeForms.AsNoTracking().Where(f => !f.Deleted && !f.IsArchived);
        if (viewer.IsAdmin)
        {
            return forms;
        }
        var groups = viewer.GroupIds.ToList();
        return forms.Where(f => !db.InitiativeFormGroups.Any(g => g.FormId == f.Id && !g.Deleted)
            || db.InitiativeFormGroups.Any(g => g.FormId == f.Id && !g.Deleted && groups.Contains(g.GroupId)));
    }

    /// <summary>
    /// A new initiative's insert (after the type's right): its form, available to the user, and the daily limit. Returns the form.
    /// </summary>
    public static async Task<InitiativeFormEntity> AuthorizeInsertAsync(SyncWrite w, ItemEntity row, CancellationToken ct)
    {
        if (row.InitiativeFormId is not { } formId)
        {
            throw Invalid("initiativeFormId", "An initiative is submitted with a form.");
        }
        var form = await w.Db.InitiativeForms.AsNoTracking().FirstOrDefaultAsync(f => f.Id == formId && !f.Deleted, ct)
            ?? throw Invalid("initiativeFormId", "No such form.");
        if (form.IsArchived)
        {
            throw Invalid("initiativeFormId", $"The form {form.Name} is archived.");
        }
        if (!await AvailableForms(w.Db, w.Viewer).AnyAsync(f => f.Id == formId, ct))
        {
            throw new SyncRejection(SyncCodes.MissingAccess, $"The form {form.Name} isn't available to you.");
        }
        var limit = w.Services.GetRequiredService<IOptionsMonitor<InitiativesOptions>>().CurrentValue.MaxPerUserPerDay;
        var since = Clock.UtcNow.AddDays(-1);
        var user = w.Viewer.UserId;
        if (await w.Db.Items.CountAsync(i => i.Type == ItemType.Initiative && i.CreatedBy == user && i.CreatedAt > since, ct) >= limit)
        {
            throw new SyncRejection(SyncCodes.DailyLimit,
                $"You submitted {limit} initiatives within the last 24 hours, the most there may be: submit this one later.");
        }
        return form;
    }

    /// <summary>The status a new initiative starts with: its form's default (the type's while that one is archived).</summary>
    public static async Task<Guid?> StatusAsync(PgpmDbContext db, Guid formId, CancellationToken ct) =>
        await db.InitiativeForms.AsNoTracking().Where(f => f.Id == formId)
            .Select(f => db.Statuses.Where(s => s.Id == f.DefaultStatusId && !s.Deleted && !s.IsArchived).Select(s => (Guid?)s.Id).FirstOrDefault())
            .FirstOrDefaultAsync(ct)
        ?? await db.Statuses.AsNoTracking().Where(s => s.ItemType == ItemType.Initiative && s.IsDefault && !s.Deleted && !s.IsArchived)
            .Select(s => (Guid?)s.Id).FirstOrDefaultAsync(ct);

    /// <summary>The form's live shares (<i>goes to</i>) of live groups.</summary>
    public static Task<List<InitiativeFormShareEntity>> SharesAsync(PgpmDbContext db, Guid formId, CancellationToken ct) =>
        db.InitiativeFormShares.AsNoTracking().Where(s => s.FormId == formId && !s.Deleted && db.Groups.Any(g => g.Id == s.GroupId)).ToListAsync(ct);

    /// <summary>
    /// After the initiative's insert: its form's shares, as the user's in the same operation – the shares are the form's, whatever
    /// the batch carries (a share it carries merges into one of these).
    /// </summary>
    public static async Task AddSharesAsync(SyncWrite w, ItemEntity row, CancellationToken ct)
    {
        var items = SyncTables.Get("items");
        foreach (var share in await SharesAsync(w.Db, row.InitiativeFormId!.Value, ct))
        {
            w.Db.ItemShares.Add(new ItemShareEntity { Id = Ids.New(), ItemId = row.Id, GroupId = share.GroupId, Access = share.Access });
            w.Log(items, row.Id, row.Id, ChangeActions.Share, new JsonArray(SharingService.ShareChange(share.GroupId, null, share.Access)));
        }
    }

    /// <summary>A share in the initiative's batch is one of its form's, at its access: a submitter can't route it elsewhere.</summary>
    public static async Task AuthorizeShareAsync(SyncWrite w, ItemShareEntity share, CancellationToken ct)
    {
        var item = await w.Db.Items.AsNoTracking().Where(i => i.Id == share.ItemId).Select(i => new { i.Type, i.InitiativeFormId }).FirstAsync(ct);
        if (item.Type != ItemType.Initiative || item.InitiativeFormId is not { } formId)
        {
            return;
        }
        if (!(await SharesAsync(w.Db, formId, ct)).Any(s => s.GroupId == share.GroupId && s.Access == share.Access))
        {
            throw new SyncRejection(SyncCodes.MissingAccess,
                "An initiative goes to its form's groups, at their access: its owner shares it further afterwards (PUT /api/v1/items/{id}/shares).");
        }
    }

    /// <summary>An initiative's status changes with <i>Initiatives: Manage</i> (and edit, checked before).</summary>
    public static void AuthorizeStatusChange(SyncWrite w)
    {
        if (!w.Viewer.Rights.Has(Area.Initiatives, Level.Manage))
        {
            throw new SyncRejection(SyncCodes.MissingRight,
                $"Only {RightsCatalog.Of(Area.Initiatives).Label}: Manage changes an initiative's status: its submitter can't.");
        }
    }

    /// <summary>
    /// An idea, project or note converted from an initiative (doc 20 §6.7) – an insert with the initiative as its origin – needs
    /// <i>Initiatives: Manage</i> besides the target's <i>Create</i> (checked before).
    /// </summary>
    public static void AuthorizeConversion(SyncWrite w)
    {
        if (!w.Viewer.Rights.Has(Area.Initiatives, Level.Manage))
        {
            throw new SyncRejection(SyncCodes.MissingRight,
                $"Only {RightsCatalog.Of(Area.Initiatives).Label}: Manage converts an initiative: its submitter can't.");
        }
    }
}
