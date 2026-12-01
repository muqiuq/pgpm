using Microsoft.EntityFrameworkCore;
using PGPM.Apps;
using PGPM.Items;

namespace PGPM.Data;

/// <summary>
/// Apps (docs/25 §7.1): the apps [S], their shares with a group or a single user [S, ro after creation], and their versions
/// (server-only). No foreign key to users from an app: it outlives its owner's account, as a map does.
/// </summary>
public partial class PgpmDbContext
{
    public DbSet<AppEntity> Apps => Set<AppEntity>();

    public DbSet<AppShareEntity> AppShares => Set<AppShareEntity>();

    public DbSet<AppVersionEntity> AppVersions => Set<AppVersionEntity>();

    private static void ConfigureApps(ModelBuilder b)
    {
        b.Entity<AppEntity>(e =>
        {
            e.ToTable("apps", t =>
            {
                t.HasCheckConstraint("ck_apps_name", "char_length(name) BETWEEN 1 AND 120");
                t.HasCheckConstraint("ck_apps_code", "char_length(code) <= 262144");
                t.HasCheckConstraint("ck_apps_flags", "write OR (NOT save_new AND NOT \"delete\")");
                EnumCheck<AppChangeVia>(t, "apps", "code_changed_via");
            });
            e.Property(a => a.Settings).HasColumnType("jsonb");
            e.HasIndex(a => a.OwnerUserId);
            Synced(e);
        });
        b.Entity<AppShareEntity>(e =>
        {
            e.ToTable("app_shares", t =>
            {
                EnumCheck(t, "app_shares", "access", [ItemAccess.Read, ItemAccess.Edit, ItemAccess.Manage]);
                t.HasCheckConstraint("ck_app_shares_target", "(group_id IS NULL) <> (user_id IS NULL)");
            });
            e.HasOne<AppEntity>().WithMany().HasForeignKey(s => s.AppId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne<Auth.GroupEntity>().WithMany().HasForeignKey(s => s.GroupId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne<Auth.UserEntity>().WithMany().HasForeignKey(s => s.UserId).OnDelete(DeleteBehavior.Cascade);
            e.HasIndex(s => new { s.AppId, s.GroupId }).IsUnique().HasFilter("NOT deleted AND group_id IS NOT NULL");
            e.HasIndex(s => new { s.AppId, s.UserId }).IsUnique().HasFilter("NOT deleted AND user_id IS NOT NULL");
            e.HasIndex(s => new { s.GroupId, s.AppId }).HasFilter("NOT deleted AND group_id IS NOT NULL");
            e.HasIndex(s => new { s.UserId, s.AppId }).HasFilter("NOT deleted AND user_id IS NOT NULL");
            Synced(e);
        });
        b.Entity<AppVersionEntity>(e =>
        {
            e.ToTable("app_versions", t => EnumCheck<AppChangeVia>(t, "app_versions", "source"));
            e.Property(v => v.Flags).HasColumnType("jsonb");
            e.HasOne<AppEntity>().WithMany().HasForeignKey(v => v.AppId).OnDelete(DeleteBehavior.Cascade);
            e.HasIndex(v => new { v.AppId, v.N }).IsUnique();
        });
    }
}
