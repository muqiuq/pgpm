using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using PGPM.Config;
using PGPM.Items;
using PGPM.Lib.Helper;
using PGPM.Sync;
using PGPM.Tests.Sync;
using static PGPM.Tests.Content.ContentKit;
using static PGPM.Tests.Sync.SyncKit;

namespace PGPM.Tests.Content;

/// <summary>
/// Field comments (docs/08): the two configuration keys, the comment beside a field value through the sync – one line of 1
/// to 500 characters, only where the field allows it, with or without a value –, a key of its own in the conflict check and
/// the pair merge, and its lines in the History.
/// </summary>
[TestClass]
public sealed class FieldCommentTests
{
    private const string Everything = "Notes:Create,Ideas:Create,Leads:Create,Projects:Create";

    private static TestApp app = null!;

    [ClassInitialize]
    public static void Start(TestContext _) => app = new TestApp();

    [ClassCleanup]
    public static void Stop() => app.Dispose();

    private static JsonObject On(string? placeholder = null)
    {
        var config = new JsonObject { ["allowComment"] = true };
        if (placeholder is not null)
        {
            config["commentPlaceholder"] = placeholder;
        }
        return config;
    }

    [TestMethod]
    public void TheConfigurationTakesCommentsOnEveryTypeButScores()
    {
        foreach (var type in Enum.GetValues<FieldType>().Where(t => t is not (FieldType.Score or FieldType.Select or FieldType.Multiselect)))
        {
            Assert.AreEqual(0, FieldValueRules.CheckConfig(type, On("Why this rating?")).Count, $"{type}");
        }
        var options = JsonNode.Parse("""{"options": [{"id": "a", "label": "A"}], "allowComment": true, "commentPlaceholder": "Source?"}""")!;
        Assert.AreEqual(0, FieldValueRules.CheckConfig(FieldType.Select, options).Count);
        Assert.AreEqual(0, FieldValueRules.CheckConfig(FieldType.Text, new JsonObject { ["allowComment"] = false }).Count, "off, said so");

        string Errors(FieldType type, string json) => string.Join(" ", FieldValueRules.CheckConfig(type, JsonNode.Parse(json)));
        StringAssert.Contains(Errors(FieldType.Rating, """{"allowComment": "yes"}"""), "allowComment: true or false");
        StringAssert.Contains(Errors(FieldType.Rating, """{"allowComment": true, "commentPlaceholder": ""}"""), "1 to 100 characters");
        StringAssert.Contains(Errors(FieldType.Rating, $$"""{"allowComment": true, "commentPlaceholder": "{{new string('x', 101)}}"}"""), "1 to 100");
        StringAssert.Contains(Errors(FieldType.Rating, """{"commentPlaceholder": "Why?"}"""), "only with allowComment");
        StringAssert.Contains(Errors(FieldType.Rating, """{"allowComment": false, "commentPlaceholder": "Why?"}"""), "only with allowComment");
        StringAssert.Contains(Errors(FieldType.Score, """{"op": "sum", "inputs": ["a"], "allowComment": true}"""), "a score is computed");
        StringAssert.Contains(Errors(FieldType.Score, """{"op": "sum", "inputs": ["a"], "allowComment": false}"""), "a score is computed");

        Assert.IsNull(FieldValueRules.CheckComment(null));
        Assert.IsNull(FieldValueRules.CheckComment("Source: finance report 2026"));
        Assert.IsNull(FieldValueRules.CheckComment(new string('x', 500)));
        Assert.IsNotNull(FieldValueRules.CheckComment(new string('x', 501)));
        Assert.IsNotNull(FieldValueRules.CheckComment("   "));
        foreach (var broken in new[] { "two\nlines", "a\rb", "tab\there", "a\u2028b", "a\u2029b", "bell\u0007" })
        {
            Assert.IsNotNull(FieldValueRules.CheckComment(broken), broken);
        }
    }

    private sealed record Team(Guid Group, SyncClient A, SyncClient B, Guid Idea);

