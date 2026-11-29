using Microsoft.EntityFrameworkCore;
using PGPM.Api;
using PGPM.Api.V1.Contracts;
using PGPM.Config;
using PGPM.Data;
using PGPM.Items;
using PGPM.Lib.Helper;
using PGPM.Sharing;
using PGPM.Sync;

namespace PGPM.Reports;

/// <summary>Who may do what with a status report (doc 16 §2.5), for the table, its files and MCP alike.</summary>
public static class ReportRules
{
    /// <summary>The author deletes a report within this time of writing it; a manager at any time (decision #3).</summary>
    public static readonly TimeSpan AuthorDeletes = TimeSpan.FromHours(24);

    /// <summary>The longest title and short description (doc 16 §2.2, decision #2).</summary>
    public const int MaxTitle = 200;

    public const int MaxSummary = 500;

    /// <summary>The most milestones and criteria one report completes (doc 20 §4.5).</summary>
    public const int MaxCompletes = 50;

    public const int MaxMeets = 200;

    /// <summary>Changes the report: its author while they have <i>report</i> access, or a manager of the item.</summary>
    public static bool MayChange(ItemAccess access, StatusReportEntity report, Guid userId) =>
        access >= ItemAccess.Manage || (access >= ItemAccess.Report && report.CreatedBy == userId);

    /// <summary>Deletes the report: its author within 24 hours (with <i>report</i> access), a manager at any time.</summary>
    public static bool MayDelete(ItemAccess access, StatusReportEntity report, Guid userId) =>
        access >= ItemAccess.Manage || (access >= ItemAccess.Report && report.CreatedBy == userId && Clock.UtcNow - report.CreatedAt <= AuthorDeletes);

    /// <summary>A title: not blank, at most 200 characters, no line breaks or other control characters.</summary>
    public static bool IsTitle(string? text) =>
        !string.IsNullOrWhiteSpace(text) && text.Length <= MaxTitle && !text.Any(c => char.IsControl(c) || c is '\u2028' or '\u2029');

    /// <summary>A short description: plain text, not blank, at most 500 characters; line breaks and tabs allowed, no other control characters.</summary>
    public static bool IsSummary(string? text) =>
        !string.IsNullOrWhiteSpace(text) && text.Length <= MaxSummary && !text.Any(c => char.IsControl(c) && c is not ('\n' or '\r' or '\t'));

    /// <summary>
    /// When a milestone a report completes counts as completed (doc 20 §4.4, decision #4: on the report's <i>occurred on</i>): noon of
    /// that day in the configured zone (<c>TZ</c>) – the server's day of it is that date, and so is every zone's within eleven hours
    /// of it –, never after <paramref name="now"/> (a report dated ahead completes it now).
    /// </summary>
    public static DateTime CompletedOn(DateOnly occurredOn, DateTime now)
    {
        var noon = Clock.ToUtc(occurredOn.ToDateTime(new TimeOnly(12, 0)));
        return noon < now ? noon : now;
    }

    /// <summary>The reports the viewer sees: of items they read, at a level they are cleared for (docs/14 §2.1); tombstones included.</summary>
    public static IQueryable<StatusReportEntity> Visible(IQueryable<StatusReportEntity> rows, Viewer viewer, AccessService access)
    {
        var items = access.ReadableItems(viewer);
        var clearance = viewer.Clearance;
        return rows.Where(r => r.Level <= clearance && items.Any(i => i.Id == r.ItemId));
    }
}

/// <summary><c>report_types</c> (doc 16 §3) [S, ro]: every user's, written by <c>/api/v1/config/report-types</c> and the packages.</summary>
public sealed class ReportTypesTable() : ConfigTable<ReportTypeEntity>("report_types")
{
    protected override ReportTypeEntity Create() => new();
}

