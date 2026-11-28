using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PGPM.Data.Migrations
{
    /// <inheritdoc />
    public partial class StatusLine : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "status_line",
                table: "items",
                type: "text",
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "status_line_changed_at",
                table: "items",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "status_line_changed_by",
                table: "items",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddCheckConstraint(
                name: "ck_items_status_line",
                table: "items",
                sql: "status_line IS NULL OR (type = 'project' AND char_length(status_line) BETWEEN 1 AND 200)");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "ck_items_status_line",
                table: "items");

            migrationBuilder.DropColumn(
                name: "status_line",
                table: "items");

            migrationBuilder.DropColumn(
                name: "status_line_changed_at",
                table: "items");

            migrationBuilder.DropColumn(
                name: "status_line_changed_by",
                table: "items");
        }
    }
}
