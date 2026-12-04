using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PGPM.Data.Migrations
{
    /// <inheritdoc />
    public partial class RecentChanges : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "ck_group_rights_area",
                table: "group_rights");

            migrationBuilder.AddCheckConstraint(
                name: "ck_group_rights_area",
                table: "group_rights",
                sql: "area IN ('notes', 'ideas', 'leads', 'projects', 'initiatives', 'maps', 'history', 'recentchanges', 'persons', 'configuration', 'directory', 'mcp', 'auditlog', 'system', 'ai', 'apps', 'appwrites')");

            migrationBuilder.CreateIndex(
                name: "ix_change_log_at",
                table: "change_log",
                column: "at",
                descending: new bool[0]);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "ck_group_rights_area",
                table: "group_rights");

            migrationBuilder.DropIndex(
                name: "ix_change_log_at",
                table: "change_log");

            migrationBuilder.AddCheckConstraint(
                name: "ck_group_rights_area",
                table: "group_rights",
                sql: "area IN ('notes', 'ideas', 'leads', 'projects', 'initiatives', 'maps', 'history', 'persons', 'configuration', 'directory', 'mcp', 'auditlog', 'system', 'ai', 'apps', 'appwrites')");
        }
    }
}
