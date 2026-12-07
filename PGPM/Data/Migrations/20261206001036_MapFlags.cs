using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PGPM.Data.Migrations
{
    /// <summary>Country flags on maps (doc 32 §10.3): the element kind <c>flag</c>.</summary>
    public partial class MapFlags : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "ck_map_elements_kind",
                table: "map_elements");

            migrationBuilder.AddCheckConstraint(
                name: "ck_map_elements_kind",
                table: "map_elements",
                sql: "kind IN ('item', 'milestone', 'timeline', 'rect', 'ellipse', 'line', 'text', 'image', 'person', 'video', 'icon', 'file', 'flag')");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "ck_map_elements_kind",
                table: "map_elements");

            migrationBuilder.AddCheckConstraint(
                name: "ck_map_elements_kind",
                table: "map_elements",
                sql: "kind IN ('item', 'milestone', 'timeline', 'rect', 'ellipse', 'line', 'text', 'image', 'person', 'video', 'icon', 'file')");
        }
    }
}
