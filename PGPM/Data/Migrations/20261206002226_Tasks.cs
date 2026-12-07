using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PGPM.Data.Migrations
{
    /// <summary>
    /// Tasks (doc 32 §7): the item type <c>task</c> – done, due, its column, its place –, tasks switched on per item (off) with an
    /// item's board columns, the right <i>Tasks</i> (decision #18: <i>Create</i> for every group that may create notes, ideas, leads or projects – not for submitting
    /// initiatives, which every group may) and the role
    /// <i>Assignee</i> (granting nothing; decision #18: set its grants before rollout, a later change resets its holders).
    /// </summary>
    public partial class Tasks : Migration
    {
        public const string GrantTasks = """
            INSERT INTO group_rights (group_id, area, level)
            SELECT DISTINCT r.group_id, 'tasks', 'create' FROM group_rights r JOIN groups g ON g.id = r.group_id
            WHERE NOT g.deleted AND r.area IN ('notes', 'ideas', 'leads', 'projects')
            ON CONFLICT DO NOTHING;
            """;

        public const string SeedAssignee = """
            WITH seeded AS (
                INSERT INTO assignment_roles (id, name, description, sort_order, is_archived, grants, receives_requests, seq, rev, deleted,
                    created_at, updated_at)
                SELECT '01970000-0000-7000-8000-000000000321', 'Assignee', 'Does the task.',
                    COALESCE((SELECT max(sort_order) FROM assignment_roles WHERE NOT deleted), 0) + 10, false, 'none', false,
                    (SELECT value FROM sync_counter WHERE id = 1) + 1, 1, false, now(), now()
                WHERE NOT EXISTS (SELECT 1 FROM assignment_roles WHERE NOT deleted AND lower(btrim(name)) = 'assignee')
                RETURNING id),
            keyed AS (
                INSERT INTO config_keys (entity, key, id, package)
                SELECT 'assignment_roles', 'role:assignee', id, 'core' FROM seeded
                WHERE NOT EXISTS (SELECT 1 FROM config_keys WHERE entity = 'assignment_roles' AND key = 'role:assignee')
                RETURNING 1)
            UPDATE sync_counter SET value = value + (SELECT count(*) FROM seeded) WHERE id = 1;
            """;

        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "ck_saved_views_item_type",
                table: "saved_views");

            migrationBuilder.DropCheckConstraint(
                name: "ck_items_status",
                table: "items");

            migrationBuilder.DropCheckConstraint(
                name: "ck_items_type",
                table: "items");

            migrationBuilder.DropCheckConstraint(
                name: "ck_group_rights_area",
                table: "group_rights");

            migrationBuilder.DropCheckConstraint(
                name: "ck_default_shares_area",
                table: "default_shares");

            migrationBuilder.AddColumn<string>(
                name: "sort_key",
                table: "items",
                type: "text",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "task_column",
                table: "items",
                type: "text",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "task_columns",
                table: "items",
                type: "text",
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "task_done",
                table: "items",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<DateTime>(
                name: "task_done_at",
                table: "items",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "task_done_by",
                table: "items",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<DateOnly>(
                name: "task_due",
                table: "items",
                type: "date",
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "tasks_enabled",
                table: "items",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddCheckConstraint(
                name: "ck_saved_views_item_type",
                table: "saved_views",
                sql: "item_type IN ('note', 'idea', 'lead', 'project', 'gate', 'initiative', 'task')");

            migrationBuilder.AddCheckConstraint(
                name: "ck_items_status",
                table: "items",
                sql: "type IN ('note', 'task') OR status_id IS NOT NULL");

            migrationBuilder.AddCheckConstraint(
                name: "ck_items_type",
                table: "items",
                sql: "type IN ('note', 'idea', 'lead', 'project', 'initiative', 'task')");

            migrationBuilder.AddCheckConstraint(
                name: "ck_group_rights_area",
                table: "group_rights",
                sql: "area IN ('notes', 'ideas', 'leads', 'projects', 'initiatives', 'tasks', 'maps', 'history', 'recentchanges', 'persons', 'configuration', 'directory', 'mcp', 'auditlog', 'system', 'ai', 'apps', 'appwrites')");

            migrationBuilder.AddCheckConstraint(
                name: "ck_default_shares_area",
                table: "default_shares",
                sql: "area IN ('notes','ideas','leads','projects','initiatives','tasks','maps','apps')");

            migrationBuilder.Sql(GrantTasks);
            migrationBuilder.Sql(SeedAssignee);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            // What the old checks don't allow goes: the tasks, their right and views.
            migrationBuilder.Sql("""
                DELETE FROM items WHERE type = 'task';
                DELETE FROM number_counters WHERE type = 'task';
                DELETE FROM group_rights WHERE area = 'tasks';
                DELETE FROM default_shares WHERE area = 'tasks';
                DELETE FROM saved_views WHERE item_type = 'task';
                """);
            migrationBuilder.DropCheckConstraint(
                name: "ck_saved_views_item_type",
                table: "saved_views");

            migrationBuilder.DropCheckConstraint(
                name: "ck_items_status",
                table: "items");

            migrationBuilder.DropCheckConstraint(
                name: "ck_items_type",
                table: "items");

            migrationBuilder.DropCheckConstraint(
                name: "ck_group_rights_area",
                table: "group_rights");

            migrationBuilder.DropCheckConstraint(
                name: "ck_default_shares_area",
                table: "default_shares");

            migrationBuilder.DropColumn(
                name: "sort_key",
                table: "items");

            migrationBuilder.DropColumn(
                name: "task_column",
                table: "items");

            migrationBuilder.DropColumn(
                name: "task_columns",
                table: "items");

            migrationBuilder.DropColumn(
                name: "task_done",
                table: "items");

            migrationBuilder.DropColumn(
                name: "task_done_at",
                table: "items");

            migrationBuilder.DropColumn(
                name: "task_done_by",
                table: "items");

            migrationBuilder.DropColumn(
                name: "task_due",
                table: "items");

            migrationBuilder.DropColumn(
                name: "tasks_enabled",
                table: "items");

            migrationBuilder.AddCheckConstraint(
                name: "ck_saved_views_item_type",
                table: "saved_views",
                sql: "item_type IN ('note', 'idea', 'lead', 'project', 'gate', 'initiative')");

            migrationBuilder.AddCheckConstraint(
                name: "ck_items_status",
                table: "items",
                sql: "type = 'note' OR status_id IS NOT NULL");

            migrationBuilder.AddCheckConstraint(
                name: "ck_items_type",
                table: "items",
                sql: "type IN ('note', 'idea', 'lead', 'project', 'initiative')");

            migrationBuilder.AddCheckConstraint(
                name: "ck_group_rights_area",
                table: "group_rights",
                sql: "area IN ('notes', 'ideas', 'leads', 'projects', 'initiatives', 'maps', 'history', 'recentchanges', 'persons', 'configuration', 'directory', 'mcp', 'auditlog', 'system', 'ai', 'apps', 'appwrites')");

            migrationBuilder.AddCheckConstraint(
                name: "ck_default_shares_area",
                table: "default_shares",
                sql: "area IN ('notes','ideas','leads','projects','initiatives','maps','apps')");
        }
    }
}
