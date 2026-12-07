using Microsoft.EntityFrameworkCore;
using PGPM.Api;
using PGPM.Api.V1.Contracts;
using PGPM.Data;
using PGPM.Items;
using PGPM.Lib.Helper;
using PGPM.Sharing;
using PGPM.Sync;

namespace PGPM.Comments;

/// <summary>Who sees which comment, and who may change it (doc 32 §4.1, §4.4).</summary>
public static class CommentRules
{
    public const int MaxBody = 10_000;

    /// <summary>The comments the viewer sees: of items they read, at a level they are cleared for (§4.2 #1); tombstones too.</summary>
    public static IQueryable<CommentEntity> Visible(IQueryable<CommentEntity> rows, Viewer viewer, AccessService access)
    {
        var items = access.ReadableItems(viewer);
        var clearance = viewer.Clearance;
        return rows.Where(c => c.Level <= clearance && items.Any(i => i.Id == c.ItemId));
    }

    /// <summary>Writing one: <i>report</i> access and above (decision #2).</summary>
    public static bool MayWrite(ItemAccess access) => access >= ItemAccess.Report;

    /// <summary>Its text and level: its author, with <i>report</i> access still; admins.</summary>
    public static bool MayChange(ItemAccess access, CommentEntity row, Viewer viewer) =>
        viewer.IsAdmin || (row.CreatedBy == viewer.UserId && MayWrite(access));

    /// <summary>Deleting it: its author, anyone with <i>manage</i> on the item (decision #6), admins.</summary>
    public static bool MayDelete(ItemAccess access, CommentEntity row, Viewer viewer) =>
        viewer.IsAdmin || access >= ItemAccess.Manage || (row.CreatedBy == viewer.UserId && MayWrite(access));

    public static bool IsBody(string? body) => !string.IsNullOrWhiteSpace(body) && body.Length <= MaxBody;
}

/// <summary>
/// <c>comments</c> (doc 32 §4.4): a comment on an item, seen with the item and its level, written with <i>report</i> access at a
/// level up to the writer's clearance; its text and level changed by its author, deleted by its author or a manager of the item.
/// A raised level evicts it from the devices of the item's readers no longer cleared; a lowered one delivers it with the patch's
/// seq. Nothing about a comment touches its item's row (§4.2 #3).
/// </summary>
public sealed class CommentsTable() : SyncTable<CommentEntity>("comments")
{
    public override IReadOnlyList<ParentRef> Parents { get; } = [new("items", "itemId", DeletedWithParent: true)];

    public override IReadOnlySet<string> Patchable { get; } = new HashSet<string>(StringComparer.Ordinal) { "body", "level" };

    public override IReadOnlySet<string> ServerOwned { get; } = new HashSet<string>(StringComparer.Ordinal) { "editedAt" };

    /// <summary>The item is the History's; <i>edited</i> is the entry's own time.</summary>
    public override IReadOnlySet<string> HistoryHidden { get; } = new HashSet<string>(StringComparer.Ordinal) { "itemId", "editedAt" };

    protected override CommentEntity Create() => new();

    public override IQueryable<CommentEntity> Visible(IQueryable<CommentEntity> rows, Viewer viewer, AccessService access) =>
        CommentRules.Visible(rows, viewer, access);

    protected override Guid? ItemOf(CommentEntity row) => row.ItemId;

    protected override async Task AuthorizeInsertAsync(SyncWrite w, CommentEntity row, SyncMutationIn m, CancellationToken ct) =>
        await RequireParentItemAsync(w, row.ItemId, ItemAccess.Report, ct);

    protected override async Task AuthorizePatchAsync(SyncWrite w, CommentEntity row, IReadOnlyCollection<string> keys, CancellationToken ct)
    {
        if (!CommentRules.MayChange(await w.Access.ItemAccessAsync(w.Viewer, row.ItemId, ct), row, w.Viewer))
        {
            throw new SyncRejection(SyncCodes.MissingAccess, "Only its author changes a comment.", await CurrentAsync(w, row, ct));
        }
    }

