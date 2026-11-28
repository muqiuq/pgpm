using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using PGPM.Api.V1.Contracts;
using PGPM.Audit;
using PGPM.Auth.Rights;
using PGPM.Data;
using PGPM.Items;
using PGPM.Sharing;
using PGPM.Sync;
using PGPM.Sync.History;
using PGPM.Sync.Live;

namespace PGPM.Api.V1;

/// <summary>
/// The online parts of items (docs/03 §3.3, §6.3): sharing and the owner, who may be asked to fill out a section (doc 17).
/// Everything else about items goes through the sync. Access is the item's (manage; edit to ask), not a right.
/// </summary>
[Route("api/v1/items")]
public sealed class ItemsController(SharingService sharing, PgpmDbContext db) : V1ControllerBase
{
    /// <summary>
    /// The persons on the item, each with why they can't be asked to fill out the section, or null (doc 17 §2.1: the dialog's
    /// online check; offline it knows only who has no account). Edit on the item and the section editable for the user.
    /// </summary>
    [HttpGet("{id:guid}/sections/{sectionId:guid}/requestable")]
    public async Task<IReadOnlyList<RequestablePerson>> Requestable(Guid id, Guid sectionId, CancellationToken ct) =>
        await Requests.FormRequests.RequestableAsync(db, await Viewer.OfAsync(HttpContext, ct), id, sectionId, ct);

    /// <summary>The item's shares, all of them: groups added, changed and removed (manage access). Returns the new list.</summary>
    [HttpPut("{id:guid}/shares")]
    [Audit(AuditEvents.ItemSharesChanged)]
    public async Task<IReadOnlyList<ItemShareItem>> SetShares(Guid id, [FromBody] List<ItemShareRequest> shares, CancellationToken ct) =>
        await sharing.SetSharesAsync(await Viewer.OfAsync(HttpContext, ct), id, shares, ct);

    /// <summary>How many active users may read the item now: the owner, the admins and its groups' members, each once (manage access).</summary>
    [HttpGet("{id:guid}/shares/reach")]
    public async Task<ShareReachItem> Reach(Guid id, CancellationToken ct) => await sharing.ReachAsync(await Viewer.OfAsync(HttpContext, ct), id, ct);

    /// <summary>Another active user becomes the owner (manage access).</summary>
    [HttpPost("{id:guid}/owner")]
    [Audit(AuditEvents.ItemOwnerChanged)]
    public async Task<IActionResult> TransferOwner(Guid id, [FromBody] ItemOwnerRequest request, CancellationToken ct)
    {
        await sharing.TransferOwnerAsync(await Viewer.OfAsync(HttpContext, ct), id, request.UserId, ct);
        return NoContent();
    }
}

/// <summary>The Trash (docs/01 §4.9): deleted items the user may manage; restore; permanent delete for admins.</summary>
[Route("api/v1/trash")]
public sealed class TrashController(TrashService trash) : V1ControllerBase
{
    /// <summary>Newest first (sort: <c>-deletedAt</c>, <c>deletedAt</c>, <c>title</c>, <c>-title</c>); search: in the title.</summary>
    [HttpGet]
    public async Task<Paged<TrashItem>> List([FromQuery] PageQuery query, CancellationToken ct) =>
        await trash.ListAsync(await Viewer.OfAsync(HttpContext, ct), query, ct);

    /// <summary>Brings the batch back (manage access to its item): new seqs, so every device gets the rows again.</summary>
    [HttpPost("{batchId:guid}/restore")]
    [Audit(AuditEvents.TrashRestored)]
    public async Task<TrashRestoreResult> Restore(Guid batchId, CancellationToken ct) =>
        await trash.RestoreAsync(await Viewer.OfAsync(HttpContext, ct), batchId, ct);

    /// <summary>Deletes the batch permanently (admins). Devices that may have missed its tombstones reset.</summary>
    [HttpDelete("{batchId:guid}")]
    [RequireAdmin]
    [Audit(AuditEvents.TrashPurged)]
    public async Task<IActionResult> Purge(Guid batchId, CancellationToken ct)
    {
        await trash.PurgeAsync(await Viewer.OfAsync(HttpContext, ct), batchId, ct);
        return NoContent();
    }
}

/// <summary>
/// The History of an item (docs/01 §4.8, docs/11): operations with who, the source and when, in words; online only. Needs
/// <i>History: View</i> before anything else, then read access to the item; shows only what the user may see (docs/06 S-01).
/// </summary>
[Route("api/v1/history")]
[RequireRight(Area.History, Level.View)]
public sealed class HistoryController(PgpmDbContext db) : V1ControllerBase
{
    /// <summary>
    /// Newest first, one entry per operation (an outbox batch, else a request), never split across pages; filtered by
    /// <c>what</c>, <c>userId</c>, <c>from</c> and <c>to</c>. With <c>operation</c>: the page that holds it (404 when the filters
    /// leave it out).
    /// </summary>
    [HttpGet]
    public async Task<Paged<HistoryOperation>> List([FromQuery] HistoryQuery query, CancellationToken ct)
    {
        var (itemId, viewer, filter) = await PrepareAsync(query.ItemId, query, ct);
        var (page, size) = Paging.Normalize(query);
        var presenter = new HistoryPresenter(db, viewer);
        if (query.Operation is { Length: > 0 } operation)
        {
            page = await presenter.PageOfAsync(itemId, filter, operation, size, ct) ?? throw ApiException.NotFound("Operation");
        }
        var (items, total) = await presenter.ReadAsync(itemId, filter, (page - 1) * size, size, ct);
        return new Paged<HistoryOperation>(items, page, size, total);
    }

