using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PGPM.Data.Migrations
{
    /// <inheritdoc />
    public partial class AppVersionsFromMcp : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "ck_apps_code_changed_via",
                table: "apps");

            migrationBuilder.DropCheckConstraint(
                name: "ck_app_versions_source",
                table: "app_versions");

            migrationBuilder.AddCheckConstraint(
                name: "ck_apps_code_changed_via",
                table: "apps",
                sql: "code_changed_via IN ('ui', 'ai', 'restore', 'package', 'mcp')");

            migrationBuilder.AddCheckConstraint(
                name: "ck_app_versions_source",
                table: "app_versions",
                sql: "source IN ('ui', 'ai', 'restore', 'package', 'mcp')");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "ck_apps_code_changed_via",
                table: "apps");

            migrationBuilder.DropCheckConstraint(
                name: "ck_app_versions_source",
                table: "app_versions");

            migrationBuilder.AddCheckConstraint(
                name: "ck_apps_code_changed_via",
                table: "apps",
                sql: "code_changed_via IN ('ui', 'ai', 'restore', 'package')");

            migrationBuilder.AddCheckConstraint(
                name: "ck_app_versions_source",
                table: "app_versions",
                sql: "source IN ('ui', 'ai', 'restore', 'package')");
        }
    }
}
