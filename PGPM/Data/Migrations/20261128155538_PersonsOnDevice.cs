using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PGPM.Data.Migrations
{
    /// <inheritdoc />
    public partial class PersonsOnDevice : Migration
    {
        // hand-written: the backfill of person_refs (docs/18 §4, §7)
        /// <summary>
        /// Every reason a person is on a device, from the rows as they are: own persons and the manual persons their creator made
        /// (<c>self</c>), assignments on items and milestones, person field values (with the field's section), person cards on
        /// maps, the owners of items and maps, and the users in the <c>created_by</c> / <c>updated_by</c> / <c>decided_by</c> /
        /// <c>state_changed_by</c> / <c>status_line_changed_by</c> columns of items, maps and their rows (<c>author</c>; a
        /// section's rows with the section). The same as PersonRefsInterceptor maintains from now on.
        /// </summary>
        public const string Backfill = """
            INSERT INTO person_refs (id, person_id, kind, user_id)
            SELECT uuidv7(), p.id, 'self', p.user_id FROM persons p WHERE p.user_id IS NOT NULL
            ON CONFLICT DO NOTHING;

            INSERT INTO person_refs (id, person_id, kind, user_id)
            SELECT uuidv7(), p.id, 'self', p.created_by FROM persons p
            WHERE p.user_id IS NULL AND p.source = 'manual' AND EXISTS (SELECT 1 FROM users u WHERE u.id = p.created_by)
            ON CONFLICT DO NOTHING;

            INSERT INTO person_refs (id, person_id, kind, item_id)
            SELECT uuidv7(), s.person_id, 'assigned', s.item_id FROM (
                SELECT DISTINCT a.person_id, COALESCE(a.item_id, m.item_id) AS item_id
                FROM assignments a LEFT JOIN milestones m ON m.id = a.milestone_id
                WHERE NOT a.deleted AND (a.item_id IS NOT NULL OR NOT m.deleted)
            ) s WHERE s.item_id IS NOT NULL
            ON CONFLICT DO NOTHING;

            INSERT INTO person_refs (id, person_id, kind, item_id, section_id)
            SELECT uuidv7(), s.person_id, 'field', s.item_id, s.section_id FROM (
                SELECT DISTINCT p.id AS person_id, v.item_id, d.section_id
                FROM field_values v
                JOIN field_definitions d ON d.id = v.field_id AND d.type = 'person'
                CROSS JOIN LATERAL jsonb_array_elements_text(CASE WHEN jsonb_typeof(v.value) = 'array' THEN v.value ELSE '[]'::jsonb END) AS e(value)
                JOIN persons p ON p.id = CASE WHEN pg_input_is_valid(e.value, 'uuid') THEN e.value::uuid END
                WHERE NOT v.deleted
            ) s
            ON CONFLICT DO NOTHING;

            INSERT INTO person_refs (id, person_id, kind, map_id)
            SELECT uuidv7(), s.person_id, 'map', s.map_id FROM (
                SELECT DISTINCT person_id, map_id FROM map_elements WHERE NOT deleted AND person_id IS NOT NULL
            ) s
            ON CONFLICT DO NOTHING;

            INSERT INTO person_refs (id, person_id, kind, item_id)
            SELECT uuidv7(), p.id, 'owner', i.id FROM items i JOIN persons p ON p.user_id = i.owner_user_id
            ON CONFLICT DO NOTHING;

            INSERT INTO person_refs (id, person_id, kind, map_id)
            SELECT uuidv7(), p.id, 'owner', m.id FROM maps m JOIN persons p ON p.user_id = m.owner_user_id
            ON CONFLICT DO NOTHING;

            INSERT INTO person_refs (id, person_id, kind, item_id, map_id, section_id)
            SELECT uuidv7(), p.id, 'author', w.item_id, w.map_id, w.section_id FROM (
                SELECT u AS user_id, i.id AS item_id, NULL::uuid AS map_id, NULL::uuid AS section_id
                FROM items i, unnest(ARRAY[i.created_by, i.updated_by, i.status_line_changed_by]) AS u
                UNION SELECT u, s.item_id, NULL, NULL FROM item_shares s, unnest(ARRAY[s.created_by, s.updated_by]) AS u
                UNION SELECT u, f.item_id, f.map_id, NULL FROM files f, unnest(ARRAY[f.created_by, f.updated_by]) AS u
                UNION SELECT u, s.item_id, NULL, s.section_id FROM item_sections s, unnest(ARRAY[s.created_by, s.updated_by]) AS u
                UNION SELECT u, v.item_id, NULL, d.section_id
                FROM field_values v JOIN field_definitions d ON d.id = v.field_id, unnest(ARRAY[v.created_by, v.updated_by]) AS u
                UNION SELECT u, m.item_id, NULL, NULL FROM milestones m, unnest(ARRAY[m.created_by, m.updated_by, m.decided_by]) AS u
                UNION SELECT u, m.item_id, NULL, NULL
                FROM dod_items x JOIN milestones m ON m.id = x.milestone_id, unnest(ARRAY[x.created_by, x.updated_by, x.state_changed_by]) AS u
                UNION SELECT u, COALESCE(a.item_id, m.item_id), NULL, NULL
                FROM assignments a LEFT JOIN milestones m ON m.id = a.milestone_id, unnest(ARRAY[a.created_by, a.updated_by]) AS u
                UNION SELECT u, l.from_item_id, NULL, NULL FROM item_links l, unnest(ARRAY[l.created_by, l.updated_by]) AS u
                UNION SELECT u, NULL, m.id, NULL FROM maps m, unnest(ARRAY[m.created_by, m.updated_by]) AS u
                UNION SELECT u, NULL, s.map_id, NULL FROM map_shares s, unnest(ARRAY[s.created_by, s.updated_by]) AS u
                UNION SELECT u, NULL, l.map_id, NULL FROM map_layers l, unnest(ARRAY[l.created_by, l.updated_by]) AS u
                UNION SELECT u, NULL, e.map_id, NULL FROM map_elements e, unnest(ARRAY[e.created_by, e.updated_by]) AS u
            ) w JOIN persons p ON p.user_id = w.user_id
            WHERE w.item_id IS NOT NULL OR w.map_id IS NOT NULL
            ON CONFLICT DO NOTHING
            """;
        // end hand-written

        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "person_refs",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    person_id = table.Column<Guid>(type: "uuid", nullable: false),
                    kind = table.Column<string>(type: "text", nullable: false),
                    item_id = table.Column<Guid>(type: "uuid", nullable: true),
                    map_id = table.Column<Guid>(type: "uuid", nullable: true),
                    section_id = table.Column<Guid>(type: "uuid", nullable: true),
                    user_id = table.Column<Guid>(type: "uuid", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_person_refs", x => x.id);
                    table.CheckConstraint("ck_person_refs_kind", "kind IN ('assigned', 'field', 'map', 'owner', 'author', 'self')");
                    table.ForeignKey(
                        name: "fk_person_refs_items_item_id",
                        column: x => x.item_id,
                        principalTable: "items",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "fk_person_refs_maps_map_id",
                        column: x => x.map_id,
                        principalTable: "maps",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "fk_person_refs_persons_person_id",
                        column: x => x.person_id,
                        principalTable: "persons",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "fk_person_refs_sections_section_id",
                        column: x => x.section_id,
                        principalTable: "sections",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "fk_person_refs_users_user_id",
                        column: x => x.user_id,
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "ix_person_refs_item_id",
                table: "person_refs",
                column: "item_id");

            migrationBuilder.CreateIndex(
                name: "ix_person_refs_map_id",
                table: "person_refs",
                column: "map_id");

            migrationBuilder.CreateIndex(
                name: "ix_person_refs_reason",
                table: "person_refs",
                columns: new[] { "person_id", "kind", "item_id", "map_id", "section_id", "user_id" },
                unique: true)
                .Annotation("Npgsql:NullsDistinct", false);

            migrationBuilder.CreateIndex(
                name: "ix_person_refs_section_id",
                table: "person_refs",
                column: "section_id");

            migrationBuilder.CreateIndex(
                name: "ix_person_refs_user_id",
                table: "person_refs",
                column: "user_id");

            // hand-written: the backfill, once the table and its unique index exist
            migrationBuilder.Sql(Backfill);
            // end hand-written
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "person_refs");
        }
    }
}
