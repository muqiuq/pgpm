using System.Net;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using PGPM.Audit;
using PGPM.Auth;
using PGPM.Data;
using PGPM.Lib.Helper;
using PGPM.Tests.Sync;
using static PGPM.Tests.Sync.SyncKit;

namespace PGPM.Tests.Config;

/// <summary>
/// The configuration's admin endpoints (docs/03 §3.3), on a database of their own (a section's access resets every device):
/// statuses with one default per type, sections and who may see them, fields with their scores' validation, templates with
/// everything below them, roles – and every change reaches the devices through the sync.
/// </summary>
// It restricts a section to a group, which rightly resets every user whose view changes (docs/02 §11.5, docs/14 §2.5) – users of other
// classes in the shared database too: run alone, after the parallel classes.
[DoNotParallelize]
[TestClass]
public sealed class ConfigEndpointTests
{
    private static TestApp app = null!;

    [ClassInitialize]
    public static void Start(TestContext _)
    {
        var connection = TestDefaults.CreateDatabase("pgpm_test_config");
        using (var db = PgpmDbContext.Create(connection))
        {
            DatabaseMigrator.Migrate(db, NullLogger.Instance);
            TestUsers.Seed(db);
        }
        app = new TestApp(new Dictionary<string, string?> { ["Database:ConnectionString"] = connection });
    }

    [ClassCleanup]
    public static void Stop() => app.Dispose();

    private static HttpClient Manager() => app.ClientWithRights("Configuration:Manage");

    private static async Task<JsonObject> SendAsync(HttpClient client, HttpMethod method, string url, JsonNode? body = null, HttpStatusCode expected = HttpStatusCode.OK)
    {
        using var request = new HttpRequestMessage(method, url);
        if (body is not null)
        {
            request.Content = new StringContent(body.ToJsonString(), System.Text.Encoding.UTF8, "application/json");
        }
        using var response = await client.SendAsync(request);
        var text = await response.Content.ReadAsStringAsync();
        Assert.AreEqual(expected, response.StatusCode, text);
        return text.Length == 0 ? [] : JsonNode.Parse(text) is JsonObject o ? o : new JsonObject { ["list"] = JsonNode.Parse(text) };
    }

    private static string Tag() => Guid.NewGuid().ToString("N")[..8];

    private static JsonObject Status(string type, string name, bool? isDefault = null) => new()
    {
        ["itemType"] = type, ["name"] = name, ["color"] = "#64748b", ["category"] = "open", ["isDefault"] = isDefault,
    };

    [TestMethod]
    public async Task StatusesKeepOneDefaultPerTypeAndReachTheDevices()
    {
        var m = Manager();
        var a = await SendAsync(m, HttpMethod.Post, "/api/v1/config/statuses", Status("lead", $"First {Tag()}"));
        var leadDefault = a.Bool("isDefault");
        var b = await SendAsync(m, HttpMethod.Post, "/api/v1/config/statuses", Status("lead", $"Second {Tag()}", true));
        Assert.IsTrue(b.Bool("isDefault"));
        await SendAsync(m, HttpMethod.Post, $"/api/v1/config/statuses/{b.Str("id")}/archive", expected: HttpStatusCode.Conflict);
        var update = Status("lead", a.Str("name")!, true);
        await SendAsync(m, HttpMethod.Put, $"/api/v1/config/statuses/{a.Str("id")}", update);
        var archived = await SendAsync(m, HttpMethod.Post, $"/api/v1/config/statuses/{b.Str("id")}/archive");
        Assert.IsTrue(archived.Bool("isArchived"));
        await SendAsync(m, HttpMethod.Post, "/api/v1/config/statuses", Status("lead", a.Str("name")!.ToUpperInvariant()), HttpStatusCode.Conflict);
        await SendAsync(m, HttpMethod.Post, "/api/v1/config/statuses", Status("note", "Notes have none"), HttpStatusCode.BadRequest);
        await using (var db = app.NewDb())
        {
            var leads = await db.Statuses.Where(s => s.ItemType == Items.ItemType.Lead && !s.Deleted).OrderByDescending(s => s.SortOrder).Select(s => s.Id).ToListAsync();
            var ordered = await SendAsync(m, HttpMethod.Put, "/api/v1/config/statuses/order",
                new JsonObject { ["itemType"] = "lead", ["ids"] = new JsonArray([.. leads.Select(id => (JsonNode)id.ToString())]) });
            Assert.AreEqual(leads[0].ToString(), ordered["list"]![0].Str("id"));
            Assert.AreEqual(1, await db.Statuses.CountAsync(s => s.ItemType == Items.ItemType.Lead && s.IsDefault));
        }
        var device = new SyncClient(app.Client(TestUsers.Member));
        await device.SyncAllAsync();
        Assert.IsTrue(device.Row("statuses", Guid.Parse(a.Str("id")!))!.Bool("isDefault"));
        Assert.IsTrue(device.Row("statuses", Guid.Parse(b.Str("id")!))!.Bool("isArchived"));
        _ = leadDefault;
    }

