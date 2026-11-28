using System.Net;
using System.Text.Json.Nodes;
using PGPM.Lib.Helper;
using PGPM.Persons;
using PGPM.Tests.Sync;
using static PGPM.Tests.Sync.SyncKit;

namespace PGPM.Tests.Content;

/// <summary>
/// The directory online (docs/18 §3.2, §3.3, §5): every signed-in user – no right – searches the whole directory with paging,
/// filters and sorting (at most 50 a page), opens any person in it, and gets the rows as the pull has them.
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

    [TestMethod]
    public async Task EveryUserSearchesTheWholeDirectory()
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
        // A user without any right, who works with none of them.
        var client = app.ClientFor(await UserAsync(app, "directory-reader"), "");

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

    /// <summary>The owner transfer's search: only the persons of active users, each with its user id.</summary>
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
        var found = await GetAsync(client, $"search=owner{tag}&users=true");
        CollectionAssert.AreEqual(new[] { user.ToString() }, found.Arr("items").Select(p => p.Str("userId")).ToList());
    }
}
