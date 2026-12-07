using System;
using System.Collections.Generic;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PGPM.Data.Migrations
{
    /// <summary>
    /// The traffic light (doc 32 §5.2): <c>items.health</c> with who set it when and how, switched off per item; the types that
    /// show one (<c>app_settings.health_types</c>, none: all that may); a status report that sets it (<c>sets_health</c>).
    /// </summary>
    public partial class TrafficLight : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "sets_health",
                table: "status_reports",
                type: "text",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "health",
                table: "items",
                type: "text",
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "health_changed_at",
                table: "items",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "health_changed_by",
                table: "items",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "health_off",
                table: "items",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<Guid>(
                name: "health_report_id",
                table: "items",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "health_source",
                table: "items",
                type: "text",
                nullable: true);

            migrationBuilder.AddColumn<List<string>>(
                name: "health_types",
                table: "app_settings",
                type: "text[]",
                nullable: true);

            migrationBuilder.AddCheckConstraint(
                name: "ck_items_health",
                table: "items",
                sql: "health IN ('green', 'yellow', 'red')");

            migrationBuilder.AddCheckConstraint(
                name: "ck_items_health_source",
                table: "items",
                sql: "health_source IN ('manual', 'milestones', 'report')");

            migrationBuilder.AddCheckConstraint(
                name: "ck_items_health_type",
                table: "items",
                sql: "(health IS NULL AND NOT health_off) OR type IN ('idea', 'lead', 'project', 'initiative')");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "ck_items_health",
                table: "items");

            migrationBuilder.DropCheckConstraint(
                name: "ck_items_health_source",
                table: "items");

            migrationBuilder.DropCheckConstraint(
                name: "ck_items_health_type",
                table: "items");

            migrationBuilder.DropColumn(
                name: "sets_health",
                table: "status_reports");

            migrationBuilder.DropColumn(
                name: "health",
                table: "items");

            migrationBuilder.DropColumn(
                name: "health_changed_at",
                table: "items");

            migrationBuilder.DropColumn(
                name: "health_changed_by",
                table: "items");

            migrationBuilder.DropColumn(
                name: "health_off",
                table: "items");

            migrationBuilder.DropColumn(
                name: "health_report_id",
                table: "items");

            migrationBuilder.DropColumn(
                name: "health_source",
                table: "items");

            migrationBuilder.DropColumn(
                name: "health_types",
                table: "app_settings");
        }
    }
}
