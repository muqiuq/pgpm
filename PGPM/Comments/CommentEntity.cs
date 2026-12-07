using PGPM.Sync;

namespace PGPM.Comments;

/// <summary>
/// A comment on an item (doc 32 §4.3 <c>comments</c>): Markdown with a confidentiality level of its own, seen only by readers of
/// the item cleared for the level – without a trace by everyone else (§4.2). Its author is <see cref="SyncedEntity.CreatedBy"/>.
/// </summary>
public sealed class CommentEntity : SyncedEntity
{
    public Guid ItemId { get; set; }

    /// <summary>Markdown, 1 to 10,000 characters.</summary>
    public string Body { get; set; } = "";

    /// <summary>1–3 (docs/14), at most the author's clearance on every change; new comments default to the author's clearance.</summary>
    public short Level { get; set; } = Sharing.Confidentiality.Normal;

    /// <summary>Set by the server when <see cref="Body"/> changes after the first save (<i>edited</i>).</summary>
    public DateTime? EditedAt { get; set; }
}