    /// <summary>
    /// <i>Set on conversion</i> (doc 20 §6.7): at most one status per type – setting it takes it from the other –, none of projects,
    /// not an archived one; an update that leaves it out keeps it; every device gets the flag.
    /// </summary>
    [TestMethod]
    public async Task OneStatusPerTypeIsSetOnConversion()
    {
        var m = Manager();
        JsonObject Flagged(string type, string name, bool? onConvert)
        {
            var body = Status(type, name);
            body["category"] = "closed";
            body["onConvert"] = onConvert;
            return body;
        }
        var acceptedName = $"Accepted {Tag()}";
        var accepted = await SendAsync(m, HttpMethod.Post, "/api/v1/config/statuses", Flagged("initiative", acceptedName, true));
        Assert.IsTrue(accepted.Bool("onConvert"));
        var takenName = $"Taken up {Tag()}";
        var taken = await SendAsync(m, HttpMethod.Post, "/api/v1/config/statuses", Flagged("initiative", takenName, null));
        Assert.IsFalse(taken.Bool("onConvert"));
        var moved = await SendAsync(m, HttpMethod.Put, $"/api/v1/config/statuses/{taken.Str("id")}", Flagged("initiative", takenName, true));
        Assert.IsTrue(moved.Bool("onConvert"));
        await using (var db = app.NewDb())
        {
            Assert.AreEqual(Guid.Parse(taken.Str("id")!),
                await db.Statuses.Where(s => s.ItemType == Items.ItemType.Initiative && s.OnConvert && !s.Deleted).Select(s => s.Id).SingleAsync(), "taken from the first");
        }
        // Left out on an update: unchanged.
        var renamed = await SendAsync(m, HttpMethod.Put, $"/api/v1/config/statuses/{taken.Str("id")}", Flagged("initiative", $"{takenName} 2", null));
        Assert.IsTrue(renamed.Bool("onConvert"));
        await SendAsync(m, HttpMethod.Post, "/api/v1/config/statuses", Flagged("project", $"Done {Tag()}", true), HttpStatusCode.BadRequest);
        await SendAsync(m, HttpMethod.Post, $"/api/v1/config/statuses/{accepted.Str("id")}/archive");
        await SendAsync(m, HttpMethod.Put, $"/api/v1/config/statuses/{accepted.Str("id")}", Flagged("initiative", acceptedName, true), HttpStatusCode.Conflict);
        var leadWon = await SendAsync(m, HttpMethod.Post, "/api/v1/config/statuses", Flagged("lead", $"Won {Tag()}", true));
        Assert.IsTrue(leadWon.Bool("onConvert"), "one per type: the initiatives' stays");

        var device = new SyncClient(app.Client(TestUsers.Member));
        await device.SyncAllAsync();
        Assert.IsTrue(device.Row("statuses", Guid.Parse(taken.Str("id")!))!.Bool("onConvert"));
        Assert.IsFalse(device.Row("statuses", Guid.Parse(accepted.Str("id")!))!.Bool("onConvert"));
        Assert.IsTrue(device.Row("statuses", Guid.Parse(leadWon.Str("id")!))!.Bool("onConvert"));
    }

