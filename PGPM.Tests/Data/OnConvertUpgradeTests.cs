using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using PGPM.Data;
using PGPM.Items;
using PGPM.Lib.Helper;

namespace PGPM.Tests.Data;

/// <summary>
/// The upgrade of doc 20 §6.7: a database of the migration before <c>OnConvert</c>, its rows written with SQL (today's entities have
/// newer columns), migrated – the statuses a conversion moved to by their names before are <i>set on conversion</i>: the idea status
/// with <c>core</c>'s key <c>status:idea.selected</c> (renamed or not), else the live one named so; with new seqs from the counter.
/// </summary>
[TestClass]
public sealed class OnConvertUpgradeTests
{
    /// <summary>A database at the migration before this one, with these SQL statements run in it.</summary>
    private static PgpmDbContext Before(string name, string sql)
    {
        var db = PgpmDbContext.Create(TestDefaults.CreateDatabase(name));
        var migrations = db.Database.GetMigrations().ToList();
        var mine = migrations.Single(m => m.EndsWith("_OnConvert", StringComparison.Ordinal));
        db.GetService<IMigrator>().Migrate(migrations[migrations.IndexOf(mine) - 1]);
        db.Database.ExecuteSqlRaw(sql);
        return db;
    }

    private static string Status(Guid id, string type, string name, int sort, long seq, bool archived = false, bool deleted = false) =>
        $"""
        INSERT INTO statuses (id, item_type, name, color, category, sort_order, is_default, is_archived, deleted, rev, seq, created_at, updated_at)
            VALUES ('{id}', '{type}', '{name}', '#64748b', 'closed', {sort}, false, {(archived ? "true" : "false")}, {(deleted ? "true" : "false")}, 1, {seq},
            now(), now());
        """;

    private static string Key(string key, Guid id) =>
        $"INSERT INTO config_keys (entity, key, id, package) VALUES ('statuses', '{key}', '{id}', 'core');";

    [TestMethod]
    public void TheUpgradeSetsSelectedWonAndAcceptedOnConversion()
    {
        var (chosen, selected, won, oldWon, archivedWon, lost) = (Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New());
        using var db = Before("pgpm_test_on_convert_upgrade", $"""
            {Status(chosen, "idea", "Chosen", 50, 1001)}
            {Status(selected, "idea", "Selected", 60, 1002)}
            {Status(oldWon, "lead", "Won", 40, 1003, deleted: true)}
            {Status(archivedWon, "lead", "won", 30, 1004, archived: true)}
            {Status(won, "lead", "  WON ", 45, 1005)}
            {Status(lost, "lead", "Lost", 50, 1006)}
            {Key("status:idea.selected", chosen)}
            {Key("status:lead.won", oldWon)}
            UPDATE sync_counter SET value = 2000 WHERE id = 1;
            """);

        // Up to its own migration: later ones seed their own rows (doc 32: the role Assignee).
        db.GetService<IMigrator>().Migrate(db.Database.GetMigrations().Single(m => m.EndsWith("_OnConvert", StringComparison.Ordinal)));

        var flagged = db.Statuses.AsNoTracking().Where(s => s.OnConvert).ToDictionary(s => s.Id, s => s.Seq);
        var accepted = db.Statuses.AsNoTracking().Single(s => s.ItemType == ItemType.Initiative && s.Name == "Accepted");
        CollectionAssert.AreEquivalent(new[] { chosen, won, accepted.Id }, flagged.Keys.ToArray(),
            "core's key, renamed too; a deleted keyed one doesn't count, the live one of the name (any case, spaces around it) does, not the archived");
        // Every device receives them again, with their flag: idea, initiative, lead.
        CollectionAssert.AreEqual(new long[] { 2001, 2002, 2003 }, new[] { flagged[chosen], flagged[accepted.Id], flagged[won] });
        Assert.AreEqual(2003L, db.Database.SqlQuery<long>($"SELECT value AS \"Value\" FROM sync_counter WHERE id = 1").Single());
        Assert.AreEqual(1002, db.Statuses.AsNoTracking().Single(s => s.Id == selected).Seq, "the others keep theirs");
        Assert.IsFalse(db.Statuses.AsNoTracking().Any(s => s.OnConvert && s.ItemType == ItemType.Project));
    }

    /// <summary>Without such a status a type has none set on conversion: nothing else changes.</summary>
    [TestMethod]
    public void WithoutThemNothingIsSet()
    {
        using var db = Before("pgpm_test_on_convert_upgrade_none", $"""
            {Status(Ids.New(), "idea", "Picked", 50, 1001)}
            DELETE FROM statuses WHERE item_type = 'initiative';
            UPDATE sync_counter SET value = 20 WHERE id = 1;
            """);

        // Up to its own migration: later ones seed their own rows (doc 32: the role Assignee).
        db.GetService<IMigrator>().Migrate(db.Database.GetMigrations().Single(m => m.EndsWith("_OnConvert", StringComparison.Ordinal)));

        Assert.IsFalse(db.Statuses.AsNoTracking().Any(s => s.OnConvert));
        Assert.AreEqual(20L, db.Database.SqlQuery<long>($"SELECT value AS \"Value\" FROM sync_counter WHERE id = 1").Single());
    }
}
