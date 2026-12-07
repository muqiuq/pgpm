using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PGPM.Data.Migrations
{
    /// <summary>
    /// Items inside items (doc 32 §6): <c>items.parent_item_id</c> and the server's <c>root_item_id</c>; the access views give an item
    /// below another every grant of its root – <c>share_objects.root_id</c>, Default Shares only for top-level items.
    /// </summary>
    public partial class ItemParents : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // The views are rebuilt at the end (they name the new column).
            migrationBuilder.Sql("DROP VIEW object_grants; DROP VIEW share_objects;");
            migrationBuilder.AddColumn<Guid>(
                name: "parent_item_id",
                table: "items",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "root_item_id",
                table: "items",
                type: "uuid",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "ix_items_parent_item_id",
                table: "items",
                column: "parent_item_id",
                filter: "parent_item_id IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "ix_items_root_item_id",
                table: "items",
                column: "root_item_id",
                filter: "root_item_id IS NOT NULL");

            migrationBuilder.AddCheckConstraint(
                name: "ck_items_parent",
                table: "items",
                sql: "(parent_item_id IS NULL) = (root_item_id IS NULL) AND parent_item_id IS DISTINCT FROM id");

            migrationBuilder.Sql("""
                CREATE VIEW share_objects AS
                SELECT 'items'::text AS kind, id, type || 's' AS area, title AS name,
                    (CASE type WHEN 'initiative' THEN 'IN' ELSE upper(left(type,1)) END) || '-' ||
                    CASE WHEN type = 'project' THEN lpad(number::text, greatest(4, length(number::text)), '0') ELSE number::text END AS key,
                    deleted, owner_user_id, root_item_id AS root_id FROM items
                UNION ALL SELECT 'maps', id, 'maps', name, NULL, deleted, owner_user_id, NULL::uuid FROM maps
                UNION ALL SELECT 'apps', id, 'apps', name, NULL, deleted, owner_user_id, NULL::uuid FROM apps;

                CREATE VIEW object_grants AS
                WITH own AS NOT MATERIALIZED (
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
                        FROM default_shares s JOIN groups g ON g.id = s.group_id JOIN share_objects o ON o.area = s.area WHERE NOT g.deleted AND o.root_id IS NULL
                    UNION ALL SELECT o.kind, o.id, NULL, g.id, NULL, 'manageAll', g.name, 'manage'
                        FROM group_rights r JOIN groups g ON g.id = r.group_id JOIN share_objects o ON o.area = r.area
                        WHERE r.level = 'manageall' AND NOT g.deleted
                    UNION ALL SELECT 'items', i.id, NULL, NULL, a.person_id, 'role', r.name, r.grants
                        FROM assignments a JOIN items i ON i.id = a.item_id JOIN assignment_roles r ON r.id = a.role_id
                        WHERE NOT r.deleted AND r.grants <> 'none' AND (NOT a.deleted OR (i.deleted AND a.delete_batch_id = i.delete_batch_id))
                    UNION ALL SELECT 'maps', id, NULL, NULL, NULL, 'template', 'Map template', 'read' FROM maps WHERE is_template
                    UNION ALL SELECT 'maps', m.id, NULL, g.id, NULL, 'configuration', g.name, 'manage'
                        FROM maps m CROSS JOIN group_rights r JOIN groups g ON g.id = r.group_id
                        WHERE m.is_template AND NOT g.deleted AND r.area = 'configuration' AND r.level = 'manage'
                )
                SELECT * FROM own
                -- doc 32 §6: an item below another has every grant of its root (no shares of its own; its owner and roles stay its own).
                UNION ALL SELECT 'items', c.id, o.user_id, o.group_id, o.person_id, o.source, o.label, o.access
                    FROM items c JOIN own o ON o.kind = 'items' AND o.object_id = c.root_item_id
                    WHERE c.root_item_id IS NOT NULL;
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("DROP VIEW object_grants; DROP VIEW share_objects;");
            migrationBuilder.DropIndex(
                name: "ix_items_parent_item_id",
                table: "items");

            migrationBuilder.DropIndex(
                name: "ix_items_root_item_id",
                table: "items");

            migrationBuilder.DropCheckConstraint(
                name: "ck_items_parent",
                table: "items");

            migrationBuilder.DropColumn(
                name: "parent_item_id",
                table: "items");

            migrationBuilder.DropColumn(
                name: "root_item_id",
                table: "items");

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
    }
}