    private static async Task<Team> TeamAsync()
    {
        var group = await GroupAsync(app, "comments");
        var a = new SyncClient(app.ClientFor(await UserAsync(app, "commenter", group), Everything));
        var b = new SyncClient(app.ClientFor(await UserAsync(app, "colleague", group), Everything));
        var (idea, batch) = (Ids.New(), Ids.New());
        await a.SyncAllAsync([Insert("items", idea, Item("idea", "Commented", await StatusAsync(app, ItemType.Idea)), batch),
            Insert("item_shares", Ids.New(), Share(idea, group, "edit"), batch)]);
        await b.SyncAllAsync();
        return new Team(group, a, b, idea);
    }

    private static JsonObject Value(Guid idea, Guid field, JsonNode? value, string? comment = null)
    {
        var row = new JsonObject { ["itemId"] = idea.ToString(), ["fieldId"] = field.ToString(), ["value"] = value?.DeepClone() };
        if (comment is not null)
        {
            row["comment"] = comment;
        }
        return row;
    }

    [TestMethod]
    public async Task ACommentIsOneLineBesideTheValueWhereTheFieldAllowsIt()
    {
        var team = await TeamAsync();
        var section = await SectionAsync(app, ["idea"]);
        var rating = await FieldAsync(app, section, FieldType.Rating, On("Why this rating?"));
        var source = await FieldAsync(app, section, FieldType.Number, On());
        var due = await FieldAsync(app, section, FieldType.Date, On(), required: true);
        var plain = await FieldAsync(app, section, FieldType.Text);
        var (rated, waiting, blocked, text) = (Ids.New(), Ids.New(), Ids.New(), Ids.New());
        var answer = await team.A.SyncAllAsync(
        [
            Insert("field_values", rated, Value(team.Idea, rating.Id, 3, "Only via a CSV export, API planned for Q2")),
            Insert("field_values", waiting, Value(team.Idea, source.Id, null, "Waiting for the data team")),
            Insert("field_values", blocked, Value(team.Idea, due.Id, null, "Depends on the vendor's pilot")),
            Insert("field_values", Ids.New(), Value(team.Idea, plain.Id, "x", "Not here")),
            Insert("field_values", text, Value(team.Idea, plain.Id, "x")),
        ]);
        CollectionAssert.AreEqual(new[] { "accepted", "accepted", "accepted", "comment_not_allowed", "accepted" }, Codes(answer),
            answer["results"]!.ToJsonString());
        Assert.AreEqual("Only via a CSV export, API planned for Q2", team.A.Row("field_values", rated).Str("comment"));
        Assert.IsNull(team.A.Row("field_values", waiting)!["value"], "a comment without a value");
        Assert.AreEqual("Depends on the vendor's pilot", team.A.Row("field_values", blocked).Str("comment"), "required concerns the value only");
        Assert.IsNull(team.A.Row("field_values", text)!["comment"]);

        // One line of 1 to 500 characters.
        var rev = team.A.Row("field_values", rated).Int("rev");
        const string Old = "Only via a CSV export, API planned for Q2";
        var broken = await team.A.SyncAllAsync(
        [
            Patch("field_values", rated, rev, ("comment", Old, new string('x', 501))),
            Patch("field_values", rated, rev, ("comment", Old, "two\nlines")),
            Patch("field_values", rated, rev, ("comment", Old, "line\u2028separator")),
            Patch("field_values", rated, rev, ("comment", Old, "   ")),
        ]);
        CollectionAssert.AreEqual(new[] { "validation_failed", "validation_failed", "validation_failed", "validation_failed" }, Codes(broken));
        Assert.IsTrue(broken.Arr("results").All(r => r!["errors"]?["comment"] is not null), broken["results"]!.ToJsonString());

        // A field without comments refuses one, with the row as it is; clearing is always accepted.
        var refused = await team.A.SyncAllAsync([Patch("field_values", text, 1, ("comment", null, "Not here either"))]);
        Assert.AreEqual("comment_not_allowed", Codes(refused)[0]);
        Assert.IsNull(refused.Arr("results")[0]!["current"]!["comment"], "the current row, without the refused comment");
        Assert.AreEqual("x", refused.Arr("results")[0]!["current"].Str("value"));
        Assert.AreEqual("accepted", Codes(await team.A.SyncAllAsync([Patch("field_values", text, 1, ("comment", null, null))]))[0]);

        // Value and comment change apart: clearing the value keeps the comment, and the other way round.
        var cleared = await team.A.SyncAllAsync([Patch("field_values", rated, rev, ("value", 3, null))]);
        Assert.AreEqual("accepted", Codes(cleared)[0]);
        Assert.AreEqual(Old, team.A.Row("field_values", rated).Str("comment"));
        await team.A.SyncAllAsync([Patch("field_values", rated, rev + 1, ("value", null, 4)), Patch("field_values", rated, rev + 2, ("comment", Old, null))]);
        Assert.AreEqual((4, (string?)null), (team.A.Row("field_values", rated).Int("value"), team.A.Row("field_values", rated).Str("comment")));
        // A comment alone leaves the value as it is: a required field's empty value isn't checked again.
        var note = await team.A.SyncAllAsync([Patch("field_values", blocked, 1, ("comment", "Depends on the vendor's pilot", "Pilot starts in March"))]);
        Assert.AreEqual("accepted", Codes(note)[0]);

        // The History has a line per comment change, with who and the source.
        await using var db = app.NewDb();
        var lines = await db.ChangeLog.AsNoTracking().Where(c => c.Entity == "field_values" && c.EntityId == rated).OrderBy(c => c.Id).ToListAsync();
        var created = JsonNode.Parse(lines[0].Changes)!.AsArray();
        Assert.AreEqual(("create", Old), (lines[0].Action, created.Single(c => c.Str("field") == "comment").Str("new")));
        var removed = lines.Select(l => JsonNode.Parse(l.Changes)!.AsArray()).Last(c => c.Any(x => x.Str("field") == "comment"));
        Assert.AreEqual(1, removed.Count, "the comment's own line: " + removed.ToJsonString());
        Assert.AreEqual((Old, (string?)null), (removed[0].Str("old"), removed[0].Str("new")));
        Assert.IsTrue(lines.All(l => l.Source == ChangeSource.Ui));
        // The colleague's device has them.
        await team.B.SyncAllAsync();
        Assert.AreEqual("Pilot starts in March", team.B.Row("field_values", blocked).Str("comment"));
    }

