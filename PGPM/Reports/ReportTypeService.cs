using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using PGPM.Api;
using PGPM.Api.V1.Contracts;
using PGPM.Audit;
using PGPM.Config;
using PGPM.Data;
using PGPM.Lib.Helper;
using PGPM.Sharing;
using PGPM.Sync;

namespace PGPM.Reports;

/// <summary>
/// The report types' administration (doc 16 §2.3, <i>Configuration: Manage</i>): create, edit, order, archive; delete only a
/// type no report ever had (a type in use is archived: the reports and their History keep its name). One type at most is
/// <i>Suggested for milestone reports</i> (doc 20 §4.3): setting it takes it from the other. Every write goes through a
/// <see cref="SyncWrite"/> (source <c>admin</c>), so every device receives it live.
/// </summary>
public sealed partial class ReportTypeService(PgpmDbContext db, SyncWriter writer, IHttpContextAccessor accessor)
{
    /// <summary>The item types a report type may apply to: notes have no reports.</summary>
    public static readonly IReadOnlyList<string> ItemTypes = [.. Items.ItemTypeCatalog.WithReports.Select(Data.EnumText.Of)];

    public const int MaxTemplate = 10_000;

    [GeneratedRegex("^#[0-9a-f]{6}$")]
    private static partial Regex ColorPattern();

    [GeneratedRegex("^pi-[a-z0-9-]+$")]
    private static partial Regex IconPattern();

    private async Task<SyncWrite> BeginAsync(Viewer viewer, CancellationToken ct) =>
        await writer.BeginAsync(viewer, ChangeSource.Admin, accessor.HttpContext?.TraceIdentifier, ct);

    private static void Audit(Guid id, string name, string summary)
    {
        AuditLog.Target(new AuditTarget(ConfigService.AuditSubject, id, $"Report type {name}"));
        AuditLog.Summary($"Report type {name}: {summary}");
    }

