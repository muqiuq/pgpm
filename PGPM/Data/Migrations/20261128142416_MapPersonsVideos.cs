using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PGPM.Data.Migrations
{
    /// <inheritdoc />
    public partial class MapPersonsVideos : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "ck_map_elements_kind",
                table: "map_elements");

            migrationBuilder.DropCheckConstraint(
                name: "ck_map_elements_refs",
                table: "map_elements");

            migrationBuilder.DropCheckConstraint(
                name: "ck_files_purpose",
                table: "files");

            migrationBuilder.AddColumn<Guid>(
                name: "person_id",
                table: "map_elements",
                type: "uuid",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "ix_map_elements_person_id",
                table: "map_elements",
                column: "person_id");

            migrationBuilder.AddCheckConstraint(
                name: "ck_map_elements_kind",
                table: "map_elements",
                sql: "kind IN ('item', 'milestone', 'timeline', 'rect', 'ellipse', 'line', 'text', 'image', 'person', 'video')");

            migrationBuilder.AddCheckConstraint(
                name: "ck_map_elements_refs",
                table: "map_elements",
                sql: "(kind = 'item') = (item_id IS NOT NULL) AND (kind = 'milestone') = (milestone_id IS NOT NULL) AND (kind = 'timeline') = (project_id IS NOT NULL) AND (kind = 'person') = (person_id IS NOT NULL) AND (kind <> 'image' OR file_id IS NOT NULL) AND (kind IN ('image', 'video') OR file_id IS NULL)");

            migrationBuilder.AddCheckConstraint(
                name: "ck_map_elements_video",
                table: "map_elements",
                sql: "kind <> 'video' OR num_nonnulls(file_id, config ->> 'url') = 1");

            migrationBuilder.AddCheckConstraint(
                name: "ck_files_purpose",
                table: "files",
                sql: "purpose IN ('attachment', 'cover', 'map_image', 'embedded', 'map_video')");

            migrationBuilder.AddForeignKey(
                name: "fk_map_elements_persons_person_id",
                table: "map_elements",
                column: "person_id",
                principalTable: "persons",
                principalColumn: "id",
                onDelete: ReferentialAction.Cascade);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "fk_map_elements_persons_person_id",
                table: "map_elements");

            migrationBuilder.DropIndex(
                name: "ix_map_elements_person_id",
                table: "map_elements");

            migrationBuilder.DropCheckConstraint(
                name: "ck_map_elements_kind",
                table: "map_elements");

            migrationBuilder.DropCheckConstraint(
                name: "ck_map_elements_refs",
                table: "map_elements");

            migrationBuilder.DropCheckConstraint(
                name: "ck_map_elements_video",
                table: "map_elements");

            migrationBuilder.DropCheckConstraint(
                name: "ck_files_purpose",
                table: "files");

            migrationBuilder.DropColumn(
                name: "person_id",
                table: "map_elements");

            migrationBuilder.AddCheckConstraint(
                name: "ck_map_elements_kind",
                table: "map_elements",
                sql: "kind IN ('item', 'milestone', 'timeline', 'rect', 'ellipse', 'line', 'text', 'image')");

            migrationBuilder.AddCheckConstraint(
                name: "ck_map_elements_refs",
                table: "map_elements",
                sql: "(kind = 'item') = (item_id IS NOT NULL) AND (kind = 'milestone') = (milestone_id IS NOT NULL) AND (kind = 'timeline') = (project_id IS NOT NULL) AND (kind = 'image') = (file_id IS NOT NULL)");

            migrationBuilder.AddCheckConstraint(
                name: "ck_files_purpose",
                table: "files",
                sql: "purpose IN ('attachment', 'cover', 'map_image', 'embedded')");
        }
    }
}
