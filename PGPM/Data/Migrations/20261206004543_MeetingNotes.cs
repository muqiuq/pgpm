using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PGPM.Data.Migrations
{
    /// <summary>
    /// Meeting notes (doc 32 §9): the item type <c>meeting</c> with when and where (its note is the description), the right
    /// <i>Meeting notes</i> (<i>Create</i> for every group that may create notes, ideas, leads or projects) and the role
    /// <i>Attendee</i> (granting nothing).
    /// </summary>
    public partial class MeetingNotes : Migration
    {
        public const string GrantMeetings = """
            INSERT INTO group_rights (group_id, area, level)
            SELECT DISTINCT r.group_id, 'meetings', 'create' FROM group_rights r JOIN groups g ON g.id = r.group_id
            WHERE NOT g.deleted AND r.area IN ('notes', 'ideas', 'leads', 'projects')
            ON CONFLICT DO NOTHING;
            """;

        public const string SeedAttendee = """
            WITH seeded AS (
                INSERT INTO assignment_roles (id, name, description, sort_order, is_archived, grants, receives_requests, seq, rev, deleted,
                    created_at, updated_at)
                SELECT '01970000-0000-7000-8000-000000000322', 'Attendee', 'Took part in the meeting.',
                    COALESCE((SELECT max(sort_order) FROM assignment_roles WHERE NOT deleted), 0) + 10, false, 'none', false,
                    (SELECT value FROM sync_counter WHERE id = 1) + 1, 1, false, now(), now()
                WHERE NOT EXISTS (SELECT 1 FROM assignment_roles WHERE NOT deleted AND lower(btrim(name)) = 'attendee')
                RETURNING id),
            keyed AS (
                INSERT INTO config_keys (entity, key, id, package)
                SELECT 'assignment_roles', 'role:attendee', id, 'core' FROM seeded
                WHERE NOT EXISTS (SELECT 1 FROM config_keys WHERE entity = 'assignment_roles' AND key = 'role:attendee')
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

            migrationBuilder.AddColumn<DateTime>(
                name: "meeting_end",
                table: "items",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "meeting_place",
                table: "items",
                type: "text",
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "meeting_start",
                table: "items",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddCheckConstraint(
                name: "ck_saved_views_item_type",
                table: "saved_views",
                sql: "item_type IN ('note', 'idea', 'lead', 'project', 'gate', 'initiative', 'task', 'meeting')");

            migrationBuilder.AddCheckConstraint(
                name: "ck_items_status",
                table: "items",
                sql: "type IN ('note', 'task', 'meeting') OR status_id IS NOT NULL");

            migrationBuilder.AddCheckConstraint(
                name: "ck_items_type",
                table: "items",
                sql: "type IN ('note', 'idea', 'lead', 'project', 'initiative', 'task', 'meeting')");

            migrationBuilder.AddCheckConstraint(
                name: "ck_group_rights_area",
                table: "group_rights",
                sql: "area IN ('notes', 'ideas', 'leads', 'projects', 'initiatives', 'tasks', 'meetings', 'maps', 'history', 'recentchanges', 'persons', 'configuration', 'directory', 'mcp', 'auditlog', 'system', 'ai', 'apps', 'appwrites')");

            migrationBuilder.AddCheckConstraint(
                name: "ck_default_shares_area",
                table: "default_shares",
                sql: "area IN ('notes','ideas','leads','projects','initiatives','tasks','meetings','maps','apps')");

            migrationBuilder.Sql(GrantMeetings);
            migrationBuilder.Sql(SeedAttendee);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            // What the old checks don't allow goes: the meeting notes, their right and views.
            migrationBuilder.Sql("""
                DELETE FROM items WHERE type = 'meeting';
                DELETE FROM number_counters WHERE type = 'meeting';
                DELETE FROM group_rights WHERE area = 'meetings';
                DELETE FROM default_shares WHERE area = 'meetings';
                DELETE FROM saved_views WHERE item_type = 'meeting';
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
                name: "meeting_end",
                table: "items");

            migrationBuilder.DropColumn(
                name: "meeting_place",
                table: "items");

            migrationBuilder.DropColumn(
                name: "meeting_start",
                table: "items");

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
        }
    }
}
