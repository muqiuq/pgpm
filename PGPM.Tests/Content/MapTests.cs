using System.Net;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using PGPM.Items;
using PGPM.Lib.Helper;
using PGPM.Tests.Sync;
using static PGPM.Tests.Content.ContentKit;
using static PGPM.Tests.Sync.SyncKit;

namespace PGPM.Tests.Content;

/// <summary>
/// Maps (docs/02 §9): created with Maps: Create, shared like items (re-stamp, evictions), layers and elements with their
/// rules, person cards and videos (docs/13 §3), templates for everybody, the Trash.
/// </summary>
[TestClass]
public sealed class MapTests
{
    private const string Rights = "Notes:Create,Maps:Create";

    private static TestApp app = null!;

    [ClassInitialize]
    public static void Start(TestContext _) => app = new TestApp();

    [ClassCleanup]
    public static void Stop() => app.Dispose();

    private static JsonObject Map(string name, string kind = "canvas", JsonObject? matrix = null) => new()
    {
        ["kind"] = kind, ["name"] = name, ["settings"] = new JsonObject { ["grid"] = true }, ["matrix"] = matrix, ["isTemplate"] = false,
    };

    private static JsonObject Layer(Guid map, string name, string sort = "a0") => new()
    {
        ["mapId"] = map.ToString(), ["name"] = name, ["sortOrder"] = sort, ["isVisible"] = true, ["isLocked"] = false,
    };

    private static JsonObject Element(Guid map, Guid layer, string kind, double x = 0, double y = 0, JsonObject? more = null)
    {
        var row = new JsonObject
        {
            ["mapId"] = map.ToString(), ["layerId"] = layer.ToString(), ["kind"] = kind, ["z"] = "a0", ["x"] = x, ["y"] = y, ["width"] = 100, ["height"] = 50,
            ["style"] = new JsonObject(),
        };
        foreach (var (key, value) in more ?? [])
        {
            row[key] = value?.DeepClone();
        }
        return row;
    }

    [TestMethod]
    public async Task AMapWithLayersAndElementsFollowsItsRules()
    {
        var owner = await UserAsync(app, "mapper");
        var client = new SyncClient(app.ClientFor(owner, Rights));
        var (map, matrix, layer, matrixLayer, note, secret) = (Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New());
        var other = new SyncClient(app.ClientFor(await UserAsync(app, "other"), Rights));
        await other.SyncAllAsync([Insert("items", secret, Note("Not on your map"))]);
        var (card, rect, line, image, file, foreign) = (Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New());
        var answer = await client.SyncAllAsync(
        [
            Insert("maps", map, Map("Board")),
            Insert("maps", matrix, Map("Matrix", "matrix", new JsonObject { ["x"] = new JsonObject { ["field"] = "f", ["min"] = 0, ["max"] = 5 } })),
            Insert("map_layers", layer, Layer(map, "Base")),
            Insert("map_layers", matrixLayer, Layer(matrix, "Base")),
            Insert("items", note, Note("On the board")),
            Insert("map_elements", card, Element(map, layer, "item", 10.456, 20.004, new JsonObject { ["itemId"] = note.ToString() })),
            Insert("map_elements", rect, Element(map, layer, "rect")),
            Insert("map_elements", line, Element(map, layer, "line", more: new JsonObject
            {
                ["points"] = new JsonArray(new JsonArray(0, 0), new JsonArray(100, 50)), ["startElementId"] = rect.ToString(), ["endElementId"] = card.ToString(),
            })),
            Insert("map_elements", Ids.New(), Element(map, layer, "item", more: new JsonObject { ["itemId"] = secret.ToString() })),
            Insert("map_elements", Ids.New(), Element(matrix, matrixLayer, "item", more: new JsonObject { ["itemId"] = note.ToString() })),
            Insert("map_elements", Ids.New(), Element(map, layer, "rect", 2_000_000)),
            Insert("map_elements", Ids.New(), Element(map, matrixLayer, "rect")),
            Insert("files", file, new JsonObject
            {
                ["mapId"] = map.ToString(), ["purpose"] = "map_image", ["fileName"] = "photo.png", ["contentType"] = "image/png", ["sizeBytes"] = 10,
                ["sha256"] = new string('c', 64),
            }),
            Insert("files", foreign, new JsonObject
            {
                ["mapId"] = matrix.ToString(), ["purpose"] = "map_image", ["fileName"] = "other.png", ["contentType"] = "image/png", ["sizeBytes"] = 10,
                ["sha256"] = new string('d', 64),
            }),
            Insert("map_elements", image, Element(map, layer, "image", more: new JsonObject { ["fileId"] = file.ToString() })),
            Insert("map_elements", Ids.New(), Element(map, layer, "image", more: new JsonObject { ["fileId"] = foreign.ToString() })),
        ]);
        CollectionAssert.AreEqual(new[]
        {
            "accepted", "accepted", "accepted", "accepted", "accepted", "accepted", "accepted", "accepted", "parent_missing", "validation_failed",
            "validation_failed", "validation_failed", "accepted", "accepted", "accepted", "validation_failed",
        }, Codes(answer), answer["results"]!.ToJsonString());
        var stored = client.Row("map_elements", card)!;
        Assert.AreEqual(10.46, stored["x"]!.GetValue<double>(), "rounded to two decimals");
        Assert.AreEqual("manage", client.Row("maps", map).Str("access"));
        // The last layer stays.
        var keep = await client.SyncAllAsync([Delete("map_layers", matrixLayer, 1)]);
        Assert.AreEqual("validation_failed", Codes(keep)[0]);
        // Without Maps: Create no map; a template needs Configuration: Manage.
        var noMaps = new SyncClient(app.ClientFor(owner, "Notes:Create"));
        var refused = await noMaps.SyncAllAsync([Insert("maps", Ids.New(), Map("No right"))]);
        Assert.AreEqual("missing_right", Codes(refused)[0]);
        var template = Map("Template");
        template["isTemplate"] = true;
        Assert.AreEqual("missing_right", Codes(await client.SyncAllAsync([Insert("maps", Ids.New(), template)]))[0]);
    }