    /// <summary>Since when the item exists, who changed it, and the timeline strip's points (docs/11 §2.3).</summary>
    [HttpGet("overview")]
    public async Task<HistoryOverview> Overview([FromQuery] Guid? itemId, CancellationToken ct)
    {
        var (id, viewer, _) = await PrepareAsync(itemId, null, ct);
        return await new HistoryPresenter(db, viewer).OverviewAsync(id, ct);
    }

    /// <summary>
    /// A submitted revision of a form request's section and the one before it (doc 17 §2.4: <i>Show revision</i>, <i>Compare
    /// with …</i>); 404 when the item isn't readable, the section not visible, or the request not submitted.
    /// </summary>
    [HttpGet("revisions/{requestId:guid}")]
    public async Task<HistoryRevision> Revision(Guid requestId, CancellationToken ct) =>
        await new HistoryPresenter(db, await Viewer.OfAsync(HttpContext, ct)).RevisionAsync(requestId, ct) ?? throw ApiException.NotFound("Revision");

    private async Task<(Guid ItemId, Viewer Viewer, HistoryFilter Filter)> PrepareAsync(Guid? itemId, HistoryQuery? query, CancellationToken ct)
    {
        var id = itemId ?? throw ApiException.Invalid("itemId", "The item.");
        new ApiValidator()
            .Check(query?.What is null || HistoryWhat.All.Contains(query.What), "what", $"One of {string.Join(", ", HistoryWhat.All)}.")
            .Check(query?.From is null || query.To is null || query.From < query.To, "to", "After from.")
            .ThrowIfInvalid();
        var viewer = await Viewer.OfAsync(HttpContext, ct);
        await new AccessService(db).RequireItemAsync(viewer, id, ItemAccess.Read, ct);
        return (id, viewer, new HistoryFilter(query?.What, query?.UserId, query?.From, query?.To));
    }
}

/// <summary>
/// Who else is editing (docs/03 §18.6): a heartbeat every 30 s while an editor is open (edit access – or, for a field or its
/// comment, a section editable through a form request, doc 17), gone after 90 s.
/// </summary>
[Route("api/v1/editing")]
public sealed partial class EditingController(PgpmDbContext db, EditingRegistry editing) : V1ControllerBase
{
    [GeneratedRegex(@"^(description|title|status_line|(field|comment):[A-Za-z0-9_.-]{1,64}|milestone:[0-9a-fA-F-]{36})$")]
    private static partial Regex TargetPattern();

    [HttpPost]
    [NotAudited("Presence, kept in memory.")]
    public async Task<IActionResult> Start([FromBody] EditingRequest request, CancellationToken ct)
    {
        var (itemId, target) = Validate(request);
        var viewer = await Viewer.OfAsync(HttpContext, ct);
        var access = new AccessService(db);
        if (!await RequestedFieldAsync(access, viewer, itemId, target, ct))
        {
            await access.RequireItemAsync(viewer, itemId, ItemAccess.Edit, ct);
        }
        var name = await db.Users.AsNoTracking().Where(u => u.Id == viewer.UserId).Select(u => u.DisplayName).FirstOrDefaultAsync(ct) ?? "?";
        editing.Touch(itemId, target, viewer.UserId, name);
        return NoContent();
    }

    [HttpDelete]
    [NotAudited("Presence, kept in memory.")]
    public async Task<IActionResult> Stop([FromBody] EditingRequest request, CancellationToken ct)
    {
        var (itemId, target) = Validate(request);
        editing.End(itemId, target, (await Viewer.OfAsync(HttpContext, ct)).UserId);
        return NoContent();
    }

    /// <summary>A field (or its comment) whose section the user may edit on the item only through a form request for them.</summary>
    private async Task<bool> RequestedFieldAsync(AccessService access, Viewer viewer, Guid itemId, string target, CancellationToken ct)
    {
        var colon = target.IndexOf(':');
        if (colon < 0 || target[..colon] is not ("field" or "comment"))
        {
            return false;
        }
        var key = target[(colon + 1)..];
        var section = await db.FieldDefinitions.AsNoTracking().Where(f => f.Key == key && !f.Deleted).Select(f => (Guid?)f.SectionId).FirstOrDefaultAsync(ct);
        return section is { } id && (await access.EditableSectionsAsync(viewer, itemId, [id], ct)).Contains(id);
    }

    private static (Guid ItemId, string Target) Validate(EditingRequest request)
    {
        new ApiValidator()
            .Check(request.ItemId is { } id && id != Guid.Empty, "itemId", "The item.")
            .Check(request.Target is { } t && TargetPattern().IsMatch(t), "target", "description, title, status_line, field:<key>, comment:<key> or milestone:<id>.")
            .ThrowIfInvalid();
        return (request.ItemId!.Value, request.Target!);
    }
}
