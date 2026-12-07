using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using PGPM.Auth;
using PGPM.Auth.Rights;
using PGPM.Config;
using PGPM.Data;
using PGPM.Items;
using PGPM.Lib.Helper;

namespace PGPM.Tests.Data;

/// <summary>
/// The upgrade of doc 20 (§6.5, §6.6): a database of the migration before <c>Initiatives</c>, its rows written with SQL (today's
/// entities have newer columns), migrated – every group may submit, <i>Members</i> and <i>Innovation team</i> triage, the initiative
/// statuses, the role <i>Submitter</i> and the form <i>General initiative</i> (to Members at edit) are there, with seqs from the
/// counter; nothing else changes, nobody's access neither.
/// </summary>
[TestClass]
public sealed class InitiativeUpgradeTests
{
    private const string Members = "01970000-0000-7000-8000-000000000001";
    private const string Viewers = "01970000-0000-7000-8000-000000000002";

    /// <summary>A database at the migration before this one, with these SQL statements run in it.</summary>
    private static PgpmDbContext Before(string name, string sql)
    {
        var db = PgpmDbContext.Create(TestDefaults.CreateDatabase(name));
        var migrations = db.Database.GetMigrations().ToList();
        var mine = migrations.Single(m => m.EndsWith("_Initiatives", StringComparison.Ordinal));
        db.GetService<IMigrator>().Migrate(migrations[migrations.IndexOf(mine) - 1]);
        db.Database.ExecuteSqlRaw(sql);
        return db;
    }

    private static string Group(Guid id, string name, long seq, bool deleted = false) =>
        $"INSERT INTO groups (id, name, normalized_name, deleted, rev, seq, created_at, updated_at) VALUES ('{id}', '{name}', '{name.ToLowerInvariant()}', {(deleted ? "true" : "false")}, 1, {seq}, now(), now());";

    [TestMethod]
    public void TheUpgradeGivesAnInstallationInitiatives()
    {
        var (custom, team, gone, role, ideaNew) = (Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New());
        using var db = Before("pgpm_test_initiatives_upgrade", $"""
            {Group(Guid.Parse(Members), "Members", 1)}
            {Group(Guid.Parse(Viewers), "Viewers", 2)}
            {Group(custom, "Sales", 3)}
            {Group(team, "Innovation team", 4)}
            {Group(gone, "Old team", 5, deleted: true)}
            INSERT INTO group_rights (group_id, area, level) VALUES ('{Members}', 'notes', 'create'), ('{team}', 'ideas', 'create');
            INSERT INTO config_keys (entity, key, id, package) VALUES ('groups', 'group:innovation_team', '{team}', 'innovation-ai');
            INSERT INTO assignment_roles (id, name, sort_order, is_archived, grants, receives_requests, deleted, rev, seq, created_at, updated_at)
                VALUES ('{role}', 'Project owner', 40, false, 'report', true, false, 1, 6, now(), now());
            INSERT INTO statuses (id, item_type, name, color, category, sort_order, is_default, is_archived, deleted, rev, seq, created_at, updated_at)
                VALUES ('{ideaNew}', 'idea', 'New', '#64748b', 'open', 10, true, false, false, 1, 7, now(), now());
            UPDATE sync_counter SET value = 100 WHERE id = 1;
            """);

        db.GetService<IMigrator>().Migrate();

        var rights = db.GroupRights.AsNoTracking().Where(r => r.Area == Area.Initiatives).ToDictionary(r => r.GroupId, r => r.Level);
        Assert.AreEqual(Level.Triage, rights[Guid.Parse(Members)], "Members triage");
        Assert.AreEqual(Level.Triage, rights[team], "the Innovation team (innovation-ai's key) triages");
        Assert.AreEqual(Level.Create, rights[Guid.Parse(Viewers)], "everyone submits (decision #8)");
        Assert.AreEqual(Level.Create, rights[custom]);
        Assert.IsFalse(rights.ContainsKey(gone), "not a deleted group");
        Assert.AreEqual(2, db.GroupRights.Count(r => r.Area != Area.Initiatives && r.Area != Area.Tasks && r.Area != Area.Meetings),
            "nothing else changed (doc 32 grants Tasks and Meeting notes later)");

        var statuses = db.Statuses.AsNoTracking().Where(s => s.ItemType == ItemType.Initiative).OrderBy(s => s.SortOrder).ToList();
        CollectionAssert.AreEqual(new[] { "Submitted", "In review", "Accepted", "Declined", "Duplicate" }, statuses.Select(s => s.Name).ToArray());
        var submitted = statuses[0];
        Assert.AreEqual((true, 14, StatusCategory.Open, "pi-send"), (submitted.IsDefault, submitted.MaxDays, submitted.Category, submitted.Icon));
        CollectionAssert.AreEqual(new[] { StatusCategory.Open, StatusCategory.Open, StatusCategory.Closed, StatusCategory.Closed, StatusCategory.Closed },
            statuses.Select(s => s.Category).ToArray());
        Assert.IsTrue(statuses.Skip(1).All(s => !s.IsDefault && s.MaxDays is null && s.Rev == 1));

        var submitter = db.AssignmentRoles.AsNoTracking().Single(r => r.Name == "Submitter");
        Assert.AreEqual((ItemAccess.Report, true, 50), (submitter.Grants, submitter.ReceivesRequests, submitter.SortOrder));
        Assert.AreEqual(ItemAccess.Report, db.AssignmentRoles.AsNoTracking().Single(r => r.Id == role).Grants, "the others as they were");

        var form = db.InitiativeForms.AsNoTracking().Single();
        Assert.AreEqual(("General initiative", submitted.Id, true, false), (form.Name, form.DefaultStatusId, form.AllowFiles, form.IsArchived));
        Assert.IsFalse(string.IsNullOrWhiteSpace(form.Intro));
        var share = db.InitiativeFormShares.AsNoTracking().Single();
        Assert.AreEqual((form.Id, Guid.Parse(Members), ItemAccess.Edit), (share.FormId, share.GroupId, share.Access));
        Assert.IsFalse(db.InitiativeFormFields.Any() || db.InitiativeFormGroups.Any(), "title, description and attachments only; for everyone");

        // New seqs from the counter, so every device receives them; the counter past them. Accepted (103) once more with the next
        // migration's flag Set on conversion (OnConvertUpgradeTests).
        var seqs = statuses.Select(s => s.Seq).Append(submitter.Seq).Append(form.Seq).Append(share.Seq).Order().ToList();
        CollectionAssert.AreEqual(Enumerable.Range(101, 9).Where(i => i != 103).Select(i => (long)i).ToList(), seqs);
        Assert.IsTrue(statuses.Single(s => s.Seq == 109).Name == "Accepted" && statuses.Single(s => s.Seq == 109).OnConvert);
        // 111: the roles Assignee and Attendee of the tasks' and the meeting notes' migrations (doc 32 §7.3, §9.2).
        Assert.AreEqual(111L, db.Database.SqlQuery<long>($"SELECT value AS \"Value\" FROM sync_counter WHERE id = 1").Single());
        Assert.AreEqual(7, db.Statuses.AsNoTracking().Single(s => s.Id == ideaNew).Seq, "the others keep theirs");
    }

