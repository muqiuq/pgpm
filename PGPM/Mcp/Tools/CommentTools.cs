using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using PGPM.Audit;
using PGPM.Auth.Rights;
using PGPM.Comments;
using PGPM.Data;
using PGPM.Items;
using PGPM.Lib.Helper;
using PGPM.Sharing;
using static PGPM.Mcp.Tools.ToolArgs;

namespace PGPM.Mcp.Tools;

/// <summary>
/// The comment tools (doc 32 §4.6): <c>list_comments</c> – an item's comments the token's user is cleared for, newest first –,
/// <c>add_comment</c> with <i>report</i> access at the user's clearance unless a lower level is given, and <c>delete_comment</c> by
/// its author or a manager of the item. A comment above the user's clearance doesn't exist for them (§4.2): unknown, as a made-up
/// id. <c>get_item</c> counts them (<see cref="Count"/>).
/// </summary>
public static class CommentTools
{
    public const int MaxList = 50;

    public static IReadOnlyList<ToolSpec> All =>
    [
        new("list_comments", "List an item's comments",
            "The comments on an item you may read, newest first: text (Markdown), author, when, whether edited, confidentiality. " +
            "Only those at a level you are cleared for.",
            ToolArgs.Schema(
                Text("item", "The item: id or key (P-3)", required: true),
                Int("limit", "At most this many, newest first: 1 to 50 (default 20)")),
            null, Level.None, ToolKind.Read, ListAsync),
        new("add_comment", "Comment on an item",
            "Adds a comment (Markdown, 1 to 10,000 characters) to an item you have report access to. Its confidentiality is your " +
            "clearance (the highest level you may give) unless you give a lower level: 1 Normal, 2 Confidential, 3 Strictly " +
            "confidential. Only readers of the item cleared for the level see it.",
            ToolArgs.Schema(
                Text("item", "The item: id or key (P-3)", required: true),
                Text("text", "The comment: Markdown, 1 to 10,000 characters", required: true),
                Int("level", "Confidentiality: 1 Normal, 2 Confidential, 3 Strictly confidential – default and at most your clearance")),
            null, Level.None, ToolKind.Write, AddAsync)
        {
            AuditEvents = [AuditEvents.McpItemUpdated],
        },
        new("delete_comment", "Delete a comment",
            "Deletes a comment: your own, or any on an item you manage.",
            ToolArgs.Schema(Text("comment", "The comment's id (list_comments)", required: true)),
            null, Level.None, ToolKind.Write, DeleteAsync)
        {
            AuditEvents = [AuditEvents.McpItemUpdated],
        },
    ];

    /// <summary><c>get_item</c>'s <c>comments</c>: how many the token's user sees.</summary>
    public static readonly ItemDetailPart Count = new("comments", async (item, ctx, db, ct) =>
        JsonValue.Create(await CommentRules.Visible(db.Comments.AsNoTracking(), ctx.Viewer, ctx.Access(db))
            .CountAsync(c => c.ItemId == item.Id && !c.Deleted, ct)));

    private static async Task<object> ListAsync(JsonElement args, ToolContext ctx, PgpmDbContext db, CancellationToken ct)
    {
        var item = await ItemViews.FindAsync(TextOf(args, "item", 1, 64), ctx, db, ct);
        var limit = Math.Clamp(OptionalInt(args, "limit") ?? 20, 1, MaxList);
        var visible = CommentRules.Visible(db.Comments.AsNoTracking(), ctx.Viewer, ctx.Access(db)).Where(c => c.ItemId == item.Id && !c.Deleted);
        var total = await visible.CountAsync(ct);
        var comments = await visible.OrderByDescending(c => c.CreatedAt).ThenByDescending(c => c.Id).Take(limit).ToListAsync(ct);
        ctx.Summary = $"{total} comments on {ItemViews.KeyOf(item)}";
        ctx.Target("item", item.Id, item.Title);
        return new { item = ItemViews.KeyOf(item), total, comments = await ViewsAsync(comments, db, ct) };
    }

    private static async Task<object> AddAsync(JsonElement args, ToolContext ctx, PgpmDbContext db, CancellationToken ct)
    {
        var item = await ItemViews.FindAsync(TextOf(args, "item", 1, 64), ctx, db, ct);
        var level = OptionalInt(args, "level") ?? ctx.Viewer.Clearance;
        if (level < Confidentiality.Normal || level > ctx.Viewer.Clearance)
        {
            throw ToolException.Invalid($"level is 1 to your clearance ({ctx.Viewer.Clearance}).");
        }
        var row = new JsonObject
        {
            ["itemId"] = item.Id.ToString(),
            ["body"] = TextOf(args, "text", 1, CommentRules.MaxBody),
            ["level"] = level,
        };
        var id = await ctx.WriteAsync(db, write => ToolWrites.InsertAsync(write, "comments", row, Ids.New(), ct), ct);
        ctx.Summary = $"commented on {ItemViews.KeyOf(item)}";
        ctx.Target("item", item.Id, item.Title);
        var comment = await db.Comments.AsNoTracking().SingleAsync(c => c.Id == id, ct);
        return new { message = $"Commented on {ItemViews.KeyOf(item)} ({Confidentiality.Name(comment.Level)})", comment = (await ViewsAsync([comment], db, ct))[0] };
    }

    private static async Task<object> DeleteAsync(JsonElement args, ToolContext ctx, PgpmDbContext db, CancellationToken ct)
    {
        if (!Guid.TryParse(TextOf(args, "comment", 1, 64), out var id))
        {
            throw ToolException.Invalid("comment is a comment's id (list_comments).");
        }
        // §4.2 #7: one the user may not see is unknown, as a made-up id.
        var found = await CommentRules.Visible(db.Comments.AsNoTracking(), ctx.Viewer, ctx.Access(db)).FirstOrDefaultAsync(c => c.Id == id && !c.Deleted, ct)
            ?? throw ToolException.NotFound("comment (list_comments)");
        var item = await db.Items.AsNoTracking().SingleAsync(i => i.Id == found.ItemId, ct);
        await ctx.WriteAsync(db, async write =>
        {
            var row = await write.Db.Comments.AsNoTracking().SingleAsync(c => c.Id == found.Id, ct);
            return await ToolWrites.DeleteAsync(write, "comments", row, ct);
        }, ct);
        ctx.Summary = $"deleted a comment on {ItemViews.KeyOf(item)}";
        ctx.Target("item", item.Id, item.Title);
        return new { message = $"Deleted the comment on {ItemViews.KeyOf(item)}" };
    }

    private static async Task<List<JsonObject>> ViewsAsync(IReadOnlyList<CommentEntity> comments, PgpmDbContext db, CancellationToken ct)
    {
        var names = await ItemViews.NamesAsync(db, comments.Select(c => c.CreatedBy), ct);
        return [.. comments.Select(c => new JsonObject
        {
            ["id"] = c.Id.ToString(),
            ["text"] = c.Body,
            ["author"] = c.CreatedBy is { } by ? names.GetValueOrDefault(by) : null,
            ["at"] = c.CreatedAt,
            ["edited"] = c.EditedAt,
            ["level"] = Confidentiality.Name(c.Level),
        })];
    }
}
