using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PGPM.Data.Migrations
{
    /// <inheritdoc />
    public partial class FormRequests : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "receives_requests",
                table: "assignment_roles",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.CreateTable(
                name: "form_requests",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    item_id = table.Column<Guid>(type: "uuid", nullable: false),
                    section_id = table.Column<Guid>(type: "uuid", nullable: false),
                    person_id = table.Column<Guid>(type: "uuid", nullable: false),
                    message = table.Column<string>(type: "text", nullable: true),
                    due_on = table.Column<DateOnly>(type: "date", nullable: true),
                    state = table.Column<string>(type: "text", nullable: false),
                    submitted_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    submitted_by = table.Column<Guid>(type: "uuid", nullable: true),
                    ended_why = table.Column<string>(type: "text", nullable: true),
                    revision = table.Column<int>(type: "integer", nullable: true),
                    submitted_values = table.Column<string>(type: "jsonb", nullable: true),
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
                    table.PrimaryKey("pk_form_requests", x => x.id);
                    table.CheckConstraint("ck_form_requests_ended_why", "ended_why IN ('cancelled', 'access_lost', 'section_removed', 'section_hidden')");
                    table.CheckConstraint("ck_form_requests_message", "message IS NULL OR char_length(message) BETWEEN 1 AND 1000");
                    table.CheckConstraint("ck_form_requests_revision", "revision IS NULL OR revision > 0");
                    table.CheckConstraint("ck_form_requests_state", "state IN ('open', 'submitted', 'cancelled')");
                    table.ForeignKey(
                        name: "fk_form_requests_items_item_id",
                        column: x => x.item_id,
                        principalTable: "items",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "fk_form_requests_persons_person_id",
                        column: x => x.person_id,
                        principalTable: "persons",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "fk_form_requests_sections_section_id",
                        column: x => x.section_id,
                        principalTable: "sections",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "ix_form_requests_delete_batch_id",
                table: "form_requests",
                column: "delete_batch_id",
                filter: "delete_batch_id IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "ix_form_requests_open",
                table: "form_requests",
                columns: new[] { "item_id", "section_id", "person_id" },
                unique: true,
                filter: "state = 'open' AND NOT deleted");

            migrationBuilder.CreateIndex(
                name: "ix_form_requests_person_id",
                table: "form_requests",
                column: "person_id");

            migrationBuilder.CreateIndex(
                name: "ix_form_requests_section_id",
                table: "form_requests",
                column: "section_id");

            migrationBuilder.CreateIndex(
                name: "ix_form_requests_seq",
                table: "form_requests",
                column: "seq",
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "form_requests");

            migrationBuilder.DropColumn(
                name: "receives_requests",
                table: "assignment_roles");
        }
    }
}
