using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PGPM.Data.Migrations
{
    /// <inheritdoc />
    public partial class MapFiles : Migration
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

            migrationBuilder.AddCheckConstraint(
                name: "ck_map_elements_kind",
                table: "map_elements",
                sql: "kind IN ('item', 'milestone', 'timeline', 'rect', 'ellipse', 'line', 'text', 'image', 'person', 'video', 'icon', 'file')");

            migrationBuilder.AddCheckConstraint(
                name: "ck_map_elements_refs",
                table: "map_elements",
                sql: "(kind = 'item') = (item_id IS NOT NULL) AND (kind = 'milestone') = (milestone_id IS NOT NULL) AND (kind = 'timeline') = (project_id IS NOT NULL) AND (kind = 'person') = (person_id IS NOT NULL) AND (kind NOT IN ('image', 'file') OR file_id IS NOT NULL) AND (kind IN ('image', 'video', 'file') OR file_id IS NULL)");

            migrationBuilder.AddCheckConstraint(
                name: "ck_files_purpose",
                table: "files",
                sql: "purpose IN ('attachment', 'cover', 'map_image', 'embedded', 'map_video', 'map_file')");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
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

            migrationBuilder.AddCheckConstraint(
                name: "ck_map_elements_kind",
                table: "map_elements",
                sql: "kind IN ('item', 'milestone', 'timeline', 'rect', 'ellipse', 'line', 'text', 'image', 'person', 'video', 'icon')");

            migrationBuilder.AddCheckConstraint(
                name: "ck_map_elements_refs",
                table: "map_elements",
                sql: "(kind = 'item') = (item_id IS NOT NULL) AND (kind = 'milestone') = (milestone_id IS NOT NULL) AND (kind = 'timeline') = (project_id IS NOT NULL) AND (kind = 'person') = (person_id IS NOT NULL) AND (kind <> 'image' OR file_id IS NOT NULL) AND (kind IN ('image', 'video') OR file_id IS NULL)");

            migrationBuilder.AddCheckConstraint(
                name: "ck_files_purpose",
                table: "files",
                sql: "purpose IN ('attachment', 'cover', 'map_image', 'embedded', 'map_video')");
        }
    }
}
