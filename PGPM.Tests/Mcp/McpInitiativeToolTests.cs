using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using PGPM.Auth.Rights;
using PGPM.Config;
using PGPM.Items;
using PGPM.Sync;
using PGPM.Tests.Content;
using PGPM.Tests.Sync;
using static PGPM.Tests.Mcp.McpKit;
using static PGPM.Tests.Mcp.McpToolKit;

namespace PGPM.Tests.Mcp;

/// <summary>
/// Initiatives through MCP (doc 20 §6.10): <c>create_initiative</c> with <i>Initiatives: Create</i> and the server's rules (a form
/// available to the user, its fields only – required ones given, presets the form's –, the form's status and shares), the forms in
/// <c>list_config</c>, the kind in <c>search_items</c>, <c>get_item</c> (key <c>IN-12</c>) and <c>update_item</c>, whose status
/// change needs <i>Initiatives: Triage</i>.
/// </summary>
[TestClass]
public sealed class McpInitiativeToolTests
{
    private static TestApp app = null!;

    [ClassInitialize]
    public static void Start(TestContext _) => app = new TestApp();

    [ClassCleanup]
    public static void Stop() => app.Dispose();

    /// <summary>A user whose groups give exactly <i>Initiatives: Create</i> and <i>MCP: Use</i>, with the write token on.</summary>
    private static async Task<(Guid User, string Write)> SubmitterAsync(string prefix)
    {
        var group = await GroupWithRightsAsync(app, prefix, (Area.Initiatives, Level.Create), (Area.Mcp, Level.Use));
        var user = await SyncKit.UserAsync(app, prefix, group);
        await SecondFactorAsync(app, user);
        return (user, (await TurnOnAsync(app, user, "write")).Value!);
    }

