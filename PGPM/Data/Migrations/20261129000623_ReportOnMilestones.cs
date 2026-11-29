using System;
using System.Collections.Generic;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PGPM.Data.Migrations
{
    /// <inheritdoc />
    public partial class ReportOnMilestones : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<List<Guid>>(
                name: "completes_milestones",
                table: "status_reports",
                type: "uuid[]",
                nullable: false,
                defaultValueSql: "'{}'");

            migrationBuilder.AddColumn<List<Guid>>(
                name: "meets_criteria",
                table: "status_reports",
                type: "uuid[]",
                nullable: false,
                defaultValueSql: "'{}'");

            migrationBuilder.AddColumn<bool>(
                name: "for_milestones",
                table: "report_types",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddCheckConstraint(
                name: "ck_status_reports_completes_milestones",
                table: "status_reports",
                sql: "cardinality(completes_milestones) <= 50");

            migrationBuilder.AddCheckConstraint(
                name: "ck_status_reports_meets_criteria",
                table: "status_reports",
                sql: "cardinality(meets_criteria) <= 200");

            migrationBuilder.CreateIndex(
                name: "ix_report_types_for_milestones",
                table: "report_types",
                column: "for_milestones",
                unique: true,
                filter: "for_milestones AND NOT deleted");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "ck_status_reports_completes_milestones",
                table: "status_reports");

            migrationBuilder.DropCheckConstraint(
                name: "ck_status_reports_meets_criteria",
                table: "status_reports");

            migrationBuilder.DropIndex(
                name: "ix_report_types_for_milestones",
                table: "report_types");

            migrationBuilder.DropColumn(
                name: "completes_milestones",
                table: "status_reports");

            migrationBuilder.DropColumn(
                name: "meets_criteria",
                table: "status_reports");

            migrationBuilder.DropColumn(
                name: "for_milestones",
                table: "report_types");
        }
    }
}
