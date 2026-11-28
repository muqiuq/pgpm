using Microsoft.EntityFrameworkCore;
using PGPM.Files;
using PGPM.Items;
using PGPM.Reports;

namespace PGPM.Data;

/// <summary>
/// Status reports (doc 16 §3): <c>report_types</c> [S, ro], <c>status_reports</c> [S] below items, and the report a file belongs
/// to (<c>files.report_id</c>). A report cascades with its item; a type in use is never deleted (restrict).
/// </summary>
public partial class PgpmDbContext
{
    public DbSet<ReportTypeEntity> ReportTypes => Set<ReportTypeEntity>();

    public DbSet<StatusReportEntity> StatusReports => Set<StatusReportEntity>();

    private static void ConfigureReports(ModelBuilder b)
    {
        b.Entity<ReportTypeEntity>(e =>
        {
            e.ToTable("report_types", t =>
            {
                t.HasCheckConstraint("ck_report_types_applies_to",
                    "cardinality(applies_to) > 0 AND applies_to <@ ARRAY['idea', 'lead', 'project']::text[]");
                t.HasCheckConstraint("ck_report_types_name", "char_length(name) BETWEEN 1 AND 100");
                t.HasCheckConstraint("ck_report_types_description", "description IS NULL OR char_length(description) <= 500");
                t.HasCheckConstraint("ck_report_types_body_template", "body_template IS NULL OR char_length(body_template) <= 10000");
            });
            e.HasIndex(r => r.Name).IsUnique().HasFilter("NOT is_archived AND NOT deleted");
            Synced(e);
        });
        b.Entity<StatusReportEntity>(e =>
        {
            e.ToTable("status_reports", t =>
            {
                t.HasCheckConstraint("ck_status_reports_title", "char_length(title) BETWEEN 1 AND 200");
                t.HasCheckConstraint("ck_status_reports_summary", "char_length(summary) BETWEEN 1 AND 500");
                t.HasCheckConstraint("ck_status_reports_level", "level BETWEEN 1 AND 3");
                t.HasCheckConstraint("ck_status_reports_status_line", "status_line IS NULL OR char_length(status_line) BETWEEN 1 AND 200");
            });
            e.Property(r => r.Level).HasDefaultValue(Sharing.Confidentiality.Normal);
            e.HasOne<ItemEntity>().WithMany().HasForeignKey(r => r.ItemId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne<ReportTypeEntity>().WithMany().HasForeignKey(r => r.TypeId).OnDelete(DeleteBehavior.Restrict);
            // An item's reports, newest first (the tab, the last report).
            e.HasIndex(r => new { r.ItemId, r.OccurredOn }).IsDescending(false, true);
            e.HasIndex(r => r.TypeId);
            Synced(e);
        });
        // A report's attachments and embedded images (doc 16 §3): of the report's item, never a section's.
        b.Entity<FileEntity>(e =>
        {
            e.ToTable("files", t => t.HasCheckConstraint("ck_files_report",
                "report_id IS NULL OR (item_id IS NOT NULL AND section_id IS NULL AND purpose IN ('attachment', 'embedded'))"));
            e.HasOne<StatusReportEntity>().WithMany().HasForeignKey(f => f.ReportId).OnDelete(DeleteBehavior.Cascade);
            e.HasIndex(f => f.ReportId);
        });
    }
}
