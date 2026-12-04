using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PGPM.Data.Migrations
{
    /// <inheritdoc />
    public partial class LiveApps : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "mode",
                table: "apps",
                type: "text",
                nullable: false,
                defaultValueSql: "'run'");

            migrationBuilder.AddColumn<string>(
                name: "mode",
                table: "app_versions",
                type: "text",
                nullable: false,
                defaultValueSql: "'run'");

            migrationBuilder.AddCheckConstraint(
                name: "ck_apps_mode",
                table: "apps",
                sql: "mode IN ('run', 'live')");

            migrationBuilder.AddCheckConstraint(
                name: "ck_app_versions_mode",
                table: "app_versions",
                sql: "mode IN ('run', 'live')");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "ck_apps_mode",
                table: "apps");

            migrationBuilder.DropCheckConstraint(
                name: "ck_app_versions_mode",
                table: "app_versions");

            migrationBuilder.DropColumn(
                name: "mode",
                table: "apps");

            migrationBuilder.DropColumn(
                name: "mode",
                table: "app_versions");
        }
    }
}
