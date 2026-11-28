using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using PGPM.Items;
using PGPM.Lib.Helper;
using PGPM.Tests.Content;
using PGPM.Tests.Sync;
using static PGPM.Tests.Mcp.McpKit;
using static PGPM.Tests.Mcp.McpToolKit;
using static PGPM.Tests.Sync.SyncKit;

namespace PGPM.Tests.Mcp;

/// <summary>
/// MCP and roles that grant access (doc 15 §4, docs/09 §5: a token never changes access): <c>assign_person</c> takes a
/// configured role by its name but refuses one that grants access, as it refuses changing or removing such an assignment
/// (<c>access_change_not_allowed</c>); <c>get_item</c> shows <c>access: report</c> and each person's <c>grants</c>,
/// <c>list_config</c> each role's; a conversion copies a granting role by its name only.
/// </summary>
[TestClass]
public sealed class McpProjectOwnerTests
{
    private static TestApp app = null!;

    [ClassInitialize]
    public static void Start(TestContext _) => app = new TestApp();

    [ClassCleanup]
    public static void Stop() => app.Dispose();

    [TestMethod]
    public async Task ATokenAssignsRolesButNeverOneThatGrantsAccess()
    {
        var group = await GroupAsync(app, "po-mcp");
        var (_, _, write) = await WriterAsync(app, "po", group);
        var (reporter, _, reporterWrite) = await WriterAsync(app, "po-reporter");
        var reporterPerson = await ProjectOwnerTests.PersonOfAsync(app, reporter);
        var tag = ContentKit.Tag();
        var granting = await ProjectOwnerTests.RoleAsync(app, ItemAccess.Report, $"Project owner {tag}");
        var plain = await ProjectOwnerTests.RoleAsync(app, ItemAccess.None, $"Coach {tag}");
        await using var client = await ClientAsync(app, write);
        var project = await OkAsync(client, "create_project", new { title = "Owned", status = (await ContentKit.StatusAsync(app, ItemType.Project)).ToString() });
        var id = project.S("id")!;

        // A role that grants nothing: by its name, any case – the configured role.
        var coached = await OkAsync(client, "assign_person", new { item = id, person = reporterPerson.ToString(), role = $"coach {tag}" });
        Assert.AreEqual("added", coached.S("outcome"));
        var person = coached.Each("persons").Single();
        Assert.AreEqual(($"Coach {tag}", true), (person.S("role"), person.Missing("grants")));
        await using (var db = app.NewDb())
        {
            Assert.AreEqual(plain, await db.Assignments.Where(a => a.ItemId == Guid.Parse(id) && a.PersonId == reporterPerson).Select(a => a.RoleId).SingleAsync());
        }
        // One that grants access: refused, and nothing changed.
        var refused = await ErrorAsync(client, "assign_person", new { item = id, person = reporterPerson.ToString(), role = $"Project owner {tag}" });
        Assert.AreEqual("access_change_not_allowed", refused.Code());
        var me = await ErrorAsync(client, "assign_person", new { item = id, person = "me", role = $"PROJECT OWNER {tag}" });
        Assert.AreEqual("access_change_not_allowed", me.Code());

        // The owner gives it in PGPM; the token can't take it away or change it, but reads it.
        await using (var db = app.NewDb())
        {
            var assignment = await db.Assignments.SingleAsync(a => a.ItemId == Guid.Parse(id) && a.PersonId == reporterPerson);
            assignment.RoleId = granting;
            assignment.Role = $"Project owner {tag}";
            await db.SaveChangesAsync();
        }
        Assert.AreEqual("access_change_not_allowed",
            (await ErrorAsync(client, "assign_person", new { item = id, person = reporterPerson.ToString(), role = $"Coach {tag}" })).Code());
        Assert.AreEqual("access_change_not_allowed", (await ErrorAsync(client, "unassign_person", new { item = id, person = reporterPerson.ToString() })).Code());
        var detail = await OkAsync(client, "get_item", new { id });
        Assert.AreEqual("report", detail.Each("persons").Single().S("grants"));
        var config = await OkAsync(client, "list_config", new { include = new[] { "roles" } });
        var roles = config.Each("roles").ToDictionary(r => r.S("name")!, r => r.S("grants"));
        Assert.AreEqual(("report", "none"), (roles[$"Project owner {tag}"], roles[$"Coach {tag}"]));

        // The project owner's own token: report access, read-only for every write.
        await using var reporterClient = await ClientAsync(app, reporterWrite);
        var mine = await OkAsync(reporterClient, "get_item", new { id });
        Assert.AreEqual("report", mine.S("access"));
        Assert.AreEqual("missing_access", (await ErrorAsync(reporterClient, "update_item", new { id, title = "Mine now" })).Code());

        // A conversion copies a granting role by its name only: the project's persons, no access.
        var idea = await OkAsync(client, "create_idea", new { title = "To convert", status = (await ContentKit.StatusAsync(app, ItemType.Idea)).ToString() });
        await using (var db = app.NewDb())
        {
            db.Assignments.Add(new AssignmentEntity
            {
                Id = Ids.New(), ItemId = Guid.Parse(idea.S("id")!), PersonId = reporterPerson, Role = $"Project owner {tag}", RoleId = granting,
            });
            await db.SaveChangesAsync();
        }
        var converted = await OkAsync(client, "convert_to_project", new { id = idea.S("id") });
        var copied = converted.Each("persons").Single();
        Assert.AreEqual(($"Project owner {tag}", true), (copied.S("role"), copied.Missing("grants")));
    }
}