    /// <summary>Icons (doc 21 §7.4): one of the eleven keys, a caption of at most 60 characters, no file; the device gets them.</summary>
    [TestMethod]
    public async Task AnIconIsOneOfTheElevenWithAShortCaption()
    {
        var client = new SyncClient(app.ClientFor(await UserAsync(app, "iconist"), Rights));
        var (map, layer, accepted) = (Ids.New(), Ids.New(), Ids.New());
        JsonObject Icon(string? key, string? text = null, JsonObject? more = null)
        {
            var row = Element(map, layer, "icon", more: more);
            row["width"] = 48;
            row["height"] = 48;
            row["config"] = key is null ? null : new JsonObject { ["icon"] = key };
            row["text"] = text;
            return row;
        }
        var answer = await client.SyncAllAsync(
        [
            Insert("maps", map, Map("Votes")),
            Insert("map_layers", layer, Layer(map, "Base")),
            Insert("map_elements", accepted, Icon("accepted", "Approved by the CFO")),
            Insert("map_elements", Ids.New(), Icon("laughter")),
            Insert("map_elements", Ids.New(), Icon("thumbs_sideways")),
            Insert("map_elements", Ids.New(), Icon(null)),
            Insert("map_elements", Ids.New(), Icon("good", new string('x', 61))),
        ]);
        CollectionAssert.AreEqual(new[] { "accepted", "accepted", "accepted", "accepted", "validation_failed", "validation_failed", "validation_failed" },
            Codes(answer), answer["results"]!.ToJsonString());
        Assert.AreEqual("accepted", client.Row("map_elements", accepted)!["config"]!.Str("icon"));
        // Changed to another icon: a patch of its config.
        var changed = await client.SyncAllAsync([Patch("map_elements", accepted, 1, ("config.icon", "accepted", "declined"))]);
        Assert.AreEqual("accepted", Codes(changed)[0], changed["results"]!.ToJsonString());
        var wrong = await client.SyncAllAsync([Patch("map_elements", accepted, 2, ("config.icon", "declined", "nope"))]);
        Assert.AreEqual("validation_failed", Codes(wrong)[0]);
    }

