using Microsoft.EntityFrameworkCore;
using PGPM.Auth;
using PGPM.Config;
using PGPM.Initiatives;
using PGPM.Items;

namespace PGPM.Data;

/// <summary>
/// Initiatives (doc 20 §6.9): the forms [S, ro] with their fields, <i>goes to</i> shares and <i>available to</i> groups, and an
/// initiative's form (<c>items.initiative_form_id</c>, set exactly for initiatives). A form's children cascade with it (and with
/// their field or group); a form an initiative was submitted with is never deleted (restrict), only archived.
/// </summary>
public partial class PgpmDbContext
{
    public DbSet<InitiativeFormEntity> InitiativeForms => Set<InitiativeFormEntity>();

    public DbSet<InitiativeFormFieldEntity> InitiativeFormFields => Set<InitiativeFormFieldEntity>();

    public DbSet<InitiativeFormShareEntity> InitiativeFormShares => Set<InitiativeFormShareEntity>();

    public DbSet<InitiativeFormGroupEntity> InitiativeFormGroups => Set<InitiativeFormGroupEntity>();

    private static void ConfigureInitiatives(ModelBuilder b)
    {
        b.Entity<InitiativeFormEntity>(e =>
        {
            e.ToTable("initiative_forms", t =>
            {
                t.HasCheckConstraint("ck_initiative_forms_name", "char_length(name) BETWEEN 1 AND 100");
                t.HasCheckConstraint("ck_initiative_forms_intro", "intro IS NULL OR char_length(intro) <= 2000");
                t.HasCheckConstraint("ck_initiative_forms_title_label", "title_label IS NULL OR char_length(title_label) BETWEEN 1 AND 100");
                t.HasCheckConstraint("ck_initiative_forms_description_label",
                    "description_label IS NULL OR char_length(description_label) BETWEEN 1 AND 100");
            });
            e.HasOne<StatusEntity>().WithMany().HasForeignKey(f => f.DefaultStatusId).OnDelete(DeleteBehavior.Restrict);
            e.HasIndex(f => f.DefaultStatusId);
            e.HasIndex(f => f.Name).IsUnique().HasFilter("NOT is_archived AND NOT deleted");
            Synced(e);
        });
        b.Entity<InitiativeFormFieldEntity>(e =>
        {
            e.ToTable("initiative_form_fields", t =>
            {
                EnumCheck<InitiativeFieldMode>(t, "initiative_form_fields", "mode");
                t.HasCheckConstraint("ck_initiative_form_fields_preset", "(mode = 'preset') = (preset_value IS NOT NULL)");
            });
            e.Property(f => f.PresetValue).HasColumnType("jsonb");
            e.HasOne<InitiativeFormEntity>().WithMany().HasForeignKey(f => f.FormId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne<FieldDefinitionEntity>().WithMany().HasForeignKey(f => f.FieldId).OnDelete(DeleteBehavior.Cascade);
            e.HasIndex(f => new { f.FormId, f.FieldId }).IsUnique().HasFilter("NOT deleted");
            e.HasIndex(f => f.FieldId);
            Synced(e);
        });
        b.Entity<InitiativeFormShareEntity>(e =>
        {
            e.ToTable("initiative_form_shares", t => EnumCheck<ItemAccess>(t, "initiative_form_shares", "access",
                [ItemAccess.Read, ItemAccess.Report, ItemAccess.Edit, ItemAccess.Manage]));
            e.HasOne<InitiativeFormEntity>().WithMany().HasForeignKey(s => s.FormId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne<GroupEntity>().WithMany().HasForeignKey(s => s.GroupId).OnDelete(DeleteBehavior.Cascade);
            e.HasIndex(s => new { s.FormId, s.GroupId }).IsUnique().HasFilter("NOT deleted");
            e.HasIndex(s => s.GroupId);
            Synced(e);
        });
        b.Entity<InitiativeFormGroupEntity>(e =>
        {
            e.ToTable("initiative_form_groups");
            e.HasOne<InitiativeFormEntity>().WithMany().HasForeignKey(g => g.FormId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne<GroupEntity>().WithMany().HasForeignKey(g => g.GroupId).OnDelete(DeleteBehavior.Cascade);
            e.HasIndex(g => new { g.FormId, g.GroupId }).IsUnique().HasFilter("NOT deleted");
            e.HasIndex(g => g.GroupId);
            Synced(e);
        });
        // An initiative's form: exactly initiatives have one (doc 20 §6.9).
        b.Entity<ItemEntity>(e =>
        {
            e.ToTable("items", t => t.HasCheckConstraint("ck_items_initiative_form", "(type = 'initiative') = (initiative_form_id IS NOT NULL)"));
            e.HasOne<InitiativeFormEntity>().WithMany().HasForeignKey(i => i.InitiativeFormId).OnDelete(DeleteBehavior.Restrict);
            e.HasIndex(i => i.InitiativeFormId);
        });
    }
}