    [TestMethod]
    public async Task SwitchingCommentsOffKeepsThemAndRefusesNewOnes()
    {
        var team = await TeamAsync();
        var section = await SectionAsync(app, ["idea"]);
        var rating = await FieldAsync(app, section, FieldType.Rating, On());
        var value = Ids.New();
        await team.A.SyncAllAsync([Insert("field_values", value, Value(team.Idea, rating.Id, 2, "Kept"))]);
        await using (var db = app.NewDb())
        {
            await db.FieldDefinitions.Where(f => f.Id == rating.Id).ExecuteUpdateAsync(f => f.SetProperty(x => x.Config, "{}"));
        }
        // The value still changes, the stored comment stays; a new comment is refused, removing it isn't.
        var answer = await team.A.SyncAllAsync([Patch("field_values", value, 1, ("value", 2, 3))]);
        Assert.AreEqual("accepted", Codes(answer)[0]);
        Assert.AreEqual("Kept", team.A.Row("field_values", value).Str("comment"));
        Assert.AreEqual("comment_not_allowed", Codes(await team.A.SyncAllAsync([Patch("field_values", value, 2, ("comment", "Kept", "Changed"))]))[0]);
        Assert.AreEqual("accepted", Codes(await team.A.SyncAllAsync([Patch("field_values", value, 2, ("comment", "Kept", null))]))[0]);
    }