    /// <summary>
    /// Flags (doc 32 §10.3): a code the server knows (ISO 3166-1 alpha-2, eu, un) – never markup –, a short caption, a shape of
    /// three; the codes are the client's (<c>codes.generated.ts</c>, one generator writes both).
    /// </summary>
    [TestMethod]
    public async Task AFlagIsACountrysCodeWithAShortCaptionAndAShape()
    {
        var client = new SyncClient(app.ClientFor(await UserAsync(app, "flagger"), Rights));
        var (map, layer, swiss) = (Ids.New(), Ids.New(), Ids.New());
        JsonObject Flag(string? code, string? text = null, string? shape = null)
        {
            var row = Element(map, layer, "flag");
            row["width"] = 64;
            row["height"] = 48;
            row["config"] = code is null ? null : new JsonObject { ["flag"] = code };
            row["text"] = text;
            if (shape is not null)
            {
                row["style"] = new JsonObject { ["shape"] = shape };
            }
            return row;
        }
        var answer = await client.SyncAllAsync(
        [
            Insert("maps", map, Map("Offices")),
            Insert("map_layers", layer, Layer(map, "Base")),
            Insert("map_elements", swiss, Flag("ch", "Zurich office", "circle")),
            Insert("map_elements", Ids.New(), Flag("eu")),
            Insert("map_elements", Ids.New(), Flag("CH")),
            Insert("map_elements", Ids.New(), Flag("<svg onload=alert(1)>")),
            Insert("map_elements", Ids.New(), Flag(null)),
            Insert("map_elements", Ids.New(), Flag("de", new string('x', 61))),
            Insert("map_elements", Ids.New(), Flag("de", shape: "star")),
        ]);
        CollectionAssert.AreEqual(new[] { "accepted", "accepted", "accepted", "accepted", "validation_failed", "validation_failed", "validation_failed",
                "validation_failed", "validation_failed" },
            Codes(answer), answer["results"]!.ToJsonString());
        var changed = await client.SyncAllAsync([Patch("map_elements", swiss, 1, ("config.flag", "ch", "li"))]);
        Assert.AreEqual("accepted", Codes(changed)[0], changed["results"]!.ToJsonString());

        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null && !Directory.Exists(Path.Combine(dir.FullName, "PGPM.WebUI", "src", "maps", "flags")))
        {
            dir = dir.Parent;
        }
        Assert.IsNotNull(dir, "the repository");
        var generated = System.IO.File.ReadAllText(Path.Combine(dir.FullName, "PGPM.WebUI", "src", "maps", "flags", "codes.generated.ts"));
        var codes = System.Text.RegularExpressions.Regex.Matches(generated, "\"([a-z]{2})\"").Select(m => m.Groups[1].Value).ToList();
        CollectionAssert.AreEquivalent(codes, PGPM.Maps.FlagCodes.All.ToList(), "the server's codes are the client's");
    }

    /// <summary>
    /// Files on maps (doc 21 §5.6): a <c>map_file</c> of any type – the attachments' limit – on a file element, its page preview a
    /// map image of the same map, the page within the page count.
    /// </summary>
    [TestMethod]
    public async Task AFileElementNamesAMapFileAndItsPreviewAMapImage()
    {
        var client = new SyncClient(app.ClientFor(await UserAsync(app, "filer"), Rights));
        var (map, other, layer, otherLayer, pdf, preview, image, big, foreign, element) =
            (Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New());
        JsonObject File(Guid owner, string purpose, string name, string type, long size = 1000) => new()
        {
            ["mapId"] = owner.ToString(), ["purpose"] = purpose, ["fileName"] = name, ["contentType"] = type, ["sizeBytes"] = size,
            ["sha256"] = new string('e', 64),
        };
        JsonObject FileElement(Guid file, JsonObject? config) => Element(map, layer, "file", more: new JsonObject
        {
            ["fileId"] = file.ToString(), ["config"] = config, ["width"] = 240, ["height"] = 340,
        });
        var answer = await client.SyncAllAsync(
        [
            Insert("maps", map, Map("Documents")),
            Insert("maps", other, Map("Elsewhere")),
            Insert("map_layers", layer, Layer(map, "Base")),
            Insert("map_layers", otherLayer, Layer(other, "Base")),
            Insert("files", pdf, File(map, "map_file", "Business case.pdf", "application/pdf")),
            Insert("files", preview, File(map, "map_image", "Business case p1.webp", "image/webp")),
            Insert("files", image, File(map, "map_image", "photo.png", "image/png")),
            Insert("files", big, File(map, "map_file", "huge.zip", "application/zip", 30L * 1024 * 1024)),
            Insert("files", foreign, File(other, "map_image", "other.webp", "image/webp")),
            Insert("map_elements", element, FileElement(pdf, new JsonObject
            {
                ["title"] = "Business case v3", ["previewFileId"] = preview.ToString(), ["page"] = 1, ["pageCount"] = 12,
            })),
            Insert("map_elements", Ids.New(), FileElement(image, null)),
            Insert("map_elements", Ids.New(), FileElement(pdf, new JsonObject { ["previewFileId"] = foreign.ToString() })),
            Insert("map_elements", Ids.New(), FileElement(pdf, new JsonObject { ["page"] = 13, ["pageCount"] = 12 })),
            Insert("map_elements", Ids.New(), Element(map, layer, "file")),
        ]);
        CollectionAssert.AreEqual(new[]
        {
            "accepted", "accepted", "accepted", "accepted", "accepted", "accepted", "accepted", "validation_failed", "accepted", "accepted",
            "validation_failed", "validation_failed", "validation_failed", "validation_failed",
        }, Codes(answer), answer["results"]!.ToJsonString());
        Assert.AreEqual("Business case v3", client.Row("map_elements", element)!["config"].Str("title"));
        // Another page shown: a patch of its config.
        var page = await client.SyncAllAsync([Patch("map_elements", element, 1, ("config.page", 1, 4))]);
        Assert.AreEqual("accepted", Codes(page)[0], page["results"]!.ToJsonString());
    }

    [TestMethod]
    public async Task SharingAMapDeliversItAndUnsharingEvictsIt()
    {
        var team = await GroupAsync(app, "maps");
        var owner = await UserAsync(app, "mapowner");
        var member = await UserAsync(app, "mapmember", team);
        var ownerClient = new SyncClient(app.ClientFor(owner, Rights));
        var memberClient = new SyncClient(app.ClientFor(member, Rights));
        var (map, layer, element) = (Ids.New(), Ids.New(), Ids.New());
        await ownerClient.SyncAllAsync([Insert("maps", map, Map("Shared later")), Insert("map_layers", layer, Layer(map, "Base")),
            Insert("map_elements", element, Element(map, layer, "text", more: new JsonObject { ["text"] = "Hello" }))]);
        await memberClient.SyncAllAsync();
        Assert.IsNull(memberClient.Row("maps", map));

        using (var shared = await ownerClient.Http.PutJsonAsync($"/api/v1/maps/{map}/shares",
            new JsonArray(new JsonObject { ["groupId"] = team.ToString(), ["access"] = "edit" })))
        {
            Assert.AreEqual(HttpStatusCode.OK, shared.StatusCode, await shared.Content.ReadAsStringAsync());
        }
        await memberClient.SyncAllAsync();
        Assert.AreEqual("edit", memberClient.Row("maps", map).Str("access"));
        Assert.IsNotNull(memberClient.Row("map_elements", element), "the re-stamped subtree");
        // The member edits; cannot share (manage).
        var moved = await memberClient.SyncAllAsync([Patch("map_elements", element, 1, ("x", 0, 40), ("style.fill", null, "#fde68a"))]);
        Assert.AreEqual("accepted", Codes(moved)[0]);
        using (var refused = await memberClient.Http.PutJsonAsync($"/api/v1/maps/{map}/shares", new JsonArray()))
        {
            Assert.AreEqual(HttpStatusCode.Forbidden, refused.StatusCode);
        }
        using (var unshared = await ownerClient.Http.PutJsonAsync($"/api/v1/maps/{map}/shares", new JsonArray()))
        {
            Assert.AreEqual(HttpStatusCode.OK, unshared.StatusCode);
        }
        var answer = await memberClient.SyncAsync();
        Assert.IsTrue(answer.Arr("evictions").Any(e => e.Str("kind") == "map" && e.Str("id") == map.ToString()), answer.ToJsonString());
        // Owner transfer: the old owner is evicted.
        using (var transfer = await ownerClient.Http.PostJsonNodeAsync($"/api/v1/maps/{map}/owner", new JsonObject { ["userId"] = member.ToString() }))
        {
            Assert.AreEqual(HttpStatusCode.NoContent, transfer.StatusCode);
        }
        var old = await ownerClient.SyncAsync();
        Assert.IsTrue(old.Arr("evictions").Any(e => e.Str("id") == map.ToString()));
    }

    /// <summary>
    /// A layer's lock mode (doc 24 §4): <c>lockedSelectable</c> is false on insert, patched with <i>edit</i> together with the lock,
    /// reaches the map's readers, and is refused with <i>read</i> – it is shared, as the lock is.
    /// </summary>
    [TestMethod]
    public async Task ALayersLockModeIsSharedAndChangedWithEdit()
    {
        var team = await GroupAsync(app, "locks");
        var owner = await UserAsync(app, "lockowner");
        var reader = await UserAsync(app, "lockreader", team);
        var ownerClient = new SyncClient(app.ClientFor(owner, Rights));
        var readerClient = new SyncClient(app.ClientFor(reader, Rights));
        var (map, layer) = (Ids.New(), Ids.New());
        await ownerClient.SyncAllAsync([Insert("maps", map, Map("Locked frames")), Insert("map_layers", layer, Layer(map, "Frames"))]);
        Assert.IsFalse(ownerClient.Row("map_layers", layer)!.Bool("lockedSelectable"));
        using (var shared = await ownerClient.Http.PutJsonAsync($"/api/v1/maps/{map}/shares",
            new JsonArray(new JsonObject { ["groupId"] = team.ToString(), ["access"] = "read" })))
        {
            Assert.AreEqual(HttpStatusCode.OK, shared.StatusCode, await shared.Content.ReadAsStringAsync());
        }

        var locked = await ownerClient.SyncAllAsync([Patch("map_layers", layer, 1, ("isLocked", false, true), ("lockedSelectable", false, true))]);
        Assert.AreEqual("accepted", Codes(locked)[0], locked.ToJsonString());
        await readerClient.SyncAllAsync();
        var row = readerClient.Row("map_layers", layer)!;
        Assert.AreEqual((true, true), (row.Bool("isLocked"), row.Bool("lockedSelectable")));

        var refused = await readerClient.SyncAllAsync([Patch("map_layers", layer, 2, ("lockedSelectable", true, false))]);
        Assert.AreEqual("missing_access", Codes(refused)[0], refused.ToJsonString());
    }

    [TestMethod]
    public async Task ThePreviewIsTheLastWritersAndNoHistory()
    {
        var team = await GroupAsync(app, "previews");
        var (ana, ben) = (await UserAsync(app, "previewana", team), await UserAsync(app, "previewben", team));
        var (anaClient, benClient) = (new SyncClient(app.ClientFor(ana, Rights)), new SyncClient(app.ClientFor(ben, Rights)));
        var (map, layer) = (Ids.New(), Ids.New());
        await anaClient.SyncAllAsync([Insert("maps", map, Map("Previewed")), Insert("map_layers", layer, Layer(map, "Base"))]);
        using (var shared = await anaClient.Http.PutJsonAsync($"/api/v1/maps/{map}/shares",
            new JsonArray(new JsonObject { ["groupId"] = team.ToString(), ["access"] = "edit" })))
        {
            Assert.AreEqual(HttpStatusCode.OK, shared.StatusCode);
        }
        await benClient.SyncAllAsync();
        var (first, second) = (Convert.ToBase64String([1, 2, 3]), Convert.ToBase64String([4, 5, 6]));
        // Both left the map at once: each patch's old is the null both had seen – no conflict, the later one stays.
        Assert.AreEqual("accepted", Codes(await anaClient.SyncAllAsync([Patch("maps", map, 1, ("preview", null, first), ("name", "Previewed", "Renamed"))]))[0]);
        var answer = await benClient.SyncAllAsync([Patch("maps", map, 1, ("preview", null, second))]);
        Assert.AreEqual("accepted", Codes(answer)[0], answer.ToJsonString());
        Assert.AreEqual(0, answer.Arr("conflicts").Count);
        await anaClient.SyncAllAsync();
        Assert.AreEqual(second, anaClient.Row("maps", map).Str("preview"));
        // Too big is refused; the History has the rename, not the pictures.
        var big = Convert.ToBase64String(new byte[256 * 1024 + 1]);
        Assert.AreEqual("validation_failed", Codes(await benClient.SyncAllAsync([Patch("maps", map, 3, ("preview", second, big))]))[0]);
        await using var db = app.NewDb();
        var history = await db.ChangeLog.Where(c => c.Entity == "maps" && c.EntityId == map).Select(c => c.Changes).ToListAsync();
        Assert.IsTrue(history.Any(c => c.Contains("Renamed")), string.Join("\n", history));
        Assert.IsFalse(history.Any(c => c.Contains("\"preview\"")), string.Join("\n", history));
        // isTemplate is patched with Configuration: Manage only.
        Assert.AreEqual("missing_right", Codes(await anaClient.SyncAllAsync([Patch("maps", map, 3, ("isTemplate", false, true))]))[0]);
        var manager = new SyncClient(app.ClientFor(ana, Rights + ",Configuration:Manage"));
        Assert.AreEqual("accepted", Codes(await manager.SyncAllAsync([Patch("maps", map, 3, ("isTemplate", false, true))]))[0]);
    }

    [TestMethod]
    public async Task TemplatesReachEverybodyAndDeletedMapsAreInTheTrash()
    {
        var designer = await UserAsync(app, "designer");
        var client = new SyncClient(app.ClientFor(designer, "Maps:Create,Configuration:Manage"));
        var (template, layer) = (Ids.New(), Ids.New());
        var row = Map("Workshop");
        row["isTemplate"] = true;
        await client.SyncAllAsync([Insert("maps", template, row), Insert("map_layers", layer, Layer(template, "Frames"))]);
        var anybody = new SyncClient(app.ClientFor(await UserAsync(app, "anybody"), ""));
        await anybody.SyncAllAsync();
        Assert.AreEqual("read", anybody.Row("maps", template).Str("access"));
        Assert.IsNotNull(anybody.Row("map_layers", layer));

        var (map, element, note) = (Ids.New(), Ids.New(), Ids.New());
        var mapLayer = Ids.New();
        await client.SyncAllAsync([Insert("maps", map, Map("Doomed")), Insert("map_layers", mapLayer, Layer(map, "Base")),
            Insert("map_elements", element, Element(map, mapLayer, "rect"))]);
        await client.SyncAllAsync([Delete("maps", map, 1)]);
        Assert.IsNull(client.Row("map_elements", element));
        using var trash = await client.Http.GetAsync("/api/v1/trash");
        var entry = (await trash.JsonAsync()).Arr("items").Single(i => i.Str("rootId") == map.ToString())!;
        Assert.AreEqual(("map", "canvas", "Doomed"), (entry.Str("rootKind"), entry.Str("rootType"), entry.Str("title")));
        using var restored = await client.Http.PostEmptyAsync($"/api/v1/trash/{entry.Str("batchId")}/restore");
        Assert.AreEqual(3, (await restored.JsonAsync()).Int("restored"));
        await client.SyncAllAsync();
        Assert.IsNotNull(client.Row("map_elements", element));
        _ = note;
    }

    [TestMethod]
    public async Task DeletingAnItemTakesItsCardsAndRestoreReturnsThem()
    {
        var owner = await UserAsync(app, "cards");
        var client = new SyncClient(app.ClientFor(owner, Rights));
        var (map, layer, note, card) = (Ids.New(), Ids.New(), Ids.New(), Ids.New());
        await client.SyncAllAsync([Insert("maps", map, Map("Cards")), Insert("map_layers", layer, Layer(map, "Base")), Insert("items", note, Note("Card")),
            Insert("map_elements", card, Element(map, layer, "item", more: new JsonObject { ["itemId"] = note.ToString() }))]);
        await client.SyncAllAsync([Delete("items", note, client.Row("items", note).Int("rev"))]);
        Assert.IsNull(client.Row("map_elements", card), "the card goes with its item");
        await using var db = app.NewDb();
        var batch = await db.Items.Where(i => i.Id == note).Select(i => i.DeleteBatchId).SingleAsync();
        using var restored = await client.Http.PostEmptyAsync($"/api/v1/trash/{batch}/restore");
        Assert.AreEqual(2, (await restored.JsonAsync()).Int("restored"));
        await client.SyncAllAsync();
        Assert.IsNotNull(client.Row("map_elements", card));
    }

    private static JsonObject MapFile(Guid map, string purpose, string name, string type) => new()
    {
        ["mapId"] = map.ToString(), ["purpose"] = purpose, ["fileName"] = name, ["contentType"] = type, ["sizeBytes"] = 10, ["sha256"] = new string('e', 64),
    };

    private static JsonObject Video(JsonObject config) => new() { ["config"] = config };

    [TestMethod]
    public async Task PersonCardsNameALivePersonAndGoWithAManualOne()
    {
        var owner = await UserAsync(app, "personcards");
        var client = new SyncClient(app.ClientFor(owner, Rights + ",Persons:Edit"));
        var (map, layer, matrix, matrixLayer, person, card, again, onMatrix) = (Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New());
        var answer = await client.SyncAllAsync(
        [
            Insert("maps", map, Map("Stakeholders")),
            Insert("map_layers", layer, Layer(map, "Base")),
            Insert("maps", matrix, Map("Matrix", "matrix", new JsonObject { ["x"] = new JsonObject { ["field"] = "f", ["min"] = 0, ["max"] = 5 } })),
            Insert("map_layers", matrixLayer, Layer(matrix, "Base")),
            Insert("persons", person, new JsonObject { ["displayName"] = "Anna Muster", ["jobTitle"] = "Head of Finance Ops" }),
            Insert("map_elements", card, Element(map, layer, "person", more: new JsonObject
            {
                ["personId"] = person.ToString(), ["config"] = new JsonObject { ["size"] = "expanded" },
            })),
            // Any number of cards per person, on a matrix map too (a free element on top).
            Insert("map_elements", again, Element(map, layer, "person", 300, more: new JsonObject { ["personId"] = person.ToString() })),
            Insert("map_elements", onMatrix, Element(matrix, matrixLayer, "person", more: new JsonObject { ["personId"] = person.ToString() })),
            Insert("map_elements", Ids.New(), Element(map, layer, "person")),
            Insert("map_elements", Ids.New(), Element(map, layer, "person", more: new JsonObject { ["personId"] = Ids.New().ToString() })),
            Insert("map_elements", Ids.New(), Element(map, layer, "rect", more: new JsonObject { ["personId"] = person.ToString() })),
        ]);
        CollectionAssert.AreEqual(new[]
        {
            "accepted", "accepted", "accepted", "accepted", "accepted", "accepted", "accepted", "accepted", "validation_failed", "validation_failed",
            "validation_failed",
        }, Codes(answer), answer["results"]!.ToJsonString());
        Assert.AreEqual(person.ToString(), client.Row("map_elements", card).Str("personId"));
        // The database says the same: a person card names a person, nothing else does.
        await using (var db = app.NewDb())
        {
            var refused = await Assert.ThrowsExactlyAsync<Npgsql.PostgresException>(() => db.Database.ExecuteSqlRawAsync(
                "UPDATE map_elements SET person_id = NULL WHERE id = {0}", card));
            Assert.AreEqual("ck_map_elements_refs", refused.ConstraintName);
        }
        // Deleting the (manual) person takes the cards along.
        Assert.AreEqual("accepted", Codes(await client.SyncAllAsync([Delete("persons", person, client.Row("persons", person).Int("rev"))]))[0]);
        Assert.IsNull(client.Row("map_elements", card));
        Assert.IsNull(client.Row("map_elements", onMatrix));
    }

    [TestMethod]
    public async Task AVideoIsAnUploadOfTheMapOrALinkFromAnAllowedSite()
    {
        var owner = await UserAsync(app, "videos");
        var client = new SyncClient(app.ClientFor(owner, Rights));
        var (map, layer, other, otherLayer) = (Ids.New(), Ids.New(), Ids.New(), Ids.New());
        var (video, poster, foreignPoster, uploaded, linked) = (Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New());
        JsonObject FileVideo(Guid file, Guid? posterId = null) => Element(map, layer, "video", more: new JsonObject
        {
            ["fileId"] = file.ToString(),
            ["config"] = new JsonObject
            {
                ["source"] = "file", ["posterFileId"] = posterId?.ToString(), ["durationS"] = 222, ["title"] = "Customer pitch – v2",
            },
        });
        JsonObject Link(string url, string source = "link") => Element(map, layer, "video", more: Video(new JsonObject
        {
            ["source"] = source, ["url"] = url, ["posterFileId"] = null, ["title"] = "Demo",
        }));
        var answer = await client.SyncAllAsync(
        [
            Insert("maps", map, Map("Demos")),
            Insert("map_layers", layer, Layer(map, "Base")),
            Insert("maps", other, Map("Other")),
            Insert("map_layers", otherLayer, Layer(other, "Base")),
            Insert("files", video, MapFile(map, "map_video", "pitch.mp4", "video/mp4")),
            Insert("files", poster, MapFile(map, "map_image", "pitch.webp", "image/webp")),
            Insert("files", foreignPoster, MapFile(other, "map_image", "elsewhere.webp", "image/webp")),
            Insert("map_elements", uploaded, FileVideo(video, poster)),
            Insert("map_elements", linked, Link("https://www.youtube.com/watch?v=dQw4w9WgXcQ")),
            Insert("map_elements", Ids.New(), Link("https://youtu.be/dQw4w9WgXcQ")),
            Insert("map_elements", Ids.New(), Link("https://vimeo.com/76979871")),
            // Not https, not an allowed site, too long, both an upload and a link, neither, a wrong source.
            Insert("map_elements", Ids.New(), Link("http://www.youtube.com/watch?v=dQw4w9WgXcQ")),
            Insert("map_elements", Ids.New(), Link("https://videos.example.com/pitch")),
            Insert("map_elements", Ids.New(), Link("https://www.youtube.com/watch?v=" + new string('x', 2000))),
            Insert("map_elements", Ids.New(), Element(map, layer, "video", more: new JsonObject
            {
                ["fileId"] = video.ToString(), ["config"] = new JsonObject { ["source"] = "file", ["url"] = "https://youtu.be/dQw4w9WgXcQ" },
            })),
            Insert("map_elements", Ids.New(), Element(map, layer, "video", more: Video(new JsonObject { ["source"] = "link" }))),
            Insert("map_elements", Ids.New(), Link("https://youtu.be/dQw4w9WgXcQ", "file")),
            // The poster is a map image of this map; a video's file a map video, an image's a map image.
            Insert("map_elements", Ids.New(), FileVideo(video, foreignPoster)),
            Insert("map_elements", Ids.New(), FileVideo(poster)),
            Insert("map_elements", Ids.New(), Element(map, layer, "image", more: new JsonObject { ["fileId"] = video.ToString() })),
            Insert("map_elements", Ids.New(), Element(map, layer, "rect", more: new JsonObject { ["fileId"] = poster.ToString() })),
        ]);
        CollectionAssert.AreEqual(new[]
        {
            "accepted", "accepted", "accepted", "accepted", "accepted", "accepted", "accepted", "accepted", "accepted", "accepted", "accepted",
            "validation_failed", "validation_failed", "validation_failed", "validation_failed", "validation_failed", "validation_failed",
            "validation_failed", "validation_failed", "validation_failed", "validation_failed",
        }, Codes(answer), answer["results"]!.ToJsonString());
        // A pasted poster on a link; a link changed to another site is checked again.
        var row = client.Row("map_elements", linked)!;
        Assert.AreEqual("accepted", Codes(await client.SyncAllAsync([Patch("map_elements", linked, row.Int("rev"), ("config.posterFileId", null, poster.ToString()))]))[0]);
        row = client.Row("map_elements", linked)!;
        Assert.AreEqual("validation_failed", Codes(await client.SyncAllAsync(
            [Patch("map_elements", linked, row.Int("rev"), ("config.url", "https://www.youtube.com/watch?v=dQw4w9WgXcQ", "https://evil.example.com/x"))]))[0]);
        await using var db = app.NewDb();
        var refused = await Assert.ThrowsExactlyAsync<Npgsql.PostgresException>(() => db.Database.ExecuteSqlRawAsync(
            "UPDATE map_elements SET config = config || jsonb_build_object('url', 'https://youtu.be/x') WHERE id = {0}", uploaded));
        Assert.AreEqual("ck_map_elements_video", refused.ConstraintName);
    }

    [TestMethod]
    public async Task AnEmptyListOfVideoSitesTurnsLinksOffAndAnInstallationAddsItsOwn()
    {
        using var configured = new TestApp(new Dictionary<string, string?> { ["Maps:VideoSites"] = "https://contoso.sharepoint.com" });
        using var none = new TestApp(new Dictionary<string, string?> { ["Maps:VideoSites"] = "" });
        foreach (var (instance, sharePoint, youTube) in new[] { (configured, "accepted", "validation_failed"), (none, "validation_failed", "validation_failed") })
        {
            var client = new SyncClient(instance.ClientFor(await UserAsync(instance, "sites"), Rights));
            var (map, layer) = (Ids.New(), Ids.New());
            JsonObject Link(string url) => Element(map, layer, "video", more: Video(new JsonObject { ["source"] = "link", ["url"] = url }));
            var answer = await client.SyncAllAsync([Insert("maps", map, Map("Sites")), Insert("map_layers", layer, Layer(map, "Base")),
                Insert("map_elements", Ids.New(), Link("https://contoso.sharepoint.com/:v:/s/team/EabcDEF")),
                Insert("map_elements", Ids.New(), Link("https://youtu.be/dQw4w9WgXcQ"))]);
            CollectionAssert.AreEqual(new[] { "accepted", "accepted", sharePoint, youTube }, Codes(answer), answer["results"]!.ToJsonString());
        }
    }
}
