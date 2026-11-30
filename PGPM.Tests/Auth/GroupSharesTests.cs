using System.Net;
using System.Text.Json.Nodes;
using PGPM.Items;
using PGPM.Lib.Helper;
using PGPM.Tests.Sync;
using static PGPM.Tests.Content.ContentKit;
using static PGPM.Tests.Sync.SyncKit;

namespace PGPM.Tests.Auth;

/// <summary>
/// A group's page lists what it is shared with (doc 24 §7): the live items of a type, projects by default, with the group's
/// access – searched by the key's number or the title, sorted, paged – and the counts per type on the group. Admins only.
/// </summary>
[TestClass]
public sealed class GroupSharesTests
{
    private static TestApp app = null!;

    [ClassInitialize]
    public static void Start(TestContext _) => app = new TestApp();

    [ClassCleanup]
    public static void Stop() => app.Dispose();

    private static HttpClient Admin => app.Client(TestUsers.Admin);

    private static async Task<JsonObject> GetAsync(string url, HttpStatusCode expected = HttpStatusCode.OK)
    {
        using var response = await Admin.GetAsync(url);
        var text = await response.Content.ReadAsStringAsync();
        Assert.AreEqual(expected, response.StatusCode, text);
        return JsonNode.Parse(text) as JsonObject ?? [];
    }

    private static List<string> Titles(JsonObject page) => [.. page.Arr("items").Select(i => i.Str("title")!)];

    [TestMethod]
    public async Task AGroupsPageListsTheItemsSharedWithIt()
    {
        var group = await GroupAsync(app, "shared");
        var creator = new SyncClient(app.ClientFor(await UserAsync(app, "sharer", group), "Projects:Create,Ideas:Create"));
        var tag = Guid.NewGuid().ToString("N")[..6];
        var (status, ideaStatus) = (await StatusAsync(app, ItemType.Project), await StatusAsync(app, ItemType.Idea));
        var (alpha, beta, gamma, gone, other, idea) = (Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New(), Ids.New());
        JsonObject[] Shared(Guid id, string type, string title, string access, Guid statusId)
        {
            var batch = Ids.New();
            return [Insert("items", id, Item(type, title, statusId), batch), Insert("item_shares", Ids.New(), Share(id, group, access), batch)];
        }
        var answer = await creator.SyncAllAsync(
        [
            .. Shared(alpha, "project", $"Alpha {tag}", "edit", status),
            .. Shared(beta, "project", $"Beta {tag}", "read", status),
            .. Shared(gamma, "project", $"Gamma {tag}", "manage", status),
            .. Shared(gone, "project", $"Gone {tag}", "report", status),
            Insert("items", other, Item("project", $"Not shared {tag}", status)),
            .. Shared(idea, "idea", $"An idea {tag}", "report", ideaStatus),
        ]);
        Assert.IsTrue(Codes(answer).All(c => c == "accepted"), answer.ToJsonString());
        var deleted = await creator.SyncAllAsync([Delete("items", gone, creator.Row("items", gone).Int("rev"))]);
        Assert.AreEqual("accepted", Codes(deleted)[0], deleted.ToJsonString());
        string Key(Guid id) => $"P-{creator.Row("items", id).Int("number"):D4}";

        // The counts per type: the project in the trash isn't one.
        var detail = await GetAsync($"/api/v1/groups/{group}");
        Assert.AreEqual(("3", "1"), (detail["shared"]!["project"]!.ToJsonString(), detail["shared"]!["idea"]!.ToJsonString()));

        // Projects by default, by key, with the group's access and the status's name.
        var projects = await GetAsync($"/api/v1/groups/{group}/items");
        Assert.AreEqual(3, projects.Int("totalCount"));
        CollectionAssert.AreEqual(new[] { $"Alpha {tag}", $"Beta {tag}", $"Gamma {tag}" }, Titles(projects));
        var first = projects.Arr("items")[0]!;
        Assert.AreEqual((Key(alpha), "edit", "project"), (first.Str("key"), first.Str("access"), first.Str("type")));
        Assert.StartsWith("Project ", first.Str("status")!);

        // Another type; the search by the key's number (with or without its prefix) and by the title.
        CollectionAssert.AreEqual(new[] { $"An idea {tag}" }, Titles(await GetAsync($"/api/v1/groups/{group}/items?type=idea")));
        CollectionAssert.AreEqual(new[] { $"Gamma {tag}" }, Titles(await GetAsync($"/api/v1/groups/{group}/items?search={Key(gamma)}")));
        var number = creator.Row("items", gamma).Int("number");
        CollectionAssert.AreEqual(new[] { $"Gamma {tag}" }, Titles(await GetAsync($"/api/v1/groups/{group}/items?search={number}")));
        CollectionAssert.AreEqual(new[] { $"Beta {tag}" }, Titles(await GetAsync($"/api/v1/groups/{group}/items?search=beta%20{tag}")));

        // The sorts and the paging.
        CollectionAssert.AreEqual(new[] { $"Gamma {tag}", $"Beta {tag}", $"Alpha {tag}" }, Titles(await GetAsync($"/api/v1/groups/{group}/items?sort=-title")));
        CollectionAssert.AreEqual(new[] { $"Beta {tag}", $"Alpha {tag}", $"Gamma {tag}" }, Titles(await GetAsync($"/api/v1/groups/{group}/items?sort=access")));
        var paged = await GetAsync($"/api/v1/groups/{group}/items?pageSize=2&page=2");
        Assert.AreEqual((3, 1), (paged.Int("totalCount"), paged.Arr("items").Count));

        // Admins only; a group that isn't there.
        using (var refused = await app.ClientWithRights("Configuration:Manage").GetAsync($"/api/v1/groups/{group}/items"))
        {
            Assert.AreEqual(HttpStatusCode.Forbidden, refused.StatusCode);
        }
        await GetAsync($"/api/v1/groups/{Ids.New()}/items", HttpStatusCode.NotFound);
    }

    [TestMethod]
    public async Task AGroupSharedWithNothingSaysSo()
    {
        var group = await GroupAsync(app, "lonely");
        var detail = await GetAsync($"/api/v1/groups/{group}");
        Assert.AreEqual(0, detail["shared"]!.AsObject().Count);
        Assert.AreEqual(0, (await GetAsync($"/api/v1/groups/{group}/items")).Int("totalCount"));
    }
}
