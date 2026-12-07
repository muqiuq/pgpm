using Microsoft.EntityFrameworkCore;
using PGPM.Auth;
using PGPM.Auth.Rights;
using PGPM.Items;
using PGPM.Maps;

namespace PGPM.Data;

public sealed class DefaultShare
{
    public Guid GroupId { get; set; }
    public Area Area { get; set; }
    public ItemAccess Access { get; set; }
}

public sealed class DirectShare
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public Guid? ItemId { get; set; }
    public Guid? MapId { get; set; }
    public ItemAccess Access { get; set; }
}

/// <summary>The common projection over the three independently keyed object tables.</summary>
public sealed class ShareObject
{
    public required string Kind { get; set; }
    public Guid Id { get; set; }
    public Area Area { get; set; }
    public required string Name { get; set; }
    public string? Key { get; set; }
    public bool Deleted { get; set; }

    /// <summary>An item below another (doc 32 §6): its topmost ancestor, whose grants it has; null for everything else.</summary>
    public Guid? RootId { get; set; }
}

/// <summary>One reason for access. Roles keep the person id even before their account is linked.</summary>
public sealed class ObjectGrant
{
    public required string Kind { get; set; }
    public Guid ObjectId { get; set; }
    public Guid? UserId { get; set; }
    public Guid? GroupId { get; set; }
    public Guid? PersonId { get; set; }
    public required string Source { get; set; }
    public required string Label { get; set; }
    public ItemAccess Access { get; set; }
}

public partial class PgpmDbContext
{
    public DbSet<DefaultShare> DefaultShares => Set<DefaultShare>();
    public DbSet<DirectShare> DirectShares => Set<DirectShare>();
    public DbSet<ShareObject> ShareObjects => Set<ShareObject>();
    public DbSet<ObjectGrant> ObjectGrants => Set<ObjectGrant>();

    private static void ConfigureSharing(ModelBuilder model)
    {
        model.Entity<DefaultShare>(e =>
        {
            e.ToTable("default_shares", t =>
            {
                t.HasCheckConstraint("ck_default_shares_area", "area IN ('notes','ideas','leads','projects','initiatives','tasks','meetings','maps','apps')");
                t.HasCheckConstraint("ck_default_shares_access", "access IN ('read','edit','manage') OR (access = 'report' AND area NOT IN ('maps','apps'))");
            });
            e.HasKey(s => new { s.GroupId, s.Area });
            e.HasOne<GroupEntity>().WithMany().HasForeignKey(s => s.GroupId);
        });
        model.Entity<DirectShare>(e =>
        {
            e.ToTable("direct_shares", t =>
            {
                t.HasCheckConstraint("ck_direct_shares_object", "num_nonnulls(item_id, map_id) = 1");
                t.HasCheckConstraint("ck_direct_shares_access", "access IN ('read','edit','manage') OR (access = 'report' AND item_id IS NOT NULL)");
            });
            e.HasKey(s => s.Id);
            e.HasOne<UserEntity>().WithMany().HasForeignKey(s => s.UserId);
            e.HasOne<ItemEntity>().WithMany().HasForeignKey(s => s.ItemId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne<MapEntity>().WithMany().HasForeignKey(s => s.MapId).OnDelete(DeleteBehavior.Cascade);
            e.HasIndex(s => new { s.ItemId, s.UserId }).IsUnique().HasFilter("item_id IS NOT NULL");
            e.HasIndex(s => new { s.MapId, s.UserId }).IsUnique().HasFilter("map_id IS NOT NULL");
        });
        model.Entity<ShareObject>().HasNoKey().ToView("share_objects");
        model.Entity<ObjectGrant>().HasNoKey().ToView("object_grants");
    }
}
