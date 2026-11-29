using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using PGPM.Api;
using PGPM.Api.V1.Contracts;
using PGPM.Items;
using PGPM.Sharing;
using PGPM.Sync;

namespace PGPM.Files;

/// <summary>
/// <c>files</c> (docs/02 §6, docs/03 §10.2): a file's metadata, created by the client with the item or map it belongs to
/// (edit access); the bytes follow through the chunk endpoints, which make it <c>available</c>. Covers and attachments
/// belong to items, map images and map videos to maps, embedded images (Markdown) to items – those of a Markdown field also to
/// its section (<c>sectionId</c>, docs/14 §2.6): seen and downloaded only with it; a status report's attachments and images to
/// the report too (<c>reportId</c>, doc 16 §3): seen with the report, added and changed by whoever may change the report
/// (its author with <i>report</i> access, a manager). <c>storagePath</c> is never sent. An insert
/// whose bytes the user can read already (same SHA-256 and size, an available file of an item or map they read) is
/// <c>available</c> at once and shares the stored bytes – no upload needed (conversion, copies).
/// </summary>
public sealed partial class FilesTable() : SyncTable<FileEntity>("files")
{
    public override IReadOnlyList<ParentRef> Parents { get; } =
    [
        new("items", "itemId", DeletedWithParent: true), new("maps", "mapId", DeletedWithParent: true),
        new("sections", "sectionId", DeletedWithParent: false), new("status_reports", "reportId", DeletedWithParent: true),
    ];

    public override IReadOnlySet<string> Hidden { get; } = new HashSet<string>(StringComparer.Ordinal) { "storagePath", "unreferencedSince" };

    public override IReadOnlySet<string> ServerOwned { get; } = new HashSet<string>(StringComparer.Ordinal) { "status" };

    /// <summary>A rename, a new thumbnail.</summary>
    public override IReadOnlySet<string> Patchable { get; } = new HashSet<string>(StringComparer.Ordinal) { "fileName", "thumbnail" };

    /// <summary>The History names a file and what it is for (docs/11 §2.2): never its bytes' hash, size, thumbnail or upload state.</summary>
    public override IReadOnlySet<string> HistoryHidden { get; } = new HashSet<string>(StringComparer.Ordinal)
    {
        "itemId", "mapId", "sectionId", "reportId", "purpose", "contentType", "sizeBytes", "sha256", "width", "height", "thumbnail", "status",
    };

    public const int MaxThumbnailBytes = 32 * 1024;

    protected override FileEntity Create() => new();

    public override IQueryable<FileEntity> Visible(IQueryable<FileEntity> rows, Viewer viewer, AccessService access)
    {
        var items = access.ReadableItems(viewer);
        var maps = access.ReadableMaps(viewer);
        var sections = access.VisibleSections(access.Db.Sections, viewer);
        var clearance = viewer.Clearance;
        var reports = access.Db.StatusReports.Where(r => r.Level <= clearance);
        return rows.Where(f => ((f.ItemId != null && items.Any(i => i.Id == f.ItemId)) || (f.MapId != null && maps.Any(m => m.Id == f.MapId)))
            && (f.SectionId == null || sections.Any(s => s.Id == f.SectionId)) && (f.ReportId == null || reports.Any(r => r.Id == f.ReportId)));
    }

    protected override Guid? ItemOf(FileEntity row) => row.ItemId;

    protected override Guid? MapOf(FileEntity row) => row.MapId;

    /// <summary>
    /// The owner's access: an item's or a map's; none for a section's file whose section the user can't see (docs/14 §2.6), as
    /// if it didn't exist. A report's file (doc 16 §3) is the report's: none above the user's clearance, edit for who may
    /// change the report, read for its other readers.
    /// </summary>
    public static async Task<ItemAccess> OwnerAccessAsync(AccessService access, Viewer viewer, FileEntity row, CancellationToken ct)
    {
        if (row.SectionId is { } section && !await access.VisibleSections(access.Db.Sections.AsNoTracking(), viewer).AnyAsync(s => s.Id == section, ct))
        {
            return ItemAccess.None;
        }
        if (row.ReportId is { } reportId)
        {
            var report = await access.Db.StatusReports.AsNoTracking().FirstOrDefaultAsync(r => r.Id == reportId && r.Level <= viewer.Clearance, ct);
            var itemAccess = report is null ? ItemAccess.None : await access.ItemAccessAsync(viewer, report.ItemId, ct);
            return itemAccess == ItemAccess.None ? ItemAccess.None
                : Reports.ReportRules.MayChange(itemAccess, report!, viewer.UserId) ? ItemAccess.Edit : ItemAccess.Read;
        }
        return row.ItemId is { } item ? await access.ItemAccessAsync(viewer, item, ct)
            : row.MapId is { } map ? await access.MapAccessAsync(viewer, map, ct)
            : ItemAccess.None;
    }

