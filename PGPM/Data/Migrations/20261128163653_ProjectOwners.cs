using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PGPM.Data.Migrations
{
    /// <inheritdoc />
    public partial class ProjectOwners : Migration
    {
        // hand-written: the configured role of existing assignments (doc 15 §3)
        /// <summary>
        /// An assignment whose role text is a live role's name (ignoring case and spaces around it) refers to that role; the
        /// changed rows get new seqs from the counter, so every device receives them again with their <c>roleId</c>. Nobody's
        /// access changes: every existing role grants none.
        /// </summary>
        public const string MatchRoles = """
            WITH matched AS (
                SELECT a.id, r.id AS role_id, row_number() OVER (ORDER BY a.seq) AS n
                FROM assignments a JOIN assignment_roles r ON NOT r.deleted AND lower(r.name) = lower(btrim(a.role))
                WHERE a.role IS NOT NULL AND a.role_id IS NULL)
            UPDATE assignments a SET role_id = m.role_id, seq = (SELECT value FROM sync_counter WHERE id = 1) + m.n FROM matched m WHERE a.id = m.id;
            UPDATE sync_counter SET value = value + (SELECT count(*) FROM assignments WHERE role_id IS NOT NULL) WHERE id = 1;
            """;
        // end hand-written

        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "ck_item_shares_access",
                table: "item_shares");

            migrationBuilder.AddColumn<Guid>(
                name: "role_id",
                table: "assignments",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "grants",
                table: "assignment_roles",
                type: "text",
                nullable: false,
                defaultValueSql: "'none'");

            migrationBuilder.AddCheckConstraint(
                name: "ck_item_shares_access",
                table: "item_shares",
                sql: "access IN ('read', 'report', 'edit', 'manage')");

            migrationBuilder.CreateIndex(
                name: "ix_assignments_role_id",
                table: "assignments",
                column: "role_id");

            migrationBuilder.AddCheckConstraint(
                name: "ck_assignment_roles_grants",
                table: "assignment_roles",
                sql: "grants IN ('none', 'read', 'report', 'edit', 'manage')");

            migrationBuilder.AddForeignKey(
                name: "fk_assignments_assignment_roles_role_id",
                table: "assignments",
                column: "role_id",
                principalTable: "assignment_roles",
                principalColumn: "id",
                onDelete: ReferentialAction.SetNull);

            // hand-written: the configured role of existing assignments, by name
            migrationBuilder.Sql(MatchRoles);
            // end hand-written
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            // hand-written: report shares become read shares, which the old check allows
            migrationBuilder.Sql("UPDATE item_shares SET access = 'read' WHERE access = 'report'");
            // end hand-written

            migrationBuilder.DropForeignKey(
                name: "fk_assignments_assignment_roles_role_id",
                table: "assignments");

            migrationBuilder.DropCheckConstraint(
                name: "ck_item_shares_access",
                table: "item_shares");

            migrationBuilder.DropIndex(
                name: "ix_assignments_role_id",
                table: "assignments");

            migrationBuilder.DropCheckConstraint(
                name: "ck_assignment_roles_grants",
                table: "assignment_roles");

            migrationBuilder.DropColumn(
                name: "role_id",
                table: "assignments");

            migrationBuilder.DropColumn(
                name: "grants",
                table: "assignment_roles");

            migrationBuilder.AddCheckConstraint(
                name: "ck_item_shares_access",
                table: "item_shares",
                sql: "access IN ('read', 'edit', 'manage')");
        }
    }
}