/// <summary>
/// <c>status_reports</c> (doc 16 §3, §4): a report on an idea, lead or project, seen with the item and its level (docs/14), written
/// with <i>report</i> access – an insert of a live type that applies to the item's type, at a level up to the author's
/// clearance; a patch by its author (still with <i>report</i>) or a manager; a delete by its author within 24 hours or a
/// manager. A project's <c>statusLine</c> is copied to the item when the report is accepted, with the author and now – in the
/// same transaction, so a report-only user keeps the line current –, and so are the milestones it completes and the criteria it
/// meets (doc 20 §4.4): the reporter can't patch them, the report does. A level raised above a reader's clearance evicts the
/// report from their devices.
/// </summary>
public sealed class StatusReportsTable() : SyncTable<StatusReportEntity>("status_reports")
{
    public override IReadOnlyList<ParentRef> Parents { get; } = [new("items", "itemId", DeletedWithParent: true)];

    /// <summary>
    /// Everything but the item, the status line and the milestones: the line went to the item when the report was accepted, and
    /// the item's may have changed since; the milestones and criteria were completed then (doc 20 §4.4), and a later edit doesn't
    /// touch them.
    /// </summary>
    public override IReadOnlySet<string> Patchable { get; } = new HashSet<string>(StringComparer.Ordinal)
    {
        "typeId", "title", "summary", "body", "occurredOn", "level",
    };

    /// <summary>
    /// The item is the History's; the type and the title are in the entry's subject (<i>Delay – "…"</i>); the milestones and
    /// criteria it completed are entries of their own in the report's operation, marked <i>by report</i> (doc 20 §4.4).
    /// </summary>
    public override IReadOnlySet<string> HistoryHidden { get; } = new HashSet<string>(StringComparer.Ordinal)
    {
        "itemId", "completesMilestones", "meetsCriteria",
    };

    protected override StatusReportEntity Create() => new();

    public override IQueryable<StatusReportEntity> Visible(IQueryable<StatusReportEntity> rows, Viewer viewer, AccessService access) =>
        ReportRules.Visible(rows, viewer, access);

    protected override Guid? ItemOf(StatusReportEntity row) => row.ItemId;

    protected override async Task AuthorizeInsertAsync(SyncWrite w, StatusReportEntity row, SyncMutationIn m, CancellationToken ct)
    {
        var item = await RequireParentItemAsync(w, row.ItemId, ItemAccess.Report, ct);
        if (item.Type is ItemType.Note or ItemType.Initiative)
        {
            // doc 20 decision #11: reporting starts once an initiative has become an idea or a project.
            throw Invalid("itemId", "Notes and initiatives have no reports.");
        }
    }

    protected override async Task AuthorizePatchAsync(SyncWrite w, StatusReportEntity row, IReadOnlyCollection<string> keys, CancellationToken ct)
    {
        if (!ReportRules.MayChange(await w.Access.ItemAccessAsync(w.Viewer, row.ItemId, ct), row, w.Viewer.UserId))
        {
            throw new SyncRejection(SyncCodes.MissingAccess, "Only its author (with report access) or a manager of the item changes a report.",
                await CurrentAsync(w, row, ct));
        }
    }

    protected override async Task AuthorizeDeleteAsync(SyncWrite w, StatusReportEntity row, CancellationToken ct)
    {
        if (!ReportRules.MayDelete(await w.Access.ItemAccessAsync(w.Viewer, row.ItemId, ct), row, w.Viewer.UserId))
        {
            throw new SyncRejection(SyncCodes.MissingAccess,
                "Its author deletes a report within 24 hours of writing it (with report access); a manager of the item at any time.",
                await CurrentAsync(w, row, ct));
        }
    }

    protected override void Validate(StatusReportEntity row, ApiValidator v) =>
        v.Check(ReportRules.IsTitle(row.Title), "title", "1 to 200 characters on one line.")
            .Check(ReportRules.IsSummary(row.Summary), "summary", "1 to 500 characters of plain text.")
            .Check(row.Body is null || row.Body.Length <= FieldValueRules.MaxText, "body", "At most 1,000,000 characters.")
            .Check(Confidentiality.IsLevel(row.Level), "level", "1 (Normal), 2 (Confidential) or 3 (Strictly confidential).")
            .Check(row.StatusLine is null || ItemsTable.IsStatusLine(row.StatusLine), "statusLine", "1 to 200 characters on one line.")
            .Check(row.CompletesMilestones.Count <= ReportRules.MaxCompletes, "completesMilestones", "At most 50 milestones.")
            .Check(row.MeetsCriteria.Count <= ReportRules.MaxMeets, "meetsCriteria", "At most 200 criteria.");