    [TestMethod]
    public async Task ASectionsAccessDecidesWhoSeesItAndResetsWhomItConcerns()
    {
        var m = Manager();
        var member = new SyncClient(app.Client(TestUsers.Member));
        var viewer = new SyncClient(app.Client(TestUsers.Viewer));
        await member.SyncAllAsync();
        await viewer.SyncAllAsync();
        var section = await SendAsync(m, HttpMethod.Post, "/api/v1/config/sections", new JsonObject
        {
            ["name"] = $"Board {Tag()}", ["appliesTo"] = new JsonArray("idea"), ["defaultFor"] = new JsonArray("idea"),
            ["access"] = new JsonArray(new JsonObject { ["groupId"] = GroupEntity.ViewersId.ToString(), ["level"] = "edit" }),
        });
        var id = Guid.Parse(section.Str("id")!);
        Assert.AreEqual("edit", section.Arr("access")[0].Str("level"));
        // Edit rows only: everybody sees it, the viewers edit it.
        await member.SyncAllAsync();
        await viewer.SyncAllAsync();
        Assert.IsFalse(member.Row("sections", id)!.Bool("canEdit"));
        Assert.IsTrue(viewer.Row("sections", id)!.Bool("canEdit"));
        // View rows: only the viewers see it any more – the others' devices reset and lose it.
        var resets = member.Resets;
        await SendAsync(m, HttpMethod.Put, $"/api/v1/config/sections/{id}", new JsonObject
        {
            ["name"] = section.Str("name"), ["appliesTo"] = new JsonArray("idea"),
            ["access"] = new JsonArray(new JsonObject { ["groupId"] = GroupEntity.ViewersId.ToString(), ["level"] = "view" }),
        });
        await member.SyncAllAsync();
        Assert.AreEqual(resets + 1, member.Resets, "an access epoch reset");
        Assert.IsNull(member.Row("sections", id));
        await viewer.SyncAllAsync();
        Assert.IsNotNull(viewer.Row("sections", id));
        // The groups aren't synced: the admin reads them from the list and the single section.
        var listed = (await SendAsync(m, HttpMethod.Get, "/api/v1/config/sections")).Arr("list").Single(s => s.Str("id") == id.ToString())!;
        Assert.AreEqual("view", listed.Arr("access").Single().Str("level"));
        Assert.AreEqual(GroupEntity.ViewersId.ToString(), listed.Arr("access").Single().Str("groupId"));
        var single = await SendAsync(m, HttpMethod.Get, $"/api/v1/config/sections/{id}");
        Assert.AreEqual(listed.ToJsonString(), single.ToJsonString());
        await SendAsync(m, HttpMethod.Get, $"/api/v1/config/sections/{Guid.NewGuid()}", expected: HttpStatusCode.NotFound);
        await SendAsync(app.Client(TestUsers.Member), HttpMethod.Get, "/api/v1/config/sections", expected: HttpStatusCode.Forbidden);
        await SendAsync(m, HttpMethod.Post, "/api/v1/config/sections",
            new JsonObject { ["name"] = "Bad", ["appliesTo"] = new JsonArray("lead") }, HttpStatusCode.BadRequest);
        await SendAsync(m, HttpMethod.Post, "/api/v1/config/sections",
            new JsonObject { ["name"] = "Bad", ["appliesTo"] = new JsonArray("idea"), ["defaultFor"] = new JsonArray("project") }, HttpStatusCode.BadRequest);
    }

    private static async Task<Guid> SectionAsync()
    {
        var section = await SendAsync(Manager(), HttpMethod.Post, "/api/v1/config/sections",
            new JsonObject { ["name"] = $"Fields {Tag()}", ["appliesTo"] = new JsonArray("idea", "project") });
        return Guid.Parse(section.Str("id")!);
    }

