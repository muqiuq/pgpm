using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PGPM.Data.Migrations
{
    /// <inheritdoc />
    public partial class GroupsAtScale : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "preselect_for_new_items",
                table: "groups",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            // hand-written: the groups an Entra app role manages get new seqs from the counter (docs/12 §3.1), so every device
            // receives them again – now with the computed managedByEntra (the picker's Microsoft tag).
            migrationBuilder.Sql("""
                WITH numbered AS (SELECT id, row_number() OVER (ORDER BY id) AS n FROM groups WHERE entra_app_role IS NOT NULL)
                UPDATE groups g SET seq = (SELECT value FROM sync_counter WHERE id = 1) + numbered.n FROM numbered WHERE g.id = numbered.id;
                UPDATE sync_counter SET value = value + (SELECT count(*) FROM groups WHERE entra_app_role IS NOT NULL) WHERE id = 1;
                """);
            // end hand-written
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "preselect_for_new_items",
                table: "groups");
        }
    }
}
