using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PGPM.Data.Migrations
{
    /// <inheritdoc />
    public partial class ConfidentialityLevels : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<short>(
                name: "level",
                table: "sections",
                type: "smallint",
                nullable: false,
                defaultValue: (short)1);

            migrationBuilder.AddColumn<short>(
                name: "clearance",
                table: "mcp_log",
                type: "smallint",
                nullable: false,
                defaultValue: (short)1);

            migrationBuilder.AddColumn<short>(
                name: "clearance",
                table: "groups",
                type: "smallint",
                nullable: false,
                defaultValue: (short)1);

            migrationBuilder.AddColumn<Guid>(
                name: "section_id",
                table: "files",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddCheckConstraint(
                name: "ck_sections_level",
                table: "sections",
                sql: "level BETWEEN 1 AND 3");

            migrationBuilder.AddCheckConstraint(
                name: "ck_mcp_log_clearance",
                table: "mcp_log",
                sql: "clearance BETWEEN 1 AND 3");

            migrationBuilder.AddCheckConstraint(
                name: "ck_groups_clearance",
                table: "groups",
                sql: "clearance BETWEEN 1 AND 3");

            migrationBuilder.CreateIndex(
                name: "ix_files_section_id",
                table: "files",
                column: "section_id");

            migrationBuilder.AddCheckConstraint(
                name: "ck_files_section",
                table: "files",
                sql: "section_id IS NULL OR (purpose = 'embedded' AND item_id IS NOT NULL)");

            migrationBuilder.AddForeignKey(
                name: "fk_files_sections_section_id",
                table: "files",
                column: "section_id",
                principalTable: "sections",
                principalColumn: "id",
                onDelete: ReferentialAction.Restrict);

            // hand-written: files.section_id backfill (docs/14 §2.6, gap 2). An embedded image belongs to the section of the
            // Markdown fields of its item that show it (/api/v1/files/{id}/…), when those are of one section only and neither
            // the item's description nor one of its milestones shows it too. Those rows get new seqs from the counter (the
            // devices that see them receive them again, now with sectionId), and the users who don't see such a section –
            // restricted by its groups; every level is Normal yet – reset: their devices hold the rows.
            migrationBuilder.Sql("""
                WITH refs AS (
                    SELECT f.id AS file_id, d.section_id
                    FROM files f
                    JOIN field_values v ON v.item_id = f.item_id AND NOT v.deleted AND jsonb_typeof(v.value) = 'string'
                    JOIN field_definitions d ON d.id = v.field_id AND d.type = 'markdown'
                    WHERE f.purpose = 'embedded' AND f.item_id IS NOT NULL AND f.section_id IS NULL
                      AND strpos(lower(v.value #>> '{}'), '/api/v1/files/' || f.id::text) > 0
                ), single AS (
                    SELECT file_id, (array_agg(DISTINCT section_id))[1] AS section_id FROM refs GROUP BY file_id HAVING count(DISTINCT section_id) = 1
                )
                UPDATE files f SET section_id = s.section_id
                FROM single s
                WHERE f.id = s.file_id
                  AND NOT EXISTS (SELECT 1 FROM items i WHERE i.id = f.item_id
                                  AND strpos(lower(coalesce(i.description, '')), '/api/v1/files/' || f.id::text) > 0)
                  AND NOT EXISTS (SELECT 1 FROM milestones m WHERE m.item_id = f.item_id AND NOT m.deleted
                                  AND strpos(lower(coalesce(m.description, '')), '/api/v1/files/' || f.id::text) > 0);
                WITH numbered AS (SELECT id, row_number() OVER (ORDER BY seq) AS n FROM files WHERE section_id IS NOT NULL)
                UPDATE files f SET seq = (SELECT value FROM sync_counter WHERE id = 1) + numbered.n FROM numbered WHERE f.id = numbered.id;
                UPDATE sync_counter SET value = value + (SELECT count(*) FROM files WHERE section_id IS NOT NULL) WHERE id = 1;
                UPDATE users u SET access_epoch = access_epoch + 1
                WHERE NOT u.is_admin AND EXISTS (
                    SELECT 1 FROM files f
                    WHERE f.section_id IS NOT NULL AND NOT f.deleted
                      AND EXISTS (SELECT 1 FROM section_groups g WHERE g.section_id = f.section_id AND g.access = 'view')
                      AND NOT EXISTS (SELECT 1 FROM section_groups g JOIN user_groups m ON m.group_id = g.group_id
                                      WHERE g.section_id = f.section_id AND m.user_id = u.id));
                """);
            // end hand-written
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "fk_files_sections_section_id",
                table: "files");

            migrationBuilder.DropCheckConstraint(
                name: "ck_sections_level",
                table: "sections");

            migrationBuilder.DropCheckConstraint(
                name: "ck_mcp_log_clearance",
                table: "mcp_log");

            migrationBuilder.DropCheckConstraint(
                name: "ck_groups_clearance",
                table: "groups");

            migrationBuilder.DropIndex(
                name: "ix_files_section_id",
                table: "files");

            migrationBuilder.DropCheckConstraint(
                name: "ck_files_section",
                table: "files");

            migrationBuilder.DropColumn(
                name: "level",
                table: "sections");

            migrationBuilder.DropColumn(
                name: "clearance",
                table: "mcp_log");

            migrationBuilder.DropColumn(
                name: "clearance",
                table: "groups");

            migrationBuilder.DropColumn(
                name: "section_id",
                table: "files");
        }
    }
}
