using System;
using System.Collections.Generic;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PGPM.Data.Migrations
{
    /// <inheritdoc />
    public partial class ReportReviews : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<List<Guid>>(
                name: "accepted_criteria",
                table: "status_reports",
                type: "uuid[]",
                nullable: false,
                defaultValueSql: "'{}'");

            migrationBuilder.AddColumn<List<Guid>>(
                name: "accepted_milestones",
                table: "status_reports",
                type: "uuid[]",
                nullable: false,
                defaultValueSql: "'{}'");

            migrationBuilder.AddColumn<string>(
                name: "review_note",
                table: "status_reports",
                type: "text",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "review_state",
                table: "status_reports",
                type: "text",
                nullable: false,
                defaultValue: "pending");

            migrationBuilder.AddColumn<DateTime>(
                name: "reviewed_at",
                table: "status_reports",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "reviewed_by",
                table: "status_reports",
                type: "uuid",
                nullable: true);

            // doc 21 decision #12: the reports written before reviews existed count as reviewed – by nobody, when last changed –,
            // and what they completed was applied when they were written (doc 20 §4.4): it is what their review accepted. Devices
            // keep their rows: a row without reviewState is a reviewed one there (local/reports.ts).
            migrationBuilder.Sql("""
                UPDATE status_reports
                SET review_state = 'reviewed', reviewed_at = updated_at,
                    accepted_milestones = completes_milestones, accepted_criteria = meets_criteria
                """);

            migrationBuilder.CreateIndex(
                name: "ix_status_reports_to_review",
                table: "status_reports",
                column: "item_id",
                filter: "review_state = 'pending' AND NOT deleted");

            migrationBuilder.AddCheckConstraint(
                name: "ck_status_reports_accepted_criteria",
                table: "status_reports",
                sql: "cardinality(accepted_criteria) <= 200");

            migrationBuilder.AddCheckConstraint(
                name: "ck_status_reports_accepted_milestones",
                table: "status_reports",
                sql: "cardinality(accepted_milestones) <= 50");

            migrationBuilder.AddCheckConstraint(
                name: "ck_status_reports_review_note",
                table: "status_reports",
                sql: "review_note IS NULL OR char_length(review_note) BETWEEN 1 AND 2000");

            migrationBuilder.AddCheckConstraint(
                name: "ck_status_reports_review_state",
                table: "status_reports",
                sql: "review_state IN ('pending', 'reviewed')");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "ix_status_reports_to_review",
                table: "status_reports");

            migrationBuilder.DropCheckConstraint(
                name: "ck_status_reports_accepted_criteria",
                table: "status_reports");

            migrationBuilder.DropCheckConstraint(
                name: "ck_status_reports_accepted_milestones",
                table: "status_reports");

            migrationBuilder.DropCheckConstraint(
                name: "ck_status_reports_review_note",
                table: "status_reports");

            migrationBuilder.DropCheckConstraint(
                name: "ck_status_reports_review_state",
                table: "status_reports");

            migrationBuilder.DropColumn(
                name: "accepted_criteria",
                table: "status_reports");

            migrationBuilder.DropColumn(
                name: "accepted_milestones",
                table: "status_reports");

            migrationBuilder.DropColumn(
                name: "review_note",
                table: "status_reports");

            migrationBuilder.DropColumn(
                name: "review_state",
                table: "status_reports");

            migrationBuilder.DropColumn(
                name: "reviewed_at",
                table: "status_reports");

            migrationBuilder.DropColumn(
                name: "reviewed_by",
                table: "status_reports");
        }
    }
}
