using Microsoft.EntityFrameworkCore;
using PGPM.Auth;
using PGPM.Config;
using PGPM.Items;
using PGPM.Maps;
using PGPM.Persons;

namespace PGPM.Data;

/// <summary>
/// Why a person is on a device (docs/18 §4): <c>person_refs</c>, server only. Every reference cascades: a purged item, map,
/// section, person or a deleted user takes its refs along.
/// </summary>
public partial class PgpmDbContext
{
    public DbSet<PersonRefEntity> PersonRefs => Set<PersonRefEntity>();

    /// <summary>What a save changed that <see cref="PersonRefsInterceptor"/> maintains refs for after it.</summary>
    internal PersonRefChanges PersonRefChanges { get; } = new();

    private static void ConfigurePersonRefs(ModelBuilder b) =>
        b.Entity<PersonRefEntity>(e =>
        {
            e.ToTable("person_refs", t => EnumCheck<PersonRefKind>(t, "person_refs", "kind"));
            e.HasOne<PersonEntity>().WithMany().HasForeignKey(r => r.PersonId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne<ItemEntity>().WithMany().HasForeignKey(r => r.ItemId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne<MapEntity>().WithMany().HasForeignKey(r => r.MapId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne<SectionEntity>().WithMany().HasForeignKey(r => r.SectionId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne<UserEntity>().WithMany().HasForeignKey(r => r.UserId).OnDelete(DeleteBehavior.Cascade);
            // One row per reason; it also serves the lookup by person (Visible's EXISTS).
            e.Property(r => r.Level).HasDefaultValue(Sharing.Confidentiality.Normal);
            e.HasIndex(r => new { r.PersonId, r.Kind, r.ItemId, r.MapId, r.SectionId, r.UserId, r.Level }).IsUnique().AreNullsDistinct(false)
                .HasDatabaseName("ix_person_refs_reason");
            e.HasIndex(r => r.ItemId);
            e.HasIndex(r => r.MapId);
            e.HasIndex(r => r.UserId);
        });
}
