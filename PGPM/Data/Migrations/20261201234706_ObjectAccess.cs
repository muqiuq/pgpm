using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PGPM.Data.Migrations
{
    /// <inheritdoc />
    public partial class ObjectAccess : Migration
    {
        internal const string RenameTriage = "UPDATE group_rights SET level = 'triage' WHERE area = 'initiatives' AND level = 'manage';";

        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "ck_group_rights_level",
                table: "group_rights");

            migrationBuilder.CreateTable(
                name: "default_shares",
                columns: table => new
                {
                    group_id = table.Column<Guid>(type: "uuid", nullable: false),
                    area = table.Column<string>(type: "text", nullable: false),
                    access = table.Column<string>(type: "text", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_default_shares", x => new { x.group_id, x.area });
                    table.CheckConstraint("ck_default_shares_access", "access IN ('read','edit','manage') OR (access = 'report' AND area NOT IN ('maps','apps'))");
                    table.CheckConstraint("ck_default_shares_area", "area IN ('notes','ideas','leads','projects','initiatives','maps','apps')");
                    table.ForeignKey(
                        name: "fk_default_shares_groups_group_id",
                        column: x => x.group_id,
                        principalTable: "groups",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "direct_shares",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    user_id = table.Column<Guid>(type: "uuid", nullable: false),
                    item_id = table.Column<Guid>(type: "uuid", nullable: true),
                    map_id = table.Column<Guid>(type: "uuid", nullable: true),
                    access = table.Column<string>(type: "text", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_direct_shares", x => x.id);
                    table.CheckConstraint("ck_direct_shares_access", "access IN ('read','edit','manage') OR (access = 'report' AND item_id IS NOT NULL)");
                    table.CheckConstraint("ck_direct_shares_object", "num_nonnulls(item_id, map_id) = 1");
                    table.ForeignKey(
                        name: "fk_direct_shares_items_item_id",
                        column: x => x.item_id,
                        principalTable: "items",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "fk_direct_shares_maps_map_id",
                        column: x => x.map_id,
                        principalTable: "maps",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "fk_direct_shares_users_user_id",
                        column: x => x.user_id,
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.AddCheckConstraint(
                name: "ck_group_rights_level",
                table: "group_rights",
                sql: "level IN ('create', 'edit', 'use', 'view', 'manage', 'triage', 'manageall')");

            migrationBuilder.CreateIndex(
                name: "ix_direct_shares_item_id_user_id",
                table: "direct_shares",
                columns: new[] { "item_id", "user_id" },
                unique: true,
                filter: "item_id IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "ix_direct_shares_map_id_user_id",
                table: "direct_shares",
                columns: new[] { "map_id", "user_id" },
                unique: true,
                filter: "map_id IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "ix_direct_shares_user_id",
                table: "direct_shares",
                column: "user_id");
            migrationBuilder.Sql(RenameTriage);
            migrationBuilder.Sql("""
                CREATE VIEW share_objects AS
                SELECT 'items'::text AS kind, id, type || 's' AS area, title AS name,
                    (CASE type WHEN 'initiative' THEN 'IN' ELSE upper(left(type,1)) END) || '-' ||
                    CASE WHEN type = 'project' THEN lpad(number::text, greatest(4, length(number::text)), '0') ELSE number::text END AS key,
                    deleted, owner_user_id FROM items
                UNION ALL SELECT 'maps', id, 'maps', name, NULL, deleted, owner_user_id FROM maps
                UNION ALL SELECT 'apps', id, 'apps', name, NULL, deleted, owner_user_id FROM apps;

                CREATE VIEW object_grants AS
                SELECT o.kind, o.id AS object_id, o.owner_user_id AS user_id, NULL::uuid AS group_id,
                    NULL::uuid AS person_id, 'owner'::text AS source, 'Owner'::text AS label, 'manage'::text AS access FROM share_objects o
                UNION ALL SELECT 'items', s.item_id, NULL, s.group_id, NULL, 'group', g.name, s.access
                    FROM item_shares s JOIN groups g ON g.id = s.group_id WHERE NOT s.deleted AND NOT g.deleted
                UNION ALL SELECT 'maps', s.map_id, NULL, s.group_id, NULL, 'group', g.name, s.access
                    FROM map_shares s JOIN groups g ON g.id = s.group_id WHERE NOT s.deleted AND NOT g.deleted
                UNION ALL SELECT 'apps', s.app_id, s.user_id, s.group_id, NULL,
                    CASE WHEN s.user_id IS NULL THEN 'group' ELSE 'direct' END, coalesce(g.name, 'Direct share'), s.access
                    FROM app_shares s LEFT JOIN groups g ON g.id = s.group_id
                    WHERE NOT s.deleted AND (s.user_id IS NOT NULL OR NOT g.deleted)
                UNION ALL SELECT CASE WHEN s.item_id IS NULL THEN 'maps' ELSE 'items' END, coalesce(s.item_id,s.map_id),
                    s.user_id, NULL, NULL, 'direct', 'Direct share', s.access FROM direct_shares s
                UNION ALL SELECT o.kind, o.id, NULL, g.id, NULL, 'default', g.name, s.access
                    FROM default_shares s JOIN groups g ON g.id = s.group_id JOIN share_objects o ON o.area = s.area WHERE NOT g.deleted
                UNION ALL SELECT o.kind, o.id, NULL, g.id, NULL, 'manageAll', g.name, 'manage'
                    FROM group_rights r JOIN groups g ON g.id = r.group_id JOIN share_objects o ON o.area = r.area
                    WHERE r.level = 'manageall' AND NOT g.deleted
                UNION ALL SELECT 'items', i.id, NULL, NULL, a.person_id, 'role', r.name, r.grants
                    FROM assignments a JOIN items i ON i.id = a.item_id JOIN assignment_roles r ON r.id = a.role_id
                    WHERE NOT r.deleted AND r.grants <> 'none' AND (NOT a.deleted OR (i.deleted AND a.delete_batch_id = i.delete_batch_id))
                UNION ALL SELECT 'maps', id, NULL, NULL, NULL, 'template', 'Map template', 'read' FROM maps WHERE is_template
                UNION ALL SELECT 'maps', m.id, NULL, g.id, NULL, 'configuration', g.name, 'manage'
                    FROM maps m CROSS JOIN group_rights r JOIN groups g ON g.id = r.group_id
                    WHERE m.is_template AND NOT g.deleted AND r.area = 'configuration' AND r.level = 'manage';
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""
                DROP VIEW object_grants;
                DROP VIEW share_objects;
                UPDATE group_rights SET level = 'manage' WHERE area = 'initiatives' AND level IN ('triage','manageall');
                UPDATE group_rights SET level = 'create' WHERE level = 'manageall';
                """);
            migrationBuilder.DropTable(
                name: "default_shares");

            migrationBuilder.DropTable(
                name: "direct_shares");

            migrationBuilder.DropCheckConstraint(
                name: "ck_group_rights_level",
                table: "group_rights");

            migrationBuilder.AddCheckConstraint(
                name: "ck_group_rights_level",
                table: "group_rights",
                sql: "level IN ('create', 'edit', 'use', 'view', 'manage')");
        }
    }
}