    private static JsonObject Field(Guid section, string key, string type, JsonObject? config = null, JsonNode? defaultValue = null) => new()
    {
        ["sectionId"] = section.ToString(), ["key"] = key, ["label"] = key, ["type"] = type, ["config"] = config ?? [], ["defaultValue"] = defaultValue,
    };

    [TestMethod]
    public async Task FieldsAreValidatedAndScoresNeverFormCycles()
    {
        var m = Manager();
        var section = await SectionAsync();
        var t = Tag();
        var (r1, r2, s1, s2) = ($"r1_{t}", $"r2_{t}", $"s1_{t}", $"s2_{t}");
        await SendAsync(m, HttpMethod.Post, "/api/v1/config/fields", Field(section, r1, "rating"));
        var rating2 = await SendAsync(m, HttpMethod.Post, "/api/v1/config/fields", Field(section, r2, "rating", new JsonObject { ["allowNa"] = true }));
        var score1 = await SendAsync(m, HttpMethod.Post, "/api/v1/config/fields",
            Field(section, s1, "score", JsonNode.Parse($$"""{"op": "sum", "inputs": ["{{r1}}", "{{r2}}"], "na": "rescale", "max": 10}""")!.AsObject()));
        await SendAsync(m, HttpMethod.Post, "/api/v1/config/fields", Field(section, s2, "score", JsonNode.Parse($$"""{"op": "max", "inputs": ["{{s1}}"]}""")!.AsObject()));
        // s1 using s2 (which uses s1): a cycle.
        var cycle = Field(section, s1, "score", JsonNode.Parse($$"""{"op": "sum", "inputs": ["{{r1}}", "{{r2}}", "{{s2}}"]}""")!.AsObject());
        var refused = await SendAsync(m, HttpMethod.Put, $"/api/v1/config/fields/{score1.Str("id")}", cycle, HttpStatusCode.BadRequest);
        Assert.Contains("cycle", refused["errors"]!["config"]!.ToJsonString());
        // Rescaled sums need their inputs' maxima; an input's change that breaks a score is refused too.
        await SendAsync(m, HttpMethod.Post, "/api/v1/config/fields", Field(section, $"n_{t}", "number"));
        var noMax = Field(section, $"s3_{t}", "score", JsonNode.Parse($$"""{"op": "sum", "inputs": ["n_{{t}}"], "na": "rescale", "max": 5}""")!.AsObject());
        Assert.Contains("input_max_required", (await SendAsync(m, HttpMethod.Post, "/api/v1/config/fields", noMax, HttpStatusCode.BadRequest)).ToJsonString());
        var select = await SendAsync(m, HttpMethod.Post, "/api/v1/config/fields",
            Field(section, $"sel_{t}", "select", JsonNode.Parse("""{"options": [{"id": "a", "label": "A", "points": 1}]}""")!.AsObject()));
        await SendAsync(m, HttpMethod.Post, "/api/v1/config/fields",
            Field(section, $"s4_{t}", "score", JsonNode.Parse($$"""{"op": "sum", "inputs": ["sel_{{t}}"]}""")!.AsObject()));
        var pointless = Field(section, $"sel_{t}", "select", JsonNode.Parse("""{"options": [{"id": "a", "label": "A"}]}""")!.AsObject());
        var broken = await SendAsync(m, HttpMethod.Put, $"/api/v1/config/fields/{select.Str("id")}", pointless, HttpStatusCode.BadRequest);
        Assert.Contains("options_without_points", broken.ToJsonString());
        // Key and type never change; defaults fit the type.
        await SendAsync(m, HttpMethod.Put, $"/api/v1/config/fields/{rating2.Str("id")}", Field(section, $"other_{t}", "rating"), HttpStatusCode.BadRequest);
        await SendAsync(m, HttpMethod.Post, "/api/v1/config/fields", Field(section, $"d_{t}", "rating", defaultValue: 9), HttpStatusCode.BadRequest);
        await SendAsync(m, HttpMethod.Post, "/api/v1/config/fields", Field(section, r1, "text"), HttpStatusCode.Conflict);
        // Comments (docs/08 §3.1): on any type but scores, the placeholder only with them on.
        var commented = await SendAsync(m, HttpMethod.Post, "/api/v1/config/fields",
            Field(section, $"c_{t}", "rating", new JsonObject { ["allowComment"] = true, ["commentPlaceholder"] = "Why this rating?" }));
        Assert.IsTrue(commented["config"]!["allowComment"]!.GetValue<bool>());
        var placeholderOnly = await SendAsync(m, HttpMethod.Put, $"/api/v1/config/fields/{commented.Str("id")}",
            Field(section, $"c_{t}", "rating", new JsonObject { ["commentPlaceholder"] = "Why?" }), HttpStatusCode.BadRequest);
        Assert.Contains("only with allowComment", placeholderOnly["errors"]!["config"]!.ToJsonString());
        await SendAsync(m, HttpMethod.Post, "/api/v1/config/fields",
            Field(section, $"s5_{t}", "score", JsonNode.Parse($$"""{"op": "sum", "inputs": ["{{r1}}"], "allowComment": true}""")!.AsObject()), HttpStatusCode.BadRequest);
        // A field a score uses is neither archived nor deleted.
        await SendAsync(m, HttpMethod.Post, $"/api/v1/config/fields/{rating2.Str("id")}/archive", expected: HttpStatusCode.Conflict);
    }

