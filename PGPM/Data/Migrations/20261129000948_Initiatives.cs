using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PGPM.Data.Migrations
{
    /// <inheritdoc />
    public partial class Initiatives : Migration
    {
        // hand-written: what an existing installation needs to use initiatives without importing a package (doc 20 §6.5, §6.6)
        /// <summary>
        /// Everyone may submit (decision #8): <i>Initiatives: Create</i> for every group; <i>Manage</i> for the seeded <i>Members</i>
        /// (its fixed id or <c>core</c>'s key) and <c>innovation-ai</c>'s <i>Innovation team</i> (its key), where present.
        /// </summary>
        public const string GrantRights = """
            INSERT INTO group_rights (group_id, area, level)
            SELECT id, 'initiatives', 'create' FROM groups WHERE NOT deleted
            ON CONFLICT (group_id, area) DO NOTHING;
            UPDATE group_rights SET level = 'manage' WHERE area = 'initiatives' AND group_id IN (
                SELECT id FROM groups WHERE NOT deleted AND (id = '01970000-0000-7000-8000-000000000001'
                    OR id IN (SELECT id FROM config_keys WHERE entity = 'groups' AND key IN ('group:members', 'group:innovation_team'))));
            """;

        /// <summary>
        /// The initiative statuses of <c>core</c> 1.4.0 (doc 20 §6.6) when there are none yet – <c>core</c>'s import adopts them by
        /// name –, with seqs from the counter so every device receives them.
        /// </summary>
        public const string SeedStatuses = """
            WITH seeded AS (
                INSERT INTO statuses (id, item_type, name, color, icon, category, sort_order, is_default, max_days, is_archived, seq, rev, deleted,
                    created_at, updated_at)
                SELECT v.id::uuid, 'initiative', v.name, v.color, v.icon, v.category, v.sort_order, v.is_default, v.max_days, false,
                    (SELECT value FROM sync_counter WHERE id = 1) + v.n, 1, false, now(), now()
                FROM (VALUES
                    (1, '01970000-0000-7000-8000-000000000301', 'Submitted', '#64748b', 'pi-send', 'open', 10, true, 14),
                    (2, '01970000-0000-7000-8000-000000000302', 'In review', '#0ea5e9', 'pi-search', 'open', 20, false, NULL),
                    (3, '01970000-0000-7000-8000-000000000303', 'Accepted', '#16a34a', 'pi-check-circle', 'closed', 30, false, NULL),
                    (4, '01970000-0000-7000-8000-000000000304', 'Declined', '#dc2626', 'pi-times-circle', 'closed', 40, false, NULL),
                    (5, '01970000-0000-7000-8000-000000000305', 'Duplicate', '#94a3b8', 'pi-clone', 'closed', 50, false, NULL::integer))
                    AS v(n, id, name, color, icon, category, sort_order, is_default, max_days)
                WHERE NOT EXISTS (SELECT 1 FROM statuses WHERE item_type = 'initiative')
                RETURNING 1)
            UPDATE sync_counter SET value = value + (SELECT count(*) FROM seeded) WHERE id = 1;
            """;

        /// <summary>
        /// The role <i>Submitter</i> (doc 20 §6.5: grants report, receives requests) unless a live role has its name – ignoring case and
        /// spaces around it, as doc 15's matching. Free-text assignments named so stay text: nobody's access changes.
        /// </summary>
        public const string SeedRole = """
            WITH seeded AS (
                INSERT INTO assignment_roles (id, name, description, sort_order, is_archived, grants, receives_requests, seq, rev, deleted,
                    created_at, updated_at)
                SELECT '01970000-0000-7000-8000-000000000311', 'Submitter',
                    'Submitted the initiative: follows it and answers requests for more information.',
                    COALESCE((SELECT max(sort_order) FROM assignment_roles WHERE NOT deleted), 0) + 10, false, 'report', true,
                    (SELECT value FROM sync_counter WHERE id = 1) + 1, 1, false, now(), now()
                WHERE NOT EXISTS (SELECT 1 FROM assignment_roles WHERE NOT deleted AND lower(btrim(name)) = 'submitter')
                RETURNING 1)
            UPDATE sync_counter SET value = value + (SELECT count(*) FROM seeded) WHERE id = 1;
            """;

        /// <summary>
        /// The form <i>General initiative</i> of <c>core</c> 1.4.0 (title, description, attachments) when there is no form yet and the
        /// group <i>Members</i> exists (its fixed id, <c>core</c>'s key or its name), going to it at edit. Without Members it would go
        /// nowhere – only its submitter would see an initiative –, so none is seeded: an admin makes one (a new database gets it from
        /// <c>core</c>).
        /// </summary>
        public const string SeedForm = """
            WITH members AS (
                SELECT id FROM groups WHERE NOT deleted AND (id = '01970000-0000-7000-8000-000000000001'
                    OR id IN (SELECT id FROM config_keys WHERE entity = 'groups' AND key = 'group:members') OR normalized_name = 'members')
                ORDER BY id = '01970000-0000-7000-8000-000000000001' DESC LIMIT 1),
            status AS (
                SELECT id FROM statuses WHERE item_type = 'initiative' AND is_default AND NOT deleted AND NOT is_archived LIMIT 1),
            form AS (
                INSERT INTO initiative_forms (id, name, intro, description_required, allow_files, default_status_id, sort_order, is_archived,
                    seq, rev, deleted, created_at, updated_at)
                SELECT '01970000-0000-7000-8000-000000000321', 'General initiative',
                    'Propose an idea, or describe a problem worth solving. Your initiative goes to the members, who look at it and tell you what happens next.',
                    false, true, status.id, 10, false, (SELECT value FROM sync_counter WHERE id = 1) + 1, 1, false, now(), now()
                FROM status
                WHERE EXISTS (SELECT 1 FROM members) AND NOT EXISTS (SELECT 1 FROM initiative_forms)
                RETURNING id),
            share AS (
                INSERT INTO initiative_form_shares (id, form_id, group_id, access, seq, rev, deleted, created_at, updated_at)
                SELECT '01970000-0000-7000-8000-000000000322', form.id, members.id, 'edit', (SELECT value FROM sync_counter WHERE id = 1) + 2, 1, false,
                    now(), now()
                FROM form, members
                RETURNING 1)
            UPDATE sync_counter SET value = value + (SELECT count(*) FROM form) + (SELECT count(*) FROM share) WHERE id = 1;
            """;
        // end hand-written

        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "ck_statuses_item_type",
                table: "statuses");

            migrationBuilder.DropCheckConstraint(
                name: "ck_sections_applies_to",
                table: "sections");

            migrationBuilder.DropCheckConstraint(
                name: "ck_saved_views_item_type",
                table: "saved_views");

            migrationBuilder.DropCheckConstraint(
                name: "ck_items_type",
                table: "items");

            migrationBuilder.DropCheckConstraint(
                name: "ck_group_rights_area",
                table: "group_rights");

            migrationBuilder.AddColumn<Guid>(
                name: "initiative_form_id",
                table: "items",
                type: "uuid",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "initiative_forms",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    name = table.Column<string>(type: "text", nullable: false),
                    intro = table.Column<string>(type: "text", nullable: true),
                    title_label = table.Column<string>(type: "text", nullable: true),
                    description_label = table.Column<string>(type: "text", nullable: true),
                    description_required = table.Column<bool>(type: "boolean", nullable: false),
                    allow_files = table.Column<bool>(type: "boolean", nullable: false),
                    default_status_id = table.Column<Guid>(type: "uuid", nullable: false),
                    sort_order = table.Column<int>(type: "integer", nullable: false),
                    is_archived = table.Column<bool>(type: "boolean", nullable: false),
                    seq = table.Column<long>(type: "bigint", nullable: false),
                    rev = table.Column<int>(type: "integer", nullable: false),
                    deleted = table.Column<bool>(type: "boolean", nullable: false),
                    delete_batch_id = table.Column<Guid>(type: "uuid", nullable: true),
                    created_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    created_by = table.Column<Guid>(type: "uuid", nullable: true),
                    updated_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    updated_by = table.Column<Guid>(type: "uuid", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_initiative_forms", x => x.id);
                    table.CheckConstraint("ck_initiative_forms_description_label", "description_label IS NULL OR char_length(description_label) BETWEEN 1 AND 100");
                    table.CheckConstraint("ck_initiative_forms_intro", "intro IS NULL OR char_length(intro) <= 2000");
                    table.CheckConstraint("ck_initiative_forms_name", "char_length(name) BETWEEN 1 AND 100");
                    table.CheckConstraint("ck_initiative_forms_title_label", "title_label IS NULL OR char_length(title_label) BETWEEN 1 AND 100");
                    table.ForeignKey(
                        name: "fk_initiative_forms_statuses_default_status_id",
                        column: x => x.default_status_id,
                        principalTable: "statuses",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "initiative_form_fields",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    form_id = table.Column<Guid>(type: "uuid", nullable: false),
                    field_id = table.Column<Guid>(type: "uuid", nullable: false),
                    mode = table.Column<string>(type: "text", nullable: false),
                    preset_value = table.Column<string>(type: "jsonb", nullable: true),
                    sort_order = table.Column<int>(type: "integer", nullable: false),
                    seq = table.Column<long>(type: "bigint", nullable: false),
                    rev = table.Column<int>(type: "integer", nullable: false),
                    deleted = table.Column<bool>(type: "boolean", nullable: false),
                    delete_batch_id = table.Column<Guid>(type: "uuid", nullable: true),
                    created_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    created_by = table.Column<Guid>(type: "uuid", nullable: true),
                    updated_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    updated_by = table.Column<Guid>(type: "uuid", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_initiative_form_fields", x => x.id);
                    table.CheckConstraint("ck_initiative_form_fields_mode", "mode IN ('ask', 'require', 'preset')");
                    table.CheckConstraint("ck_initiative_form_fields_preset", "(mode = 'preset') = (preset_value IS NOT NULL)");
                    table.ForeignKey(
                        name: "fk_initiative_form_fields_field_definitions_field_id",
                        column: x => x.field_id,
                        principalTable: "field_definitions",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "fk_initiative_form_fields_initiative_forms_form_id",
                        column: x => x.form_id,
                        principalTable: "initiative_forms",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "initiative_form_groups",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    form_id = table.Column<Guid>(type: "uuid", nullable: false),
                    group_id = table.Column<Guid>(type: "uuid", nullable: false),
                    seq = table.Column<long>(type: "bigint", nullable: false),
                    rev = table.Column<int>(type: "integer", nullable: false),
                    deleted = table.Column<bool>(type: "boolean", nullable: false),
                    delete_batch_id = table.Column<Guid>(type: "uuid", nullable: true),
                    created_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    created_by = table.Column<Guid>(type: "uuid", nullable: true),
                    updated_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    updated_by = table.Column<Guid>(type: "uuid", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_initiative_form_groups", x => x.id);
                    table.ForeignKey(
                        name: "fk_initiative_form_groups_groups_group_id",
                        column: x => x.group_id,
                        principalTable: "groups",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "fk_initiative_form_groups_initiative_forms_form_id",
                        column: x => x.form_id,
                        principalTable: "initiative_forms",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "initiative_form_shares",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    form_id = table.Column<Guid>(type: "uuid", nullable: false),
                    group_id = table.Column<Guid>(type: "uuid", nullable: false),
                    access = table.Column<string>(type: "text", nullable: false),
                    seq = table.Column<long>(type: "bigint", nullable: false),
                    rev = table.Column<int>(type: "integer", nullable: false),
                    deleted = table.Column<bool>(type: "boolean", nullable: false),
                    delete_batch_id = table.Column<Guid>(type: "uuid", nullable: true),
                    created_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    created_by = table.Column<Guid>(type: "uuid", nullable: true),
                    updated_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    updated_by = table.Column<Guid>(type: "uuid", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_initiative_form_shares", x => x.id);
                    table.CheckConstraint("ck_initiative_form_shares_access", "access IN ('read', 'report', 'edit', 'manage')");
                    table.ForeignKey(
                        name: "fk_initiative_form_shares_groups_group_id",
                        column: x => x.group_id,
                        principalTable: "groups",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "fk_initiative_form_shares_initiative_forms_form_id",
                        column: x => x.form_id,
                        principalTable: "initiative_forms",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.AddCheckConstraint(
                name: "ck_statuses_item_type",
                table: "statuses",
                sql: "item_type IN ('idea', 'lead', 'project', 'initiative')");

            migrationBuilder.AddCheckConstraint(
                name: "ck_sections_applies_to",
                table: "sections",
                sql: "cardinality(applies_to) > 0 AND applies_to <@ ARRAY['idea', 'project', 'initiative']::text[] AND default_for <@ applies_to");

            migrationBuilder.AddCheckConstraint(
                name: "ck_saved_views_item_type",
                table: "saved_views",
                sql: "item_type IN ('note', 'idea', 'lead', 'project', 'gate', 'initiative')");

            migrationBuilder.CreateIndex(
                name: "ix_items_initiative_form_id",
                table: "items",
                column: "initiative_form_id");

            migrationBuilder.AddCheckConstraint(
                name: "ck_items_initiative_form",
                table: "items",
                sql: "(type = 'initiative') = (initiative_form_id IS NOT NULL)");

            migrationBuilder.AddCheckConstraint(
                name: "ck_items_type",
                table: "items",
                sql: "type IN ('note', 'idea', 'lead', 'project', 'initiative')");

            migrationBuilder.AddCheckConstraint(
                name: "ck_group_rights_area",
                table: "group_rights",
                sql: "area IN ('notes', 'ideas', 'leads', 'projects', 'initiatives', 'maps', 'history', 'persons', 'configuration', 'directory', 'mcp', 'auditlog', 'system')");

            migrationBuilder.CreateIndex(
                name: "ix_initiative_form_fields_delete_batch_id",
                table: "initiative_form_fields",
                column: "delete_batch_id",
                filter: "delete_batch_id IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "ix_initiative_form_fields_field_id",
                table: "initiative_form_fields",
                column: "field_id");

            migrationBuilder.CreateIndex(
                name: "ix_initiative_form_fields_form_id_field_id",
                table: "initiative_form_fields",
                columns: new[] { "form_id", "field_id" },
                unique: true,
                filter: "NOT deleted");

            migrationBuilder.CreateIndex(
                name: "ix_initiative_form_fields_seq",
                table: "initiative_form_fields",
                column: "seq",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_initiative_form_groups_delete_batch_id",
                table: "initiative_form_groups",
                column: "delete_batch_id",
                filter: "delete_batch_id IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "ix_initiative_form_groups_form_id_group_id",
                table: "initiative_form_groups",
                columns: new[] { "form_id", "group_id" },
                unique: true,
                filter: "NOT deleted");

            migrationBuilder.CreateIndex(
                name: "ix_initiative_form_groups_group_id",
                table: "initiative_form_groups",
                column: "group_id");

            migrationBuilder.CreateIndex(
                name: "ix_initiative_form_groups_seq",
                table: "initiative_form_groups",
                column: "seq",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_initiative_form_shares_delete_batch_id",
                table: "initiative_form_shares",
                column: "delete_batch_id",
                filter: "delete_batch_id IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "ix_initiative_form_shares_form_id_group_id",
                table: "initiative_form_shares",
                columns: new[] { "form_id", "group_id" },
                unique: true,
                filter: "NOT deleted");

            migrationBuilder.CreateIndex(
                name: "ix_initiative_form_shares_group_id",
                table: "initiative_form_shares",
                column: "group_id");

            migrationBuilder.CreateIndex(
                name: "ix_initiative_form_shares_seq",
                table: "initiative_form_shares",
                column: "seq",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_initiative_forms_default_status_id",
                table: "initiative_forms",
                column: "default_status_id");

            migrationBuilder.CreateIndex(
                name: "ix_initiative_forms_delete_batch_id",
                table: "initiative_forms",
                column: "delete_batch_id",
                filter: "delete_batch_id IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "ix_initiative_forms_name",
                table: "initiative_forms",
                column: "name",
                unique: true,
                filter: "NOT is_archived AND NOT deleted");

            migrationBuilder.CreateIndex(
                name: "ix_initiative_forms_seq",
                table: "initiative_forms",
                column: "seq",
                unique: true);

            migrationBuilder.AddForeignKey(
                name: "fk_items_initiative_forms_initiative_form_id",
                table: "items",
                column: "initiative_form_id",
                principalTable: "initiative_forms",
                principalColumn: "id",
                onDelete: ReferentialAction.Restrict);

            // hand-written: rights, statuses, the role Submitter and the form General initiative for existing installations
            migrationBuilder.Sql(GrantRights);
            migrationBuilder.Sql(SeedStatuses);
            migrationBuilder.Sql(SeedRole);
            migrationBuilder.Sql(SeedForm);
            // end hand-written
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            // hand-written: what the old checks don't allow goes – initiatives, their forms and statuses, the right, the section and view types
            migrationBuilder.Sql("""
                DELETE FROM items WHERE type = 'initiative';
                DELETE FROM number_counters WHERE type = 'initiative';
                DELETE FROM initiative_forms;
                DELETE FROM statuses WHERE item_type = 'initiative';
                DELETE FROM group_rights WHERE area = 'initiatives';
                DELETE FROM saved_views WHERE item_type = 'initiative';
                UPDATE sections SET applies_to = array_remove(applies_to, 'initiative'), default_for = array_remove(default_for, 'initiative')
                    WHERE 'initiative' = ANY(applies_to);
                UPDATE sections SET applies_to = ARRAY['idea'] WHERE cardinality(applies_to) = 0;
                """);
            // end hand-written

            migrationBuilder.DropForeignKey(
                name: "fk_items_initiative_forms_initiative_form_id",
                table: "items");

            migrationBuilder.DropTable(
                name: "initiative_form_fields");

            migrationBuilder.DropTable(
                name: "initiative_form_groups");

            migrationBuilder.DropTable(
                name: "initiative_form_shares");

            migrationBuilder.DropTable(
                name: "initiative_forms");

            migrationBuilder.DropCheckConstraint(
                name: "ck_statuses_item_type",
                table: "statuses");

            migrationBuilder.DropCheckConstraint(
                name: "ck_sections_applies_to",
                table: "sections");

            migrationBuilder.DropCheckConstraint(
                name: "ck_saved_views_item_type",
                table: "saved_views");

            migrationBuilder.DropIndex(
                name: "ix_items_initiative_form_id",
                table: "items");

            migrationBuilder.DropCheckConstraint(
                name: "ck_items_initiative_form",
                table: "items");

            migrationBuilder.DropCheckConstraint(
                name: "ck_items_type",
                table: "items");

            migrationBuilder.DropCheckConstraint(
                name: "ck_group_rights_area",
                table: "group_rights");

            migrationBuilder.DropColumn(
                name: "initiative_form_id",
                table: "items");

            migrationBuilder.AddCheckConstraint(
                name: "ck_statuses_item_type",
                table: "statuses",
                sql: "item_type IN ('idea', 'lead', 'project')");

            migrationBuilder.AddCheckConstraint(
                name: "ck_sections_applies_to",
                table: "sections",
                sql: "cardinality(applies_to) > 0 AND applies_to <@ ARRAY['idea', 'project']::text[] AND default_for <@ applies_to");

            migrationBuilder.AddCheckConstraint(
                name: "ck_saved_views_item_type",
                table: "saved_views",
                sql: "item_type IN ('note', 'idea', 'lead', 'project', 'gate')");

            migrationBuilder.AddCheckConstraint(
                name: "ck_items_type",
                table: "items",
                sql: "type IN ('note', 'idea', 'lead', 'project')");

            migrationBuilder.AddCheckConstraint(
                name: "ck_group_rights_area",
                table: "group_rights",
                sql: "area IN ('notes', 'ideas', 'leads', 'projects', 'maps', 'history', 'persons', 'configuration', 'directory', 'mcp', 'auditlog', 'system')");
        }
    }
}
