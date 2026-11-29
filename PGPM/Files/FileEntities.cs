using System.Text.Json.Serialization;
using PGPM.Sync;

namespace PGPM.Files;

/// <summary>
/// What a file is for (docs/02 §6 <c>files</c>): <c>embedded</c> = an image inserted into Markdown text; <c>map_video</c> = a
/// video element's upload (docs/13 §3), owned by its map like a map image; <c>map_file</c> = a file element's file of any type
/// (doc 21 §5), owned by its map, with the attachments' limit and served as they are.
/// </summary>
public enum FilePurpose
{
    [JsonStringEnumMemberName("attachment")] Attachment,
    [JsonStringEnumMemberName("cover")] Cover,
    [JsonStringEnumMemberName("map_image")] MapImage,
    [JsonStringEnumMemberName("embedded")] Embedded,
    [JsonStringEnumMemberName("map_video")] MapVideo,
    [JsonStringEnumMemberName("map_file")] MapFile,
}

/// <summary>A file's bytes: still to be uploaded, or stored.</summary>
public enum FileStatus
{
    [JsonStringEnumMemberName("pending")] Pending,
    [JsonStringEnumMemberName("available")] Available,
}

/// <summary>
/// A file's metadata (docs/02 §6 <c>files</c>) [S]: created by the client with <c>status: pending</c> (offline too), the
/// bytes come through <c>PUT /api/v1/files/{id}/chunks/{n}</c> and <c>POST …/commit</c>. Belongs to an item or a map; an
/// item's file may also belong to a section or a status report of it.
/// <see cref="StoragePath"/> and <see cref="UnreferencedSince"/> are the server's and never sent.
/// </summary>
public sealed class FileEntity : SyncedEntity
{
    public Guid? ItemId { get; set; }

    public Guid? MapId { get; set; }

    /// <summary>
    /// An <c>embedded</c> image of a Markdown field: the field's section (docs/14 §2.6, gap 2). The file is seen and downloaded
    /// only with the section.
    /// </summary>
    public Guid? SectionId { get; set; }

    /// <summary>
    /// A status report's attachment or embedded image (doc 16 §3): seen and downloaded only with the report (its level), added
    /// by whoever may change the report. <see cref="ItemId"/> stays the report's item (access, deletion, eviction).
    /// </summary>
    public Guid? ReportId { get; set; }

    public FilePurpose Purpose { get; set; }

    public string FileName { get; set; } = "";

    public string ContentType { get; set; } = "application/octet-stream";

    public long SizeBytes { get; set; }

    /// <summary>Lower-case hex of the stored bytes.</summary>
    public string Sha256 { get; set; } = "";

    public int? Width { get; set; }

    public int? Height { get; set; }

    /// <summary>≤ 32 KB WebP, made by the client.</summary>
    public byte[]? Thumbnail { get; set; }

    public FileStatus Status { get; set; }

    /// <summary><c>yyyy/MM/{id}-{slug}.{ext}</c> below Files:Path; files with the same bytes may share one.</summary>
    public string? StoragePath { get; set; }

    /// <summary>An embedded file no text of its item names, since (FileCleanupTask: deleted after 30 days).</summary>
    public DateTime? UnreferencedSince { get; set; }
}

/// <summary>A chunked upload in progress (docs/02 §6 <c>file_uploads</c>), server-only; removed on commit, stale after 24 h.</summary>
public sealed class FileUploadEntity
{
    public Guid FileId { get; set; }

    public Guid UserId { get; set; }

    public long ReceivedBytes { get; set; }

    /// <summary>The chunk the upload expects next (chunk 0 always starts over).</summary>
    public int NextChunk { get; set; }

    public DateTime StartedAt { get; set; }

    /// <summary>Below Files:Path/.tmp.</summary>
    public string TempPath { get; set; } = "";
}