    [TestMethod]
    public async Task DeletingAFieldNeedsTheCountOfItsValues()
    {
        var m = Manager();
        var section = await SectionAsync();
        var field = await SendAsync(m, HttpMethod.Post, "/api/v1/config/fields", Field(section, $"t_{Tag()}", "text"));
        var fieldId = field.Str("id")!;
        var device = new SyncClient(app.Client(TestUsers.Member));
        await device.SyncAllAsync();
        var status = Guid.Parse((await SendAsync(m, HttpMethod.Post, "/api/v1/config/statuses", Status("idea", $"S {Tag()}"))).Str("id")!);
        var (idea, value) = (Ids.New(), Ids.New());
        await device.SyncAllAsync([Insert("items", idea, new JsonObject { ["type"] = "idea", ["title"] = "Has a value", ["statusId"] = status.ToString() }),
            Insert("field_values", value, new JsonObject { ["itemId"] = idea.ToString(), ["fieldId"] = fieldId, ["value"] = "text" })]);
        Assert.IsNotNull(device.Row("field_values", value));
        var usage = await SendAsync(m, HttpMethod.Get, $"/api/v1/config/fields/{fieldId}/usage");
        Assert.AreEqual((1, 1), (usage.Int("values"), usage.Int("items")));
        var unconfirmed = await SendAsync(m, HttpMethod.Delete, $"/api/v1/config/fields/{fieldId}", expected: HttpStatusCode.Conflict);
        Assert.AreEqual(1, unconfirmed.Int("values"));
        await SendAsync(m, HttpMethod.Delete, $"/api/v1/config/fields/{fieldId}?confirm=1", expected: HttpStatusCode.NoContent);
        await device.SyncAllAsync();
        Assert.IsNull(device.Row("field_values", value), "its values went with it");
        Assert.IsNull(device.Row("field_definitions", Guid.Parse(fieldId)));
    }