    protected override async Task AuthorizeInsertAsync(SyncWrite w, FileEntity row, SyncMutationIn m, CancellationToken ct)
    {
        if ((row.ItemId is null) == (row.MapId is null))
        {
            throw Invalid("itemId", "Either an item or a map.");
        }
        if (row.ItemId is { } item)
        {
            // A section's image needs the section's values editable (with a form request: report, doc 17), a report's file (doc 16 §4)
            // report access to the item, anything else edit.
            await RequireParentItemAsync(w, item, row.SectionId is null && row.ReportId is null ? ItemAccess.Edit : ItemAccess.Report, ct);
        }
        else
        {
            await RequireParentMapAsync(w, row.MapId!.Value, ItemAccess.Edit, ct);
        }
        // A report's file: of the report's item, added by whoever may change the report.
        if (row.ReportId is { } reportId)
        {
            var report = await w.Db.StatusReports.AsNoTracking().FirstOrDefaultAsync(r => r.Id == reportId && !r.Deleted && r.Level <= w.Viewer.Clearance, ct)
                ?? throw new SyncRejection(SyncCodes.ParentMissing, "The report doesn't exist (or you may not see it).");
            if (report.ItemId != row.ItemId)
            {
                throw Invalid("reportId", "A report of the file's item.");
            }
            if (!Reports.ReportRules.MayChange(await w.Access.ItemAccessAsync(w.Viewer, report.ItemId, ct), report, w.Viewer.UserId))
            {
                throw new SyncRejection(SyncCodes.MissingAccess, "Only the report's author or a manager of the item adds files to a report.");
            }
        }
        // A Markdown field's image belongs to its section: one the user may see and edit (docs/14 §2.6).
        if (row.SectionId is { } section)
        {
            if (!await w.Access.VisibleSections(w.Db.Sections.AsNoTracking(), w.Viewer).AnyAsync(s => s.Id == section && !s.Deleted, ct))
            {
                throw new SyncRejection(SyncCodes.ParentMissing, "The section doesn't exist (or you may not see it).");
            }
            var editable = row.ItemId is { } owner ? await w.Access.EditableSectionsAsync(w.Viewer, owner, [section], ct)
                : await w.Access.EditableSectionsAsync(w.Viewer, [section], ct);
            if (!editable.Contains(section))
            {
                throw new SyncRejection(SyncCodes.MissingAccess, "The section is not editable for you.");
            }
        }
    }

    protected override async Task PrepareInsertAsync(SyncWrite w, FileEntity row, CancellationToken ct)
    {
        row.Status = FileStatus.Pending;
        row.StoragePath = null;
        row.UnreferencedSince = null;
        row.Sha256 = row.Sha256.ToLowerInvariant();
        row.FileName = FileStore.CleanName(row.FileName) ?? row.FileName;
        // The same bytes, stored and readable already: shared, nothing to upload.
        var sha = row.Sha256;
        var size = row.SizeBytes;
        var candidates = await w.Db.Files.AsNoTracking()
            .Where(f => f.Sha256 == sha && f.SizeBytes == size && f.Status == FileStatus.Available && f.StoragePath != null && !f.Deleted)
            .OrderByDescending(f => f.Seq).Take(20).ToListAsync(ct);
        var store = w.Services.GetRequiredService<FileStore>();
        foreach (var candidate in candidates)
        {
            if (await OwnerAccessAsync(w.Access, w.Viewer, candidate, ct) >= ItemAccess.Read && store.Locate(candidate.StoragePath) is not null
                // An image's bytes only from an image (checked and stripped at its commit), never from an attachment that
                // merely says image/png (docs/06 S-07); a video's only from a video (checked by its first bytes).
                && (!FilesOptions.IsImage(row.Purpose) || FilesOptions.IsImage(candidate.Purpose))
                && (!FilesOptions.IsVideo(row.Purpose) || FilesOptions.IsVideo(candidate.Purpose)))
            {
                row.Status = FileStatus.Available;
                row.StoragePath = candidate.StoragePath;
                row.ContentType = candidate.ContentType;
                row.Width = candidate.Width;
                row.Height = candidate.Height;
                break;
            }
        }
    }

