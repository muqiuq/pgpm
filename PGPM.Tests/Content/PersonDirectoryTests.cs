using System.Net;
using System.Text.Json.Nodes;
using PGPM.Lib.Helper;
using PGPM.Persons;
using PGPM.Tests.Sync;
using static PGPM.Tests.Sync.SyncKit;

namespace PGPM.Tests.Content;

/// <summary>
/// The directory online (docs/18 §3.2, §3.3, §5; doc 22): every signed-in user – no right – finds any active person with the
/// pickers' search (a text of at least 2 characters, at most 30, no paging). Browsing it – paging, filters and sorting (at most
/// 50 a page), its departments, a person by id – needs <i>Persons: View</i>. Rows as the pull has them.
/// </summary>
[TestClass]
public sealed class PersonDirectoryTests
{
    private static TestApp app = null!;

    [ClassInitialize]
    public static void Start(TestContext _) => app = new TestApp();

    [ClassCleanup]
    public static void Stop() => app.Dispose();

    private static async Task<JsonObject> GetAsync(HttpClient client, string query)
    {
        using var response = await client.GetAsync($"/api/v1/persons?{query}");
        return await response.JsonAsync();
    }

    private static List<string?> Names(JsonObject page) => page.Arr("items").Select(p => p.Str("displayName")).ToList();

    private static async Task<JsonArray> SearchAsync(HttpClient client, string query)
    {
        using var response = await client.GetAsync($"/api/v1/persons/search?{query}");
        Assert.AreEqual(HttpStatusCode.OK, response.StatusCode, await response.Content.ReadAsStringAsync());
        return (JsonNode.Parse(await response.Content.ReadAsStringAsync()) as JsonArray)!;
    }

    private static List<string?> Names(JsonArray found) => found.Select(p => p.Str("displayName")).ToList();

    [TestMethod]
    public async Task BrowsingTheDirectoryNeedsPersonsView()
    {
        var anna = await PersonRefsTests.DirectoryPersonAsync(app, $"Anna {Guid.NewGuid():N}");
        var client = app.ClientFor(await UserAsync(app, "no-directory"), "Notes:Create,Ideas:Create,Projects:Create");
        foreach (var url in new[] { "/api/v1/persons", "/api/v1/persons?search=anna", "/api/v1/persons/departments", $"/api/v1/persons/{anna}" })
        {
            using var refused = await client.GetAsync(url);
            Assert.AreEqual(HttpStatusCode.Forbidden, refused.StatusCode, url);
            var problem = await refused.ProblemAsync();
            Assert.AreEqual(("missing_right", "Persons", "View"),
                (problem.GetProperty("code").GetString(), problem.GetProperty("area").GetString(), problem.GetProperty("level").GetString()), url);
        }
        // Persons: Edit includes View.
        var editor = app.ClientFor(await UserAsync(app, "directory-editor"), "Persons:Edit");
        using (var listed = await editor.GetAsync("/api/v1/persons"))
        {
            Assert.AreEqual(HttpStatusCode.OK, listed.StatusCode);
        }
        using (var one = await editor.GetAsync($"/api/v1/persons/{anna}"))
        {
            Assert.AreEqual(HttpStatusCode.OK, one.StatusCode);
        }
    }

