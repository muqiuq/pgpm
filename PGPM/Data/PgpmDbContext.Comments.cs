using Microsoft.EntityFrameworkCore;
using PGPM.Comments;
using PGPM.Items;

namespace PGPM.Data;

/// <summary>Comments (doc 32 §4.3): <c>comments</c> [S] below items, cascading with their item.</summary>
public partial class PgpmDbContext
{
    public DbSet<CommentEntity> Comments => Set<CommentEntity>();

    private static void ConfigureComments(ModelBuilder b) =>
        b.Entity<CommentEntity>(e =>
        {
            e.ToTable("comments", t =>
            {
                t.HasCheckConstraint("ck_comments_body", "char_length(body) BETWEEN 1 AND 10000");
                t.HasCheckConstraint("ck_comments_level", "level BETWEEN 1 AND 3");
            });
            e.Property(c => c.Level).HasDefaultValue(Sharing.Confidentiality.Normal);
            e.HasOne<ItemEntity>().WithMany().HasForeignKey(c => c.ItemId).OnDelete(DeleteBehavior.Cascade);
            // An item's comments in their order (the panel's newest, the tab's thread).
            e.HasIndex(c => new { c.ItemId, c.CreatedAt });
            Synced(e);
        });
}