    protected override async Task AuthorizePatchAsync(SyncWrite w, FileEntity row, IReadOnlyCollection<string> keys, CancellationToken ct)
    {
        if (await OwnerAccessAsync(w.Access, w.Viewer, row, ct) < ItemAccess.Edit)
        {
            throw new SyncRejection(SyncCodes.MissingAccess, "You need edit access to the file's item or map.", await CurrentAsync(w, row, ct));
        }
    }

    protected override Task AuthorizeDeleteAsync(SyncWrite w, FileEntity row, CancellationToken ct) => AuthorizePatchAsync(w, row, [], ct);

    [GeneratedRegex("^[0-9a-fA-F]{64}$")]
    private static partial Regex Sha256Pattern();

    [GeneratedRegex(@"^[a-z0-9][a-z0-9!#$&^_.+-]{0,126}/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$")]
    private static partial Regex MediaType();

    protected override void Validate(FileEntity row, ApiValidator v)
    {
        var image = FilesOptions.IsImage(row.Purpose);
        var video = FilesOptions.IsVideo(row.Purpose);
        v.Check(row.Purpose is FilePurpose.MapImage or FilePurpose.MapVideo or FilePurpose.MapFile ? row.MapId is not null : row.ItemId is not null,
                "purpose", "Map images, videos and files belong to maps; covers, attachments and embedded images to items.")
            .Check(row.SectionId is null || row.Purpose == FilePurpose.Embedded && row.ItemId is not null, "sectionId",
                "Only an item's embedded images belong to a section.")
            .Check(row.ReportId is null || row.ItemId is not null && row.SectionId is null && row.Purpose is FilePurpose.Attachment or FilePurpose.Embedded,
                "reportId", "A report's files are attachments and embedded images of its item.")
            .Check(FileStore.CleanName(row.FileName) == row.FileName, "fileName", "1 to 255 characters, no path.")
            .Check(MediaType().IsMatch(row.ContentType), "contentType", "A media type (image/png).")
            .Check(!image || ImageCheck.ExtensionOf(row.ContentType) is not null, "contentType", "Images are PNG, JPEG, GIF or WebP.")
            .Check(!video || VideoCheck.ExtensionOf(row.ContentType) is not null, "contentType", "Videos are MP4 or WebM.")
            .Check(Sha256Pattern().IsMatch(row.Sha256), "sha256", "The SHA-256 of the bytes, hex.")
            .Check(row.SizeBytes > 0, "sizeBytes", "More than 0 bytes.")
            .Check(row.Width is null or (> 0 and <= ImageCheck.MaxSide) && row.Height is null or (> 0 and <= ImageCheck.MaxSide), "width",
                $"1 to {ImageCheck.MaxSide:N0} pixels.")
            .Check(row.Thumbnail is null || row.Thumbnail.Length <= MaxThumbnailBytes, "thumbnail", "At most 32 KB.");
    }

    protected override Task ValidateAsync(SyncWrite w, FileEntity row, IReadOnlyCollection<string>? changed, ApiValidator v, CancellationToken ct)
    {
        var options = w.Services.GetRequiredService<IOptionsMonitor<FilesOptions>>().CurrentValue;
        if (FileStore.BlockedExtension(row.FileName, options.BlockedExtensionSet) is { } blocked)
        {
            v.Add("fileName", $"Files ending in .{blocked} can't be stored (Files:BlockedExtensions).");
        }
        var limit = options.LimitFor(row.Purpose);
        v.Check(row.SizeBytes <= limit, "sizeBytes", $"At most {limit / (1024.0 * 1024):0.#} MB for {EnumNames(row.Purpose)} files.");
        return Task.CompletedTask;
    }

    private static string EnumNames(FilePurpose purpose) => Data.EnumText.Of(purpose);
}