    [TestMethod]
    public async Task EveryUserFindsAnyActivePersonWithTheSearch()
    {
        var tag = Guid.NewGuid().ToString("N")[..8];
        var anna = await PersonRefsTests.DirectoryPersonAsync(app, $"Anna {tag}", $"Dept {tag}", $"anna.{tag}@example.com");
        await PersonRefsTests.DirectoryPersonAsync(app, $"Ben {tag}", $"Dept {tag}");
        await PersonRefsTests.DirectoryPersonAsync(app, $"Carl {tag}", "Elsewhere", active: false);
        await using (var db = app.NewDb())
        {
            db.Persons.Add(new PersonEntity { Id = Ids.New(), Source = PersonSource.Manual, DisplayName = $"Manni {tag}", Deleted = true });
            await db.SaveChangesAsync();
        }
        // A user without any right, who works with none of them: they can still pick anyone.
        var client = app.ClientFor(await UserAsync(app, "directory-picker"), "");

        var found = await SearchAsync(client, $"text={tag}");
        CollectionAssert.AreEqual(new[] { $"Anna {tag}", $"Ben {tag}" }, Names(found), "active persons only, deleted ones never, by name");
        Assert.AreEqual(anna.ToString(), found[0].Str("id"));
        Assert.IsTrue(found[0]!.AsObject().ContainsKey("seq") && found[0]!.AsObject().ContainsKey("rev"), "the row as the pull delivers it");
        CollectionAssert.AreEqual(new[] { $"Anna {tag}" }, Names(await SearchAsync(client, $"text=anna%20{tag}")), "every word");
        CollectionAssert.AreEqual(new[] { $"Anna {tag}" }, Names(await SearchAsync(client, $"text=ANNA.{tag}@EXAMPLE")), "the e-mail, any case");
        CollectionAssert.AreEqual(new[] { $"Anna {tag}", $"Ben {tag}" }, Names(await SearchAsync(client, $"text=%20{tag}%20&page=2&pageSize=1")),
            "trimmed; no paging");

        foreach (var query in new[] { "", "text=", "text=a", "text=%20a%20" })
        {
            using var tooShort = await client.GetAsync($"/api/v1/persons/search?{query}");
            Assert.AreEqual(HttpStatusCode.BadRequest, tooShort.StatusCode, query);
            Assert.IsTrue((await tooShort.ProblemAsync()).GetProperty("errors").TryGetProperty("text", out _), query);
        }
    }

    [TestMethod]
    public async Task TheSearchStopsAtThirty()
    {
        var tag = Guid.NewGuid().ToString("N")[..8];
        await using (var db = app.NewDb())
        {
            for (var i = 0; i < 35; i++)
            {
                db.Persons.Add(new PersonEntity { Id = Ids.New(), Source = PersonSource.Manual, DisplayName = $"Many {tag} {i:D2}" });
            }
            await db.SaveChangesAsync();
        }
        var found = await SearchAsync(app.ClientFor(await UserAsync(app, "directory-many"), ""), $"text={tag}");
        Assert.AreEqual(30, found.Count);
        Assert.AreEqual($"Many {tag} 00", found[0].Str("displayName"));
        Assert.AreEqual($"Many {tag} 29", found[29].Str("displayName"));
    }