    [TestMethod]
    public async Task ATemplateComesWithItsStatusesSectionsDefaultsAndMilestones()
    {
        var m = Manager();
        var go = Guid.Parse((await SendAsync(m, HttpMethod.Post, "/api/v1/config/statuses", Status("project", $"Running {Tag()}"))).Str("id")!);
        var stop = Guid.Parse((await SendAsync(m, HttpMethod.Post, "/api/v1/config/statuses", Status("project", $"Stopped {Tag()}"))).Str("id")!);
        var other = Guid.Parse((await SendAsync(m, HttpMethod.Post, "/api/v1/config/statuses", Status("project", $"Other {Tag()}"))).Str("id")!);
        var section = await SectionAsync();
        var field = await SendAsync(m, HttpMethod.Post, "/api/v1/config/fields", Field(section, $"b_{Tag()}", "bool"));
        JsonObject Template(params JsonObject[] milestones) => new()
        {
            ["name"] = "AI-ish", ["color"] = "#8b5cf6", ["icon"] = "pi-microchip-ai", ["defaultStatusId"] = go.ToString(),
            ["statusIds"] = new JsonArray(go.ToString(), stop.ToString()), ["sectionIds"] = new JsonArray(section.ToString()),
            ["fieldDefaults"] = new JsonArray(new JsonObject { ["fieldId"] = field.Str("id"), ["value"] = true }),
            ["defaultShares"] = new JsonArray(new JsonObject { ["groupId"] = GroupEntity.MembersId.ToString(), ["access"] = "edit" }),
            ["milestones"] = new JsonArray([.. milestones.Select(x => x.DeepClone())]),
        };
        var gate = new JsonObject
        {
            ["kind"] = "gate", ["title"] = "PoC decision", ["offsetDays"] = 56, ["dod"] = new JsonArray("Goals defined", "Result documented"),
            ["onGoStatusId"] = go.ToString(), ["onNoGoStatusId"] = stop.ToString(),
        };
        var kickOff = new JsonObject { ["kind"] = "milestone", ["title"] = "Kick-off", ["offsetDays"] = 0 };
        var created = await SendAsync(m, HttpMethod.Post, "/api/v1/config/templates", Template(kickOff, gate));
        Assert.AreEqual(2, created.Arr("milestones").Count);
        Assert.AreEqual("Kick-off", created.Arr("milestones")[0].Str("title"));
        Assert.IsTrue(string.CompareOrdinal(created.Arr("milestones")[0].Str("sortOrder"), created.Arr("milestones")[1].Str("sortOrder")) < 0);
        var id = created.Str("id")!;
        var device = new SyncClient(app.Client(TestUsers.Member));
        await device.SyncAllAsync();
        Assert.AreEqual(2, device.Rows("template_statuses").Count(r => r.Str("templateId") == id));
        Assert.AreEqual(1, device.Rows("template_field_defaults").Count(r => r.Str("templateId") == id));
        Assert.AreEqual(2, device.Rows("template_milestones").Count(r => r.Str("templateId") == id));
        // Without the kick-off, the gate kept (its id): the kick-off is tombstoned on the devices.
        var keptGate = created.Arr("milestones")[1]!.DeepClone().AsObject();
        var kickOffId = created.Arr("milestones")[0].Str("id")!;
        var updated = await SendAsync(m, HttpMethod.Put, $"/api/v1/config/templates/{id}", Template(keptGate));
        Assert.AreEqual(keptGate.Str("id"), updated.Arr("milestones").Single().Str("id"));
        await device.SyncAllAsync();
        Assert.IsNull(device.Row("template_milestones", Guid.Parse(kickOffId)));
        // Suggestions and the default within the allowed statuses; gates only suggest.
        var wrong = Template(gate);
        wrong["defaultStatusId"] = other.ToString();
        await SendAsync(m, HttpMethod.Put, $"/api/v1/config/templates/{id}", wrong, HttpStatusCode.BadRequest);
        var suggesting = new JsonObject { ["kind"] = "milestone", ["title"] = "M", ["onGoStatusId"] = go.ToString() };
        await SendAsync(m, HttpMethod.Put, $"/api/v1/config/templates/{id}", Template(suggesting), HttpStatusCode.BadRequest);
        var archived = await SendAsync(m, HttpMethod.Post, $"/api/v1/config/templates/{id}/archive");
        Assert.IsTrue(archived.Bool("isArchived"));
    }