    [TestMethod]
    public async Task ASubmitterCreatesAnInitiativeWithAForm()
    {
        var triage = await SyncKit.GroupAsync(app, "mcp-in-triage");
        var section = await ContentKit.SectionAsync(app, ["idea", "initiative"]);
        var (problem, problemKey) = await ContentKit.FieldAsync(app, section, FieldType.Text);
        var (output, outputKey) = await ContentKit.FieldAsync(app, section, FieldType.Text);
        var options = new JsonObject { ["options"] = new JsonArray(new JsonObject { ["id"] = "form", ["label"] = "Initiative form" }) };
        var (source, sourceKey) = await ContentKit.FieldAsync(app, section, FieldType.Select, options);
        var (other, otherKey) = await ContentKit.FieldAsync(app, section, FieldType.Text);
        var submitted = await ContentKit.StatusAsync(app, ItemType.Initiative);
        var review = await ContentKit.StatusAsync(app, ItemType.Initiative);
        var formName = $"Proposal {ContentKit.Tag()}";
        var form = await InitiativeTests.FormAsync(app, submitted, [(triage, "edit")], fields:
        [
            new JsonObject { ["fieldId"] = problem.ToString(), ["mode"] = "require" },
            new JsonObject { ["fieldId"] = output.ToString(), ["mode"] = "ask" },
            new JsonObject { ["fieldId"] = source.ToString(), ["mode"] = "preset", ["presetValue"] = "form" },
        ], name: formName);
        var (user, write) = await SubmitterAsync("mcp-in-sub");
        await using var client = await ClientAsync(app, write);

        var tools = (await client.ListToolsAsync()).Select(t => t.Name).ToList();
        CollectionAssert.Contains(tools, "create_initiative");
        CollectionAssert.DoesNotContain(tools, "create_idea", "the type's right only");
        var config = await OkAsync(client, "list_config", new { include = new[] { "initiativeForms", "itemTypes" } });
        var listed = config.Each("initiativeForms").Single(f => f.S("name") == formName);
        Assert.AreEqual(("Name of it", "edit"), (listed.S("titleLabel"), listed.Each("goesTo").Single().S("access")));
        CollectionAssert.AreEqual(new[] { $"{problemKey}:require", $"{outputKey}:ask", $"{sourceKey}:preset" },
            listed.Each("fields").Select(f => $"{f.S("key")}:{f.S("mode")}").ToArray());
        Assert.AreEqual("form", listed.Each("fields").Last().GetProperty("presetValue").GetString());
        Assert.IsTrue(config.Each("itemTypes").Single(t => t.S("type") == "initiative").GetProperty("canCreate").GetBoolean());

        Assert.AreEqual("invalid_argument", (await ErrorAsync(client, "create_initiative", new { form = formName, title = "No problem given" })).Code());
        Assert.AreEqual("invalid_argument", (await ErrorAsync(client, "create_initiative", new
        {
            form = formName, title = "A preset given", fields = new Dictionary<string, object> { [problemKey] = "Slow", [sourceKey] = "form" },
        })).Code());
        Assert.AreEqual("invalid_argument", (await ErrorAsync(client, "create_initiative", new
        {
            form = formName, title = "Not the form's", fields = new Dictionary<string, object> { [problemKey] = "Slow", [otherKey] = "x" },
        })).Code());
        Assert.AreEqual("not_found", (await ErrorAsync(client, "create_initiative", new { form = "No such form", title = "Lost" })).Code());

        var created = await OkAsync(client, "create_initiative", new
        {
            form = formName, title = "Automated invoice recognition", description = "Read invoices.",
            fields = new Dictionary<string, object> { [problemKey] = "Typing invoices takes days" },
        });
        StringAssert.Matches(created.S("key"), new System.Text.RegularExpressions.Regex("^IN-[0-9]+$"));
        // Its owner – the token's access capped at edit (docs/03 §7.2).
        Assert.AreEqual(("initiative", submitted.ToString(), "edit"), (created.S("type"), created.GetProperty("status").S("id"), created.S("access")));
        var id = Guid.Parse(created.S("id")!);
        await using (var db = app.NewDb())
        {
            var item = await db.Items.AsNoTracking().SingleAsync(i => i.Id == id);
            Assert.AreEqual((form, user), (item.InitiativeFormId, item.OwnerUserId));
            Assert.AreEqual($"{triage}:Edit", (await db.ItemShares.Where(s => s.ItemId == id && !s.Deleted).ToListAsync()).Select(s => $"{s.GroupId}:{s.Access}").Single());
            var values = await db.FieldValues.AsNoTracking().Where(v => v.ItemId == id && !v.Deleted).ToDictionaryAsync(v => v.FieldId, v => v.Value);
            Assert.AreEqual(("\"Typing invoices takes days\"", "\"form\""), (values[problem], values[source]));
            Assert.IsFalse(values.ContainsKey(output));
            Assert.IsTrue(await db.ItemSections.AnyAsync(s => s.ItemId == id && s.SectionId == section && !s.Deleted));
            Assert.IsTrue(await db.ChangeLog.AnyAsync(c => c.ItemId == id && c.Source == ChangeSource.Mcp && c.Action == "create"));
        }

        var found = await OkAsync(client, "search_items", new { type = "initiative", text = "invoice recognition" });
        Assert.AreEqual(id.ToString(), found.Each("items").Single().S("id"));
        var byKey = await OkAsync(client, "get_item", new { id = created.S("key") });
        Assert.AreEqual(id.ToString(), byKey.S("id"));
        Assert.AreEqual("missing_right", (await ErrorAsync(client, "update_item", new { id = id.ToString(), status = review.ToString() })).Code(),
            "its submitter doesn't triage");
        Assert.AreEqual("Automated invoice recognition (v2)",
            (await OkAsync(client, "update_item", new { id = id.ToString(), title = "Automated invoice recognition (v2)" })).S("title"));

        // A member of the triage group triages (Members: Initiatives: Triage).
        var (_, _, triagerWrite) = await WriterAsync(app, "mcp-in-tri", triage);
        await using var triager = await ClientAsync(app, triagerWrite);
        Assert.AreEqual(review.ToString(), (await OkAsync(triager, "update_item", new { id = id.ToString(), status = review.ToString() })).GetProperty("status").S("id"));
    }

    [TestMethod]
    public async Task WithoutTheRightOrAFormNoInitiative()
    {
        var triage = await SyncKit.GroupAsync(app, "mcp-in-none");
        var insiders = await SyncKit.GroupAsync(app, "mcp-in-insiders");
        var status = await ContentKit.StatusAsync(app, ItemType.Initiative);
        var formName = $"Closed {ContentKit.Tag()}";
        await InitiativeTests.FormAsync(app, status, [(triage, "edit")], availableTo: [insiders], name: formName);
        var (_, write) = await SubmitterAsync("mcp-in-out");
        await using var client = await ClientAsync(app, write);
        Assert.AreEqual("not_found", (await ErrorAsync(client, "create_initiative", new { form = formName, title = "Not for me" })).Code());
        var config = await OkAsync(client, "list_config", new { include = new[] { "initiativeForms" } });
        Assert.IsFalse(config.Each("initiativeForms").Any(f => f.S("name") == formName), "only the forms available to the user");

        // No Initiatives: Create, no tool.
        var group = await GroupWithRightsAsync(app, "mcp-in-noright", (Area.Mcp, Level.Use));
        var user = await SyncKit.UserAsync(app, "mcp-in-noright", group);
        await SecondFactorAsync(app, user);
        await using var without = await ClientAsync(app, (await TurnOnAsync(app, user, "write")).Value!);
        CollectionAssert.DoesNotContain((await without.ListToolsAsync()).Select(t => t.Name).ToList(), "create_initiative");
    }
}
