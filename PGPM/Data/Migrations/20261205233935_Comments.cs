using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PGPM.Data.Migrations
{
    /// <summary>
    /// Comments (doc 32 §4.3): the table <c>comments</c>, the eviction kind <c>comment</c>, and a level on <c>person_refs</c>
    /// (§4.2 #6) – an author ref from a confidential row is visible only to readers cleared for it. The backfill gives the author
    /// refs of existing status reports their level: a person whose only changes on an item were reports above <i>Normal</i> (and
    /// their files) is no longer on the devices of the item's readers below that level.
    /// </summary>
    public partial class Comments : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "ck_sync_evictions_root_kind",
                table: "sync_evictions");

            migrationBuilder.DropIndex(
                name: "ix_person_refs_reason",
                table: "person_refs");

            migrationBuilder.AddColumn<short>(
                name: "level",
                table: "person_refs",
                type: "smallint",
                nullable: false,
                defaultValue: (short)1);

            migrationBuilder.Sql("""
                UPDATE person_refs r SET level = s.level
                FROM (
                    SELECT r2.id, MIN(CASE
                        WHEN c.entity = 'status_reports' THEN COALESCE(sr.level, 1)
                        WHEN c.entity = 'files' AND f.report_id IS NOT NULL THEN COALESCE(fr.level, 1)
                        ELSE 1 END) AS level
                    FROM person_refs r2
                    JOIN persons p ON p.id = r2.person_id AND p.user_id IS NOT NULL
                    JOIN change_log c ON c.item_id = r2.item_id AND c.user_id = p.user_id
                    LEFT JOIN status_reports sr ON c.entity = 'status_reports' AND sr.id = c.entity_id
                    LEFT JOIN files f ON c.entity = 'files' AND f.id = c.entity_id
                    LEFT JOIN status_reports fr ON fr.id = f.report_id
                    WHERE r2.kind = 'author' AND r2.item_id IS NOT NULL AND r2.section_id IS NULL
                    GROUP BY r2.id
                ) s
                WHERE r.id = s.id AND s.level > 1;
                """);

            migrationBuilder.CreateTable(
                name: "comments",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    item_id = table.Column<Guid>(type: "uuid", nullable: false),
                    body = table.Column<string>(type: "text", nullable: false),
                    level = table.Column<short>(type: "smallint", nullable: false, defaultValue: (short)1),
                    edited_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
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
                    table.PrimaryKey("pk_comments", x => x.id);
                    table.CheckConstraint("ck_comments_body", "char_length(body) BETWEEN 1 AND 10000");
                    table.CheckConstraint("ck_comments_level", "level BETWEEN 1 AND 3");
                    table.ForeignKey(
                        name: "fk_comments_items_item_id",
                        column: x => x.item_id,
                        principalTable: "items",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.AddCheckConstraint(
                name: "ck_sync_evictions_root_kind",
                table: "sync_evictions",
                sql: "root_kind IN ('item', 'map', 'report', 'app', 'comment')");

            migrationBuilder.CreateIndex(
                name: "ix_person_refs_reason",
                table: "person_refs",
                columns: new[] { "person_id", "kind", "item_id", "map_id", "section_id", "user_id", "level" },
                unique: true)
                .Annotation("Npgsql:NullsDistinct", false);

            migrationBuilder.CreateIndex(
                name: "ix_comments_delete_batch_id",
                table: "comments",
                column: "delete_batch_id",
                filter: "delete_batch_id IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "ix_comments_item_id_created_at",
                table: "comments",
                columns: new[] { "item_id", "created_at" });

            migrationBuilder.CreateIndex(
                name: "ix_comments_seq",
                table: "comments",
                column: "seq",
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "comments");

            migrationBuilder.DropCheckConstraint(
                name: "ck_sync_evictions_root_kind",
                table: "sync_evictions");

            migrationBuilder.DropIndex(
                name: "ix_person_refs_reason",
                table: "person_refs");

            migrationBuilder.Sql("""
                DELETE FROM person_refs a USING person_refs b
                WHERE a.person_id = b.person_id AND a.kind = b.kind AND a.item_id IS NOT DISTINCT FROM b.item_id
                    AND a.map_id IS NOT DISTINCT FROM b.map_id AND a.section_id IS NOT DISTINCT FROM b.section_id
                    AND a.user_id IS NOT DISTINCT FROM b.user_id AND a.level > b.level;
                """);

            migrationBuilder.DropColumn(
                name: "level",
                table: "person_refs");

            migrationBuilder.AddCheckConstraint(
                name: "ck_sync_evictions_root_kind",
                table: "sync_evictions",
                sql: "root_kind IN ('item', 'map', 'report', 'app')");

            migrationBuilder.CreateIndex(
                name: "ix_person_refs_reason",
                table: "person_refs",
                columns: new[] { "person_id", "kind", "item_id", "map_id", "section_id", "user_id" },
                unique: true)
                .Annotation("Npgsql:NullsDistinct", false);
        }
    }
}