    private static string? Text(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();

    /// <summary>Every type, archived ones too, in their order, with how many reports each has.</summary>
    public async Task<IReadOnlyList<ReportTypeItem>> ListAsync(CancellationToken ct)
    {
        var types = await db.ReportTypes.AsNoTracking().Where(t => !t.Deleted).OrderBy(t => t.SortOrder).ThenBy(t => t.Name).ToListAsync(ct);
        var counts = await db.StatusReports.AsNoTracking().Where(r => !r.Deleted).GroupBy(r => r.TypeId)
            .Select(g => new { g.Key, Count = g.Count() }).ToDictionaryAsync(g => g.Key, g => g.Count, ct);
        return [.. types.Select(t => ToItem(t, counts.GetValueOrDefault(t.Id)))];
    }

    public async Task<ReportTypeItem> CreateAsync(Viewer viewer, ReportTypeRequest r, CancellationToken ct)
    {
        var appliesTo = Validate(r);
        await using var write = await BeginAsync(viewer, ct);
        using var _ = ChangeContext.Use(write.Context());
        await RequireUniqueNameAsync(r.Name!, null, ct);
        var type = new ReportTypeEntity
        {
            Id = Ids.New(),
            SortOrder = (await db.ReportTypes.Where(t => !t.Deleted).MaxAsync(t => (int?)t.SortOrder, ct) ?? 0) + 10,
        };
        await TakeForMilestonesAsync(db, r.ForMilestones == true ? type.Id : null, ct);
        Apply(type, r, appliesTo);
        db.ReportTypes.Add(type);
        Audit(type.Id, type.Name, "created");
        await db.SaveChangesAsync(ct);
        await write.CommitAsync(ct);
        return ToItem(type, 0);
    }

    public async Task<ReportTypeItem> UpdateAsync(Viewer viewer, Guid id, ReportTypeRequest r, CancellationToken ct)
    {
        var appliesTo = Validate(r);
        await using var write = await BeginAsync(viewer, ct);
        using var _ = ChangeContext.Use(write.Context());
        var type = await db.ReportTypes.FirstOrDefaultAsync(t => t.Id == id && !t.Deleted, ct) ?? throw ApiException.NotFound("Report type");
        if (!type.IsArchived)
        {
            await RequireUniqueNameAsync(r.Name!, id, ct);
        }
        await TakeForMilestonesAsync(db, r.ForMilestones == true ? id : null, ct);
        Apply(type, r, appliesTo);
        Audit(type.Id, type.Name, "updated");
        await db.SaveChangesAsync(ct);
        await write.CommitAsync(ct);
        return ToItem(type, await CountAsync(id, ct));
    }

    /// <summary>Archived: not offered for new reports any more; the reports keep it.</summary>
    public async Task<ReportTypeItem> ArchiveAsync(Viewer viewer, Guid id, bool archived, CancellationToken ct)
    {
        await using var write = await BeginAsync(viewer, ct);
        using var _ = ChangeContext.Use(write.Context());
        var type = await db.ReportTypes.FirstOrDefaultAsync(t => t.Id == id && !t.Deleted, ct) ?? throw ApiException.NotFound("Report type");
        if (!archived && type.IsArchived)
        {
            await RequireUniqueNameAsync(type.Name, id, ct);
        }
        type.IsArchived = archived;
        Audit(type.Id, type.Name, archived ? "archived" : "unarchived");
        await db.SaveChangesAsync(ct);
        await write.CommitAsync(ct);
        return ToItem(type, await CountAsync(id, ct));
    }

    /// <summary>All types in their new order: sort orders 10, 20, 30 …</summary>
    public async Task<IReadOnlyList<ReportTypeItem>> OrderAsync(Viewer viewer, ReportTypeOrderRequest r, CancellationToken ct)
    {
        await using var write = await BeginAsync(viewer, ct);
        using var _ = ChangeContext.Use(write.Context());
        var types = await db.ReportTypes.Where(t => !t.Deleted).ToListAsync(ct);
        var wanted = r.Ids ?? [];
        new ApiValidator().Check(wanted.Count == types.Count && wanted.Distinct().Count() == wanted.Count && wanted.All(i => types.Any(t => t.Id == i)),
            "ids", "Every id of the list once.").ThrowIfInvalid();
        for (var i = 0; i < wanted.Count; i++)
        {
            types.First(t => t.Id == wanted[i]).SortOrder = (i + 1) * 10;
        }
        AuditLog.Summary("Report types reordered");
        await db.SaveChangesAsync(ct);
        await write.CommitAsync(ct);
        return await ListAsync(ct);
    }

    /// <summary>Only a type no report has – deleted ones in the Trash and the History included (409 <c>report_type_in_use</c>: archive it).</summary>
    public async Task DeleteAsync(Viewer viewer, Guid id, CancellationToken ct)
    {
        await using var write = await BeginAsync(viewer, ct);
        using var _ = ChangeContext.Use(write.Context());
        var type = await db.ReportTypes.FirstOrDefaultAsync(t => t.Id == id && !t.Deleted, ct) ?? throw ApiException.NotFound("Report type");
        if (await db.StatusReports.AnyAsync(r => r.TypeId == id, ct))
        {
            throw ApiException.Conflict("report_type_in_use", $"{type.Name} has reports: archive it instead.");
        }
        var batch = write.NewBatch(DeleteRootKind.Other, "report_types", id);
        await SyncTables.Get("report_types").MarkDeletedAsync(write, type, batch.Id, ct);
        Audit(type.Id, type.Name, "deleted");
        await db.SaveChangesAsync(ct);
        await write.CommitAsync(ct);
    }

    private static List<string> Validate(ReportTypeRequest r)
    {
        var appliesTo = (r.AppliesTo ?? []).Select(a => a.Trim().ToLowerInvariant()).Distinct().ToList();
        new ApiValidator()
            .Check(r.Name is { } n && n.Trim().Length is >= 1 and <= 100, "name", "1 to 100 characters.")
            .Check(r.Description is null || r.Description.Length <= 500, "description", "At most 500 characters.")
            .Check(Text(r.Icon) is null || IconPattern().IsMatch(r.Icon!.Trim()), "icon", "A PrimeIcons name (pi-clock), or none.")
            .Check(r.Color is { } c && ColorPattern().IsMatch(c.ToLowerInvariant()), "color", "A colour #rrggbb.")
            .Check(appliesTo.Count > 0 && appliesTo.All(ItemTypes.Contains), "appliesTo", "One or more of idea, lead, project.")
            .Check(r.BodyTemplate is null || r.BodyTemplate.Length <= MaxTemplate, "bodyTemplate", "At most 10,000 characters.")
            .Check(r.ForMilestones != true || appliesTo.Contains("project"), "forMilestones", "Only a type for projects: milestones are theirs.")
            .ThrowIfInvalid();
        return [.. ItemTypes.Where(appliesTo.Contains)];
    }

    private static void Apply(ReportTypeEntity type, ReportTypeRequest r, List<string> appliesTo)
    {
        type.Name = r.Name!.Trim();
        type.Description = Text(r.Description);
        type.Icon = Text(r.Icon);
        type.Color = r.Color!.ToLowerInvariant();
        type.AppliesTo = appliesTo;
        type.NeedsAttention = r.NeedsAttention ?? false;
        type.BodyTemplate = string.IsNullOrWhiteSpace(r.BodyTemplate) ? null : r.BodyTemplate;
        type.ForMilestones = r.ForMilestones ?? false;
    }

    /// <summary>
    /// The flag <i>Suggested for milestone reports</i> about to be set on <paramref name="type"/> (doc 20 §4.5, at most one): taken
    /// from every other type first, saved before the type gets it (the unique index checks each statement). The packages use it too.
    /// </summary>
    public static async Task TakeForMilestonesAsync(PgpmDbContext db, Guid? type, CancellationToken ct)
    {
        if (type is not { } id)
        {
            return;
        }
        var others = await db.ReportTypes.Where(t => t.ForMilestones && t.Id != id && !t.Deleted).ToListAsync(ct);
        if (others.Count == 0)
        {
            return;
        }
        others.ForEach(t => t.ForMilestones = false);
        await db.SaveChangesAsync(ct);
    }

    private async Task RequireUniqueNameAsync(string name, Guid? except, CancellationToken ct)
    {
        var normalized = name.Trim().ToLower();
        if (await db.ReportTypes.AnyAsync(t => !t.Deleted && !t.IsArchived && t.Id != except && t.Name.ToLower() == normalized, ct))
        {
            throw ApiException.Conflict("duplicate_name", "Another report type has this name.");
        }
    }

    private Task<int> CountAsync(Guid id, CancellationToken ct) => db.StatusReports.CountAsync(r => r.TypeId == id && !r.Deleted, ct);

    public static ReportTypeItem ToItem(ReportTypeEntity t, int reports) =>
        new(t.Id, t.Name, t.Description, t.Icon, t.Color, t.AppliesTo, t.NeedsAttention, t.BodyTemplate, t.SortOrder, t.IsArchived, t.Rev, reports)
        {
            ForMilestones = t.ForMilestones,
        };
}