    protected override async Task AuthorizeDeleteAsync(SyncWrite w, CommentEntity row, CancellationToken ct)
    {
        if (!CommentRules.MayDelete(await w.Access.ItemAccessAsync(w.Viewer, row.ItemId, ct), row, w.Viewer))
        {
            throw new SyncRejection(SyncCodes.MissingAccess, "Its author or a manager of the item deletes a comment.", await CurrentAsync(w, row, ct));
        }
    }

    protected override Task AfterPatchAsync(SyncWrite w, CommentEntity row, IReadOnlyCollection<string> applied, CancellationToken ct)
    {
        if (applied.Contains("body"))
        {
            row.EditedAt = Clock.UtcNow;
        }
        return Task.CompletedTask;
    }

    protected override Task PrepareInsertAsync(SyncWrite w, CommentEntity row, CancellationToken ct)
    {
        row.EditedAt = null;
        return Task.CompletedTask;
    }

    protected override void Validate(CommentEntity row, ApiValidator v) =>
        v.Check(CommentRules.IsBody(row.Body), "body", "1 to 10,000 characters.")
            .Check(Confidentiality.IsLevel(row.Level), "level", "1 (Normal), 2 (Confidential) or 3 (Strictly confidential).");

    /// <summary>The level at most the writer's clearance, on the insert and on every change of it (§4.1).</summary>
    protected override Task ValidateAsync(SyncWrite w, CommentEntity row, IReadOnlyCollection<string>? changed, ApiValidator v, CancellationToken ct)
    {
        if ((changed is null || changed.Contains("level")) && row.Level > w.Viewer.Clearance)
        {
            v.Add("level", $"At most your clearance ({Confidentiality.Name(w.Viewer.Clearance)}).");
        }
        return Task.CompletedTask;
    }

    /// <summary>A raised level takes the comment from the devices of the item's readers no longer cleared (§4.2 #8), as a report's.</summary>
    public override async Task<SyncMutationResult> PatchAsync(SyncWrite w, SyncMutationIn m, CancellationToken ct)
    {
        var before = await w.Db.Comments.AsNoTracking().Where(c => c.Id == m.Id).Select(c => new { c.ItemId, c.Level }).FirstOrDefaultAsync(ct);
        var result = await base.PatchAsync(w, m, ct);
        if (before is null || result.Status is not (SyncStatus.Accepted or SyncStatus.Partial))
        {
            return result;
        }
        var level = await w.Db.Comments.AsNoTracking().Where(c => c.Id == m.Id).Select(c => c.Level).FirstAsync(ct);
        await LevelledRows.EvictOnRaiseAsync(w, before.ItemId, before.Level, level, DeleteRootKind.Comment, m.Id, ct);
        return result;
    }
}

/// <summary>Rows with a confidentiality level of their own (status reports, comments; doc 32 §4.4).</summary>
public static class LevelledRows
{
    /// <summary>
    /// A level raised from <paramref name="before"/> to <paramref name="after"/>: an eviction of the row for each reader of the item
    /// cleared for the old level but not the new one (docs/02 §11.4). Lowered or unchanged: nothing.
    /// </summary>
    public static async Task EvictOnRaiseAsync(SyncWrite w, Guid itemId, short before, short after, DeleteRootKind kind, Guid rowId, CancellationToken ct)
    {
        if (after <= before)
        {
            return;
        }
        var readers = (await w.Access.UsersWithItemAccessAsync(itemId, ct)).ToList();
        var losing = await Confidentiality.UsersClearedBetween(w.Db, before, after).Where(u => readers.Contains(u)).ToListAsync(ct);
        await w.Access.EvictAsync(losing, kind, rowId, ct);
        await w.Db.SaveChangesAsync(ct);
    }
}
