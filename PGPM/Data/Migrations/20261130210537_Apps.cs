using System;
using System.Collections.Generic;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PGPM.Data.Migrations
{
    /// <inheritdoc />
    public partial class Apps : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "ck_sync_evictions_root_kind",
                table: "sync_evictions");

            migrationBuilder.DropCheckConstraint(
                name: "ck_delete_batches_root_kind",
                table: "delete_batches");

            migrationBuilder.DropCheckConstraint(
                name: "ck_change_log_source",
                table: "change_log");

            migrationBuilder.AddColumn<Guid>(
                name: "app_id",
                table: "change_log",
                type: "uuid",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "apps",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    name = table.Column<string>(type: "text", nullable: false),
                    description = table.Column<string>(type: "text", nullable: true),
                    icon = table.Column<string>(type: "text", nullable: true),
                    code = table.Column<string>(type: "text", nullable: false),
                    datasets = table.Column<List<string>>(type: "text[]", nullable: false),
                    contexts = table.Column<List<string>>(type: "text[]", nullable: false),
                    settings = table.Column<string>(type: "jsonb", nullable: false),
                    write = table.Column<bool>(type: "boolean", nullable: false),
                    save_new = table.Column<bool>(type: "boolean", nullable: false),
                    delete = table.Column<bool>(type: "boolean", nullable: false),
                    ai = table.Column<bool>(type: "boolean", nullable: false),
                    owner_user_id = table.Column<Guid>(type: "uuid", nullable: false),
                    version = table.Column<int>(type: "integer", nullable: false),
                    code_changed_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    code_changed_by = table.Column<Guid>(type: "uuid", nullable: true),
                    code_changed_via = table.Column<string>(type: "text", nullable: true),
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
                    table.PrimaryKey("pk_apps", x => x.id);
                    table.CheckConstraint("ck_apps_code", "char_length(code) <= 262144");
                    table.CheckConstraint("ck_apps_code_changed_via", "code_changed_via IN ('ui', 'ai', 'restore', 'package')");
                    table.CheckConstraint("ck_apps_flags", "write OR (NOT save_new AND NOT \"delete\")");
                    table.CheckConstraint("ck_apps_name", "char_length(name) BETWEEN 1 AND 120");
                });

            migrationBuilder.CreateTable(
                name: "app_shares",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    app_id = table.Column<Guid>(type: "uuid", nullable: false),
                    group_id = table.Column<Guid>(type: "uuid", nullable: true),
                    user_id = table.Column<Guid>(type: "uuid", nullable: true),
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
                    table.PrimaryKey("pk_app_shares", x => x.id);
                    table.CheckConstraint("ck_app_shares_access", "access IN ('read', 'edit', 'manage')");
                    table.CheckConstraint("ck_app_shares_target", "(group_id IS NULL) <> (user_id IS NULL)");
                    table.ForeignKey(
                        name: "fk_app_shares_apps_app_id",
                        column: x => x.app_id,
                        principalTable: "apps",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "fk_app_shares_groups_group_id",
                        column: x => x.group_id,
                        principalTable: "groups",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_app_shares_users_user_id",
                        column: x => x.user_id,
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "app_versions",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    app_id = table.Column<Guid>(type: "uuid", nullable: false),
                    n = table.Column<int>(type: "integer", nullable: false),
                    code = table.Column<string>(type: "text", nullable: false),
                    datasets = table.Column<List<string>>(type: "text[]", nullable: false),
                    flags = table.Column<string>(type: "jsonb", nullable: false),
                    source = table.Column<string>(type: "text", nullable: false),
                    user_id = table.Column<Guid>(type: "uuid", nullable: true),
                    chat_message_id = table.Column<Guid>(type: "uuid", nullable: true),
                    summary = table.Column<string>(type: "text", nullable: true),
                    created_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_app_versions", x => x.id);
                    table.CheckConstraint("ck_app_versions_source", "source IN ('ui', 'ai', 'restore', 'package')");
                    table.ForeignKey(
                        name: "fk_app_versions_apps_app_id",
                        column: x => x.app_id,
                        principalTable: "apps",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.AddCheckConstraint(
                name: "ck_sync_evictions_root_kind",
                table: "sync_evictions",
                sql: "root_kind IN ('item', 'map', 'report', 'app')");

            migrationBuilder.AddCheckConstraint(
                name: "ck_delete_batches_root_kind",
                table: "delete_batches",
                sql: "root_kind IN ('item', 'map', 'other', 'app')");

            migrationBuilder.AddCheckConstraint(
                name: "ck_change_log_source",
                table: "change_log",
                sql: "source IN ('ui', 'mcp', 'admin', 'directory', 'restore', 'system', 'ai', 'app')");

            migrationBuilder.CreateIndex(
                name: "ix_app_shares_app_id_group_id",
                table: "app_shares",
                columns: new[] { "app_id", "group_id" },
                unique: true,
                filter: "NOT deleted AND group_id IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "ix_app_shares_app_id_user_id",
                table: "app_shares",
                columns: new[] { "app_id", "user_id" },
                unique: true,
                filter: "NOT deleted AND user_id IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "ix_app_shares_delete_batch_id",
                table: "app_shares",
                column: "delete_batch_id",
                filter: "delete_batch_id IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "ix_app_shares_group_id_app_id",
                table: "app_shares",
                columns: new[] { "group_id", "app_id" },
                filter: "NOT deleted AND group_id IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "ix_app_shares_seq",
                table: "app_shares",
                column: "seq",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_app_shares_user_id_app_id",
                table: "app_shares",
                columns: new[] { "user_id", "app_id" },
                filter: "NOT deleted AND user_id IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "ix_app_versions_app_id_n",
                table: "app_versions",
                columns: new[] { "app_id", "n" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_apps_delete_batch_id",
                table: "apps",
                column: "delete_batch_id",
                filter: "delete_batch_id IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "ix_apps_owner_user_id",
                table: "apps",
                column: "owner_user_id");

            migrationBuilder.CreateIndex(
                name: "ix_apps_seq",
                table: "apps",
                column: "seq",
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "app_shares");

            migrationBuilder.DropTable(
                name: "app_versions");

            migrationBuilder.DropTable(
                name: "apps");

            migrationBuilder.DropCheckConstraint(
                name: "ck_sync_evictions_root_kind",
                table: "sync_evictions");

            migrationBuilder.DropCheckConstraint(
                name: "ck_delete_batches_root_kind",
                table: "delete_batches");

            migrationBuilder.DropCheckConstraint(
                name: "ck_change_log_source",
                table: "change_log");

            migrationBuilder.DropColumn(
                name: "app_id",
                table: "change_log");

            migrationBuilder.AddCheckConstraint(
                name: "ck_sync_evictions_root_kind",
                table: "sync_evictions",
                sql: "root_kind IN ('item', 'map', 'report')");

            migrationBuilder.AddCheckConstraint(
                name: "ck_delete_batches_root_kind",
                table: "delete_batches",
                sql: "root_kind IN ('item', 'map', 'other')");

            migrationBuilder.AddCheckConstraint(
                name: "ck_change_log_source",
                table: "change_log",
                sql: "source IN ('ui', 'mcp', 'admin', 'directory', 'restore', 'system')");
        }
    }
}
