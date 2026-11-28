using Microsoft.EntityFrameworkCore;
using PGPM.Config;
using PGPM.Items;
using PGPM.Persons;
using PGPM.Requests;

namespace PGPM.Data;

/// <summary>
/// Form requests (doc 17 §3): <c>form_requests</c> [S], below an item (cascading, like its values), naming a section (restrict:
/// sections are archived, never deleted) and a person (cascading, like an assignment).
/// </summary>
public partial class PgpmDbContext
{
    public DbSet<FormRequestEntity> FormRequests => Set<FormRequestEntity>();

    private static void ConfigureRequests(ModelBuilder b) =>
        b.Entity<FormRequestEntity>(e =>
        {
            e.ToTable("form_requests", t =>
            {
                EnumCheck<FormRequestState>(t, "form_requests", "state");
                EnumCheck<FormRequestEnding>(t, "form_requests", "ended_why");
                t.HasCheckConstraint("ck_form_requests_message", "message IS NULL OR char_length(message) BETWEEN 1 AND 1000");
                t.HasCheckConstraint("ck_form_requests_revision", "revision IS NULL OR revision > 0");
            });
            e.Property(r => r.SubmittedValues).HasColumnType("jsonb");
            e.HasOne<ItemEntity>().WithMany().HasForeignKey(r => r.ItemId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne<SectionEntity>().WithMany().HasForeignKey(r => r.SectionId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne<PersonEntity>().WithMany().HasForeignKey(r => r.PersonId).OnDelete(DeleteBehavior.Cascade);
            // One open request per item, section and person (a second insert edits it).
            e.HasIndex(r => new { r.ItemId, r.SectionId, r.PersonId }).IsUnique().HasFilter("state = 'open' AND NOT deleted")
                .HasDatabaseName("ix_form_requests_open");
            // A person's requests (My work, the endings), a section's (its level or groups changed).
            e.HasIndex(r => r.PersonId);
            e.HasIndex(r => r.SectionId);
            Synced(e);
        });
}