    /// <summary>
    /// A type that is live, not archived and applies to the item's type (when it changes); a level up to the user's clearance
    /// (when it changes: a manager may leave a higher one as it is, never set it); a status line only on projects; milestones and
    /// criteria only on projects, and only the project's own (doc 20 §4.4) – one of another project is refused, one deleted
    /// meanwhile isn't (it is skipped).
    /// </summary>
    protected override async Task ValidateAsync(SyncWrite w, StatusReportEntity row, IReadOnlyCollection<string>? changed, ApiValidator v, CancellationToken ct)
    {
        var itemType = await w.Db.Items.AsNoTracking().Where(i => i.Id == row.ItemId).Select(i => i.Type).FirstAsync(ct);
        if (changed is null || changed.Contains("typeId"))
        {
            var type = await w.Db.ReportTypes.AsNoTracking().FirstOrDefaultAsync(t => t.Id == row.TypeId && !t.Deleted, ct);
            var name = EnumText.Of(itemType);
            if (type is null)
            {
                v.Add("typeId", "A report type.");
            }
            else if (type.IsArchived)
            {
                v.Add("typeId", $"The report type {type.Name} is archived.");
            }
            else if (!type.AppliesTo.Contains(name))
            {
                v.Add("typeId", $"The report type {type.Name} doesn't apply to {name}s.");
            }
        }
        if ((changed is null || changed.Contains("level")) && row.Level > w.Viewer.Clearance)
        {
            v.Add("level", $"At most your clearance ({Confidentiality.Name(w.Viewer.Clearance)}).");
        }
        if (changed is null && row.StatusLine is not null && itemType != ItemType.Project)
        {
            v.Add("statusLine", "Only projects have a status line.");
        }
        if (changed is null && (row.CompletesMilestones.Count > 0 || row.MeetsCriteria.Count > 0))
        {
            await ValidateMilestonesAsync(w, row, itemType, v, ct);
        }
    }

    /// <summary>The milestones and criteria of an insert: of the report's project, deleted ones included (they are stale, not foreign).</summary>
    private static async Task ValidateMilestonesAsync(SyncWrite w, StatusReportEntity row, ItemType itemType, ApiValidator v, CancellationToken ct)
    {
        if (itemType != ItemType.Project)
        {
            v.Add(row.CompletesMilestones.Count > 0 ? "completesMilestones" : "meetsCriteria", "Only projects have milestones.");
            return;
        }
        var milestones = w.Db.Milestones.IgnoreQueryFilters().AsNoTracking().Where(m => m.ItemId == row.ItemId);
        var completes = row.CompletesMilestones.Distinct().ToList();
        if (completes.Count > 0 && await milestones.CountAsync(m => completes.Contains(m.Id), ct) != completes.Count)
        {
            v.Add("completesMilestones", "Milestones of this project.");
        }
        var meets = row.MeetsCriteria.Distinct().ToList();
        if (meets.Count > 0 && await w.Db.DodItems.IgnoreQueryFilters().AsNoTracking()
                .CountAsync(d => meets.Contains(d.Id) && milestones.Any(m => m.Id == d.MilestoneId), ct) != meets.Count)
        {
            v.Add("meetsCriteria", "Criteria of this project's milestones.");
        }
    }

    /// <summary>
    /// The status line set with the report becomes the project's (doc 16 §2.4), by the author, now; the milestones it completes and
    /// the criteria it meets become done (doc 20 §4.4).
    /// </summary>
    protected override async Task AfterInsertAsync(SyncWrite w, StatusReportEntity row, CancellationToken ct)
    {
        if (row.StatusLine is { } line)
        {
            var item = await w.Db.Items.FirstAsync(i => i.Id == row.ItemId, ct);
            item.StatusLine = line;
            item.StatusLineChangedAt = Clock.UtcNow;
            item.StatusLineChangedBy = w.Viewer.UserId;
        }
        if (row.CompletesMilestones.Count > 0 || row.MeetsCriteria.Count > 0)
        {
            await CompleteMilestonesAsync(w, row, ct);
        }
    }

