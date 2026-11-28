using System;
using System.Collections.Generic;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PGPM.Data.Migrations
{
    /// <inheritdoc />
    public partial class StatusReports : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "ck_sync_evictions_root_kind",
                table: "sync_evictions");

            migrationBuilder.AddColumn<Guid>(
                name: "report_id",
                table: "files",
                type: "uuid",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "report_types",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    name = table.Column<string>(type: "text", nullable: false),
                    description = table.Column<string>(type: "text", nullable: true),
                    icon = table.Column<string>(type: "text", nullable: true),
                    color = table.Column<string>(type: "text", nullable: false),
                    applies_to = table.Column<List<string>>(type: "text[]", nullable: false),
                    needs_attention = table.Column<bool>(type: "boolean", nullable: false),
                    body_template = table.Column<string>(type: "text", nullable: true),
                    sort_order = table.Column<int>(type: "integer", nullable: false),
                    is_archived = table.Column<bool>(type: "boolean", nullable: false),
                    seq = table.Column<long>(type: "bigint", nullable: false),
                    rev = table.Column<int>(type: "integer", nullable: false),
                    deleted = table.Column<bool>(type: "boolean", nullable: false),
                    delete_batch_id = table.Column<Guid>(type: "uuid", nullable: true),
                    created_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    created_by = table.Column<Guid>(type: "uuid", nullable: true),
                    updated_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    updated_by = table.Column<Guid>(type: "uuid", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_report_types", x => x.id);
                    table.CheckConstraint("ck_report_types_applies_to", "cardinality(applies_to) > 0 AND applies_to <@ ARRAY['idea', 'lead', 'project']::text[]");
                    table.CheckConstraint("ck_report_types_body_template", "body_template IS NULL OR char_length(body_template) <= 10000");
                    table.CheckConstraint("ck_report_types_description", "description IS NULL OR char_length(description) <= 500");
                    table.CheckConstraint("ck_report_types_name", "char_length(name) BETWEEN 1 AND 100");
                });

            migrationBuilder.CreateTable(
                name: "status_reports",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    item_id = table.Column<Guid>(type: "uuid", nullable: false),
                    type_id = table.Column<Guid>(type: "uuid", nullable: false),
                    title = table.Column<string>(type: "text", nullable: false),
                    summary = table.Column<string>(type: "text", nullable: false),
                    body = table.Column<string>(type: "text", nullable: true),
                    occurred_on = table.Column<DateOnly>(type: "date", nullable: false),
                    level = table.Column<short>(type: "smallint", nullable: false, defaultValue: (short)1),
                    status_line = table.Column<string>(type: "text", nullable: true),
                    seq = table.Column<long>(type: "bigint", nullable: false),
                    rev = table.Column<int>(type: "integer", nullable: false),
                    deleted = table.Column<bool>(type: "boolean", nullable: false),
                    delete_batch_id = table.Column<Guid>(type: "uuid", nullable: true),
                    created_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    created_by = table.Column<Guid>(type: "uuid", nullable: true),
                    updated_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    updated_by = table.Column<Guid>(type: "uuid", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_status_reports", x => x.id);
                    table.CheckConstraint("ck_status_reports_level", "level BETWEEN 1 AND 3");
                    table.CheckConstraint("ck_status_reports_status_line", "status_line IS NULL OR char_length(status_line) BETWEEN 1 AND 200");
                    table.CheckConstraint("ck_status_reports_summary", "char_length(summary) BETWEEN 1 AND 500");
                    table.CheckConstraint("ck_status_reports_title", "char_length(title) BETWEEN 1 AND 200");
                    table.ForeignKey(
                        name: "fk_status_reports_items_item_id",
                        column: x => x.item_id,
                        principalTable: "items",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "fk_status_reports_report_types_type_id",
                        column: x => x.type_id,
                        principalTable: "report_types",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.AddCheckConstraint(
                name: "ck_sync_evictions_root_kind",
                table: "sync_evictions",
                sql: "root_kind IN ('item', 'map', 'report')");

            migrationBuilder.CreateIndex(
                name: "ix_files_report_id",
                table: "files",
                column: "report_id");

            migrationBuilder.AddCheckConstraint(
                name: "ck_files_report",
                table: "files",
                sql: "report_id IS NULL OR (item_id IS NOT NULL AND section_id IS NULL AND purpose IN ('attachment', 'embedded'))");

            migrationBuilder.CreateIndex(
                name: "ix_report_types_delete_batch_id",
                table: "report_types",
                column: "delete_batch_id",
                filter: "delete_batch_id IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "ix_report_types_name",
                table: "report_types",
                column: "name",
                unique: true,
                filter: "NOT is_archived AND NOT deleted");

            migrationBuilder.CreateIndex(
                name: "ix_report_types_seq",
                table: "report_types",
                column: "seq",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_status_reports_delete_batch_id",
                table: "status_reports",
                column: "delete_batch_id",
                filter: "delete_batch_id IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "ix_status_reports_item_id_occurred_on",
                table: "status_reports",
                columns: new[] { "item_id", "occurred_on" },
                descending: new[] { false, true });

            migrationBuilder.CreateIndex(
                name: "ix_status_reports_seq",
                table: "status_reports",
                column: "seq",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_status_reports_type_id",
                table: "status_reports",
                column: "type_id");

            migrationBuilder.AddForeignKey(
                name: "fk_files_status_reports_report_id",
                table: "files",
                column: "report_id",
                principalTable: "status_reports",
                principalColumn: "id",
                onDelete: ReferentialAction.Cascade);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "fk_files_status_reports_report_id",
                table: "files");

            migrationBuilder.DropTable(
                name: "status_reports");

            migrationBuilder.DropTable(
                name: "report_types");

            migrationBuilder.DropCheckConstraint(
                name: "ck_sync_evictions_root_kind",
                table: "sync_evictions");

            migrationBuilder.DropIndex(
                name: "ix_files_report_id",
                table: "files");

            migrationBuilder.DropCheckConstraint(
                name: "ck_files_report",
                table: "files");

            migrationBuilder.DropColumn(
                name: "report_id",
                table: "files");

            migrationBuilder.AddCheckConstraint(
                name: "ck_sync_evictions_root_kind",
                table: "sync_evictions",
                sql: "root_kind IN ('item', 'map')");
        }
    }
}
