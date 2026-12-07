using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql;
using PGPM.Data;

namespace PGPM.Tests.Data;

/// <summary>
/// The upgrade of docs/18 §7: a database of the migration before <c>PersonsOnDevice</c>, its rows written with SQL (today's
/// entities have newer columns), migrated – <c>person_refs</c> holds every reason of §3.1, from the rows as they were.
/// </summary>
[TestClass]
public sealed class PersonRefsBackfillTests
{
    [TestMethod]
    public void TheMigrationBackfillsEveryReasonFromTheRowsAsTheyAre()
    {
        var connection = TestDefaults.CreateDatabase("pgpm_test_person_refs");
        using var db = PgpmDbContext.Create(connection);
        var migrations = db.Database.GetMigrations().ToList();
        var mine = migrations.Single(m => m.EndsWith("_PersonsOnDevice", StringComparison.Ordinal));
        var migrator = db.GetService<IMigrator>();
        migrator.Migrate(migrations[migrations.IndexOf(mine) - 1]);

        var id = new Dictionary<string, Guid>();
        Guid Id(string name) => id.TryGetValue(name, out var g) ? g : id[name] = Guid.CreateVersion7();
        var seq = 1000L;
        string Synced(string? by = null, string? updatedBy = null, bool deleted = false) =>
            $"{++seq}, 1, {(deleted ? "true" : "false")}, now(), {Who(by)}, now(), {Who(updatedBy ?? by)}";
        string Who(string? user) => user is null ? "NULL" : $"'{Id(user)}'";
        long Next() => ++seq;
        const string SyncedColumns = "seq, rev, deleted, created_at, created_by, updated_at, updated_by";
        var sql = $"""
            INSERT INTO users (id, username, normalized_username, display_name, is_admin, is_active, must_change_password, security_stamp,
                is_totp_enabled, failed_login_count, lockout_count, created_at)
            VALUES ('{Id("owner")}', 'bf-owner', 'bf-owner', 'Owner', false, true, false, 's', false, 0, 0, now()),
                ('{Id("editor")}', 'bf-editor', 'bf-editor', 'Editor', false, true, false, 's', false, 0, 0, now()),
                ('{Id("decider")}', 'bf-decider', 'bf-decider', 'Decider', false, true, false, 's', false, 0, 0, now());
            INSERT INTO persons (id, source, display_name, is_active, user_id, created_by, seq) VALUES
                ('{Id("ownerP")}', 'manual', 'Owner', true, '{Id("owner")}', NULL, {Next()}),
                ('{Id("editorP")}', 'manual', 'Editor', true, '{Id("editor")}', NULL, {Next()}),
                ('{Id("deciderP")}', 'manual', 'Decider', true, '{Id("decider")}', NULL, {Next()}),
                ('{Id("extern")}', 'manual', 'Extern', true, NULL, '{Id("decider")}', {Next()}),
                ('{Id("assigned")}', 'microsoft', 'Assigned', true, NULL, NULL, {Next()}),
                ('{Id("inField")}', 'microsoft', 'In a field', true, NULL, NULL, {Next()}),
                ('{Id("onMap")}', 'microsoft', 'On a map', true, NULL, NULL, {Next()}),
                ('{Id("unassigned")}', 'microsoft', 'Was assigned', true, NULL, NULL, {Next()}),
                ('{Id("nobody")}', 'microsoft', 'Nobody', true, NULL, NULL, {Next()});
            INSERT INTO items (id, type, title, owner_user_id, tags, pinned, {SyncedColumns})
                VALUES ('{Id("note")}', 'note', 'Old note', '{Id("owner")}', '{"{}"}', false, {Synced("owner", "editor")});
            INSERT INTO sections (id, name, applies_to, default_for, sort_order, collapsed_by_default, is_archived, {SyncedColumns})
                VALUES ('{Id("section")}', 'Old section', ARRAY['idea'], ARRAY[]::text[], 1, false, false, {Synced()});
            INSERT INTO field_definitions (id, section_id, key, label, type, config, required, sort_order, is_archived, {SyncedColumns})
                VALUES ('{Id("field")}', '{Id("section")}', 'bf_owner', 'Business owner', 'person', '{"{}"}', false, 1, false, {Synced()});
            INSERT INTO field_values (id, item_id, field_id, value, {SyncedColumns})
                VALUES ('{Id("value")}', '{Id("note")}', '{Id("field")}', '["{Id("inField")}", "not-a-uuid"]', {Synced("editor")});
            INSERT INTO milestones (id, item_id, kind, title, status, sort_order, decided_by, {SyncedColumns})
                VALUES ('{Id("gate")}', '{Id("note")}', 'gate', 'G1', 'planned', 'a0', '{Id("decider")}', {Synced("owner")});
            INSERT INTO assignments (id, milestone_id, person_id, sort_order, {SyncedColumns}) VALUES
                ('{Id("a1")}', '{Id("gate")}', '{Id("assigned")}', 'a0', {Synced("owner")}),
                ('{Id("a2")}', '{Id("gate")}', '{Id("unassigned")}', 'a1', {Synced("owner", deleted: true)});
            INSERT INTO maps (id, kind, name, owner_user_id, settings, is_template, {SyncedColumns})
                VALUES ('{Id("map")}', 'canvas', 'Old map', '{Id("editor")}', '{"{}"}', false, {Synced("editor")});
            INSERT INTO map_layers (id, map_id, name, sort_order, is_visible, is_locked, {SyncedColumns})
                VALUES ('{Id("layer")}', '{Id("map")}', 'Base', 'a0', true, false, {Synced("editor")});
            INSERT INTO map_elements (id, map_id, layer_id, kind, z, x, y, width, height, style, person_id, {SyncedColumns})
                VALUES ('{Id("card")}', '{Id("map")}', '{Id("layer")}', 'person', 'a0', 0, 0, 100, 50, '{"{}"}', '{Id("onMap")}', {Synced("decider")});
            """;
        using (var connectionToSeed = new NpgsqlConnection(connection))
        {
            connectionToSeed.Open();
            using var command = new NpgsqlCommand(sql, connectionToSeed);
            command.ExecuteNonQuery();
        }

        migrator.Migrate(mine);

        var names = id.ToDictionary(kv => kv.Value, kv => kv.Key);
        string Name(Guid? g) => g is { } x ? names.GetValueOrDefault(x, "?") : "-";
        // Today's entity has newer columns (doc 32: level): only what this migration made is read.
        var refs = db.PersonRefs.AsNoTracking().Where(r => id.Values.Contains(r.PersonId))
            .Select(r => new { r.PersonId, r.Kind, r.ItemId, r.MapId, r.SectionId, r.UserId }).ToList()
            .Select(r => $"{Name(r.PersonId)} {EnumText.Of(r.Kind)} {Name(r.ItemId)} {Name(r.MapId)} {Name(r.SectionId)} {Name(r.UserId)}")
            .Order(StringComparer.Ordinal).ToList();
        CollectionAssert.AreEqual(new[]
        {
            "assigned assigned note - - -",
            "deciderP author note - - -",
            "deciderP author - map - -",
            "deciderP self - - - decider",
            "editorP author note - - -",
            "editorP author note - section -",
            "editorP author - map - -",
            "editorP owner - map - -",
            "editorP self - - - editor",
            "extern self - - - decider",
            "inField field note - section -",
            "onMap map - map - -",
            "ownerP author note - - -",
            "ownerP owner note - - -",
            "ownerP self - - - owner",
        }.Order(StringComparer.Ordinal).ToList(), refs, string.Join("\n", refs));
    }
}
