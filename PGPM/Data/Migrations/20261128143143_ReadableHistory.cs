using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PGPM.Data.Migrations
{
    /// <inheritdoc />
    public partial class ReadableHistory : Migration
    {
        // hand-written: the upgrade grant of History: View (docs/11 §2.5, decision #7)
        /// <summary>
        /// Every existing group with any <i>Create</i> right keeps seeing the History; the others (<i>Viewers</i>, groups without
        /// rights or with administration rights only) don't get it. Admins adjust afterwards.
        /// </summary>
        public const string GrantHistoryView = """
            INSERT INTO group_rights (group_id, area, level)
            SELECT DISTINCT group_id, 'history', 'view' FROM group_rights WHERE level = 'create'
            ON CONFLICT (group_id, area) DO NOTHING
            """;
        // end hand-written

        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "ck_group_rights_area",
                table: "group_rights");

            migrationBuilder.AddColumn<Guid>(
                name: "batch_id",
                table: "change_log",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddCheckConstraint(
                name: "ck_group_rights_area",
                table: "group_rights",
                sql: "area IN ('notes', 'ideas', 'leads', 'projects', 'maps', 'history', 'persons', 'configuration', 'directory', 'mcp', 'auditlog', 'system')");

            migrationBuilder.CreateIndex(
                name: "ix_change_log_item_id_batch_id",
                table: "change_log",
                columns: new[] { "item_id", "batch_id" });

            // hand-written: the upgrade grant of History: View, after the area's check allows it
            migrationBuilder.Sql(GrantHistoryView);
            // end hand-written
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            // hand-written: the right goes with its area
            migrationBuilder.Sql("DELETE FROM group_rights WHERE area = 'history'");
            // end hand-written

            migrationBuilder.DropCheckConstraint(
                name: "ck_group_rights_area",
                table: "group_rights");

            migrationBuilder.DropIndex(
                name: "ix_change_log_item_id_batch_id",
                table: "change_log");

            migrationBuilder.DropColumn(
                name: "batch_id",
                table: "change_log");

            migrationBuilder.AddCheckConstraint(
                name: "ck_group_rights_area",
                table: "group_rights",
                sql: "area IN ('notes', 'ideas', 'leads', 'projects', 'maps', 'persons', 'configuration', 'directory', 'mcp', 'auditlog', 'system')");
        }
    }
}