    /// <summary>
    /// Enabled and disabled (doc 23 §4.1) are the template's archived state: a new one is enabled unless the request says otherwise,
    /// an update without <c>enabled</c> leaves it, with it sets it.
    /// </summary>
    [TestMethod]
    public async Task ATemplateIsEnabledAndDisabledWithItsRequest()
    {
        var m = Manager();
        var plain = await SendAsync(m, HttpMethod.Post, "/api/v1/config/templates", new JsonObject { ["name"] = $"Plain {Tag()}" });
        Assert.IsFalse(plain.Bool("isArchived"), "enabled when created");
        var draft = await SendAsync(m, HttpMethod.Post, "/api/v1/config/templates", new JsonObject { ["name"] = $"Draft {Tag()}", ["enabled"] = false });
        Assert.IsTrue(draft.Bool("isArchived"));
        var id = draft.Str("id")!;
        var kept = await SendAsync(m, HttpMethod.Put, $"/api/v1/config/templates/{id}", new JsonObject { ["name"] = "Draft, renamed" });
        Assert.IsTrue(kept.Bool("isArchived"), "unchanged without enabled");
        var enabled = await SendAsync(m, HttpMethod.Put, $"/api/v1/config/templates/{id}", new JsonObject { ["name"] = "Ready", ["enabled"] = true });
        Assert.IsFalse(enabled.Bool("isArchived"));
    }

    /// <summary>
    /// A duplicate (doc 23 §4.2): everything below the template with new ids, <i>Copy of …</i>, disabled, last, without a package key, on
    /// every device; audited. Only for <i>Configuration: Manage</i>, and not of a template that isn't there.
    /// </summary>
    [TestMethod]
    public async Task ATemplateIsDuplicatedDisabledWithEverythingBelowIt()
    {
        var m = Manager();
        var go = Guid.Parse((await SendAsync(m, HttpMethod.Post, "/api/v1/config/statuses", Status("project", $"Running {Tag()}"))).Str("id")!);
        var stop = Guid.Parse((await SendAsync(m, HttpMethod.Post, "/api/v1/config/statuses", Status("project", $"Stopped {Tag()}"))).Str("id")!);
        var section = await SectionAsync();
        var field = await SendAsync(m, HttpMethod.Post, "/api/v1/config/fields", Field(section, $"d_{Tag()}", "bool"));
        var name = $"Use case {Tag()}";
        var original = await SendAsync(m, HttpMethod.Post, "/api/v1/config/templates", new JsonObject
        {
            ["name"] = name, ["description"] = "The full one.", ["color"] = "#8b5cf6", ["icon"] = "pi-microchip-ai", ["defaultStatusId"] = go.ToString(),
            ["statusIds"] = new JsonArray(go.ToString(), stop.ToString()), ["sectionIds"] = new JsonArray(section.ToString()),
            ["fieldDefaults"] = new JsonArray(new JsonObject { ["fieldId"] = field.Str("id"), ["value"] = true }),
            ["defaultShares"] = new JsonArray(new JsonObject { ["groupId"] = GroupEntity.MembersId.ToString(), ["access"] = "edit" }),
            ["milestones"] = new JsonArray(
                new JsonObject { ["kind"] = "milestone", ["title"] = "Kick-off", ["offsetDays"] = 0, ["dod"] = new JsonArray("Team named") },
                new JsonObject
                {
                    ["kind"] = "gate", ["title"] = "PoC decision", ["description"] = "Go or stop.", ["offsetDays"] = 56,
                    ["dod"] = new JsonArray("Goals defined", "Result documented"), ["onGoStatusId"] = go.ToString(), ["onNoGoStatusId"] = stop.ToString(),
                }),
        });
        var id = original.Str("id")!;

        var copy = await SendAsync(m, HttpMethod.Post, $"/api/v1/config/templates/{id}/duplicate");
        var copyId = copy.Str("id")!;
        Assert.AreNotEqual(id, copyId);
        Assert.AreEqual(($"Copy of {name}", "The full one.", "#8b5cf6", "pi-microchip-ai", go.ToString(), true),
            (copy.Str("name"), copy.Str("description"), copy.Str("color"), copy.Str("icon"), copy.Str("defaultStatusId"), copy.Bool("isArchived")));
        foreach (var list in new[] { "statusIds", "sectionIds", "fieldDefaults", "defaultShares" })
        {
            Assert.AreEqual(original[list]!.ToJsonString(), copy[list]!.ToJsonString(), list);
        }
        string Milestones(JsonObject t) => string.Join("|", t.Arr("milestones").Select(x =>
            $"{x.Str("kind")} {x.Str("title")} {x.Str("description")} {x.Int("offsetDays")} {x!["dod"]!.ToJsonString()} {x.Str("onGoStatusId")} {x.Str("onNoGoStatusId")} {x.Str("sortOrder")}"));
        Assert.AreEqual(Milestones(original), Milestones(copy));
        CollectionAssert.AreNotEqual(original.Arr("milestones").Select(x => x.Str("id")).ToList(), copy.Arr("milestones").Select(x => x.Str("id")).ToList());
        Assert.IsGreaterThan(original.Int("sortOrder"), copy.Int("sortOrder"), "after the others");

        await using (var db = app.NewDb())
        {
            Assert.IsFalse(await db.ConfigKeys.AnyAsync(k => k.Id == Guid.Parse(copyId)), "a local template");
            var audit = await db.AuditLog.AsNoTracking().Where(l => l.SubjectId == Guid.Parse(copyId)).ToListAsync();
            Assert.IsTrue(audit.Any(l => AuditLog.ReadDetail(l.Detail).Summary == $"Template Copy of {name}: duplicated from {name}"),
                string.Join("; ", audit.Select(l => AuditLog.ReadDetail(l.Detail).Summary)));
        }
        var device = new SyncClient(app.Client(TestUsers.Member));
        await device.SyncAllAsync();
        Assert.IsTrue(device.Row("project_templates", Guid.Parse(copyId))!.Bool("isArchived"));
        Assert.AreEqual(2, device.Rows("template_milestones").Count(r => r.Str("templateId") == copyId));
        Assert.AreEqual(2, device.Rows("template_statuses").Count(r => r.Str("templateId") == copyId));

        // Copying a copy: its name grows, cut to the limit of 100 characters.
        var renamed = await SendAsync(m, HttpMethod.Put, $"/api/v1/config/templates/{copyId}", new JsonObject { ["name"] = new string('x', 100) });
        Assert.AreEqual(100, renamed.Str("name")!.Length);
        Assert.AreEqual($"Copy of {new string('x', 92)}", (await SendAsync(m, HttpMethod.Post, $"/api/v1/config/templates/{copyId}/duplicate")).Str("name"));

        await SendAsync(app.ClientWithRights("Projects:Create"), HttpMethod.Post, $"/api/v1/config/templates/{id}/duplicate", expected: HttpStatusCode.Forbidden);
        await SendAsync(m, HttpMethod.Post, $"/api/v1/config/templates/{Ids.New()}/duplicate", expected: HttpStatusCode.NotFound);
    }