    [TestMethod]
    public async Task WithPersonsViewOneBrowsesTheWholeDirectory()
    {
        var tag = Guid.NewGuid().ToString("N")[..8];
        var department = $"Dept {tag}";
        var anna = await PersonRefsTests.DirectoryPersonAsync(app, $"Anna {tag}", department, $"anna.{tag}@example.com");
        await PersonRefsTests.DirectoryPersonAsync(app, $"Ben {tag}", department);
        await PersonRefsTests.DirectoryPersonAsync(app, $"Carl {tag}", "Elsewhere", active: false);
        await using (var db = app.NewDb())
        {
            db.Persons.Add(new PersonEntity { Id = Ids.New(), Source = PersonSource.Microsoft, DisplayName = $"Gina {tag}", UserType = "Guest", Department = department });
            db.Persons.Add(new PersonEntity { Id = Ids.New(), Source = PersonSource.Manual, DisplayName = $"Manni {tag}", Deleted = true });
            await db.SaveChangesAsync();
        }
        // A user with Persons: View only, who works with none of them.
        var client = app.ClientFor(await UserAsync(app, "directory-reader"), "Persons:View");

        CollectionAssert.AreEqual(new[] { $"Anna {tag}", $"Ben {tag}", $"Carl {tag}", $"Gina {tag}" }, Names(await GetAsync(client, $"search={tag}")),
            "deleted persons never");
        CollectionAssert.AreEqual(new[] { $"Anna {tag}" }, Names(await GetAsync(client, $"search=anna%20{tag}")), "every word");
        CollectionAssert.AreEqual(new[] { $"Anna {tag}" }, Names(await GetAsync(client, $"search=ANNA.{tag}@EXAMPLE")), "the e-mail, any case");
        CollectionAssert.AreEqual(new[] { $"Anna {tag}", $"Ben {tag}", $"Gina {tag}" }, Names(await GetAsync(client, $"search={tag}&active=true")));
        CollectionAssert.AreEqual(new[] { $"Carl {tag}" }, Names(await GetAsync(client, $"search={tag}&active=false")));
        CollectionAssert.AreEqual(new[] { $"Gina {tag}" }, Names(await GetAsync(client, $"search={tag}&userType=Guest")));
        CollectionAssert.AreEqual(new[] { $"Anna {tag}", $"Ben {tag}", $"Carl {tag}" }, Names(await GetAsync(client, $"search={tag}&userType=Member")));
        CollectionAssert.AreEqual(new[] { $"Anna {tag}", $"Ben {tag}", $"Gina {tag}" },
            Names(await GetAsync(client, $"department={Uri.EscapeDataString(department)}")));
        CollectionAssert.AreEqual(new[] { $"Gina {tag}", $"Carl {tag}", $"Ben {tag}", $"Anna {tag}" }, Names(await GetAsync(client, $"search={tag}&sort=-name")));
        Assert.AreEqual(0, (await GetAsync(client, $"search={tag}&source=manual")).Arr("items").Count);

        var page = await GetAsync(client, $"search={tag}&pageSize=3&page=2");
        Assert.AreEqual((2, 3, 4), (page.Int("page"), page.Int("pageSize"), page.Int("totalCount")));
        CollectionAssert.AreEqual(new[] { $"Gina {tag}" }, Names(page));
        Assert.AreEqual(50, (await GetAsync(client, "pageSize=500")).Int("pageSize"), "at most 50 a page");
        using (var wrong = await client.GetAsync("/api/v1/persons?sort=phone"))
        {
            Assert.AreEqual(HttpStatusCode.BadRequest, wrong.StatusCode);
        }

        // A person's page, as the pull delivers the row; 404 for one that doesn't exist.
        using (var one = await client.GetAsync($"/api/v1/persons/{anna}"))
        {
            var row = await one.JsonAsync();
            Assert.AreEqual(($"Anna {tag}", $"anna.{tag}@example.com", department, "microsoft"), (row.Str("displayName"), row.Str("email"), row.Str("department"),
                row.Str("source")));
            Assert.IsTrue(row.ContainsKey("seq") && row.ContainsKey("rev"));
        }
        using (var missing = await client.GetAsync($"/api/v1/persons/{Ids.New()}"))
        {
            Assert.AreEqual(HttpStatusCode.NotFound, missing.StatusCode);
        }
        using (var departments = await client.GetAsync("/api/v1/persons/departments"))
        {
            CollectionAssert.Contains((JsonNode.Parse(await departments.Content.ReadAsStringAsync()) as JsonArray)!.Select(d => d!.GetValue<string>()).ToList(),
                department);
        }
    }

    /// <summary>The owner transfer's search, for every user: only the persons of active users, each with its user id.</summary>
    [TestMethod]
    public async Task TheUsersFilterFindsThePersonsOfActiveUsers()
    {
        var tag = Guid.NewGuid().ToString("N")[..8];
        var user = await UserAsync(app, $"owner{tag}");
        var gone = await UserAsync(app, $"owner{tag}x");
        await using (var db = app.NewDb())
        {
            var inactive = await db.Users.FindAsync(gone);
            inactive!.IsActive = false;
            await db.SaveChangesAsync();
        }
        await PersonRefsTests.DirectoryPersonAsync(app, $"Not a user owner{tag}");
        var client = app.ClientFor(await UserAsync(app, "transfer"), "");
        var found = await SearchAsync(client, $"text=owner{tag}&users=true");
        CollectionAssert.AreEqual(new[] { user.ToString() }, found.Select(p => p.Str("userId")).ToList());
        var browser = app.ClientFor(await UserAsync(app, "transfer-view"), "Persons:View");
        CollectionAssert.AreEqual(new[] { user.ToString() },
            (await GetAsync(browser, $"search=owner{tag}&users=true")).Arr("items").Select(p => p.Str("userId")).ToList(), "the list's filter too");
    }
}