    [TestMethod]
    public async Task ValueAndCommentAreKeysOfTheirOwnInTheConflictCheck()
    {
        var team = await TeamAsync();
        var section = await SectionAsync(app, ["idea"]);
        var rating = await FieldAsync(app, section, FieldType.Rating, On());
        var value = Ids.New();
        await team.A.SyncAllAsync([Insert("field_values", value, Value(team.Idea, rating.Id, 2, "First take"))]);
        await team.B.SyncAllAsync();

        // A changes the rating, B (on rev 1 still) the comment: both applied, no conflict.
        var byA = await team.A.SyncAllAsync([Patch("field_values", value, 1, ("value", 2, 4))]);
        var byB = await team.B.SyncAllAsync([Patch("field_values", value, 1, ("comment", "First take", "Second take"))]);
        Assert.AreEqual(("accepted", "accepted"), (Codes(byA)[0], Codes(byB)[0]), byB.ToJsonString());
        Assert.AreEqual(0, byB.Arr("conflicts").Count);
        await team.A.SyncAllAsync();
        Assert.AreEqual((4, "Second take"), (team.A.Row("field_values", value).Int("value"), team.A.Row("field_values", value).Str("comment")));

        // Both change the comment from the same text: a conflict on the comment only, the value of the same patch applied.
        var rev = team.A.Row("field_values", value).Int("rev");
        await team.A.SyncAllAsync([Patch("field_values", value, rev, ("comment", "Second take", "A's take"))]);
        var both = await team.B.SyncAllAsync([Patch("field_values", value, rev, ("comment", "Second take", "B's take"), ("value", 4, 5))]);
        Assert.AreEqual("partial", Codes(both)[0], both.ToJsonString());
        CollectionAssert.AreEqual(new[] { "comment" }, both.Arr("results")[0].Arr("conflictFields").Select(f => f!.GetValue<string>()).ToList());
        var conflict = both.Arr("conflicts").Single()!;
        Assert.AreEqual(("comment", "A's take"), (conflict.Str("field"), conflict.Str("theirs")));
        Assert.AreEqual((5, "A's take"), (team.B.Row("field_values", value).Int("value"), team.B.Row("field_values", value).Str("comment")));
    }

    [TestMethod]
    public async Task APairMergeCarriesTheComment()
    {
        var team = await TeamAsync();
        var section = await SectionAsync(app, ["idea"]);
        var rating = await FieldAsync(app, section, FieldType.Rating, On());
        var other = await FieldAsync(app, section, FieldType.Rating, On());
        var (first, second) = (Ids.New(), Ids.New());
        await team.A.SyncAllAsync([Insert("field_values", first, Value(team.Idea, rating.Id, 2)), Insert("field_values", second, Value(team.Idea, other.Id, 1))]);

        // B, offline meanwhile, inserted the same pairs: a comment alone merges into A's row without touching its value …
        var merged = await team.B.SyncAllAsync([Insert("field_values", Ids.New(), Value(team.Idea, rating.Id, null, "Seen in the workshop"))]);
        Assert.AreEqual("accepted", Codes(merged)[0], merged.ToJsonString());
        Assert.AreEqual(first.ToString(), merged.Arr("results")[0].Str("mergedInto"));
        Assert.AreEqual((2, "Seen in the workshop"), (team.B.Row("field_values", first).Int("value"), team.B.Row("field_values", first).Str("comment")));
        // … and a value with a comment: the value conflicts with A's (a patch from null), the comment is applied.
        var partial = await team.B.SyncAllAsync([Insert("field_values", Ids.New(), Value(team.Idea, other.Id, 4, "Higher, see the demo"))]);
        Assert.AreEqual("partial", Codes(partial)[0], partial.ToJsonString());
        Assert.AreEqual(second.ToString(), partial.Arr("results")[0].Str("mergedInto"));
        Assert.AreEqual("value", partial.Arr("conflicts").Single().Str("field"));
        Assert.AreEqual((1, "Higher, see the demo"), (team.B.Row("field_values", second).Int("value"), team.B.Row("field_values", second).Str("comment")));
    }
}
