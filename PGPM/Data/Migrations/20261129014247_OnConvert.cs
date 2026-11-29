using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PGPM.Data.Migrations
{
    /// <inheritdoc />
    public partial class OnConvert : Migration
    {
        // hand-written: the statuses a conversion moves to, which were found by their names before (doc 20 §6.7)
        /// <summary>
        /// <i>Set on conversion</i> on the idea status <i>Selected</i>, the lead status <i>Won</i> and the initiative status
        /// <i>Accepted</i>: the live status with <c>core</c>'s key, else – no status has the key – the first live one of that name
        /// that isn't archived, ignoring case and spaces around it, as the lookup by name did. The changed rows get new seqs from
        /// the counter, so every device receives them again with their flag.
        /// </summary>
        public const string FlagStatuses = """
            WITH wanted (item_type, key, name) AS (VALUES
                    ('idea', 'status:idea.selected', 'selected'),
                    ('lead', 'status:lead.won', 'won'),
                    ('initiative', 'status:initiative.accepted', 'accepted')),
                keyed AS (
                    SELECT DISTINCT ON (w.item_type) w.item_type, s.id
                    FROM wanted w
                    JOIN config_keys k ON k.entity = 'statuses' AND k.key = w.key
                    JOIN statuses s ON s.id = k.id AND s.item_type = w.item_type AND NOT s.deleted
                    ORDER BY w.item_type, s.id),
                named AS (
                    SELECT DISTINCT ON (w.item_type) w.item_type, s.id
                    FROM wanted w
                    JOIN statuses s ON s.item_type = w.item_type AND NOT s.deleted AND NOT s.is_archived AND lower(btrim(s.name)) = w.name
                    WHERE w.item_type NOT IN (SELECT item_type FROM keyed)
                    ORDER BY w.item_type, s.sort_order, s.id),
                picked AS (
                    SELECT p.id, row_number() OVER (ORDER BY p.item_type) AS n
                    FROM (SELECT item_type, id FROM keyed UNION ALL SELECT item_type, id FROM named) p),
                flagged AS (
                    UPDATE statuses s SET on_convert = true, seq = (SELECT value FROM sync_counter WHERE id = 1) + p.n
                    FROM picked p WHERE s.id = p.id
                    RETURNING 1)
            UPDATE sync_counter SET value = value + (SELECT count(*) FROM flagged) WHERE id = 1;
            """;
        // end hand-written

        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "on_convert",
                table: "statuses",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.CreateIndex(
                name: "ix_statuses_on_convert",
                table: "statuses",
                column: "item_type",
                unique: true,
                filter: "on_convert AND NOT deleted");

            // hand-written: Selected, Won and Accepted are set on conversion
            migrationBuilder.Sql(FlagStatuses);
            // end hand-written
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "ix_statuses_on_convert",
                table: "statuses");

            migrationBuilder.DropColumn(
                name: "on_convert",
                table: "statuses");
        }
    }
}
