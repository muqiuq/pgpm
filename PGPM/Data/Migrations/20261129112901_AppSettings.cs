using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PGPM.Data.Migrations
{
    /// <inheritdoc />
    public partial class AppSettings : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "app_settings",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    welcome_shown = table.Column<bool>(type: "boolean", nullable: false),
                    welcome_title = table.Column<string>(type: "text", nullable: true),
                    welcome_body = table.Column<string>(type: "text", nullable: true),
                    initiative_title = table.Column<string>(type: "text", nullable: true),
                    initiative_text = table.Column<string>(type: "text", nullable: true),
                    logo = table.Column<byte[]>(type: "bytea", nullable: true),
                    logo_sha256 = table.Column<string>(type: "text", nullable: true),
                    logo_content_type = table.Column<string>(type: "text", nullable: true),
                    logo_width = table.Column<int>(type: "integer", nullable: true),
                    logo_height = table.Column<int>(type: "integer", nullable: true),
                    logo_text = table.Column<string>(type: "text", nullable: true),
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
                    table.PrimaryKey("pk_app_settings", x => x.id);
                    table.CheckConstraint("ck_app_settings_initiative_text", "initiative_text IS NULL OR char_length(initiative_text) BETWEEN 1 AND 300");
                    table.CheckConstraint("ck_app_settings_initiative_title", "initiative_title IS NULL OR char_length(initiative_title) BETWEEN 1 AND 80");
                    table.CheckConstraint("ck_app_settings_logo", "logo IS NULL OR octet_length(logo) <= 65536");
                    table.CheckConstraint("ck_app_settings_logo_text", "logo_text IS NULL OR char_length(logo_text) BETWEEN 1 AND 40");
                    table.CheckConstraint("ck_app_settings_welcome_body", "welcome_body IS NULL OR char_length(welcome_body) <= 20000");
                    table.CheckConstraint("ck_app_settings_welcome_title", "welcome_title IS NULL OR char_length(welcome_title) BETWEEN 1 AND 120");
                });

            migrationBuilder.CreateIndex(
                name: "ix_app_settings_delete_batch_id",
                table: "app_settings",
                column: "delete_batch_id",
                filter: "delete_batch_id IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "ix_app_settings_seq",
                table: "app_settings",
                column: "seq",
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "app_settings");
        }
    }
}