    /// <summary>
    /// What is there stays: a role named Submitter (any case, spaces around it) is that role – no second, its access as it was; without
    /// Members there is no group a form could go to, so no form is seeded (an admin makes one).
    /// </summary>
    [TestMethod]
    public void TheUpgradeKeepsWhatIsThere()
    {
        var (team, role) = (Ids.New(), Ids.New());
        using var db = Before("pgpm_test_initiatives_upgrade_kept", $"""
            {Group(team, "Innovation team", 1)}
            INSERT INTO assignment_roles (id, name, sort_order, is_archived, grants, receives_requests, deleted, rev, seq, created_at, updated_at)
                VALUES ('{role}', '  SUBMITTER ', 10, false, 'none', false, false, 1, 2, now(), now());
            UPDATE sync_counter SET value = 10 WHERE id = 1;
            """);

        db.GetService<IMigrator>().Migrate();

        Assert.AreEqual(Level.Create, db.GroupRights.AsNoTracking().Single(r => r.GroupId == team && r.Area == Area.Initiatives).Level,
            "without its key, a group of that name is not the package's");
        // doc 32 §7.3: the role Assignee comes with the tasks' migration.
        var roles = db.AssignmentRoles.AsNoTracking().Where(r => r.Name != "Assignee" && r.Name != "Attendee").ToList();
        Assert.AreEqual((role, ItemAccess.None), (roles.Single().Id, roles.Single().Grants), "no second Submitter, nobody's access changed");
        Assert.AreEqual(5, db.Statuses.Count(s => s.ItemType == ItemType.Initiative));
        Assert.IsFalse(db.InitiativeForms.Any(), "no Members, no form");
        Assert.AreEqual(18L, db.Database.SqlQuery<long>($"SELECT value AS \"Value\" FROM sync_counter WHERE id = 1").Single(),
            "the five statuses, Accepted once more set on conversion, the roles Assignee and Attendee (doc 32)");
        Assert.IsFalse(db.Groups.Any(g => g.Id == GroupEntity.MembersId));
    }
}