    /// <summary>
    /// The report's milestones and criteria, in its operation (doc 20 §4.4): each plain milestone still planned or in progress becomes
    /// done, completed on the report's date (<see cref="ReportRules.CompletedOn"/>) – set here, as <c>MilestonesTable</c> would for a
    /// client's patch –; each criterion still open, of a milestone still open, becomes done, stamped with the reporter and now. What
    /// a colleague was faster with is skipped, not refused, so that a report written offline doesn't bounce: a milestone meanwhile
    /// done, cancelled or deleted, a gate (its decision is its deciders', decision #3), a criterion already done or n/a. The report
    /// keeps only what was applied.
    /// </summary>
    private static async Task CompleteMilestonesAsync(SyncWrite w, StatusReportEntity row, CancellationToken ct)
    {
        var now = Clock.UtcNow;
        var open = w.Db.Milestones.Where(m => m.ItemId == row.ItemId && !m.Deleted
            && (m.Status == MilestoneStatus.Planned || m.Status == MilestoneStatus.InProgress));
        var completes = row.CompletesMilestones.Distinct().ToList();
        var milestones = completes.Count == 0 ? []
            : await open.Where(m => completes.Contains(m.Id) && m.Kind == MilestoneKind.Milestone).ToListAsync(ct);
        var meets = row.MeetsCriteria.Distinct().ToList();
        var criteria = meets.Count == 0 ? []
            : await w.Db.DodItems.Where(d => meets.Contains(d.Id) && !d.Deleted && d.State == DodState.Open && open.Any(m => m.Id == d.MilestoneId))
                .ToListAsync(ct);
        var completedAt = ReportRules.CompletedOn(row.OccurredOn, now);
        foreach (var milestone in milestones)
        {
            milestone.Status = MilestoneStatus.Done;
            milestone.CompletedAt = completedAt;
        }
        foreach (var criterion in criteria)
        {
            criterion.State = DodState.Done;
            criterion.StateChangedAt = now;
            criterion.StateChangedBy = w.Viewer.UserId;
        }
        row.CompletesMilestones = [.. completes.Where(id => milestones.Any(m => m.Id == id))];
        row.MeetsCriteria = [.. meets.Where(id => criteria.Any(d => d.Id == id))];
    }

    /// <summary>
    /// A patch; a level raised above some readers' clearance takes the report (and its files) from their devices: an eviction for
    /// each reader of the item cleared for the old level but not the new one (docs/02 §11.4). Lowered, the patch's new seq
    /// delivers it to those newly cleared.
    /// </summary>
    public override async Task<SyncMutationResult> PatchAsync(SyncWrite w, SyncMutationIn m, CancellationToken ct)
    {
        var before = await w.Db.StatusReports.AsNoTracking().Where(r => r.Id == m.Id).Select(r => new { r.ItemId, r.Level }).FirstOrDefaultAsync(ct);
        var result = await base.PatchAsync(w, m, ct);
        if (before is null || result.Status is not (SyncStatus.Accepted or SyncStatus.Partial))
        {
            return result;
        }
        var level = await w.Db.StatusReports.AsNoTracking().Where(r => r.Id == m.Id).Select(r => r.Level).FirstAsync(ct);
        if (level > before.Level)
        {
            var readers = (await w.Access.UsersWithItemAccessAsync(before.ItemId, ct)).ToList();
            var losing = await Confidentiality.UsersClearedBetween(w.Db, before.Level, level).Where(u => readers.Contains(u)).ToListAsync(ct);
            await w.Access.EvictAsync(losing, DeleteRootKind.Report, m.Id, ct);
            await w.Db.SaveChangesAsync(ct);
        }
        return result;
    }
}
