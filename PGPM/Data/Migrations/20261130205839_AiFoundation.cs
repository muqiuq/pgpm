using System;
using System.Collections.Generic;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace PGPM.Data.Migrations
{
    /// <inheritdoc />
    public partial class AiFoundation : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "ck_group_rights_area",
                table: "group_rights");

            migrationBuilder.CreateTable(
                name: "ai_budget_state",
                columns: table => new
                {
                    period = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    notified80 = table.Column<bool>(type: "boolean", nullable: false),
                    notified90 = table.Column<bool>(type: "boolean", nullable: false),
                    notified100 = table.Column<bool>(type: "boolean", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_ai_budget_state", x => x.period);
                });

            migrationBuilder.CreateTable(
                name: "ai_chats",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    user_id = table.Column<Guid>(type: "uuid", nullable: false),
                    subject_type = table.Column<string>(type: "text", nullable: false),
                    subject_id = table.Column<Guid>(type: "uuid", nullable: false),
                    title = table.Column<string>(type: "text", nullable: true),
                    model_id = table.Column<Guid>(type: "uuid", nullable: true),
                    effort = table.Column<string>(type: "text", nullable: true),
                    notes = table.Column<string>(type: "text", nullable: true),
                    created_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    updated_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    deleted_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_ai_chats", x => x.id);
                    table.CheckConstraint("ck_ai_chats_subject_type", "subject_type IN ('app')");
                    table.ForeignKey(
                        name: "fk_ai_chats_users_user_id",
                        column: x => x.user_id,
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "ai_models",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    label = table.Column<string>(type: "text", nullable: false),
                    provider_id = table.Column<string>(type: "text", nullable: false),
                    model = table.Column<string>(type: "text", nullable: false),
                    family = table.Column<string>(type: "text", nullable: false),
                    efforts = table.Column<List<string>>(type: "text[]", nullable: false),
                    default_effort = table.Column<string>(type: "text", nullable: true),
                    max_tokens = table.Column<int>(type: "integer", nullable: false),
                    context_tokens = table.Column<int>(type: "integer", nullable: true),
                    temperature = table.Column<decimal>(type: "numeric", nullable: true),
                    stream = table.Column<bool>(type: "boolean", nullable: false),
                    tools = table.Column<bool>(type: "boolean", nullable: false),
                    vision = table.Column<bool>(type: "boolean", nullable: false),
                    cache_control = table.Column<bool>(type: "boolean", nullable: false),
                    zdr = table.Column<bool>(type: "boolean", nullable: false),
                    api = table.Column<string>(type: "text", nullable: false),
                    edit_format = table.Column<string>(type: "text", nullable: false),
                    stronger_model_id = table.Column<Guid>(type: "uuid", nullable: true),
                    uses = table.Column<List<string>>(type: "text[]", nullable: false),
                    default_for = table.Column<List<string>>(type: "text[]", nullable: false),
                    enabled = table.Column<bool>(type: "boolean", nullable: false),
                    sort_order = table.Column<int>(type: "integer", nullable: false),
                    created_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    updated_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_ai_models", x => x.id);
                    table.CheckConstraint("ck_ai_models_api", "api IN ('chat', 'responses')");
                    table.CheckConstraint("ck_ai_models_edit_format", "edit_format IN ('replace', 'patch')");
                    table.CheckConstraint("ck_ai_models_label", "char_length(label) BETWEEN 1 AND 100");
                    table.CheckConstraint("ck_ai_models_patch", "edit_format <> 'patch' OR api = 'responses'");
                    table.ForeignKey(
                        name: "fk_ai_models_ai_models_stronger_model_id",
                        column: x => x.stronger_model_id,
                        principalTable: "ai_models",
                        principalColumn: "id",
                        onDelete: ReferentialAction.SetNull);
                });

            migrationBuilder.CreateTable(
                name: "ai_requests",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityAlwaysColumn),
                    at = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    work_id = table.Column<Guid>(type: "uuid", nullable: true),
                    purpose = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    role = table.Column<string>(type: "text", nullable: false),
                    attempt = table.Column<int>(type: "integer", nullable: false),
                    model_asked = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                    model_served = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: true),
                    provider = table.Column<string>(type: "character varying(128)", maxLength: 128, nullable: true),
                    generation_id = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: true),
                    prompt_version = table.Column<string>(type: "character varying(32)", maxLength: 32, nullable: true),
                    request = table.Column<byte[]>(type: "bytea", nullable: false),
                    response = table.Column<byte[]>(type: "bytea", nullable: true),
                    truncated = table.Column<bool>(type: "boolean", nullable: false),
                    http_status = table.Column<int>(type: "integer", nullable: true),
                    outcome = table.Column<string>(type: "text", nullable: false),
                    error = table.Column<string>(type: "character varying(1000)", maxLength: 1000, nullable: true),
                    duration_ms = table.Column<int>(type: "integer", nullable: false),
                    prompt_tokens = table.Column<int>(type: "integer", nullable: true),
                    completion_tokens = table.Column<int>(type: "integer", nullable: true),
                    reasoning_tokens = table.Column<int>(type: "integer", nullable: true),
                    cached_tokens = table.Column<int>(type: "integer", nullable: true),
                    cache_write_tokens = table.Column<int>(type: "integer", nullable: true),
                    cost = table.Column<decimal>(type: "numeric(12,6)", nullable: true),
                    user_id = table.Column<Guid>(type: "uuid", nullable: true),
                    chat_id = table.Column<Guid>(type: "uuid", nullable: true),
                    run_id = table.Column<Guid>(type: "uuid", nullable: true),
                    subject_type = table.Column<string>(type: "character varying(32)", maxLength: 32, nullable: true),
                    subject_id = table.Column<Guid>(type: "uuid", nullable: true),
                    clearance = table.Column<short>(type: "smallint", nullable: false, defaultValue: (short)1)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_ai_requests", x => x.id);
                    table.CheckConstraint("ck_ai_requests_clearance", "clearance BETWEEN 1 AND 3");
                    table.CheckConstraint("ck_ai_requests_outcome", "outcome IN ('ok', 'http_error', 'timeout', 'connect_error', 'invalid_output', 'blocked_by_guard', 'stopped', 'length')");
                    table.CheckConstraint("ck_ai_requests_role", "role IN ('main', 'verify', 'guard')");
                });

            migrationBuilder.CreateTable(
                name: "ai_spending",
                columns: table => new
                {
                    day = table.Column<DateOnly>(type: "date", nullable: false),
                    purpose = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    model = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                    user_id = table.Column<Guid>(type: "uuid", nullable: false),
                    requests = table.Column<int>(type: "integer", nullable: false),
                    cost = table.Column<decimal>(type: "numeric(12,6)", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_ai_spending", x => new { x.day, x.purpose, x.model, x.user_id });
                });

            migrationBuilder.CreateTable(
                name: "ai_chat_messages",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    chat_id = table.Column<Guid>(type: "uuid", nullable: false),
                    seq = table.Column<int>(type: "integer", nullable: false),
                    turn = table.Column<int>(type: "integer", nullable: false),
                    role = table.Column<string>(type: "text", nullable: false),
                    content = table.Column<string>(type: "text", nullable: true),
                    reasoning = table.Column<string>(type: "text", nullable: true),
                    native = table.Column<string>(type: "jsonb", nullable: true),
                    native_api = table.Column<string>(type: "text", nullable: true),
                    tool_calls = table.Column<string>(type: "jsonb", nullable: true),
                    tool_call_id = table.Column<string>(type: "text", nullable: true),
                    tool_name = table.Column<string>(type: "text", nullable: true),
                    version = table.Column<int>(type: "integer", nullable: true),
                    checks = table.Column<string>(type: "jsonb", nullable: true),
                    stopped = table.Column<bool>(type: "boolean", nullable: false),
                    error = table.Column<string>(type: "text", nullable: true),
                    request_ids = table.Column<List<long>>(type: "bigint[]", nullable: false),
                    tokens_in = table.Column<int>(type: "integer", nullable: false),
                    tokens_out = table.Column<int>(type: "integer", nullable: false),
                    cost = table.Column<decimal>(type: "numeric(12,6)", nullable: false),
                    created_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_ai_chat_messages", x => x.id);
                    table.CheckConstraint("ck_ai_chat_messages_role", "role IN ('user', 'assistant', 'tool')");
                    table.ForeignKey(
                        name: "fk_ai_chat_messages_ai_chats_chat_id",
                        column: x => x.chat_id,
                        principalTable: "ai_chats",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.AddCheckConstraint(
                name: "ck_group_rights_area",
                table: "group_rights",
                sql: "area IN ('notes', 'ideas', 'leads', 'projects', 'initiatives', 'maps', 'history', 'persons', 'configuration', 'directory', 'mcp', 'auditlog', 'system', 'ai', 'apps', 'appwrites')");

            migrationBuilder.CreateIndex(
                name: "ix_ai_chat_messages_chat_id_seq",
                table: "ai_chat_messages",
                columns: new[] { "chat_id", "seq" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_ai_chats_updated_at",
                table: "ai_chats",
                column: "updated_at");

            migrationBuilder.CreateIndex(
                name: "ix_ai_chats_user_id_subject_type_subject_id",
                table: "ai_chats",
                columns: new[] { "user_id", "subject_type", "subject_id" });

            migrationBuilder.CreateIndex(
                name: "ix_ai_models_label",
                table: "ai_models",
                column: "label",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_ai_models_stronger_model_id",
                table: "ai_models",
                column: "stronger_model_id");

            migrationBuilder.CreateIndex(
                name: "ix_ai_requests_at",
                table: "ai_requests",
                column: "at");

            migrationBuilder.CreateIndex(
                name: "ix_ai_requests_run_id",
                table: "ai_requests",
                column: "run_id");

            migrationBuilder.CreateIndex(
                name: "ix_ai_requests_user_id",
                table: "ai_requests",
                column: "user_id");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "ai_budget_state");

            migrationBuilder.DropTable(
                name: "ai_chat_messages");

            migrationBuilder.DropTable(
                name: "ai_models");

            migrationBuilder.DropTable(
                name: "ai_requests");

            migrationBuilder.DropTable(
                name: "ai_spending");

            migrationBuilder.DropTable(
                name: "ai_chats");

            migrationBuilder.DropCheckConstraint(
                name: "ck_group_rights_area",
                table: "group_rights");

            migrationBuilder.AddCheckConstraint(
                name: "ck_group_rights_area",
                table: "group_rights",
                sql: "area IN ('notes', 'ideas', 'leads', 'projects', 'initiatives', 'maps', 'history', 'persons', 'configuration', 'directory', 'mcp', 'auditlog', 'system')");
        }
    }
}