    [TestMethod]
    public async Task RolesAreSuggestionsManagedOnline()
    {
        var m = Manager();
        var role = await SendAsync(m, HttpMethod.Post, "/api/v1/config/roles", new JsonObject { ["name"] = $"Sponsor {Tag()}", ["description"] = "Pays." });
        var id = role.Str("id")!;
        await SendAsync(m, HttpMethod.Post, "/api/v1/config/roles", new JsonObject { ["name"] = role.Str("name") }, HttpStatusCode.Conflict);
        var renamed = await SendAsync(m, HttpMethod.Put, $"/api/v1/config/roles/{id}", new JsonObject { ["name"] = $"Patron {Tag()}" });
        Assert.AreEqual(2, renamed.Int("rev"));
        var device = new SyncClient(app.Client(TestUsers.Viewer));
        await device.SyncAllAsync();
        Assert.IsNotNull(device.Row("assignment_roles", Guid.Parse(id)));
        await SendAsync(m, HttpMethod.Delete, $"/api/v1/config/roles/{id}", expected: HttpStatusCode.NoContent);
        await device.SyncAllAsync();
        Assert.IsNull(device.Row("assignment_roles", Guid.Parse(id)));
        // Clients don't write configuration.
        var refused = await device.SyncAllAsync([Insert("statuses", Ids.New(), Status("idea", "From a client"))]);
        Assert.AreEqual("not_supported", refused.Arr("results")[0].Str("code"));
    }
}
