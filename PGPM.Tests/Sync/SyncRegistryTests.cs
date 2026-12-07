using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using PGPM.Config;
using PGPM.Files;
using PGPM.Items;
using PGPM.Lib.Helper;
using PGPM.Maps;
using PGPM.Persons;
using PGPM.Requests;
using PGPM.Sync;
using static PGPM.Tests.Sync.SyncKit;

namespace PGPM.Tests.Sync;

/// <summary>
/// The registry holds every synced table (PLM pitfall: a table the cursor forgot), and every key of every patch whitelist
/// reaches the database and comes back (PLM pitfall: fields the server silently ignored).
/// </summary>
[TestClass]
public sealed class SyncRegistryTests
{
    private static TestApp app = null!;

    [ClassInitialize]
    public static void Start(TestContext _) => app = new TestApp();

    [ClassCleanup]
    public static void Stop() => app.Dispose();

    [TestMethod]
    public void EverySyncedEntityIsRegistered()
    {
        var synced = typeof(ISyncedEntity).Assembly.GetTypes()
            .Where(t => t is { IsClass: true, IsAbstract: false } && typeof(ISyncedEntity).IsAssignableFrom(t)).ToList();
        CollectionAssert.AreEquivalent(synced, SyncTables.All.Select(t => t.EntityType).ToList());
        using var db = app.NewDb();
        var mapped = db.Model.GetEntityTypes().Where(e => typeof(ISyncedEntity).IsAssignableFrom(e.ClrType)).Select(e => e.ClrType).ToList();
        CollectionAssert.AreEquivalent(synced, mapped);
        foreach (var table in SyncTables.All)
        {
            Assert.AreEqual(table.SqlTable(db), table.Name, "the wire name is the table's");
            var keys = table.Columns(db).Select(c => c.Key).ToHashSet();
            foreach (var key in table.Patchable.Concat(table.ServerOwned).Concat(table.Hidden))
            {
                Assert.IsTrue(keys.Contains(key.EndsWith(".*", StringComparison.Ordinal) ? key[..^2] : key), $"{table.Name}.{key} is no column");
            }
            foreach (var parent in table.Parents)
            {
                Assert.IsNotNull(SyncTables.Find(parent.Table), $"{table.Name}: parent {parent.Table}");
                Assert.IsTrue(keys.Contains(parent.ForeignKey), $"{table.Name}.{parent.ForeignKey}");
            }
            // Items below items (doc 32 §6) are their own table's: a parent is inserted first within it.
            Assert.IsTrue(SyncTables.All.TakeWhile(t => t != table).Select(t => t.Name).ToHashSet()
                    .IsSupersetOf(table.Parents.Select(p => p.Table).Where(p => p != table.Name)),
                $"{table.Name} comes after its parents");
        }
    }

    /// <summary>A value of the column's type that differs from the row's (the keys whose rules need one their own).</summary>
    private static JsonNode? Sample(string key, WireColumn column, JsonNode? current)
    {
        var type = Nullable.GetUnderlyingType(column.ClrType) ?? column.ClrType;
        return key switch
        {
            "color" => "#12ab34",
            "leadCurrency" => "EUR",
            "userType" => current?.GetValue<string>() == "Guest" ? "Member" : "Guest",
            "email" => "round.trip@example.com",
            "sortOrder" or "z" when type == typeof(string) => current?.GetValue<string>() == "a1" ? "a2" : "a1",
            _ when column.IsJson => new JsonObject { ["sample"] = new JsonArray(1, 2) },
            _ when type == typeof(string) => $"{key} value",
            _ when type == typeof(Guid) => Ids.New().ToString(),
            _ when type == typeof(bool) => current?.GetValue<bool>() != true,
            _ when type == typeof(List<string>) => new JsonArray("alpha", "beta"),
            _ when type == typeof(decimal) => 1234.5m,
            _ when type == typeof(short) => (short)42,
            _ when type == typeof(int) => 7,
            _ when type == typeof(double) => 12.5,
            _ when type == typeof(byte[]) => Convert.ToBase64String([1, 2, 3]),
            _ when type == typeof(DateOnly) => key == "projectStartDate" ? "2027-01-04" : "2027-03-04",
            _ => throw new AssertFailedException($"No sample for {key} ({type.Name})"),
        };
    }

    [TestMethod]
    // The full suite only (run-tests.sh, not CI): a patch per key of every table, each a sync of its own.
    [TestCategory("Full")]
    public async Task EveryWhitelistedKeyRoundTrips()
    {
        // Cleared for Confidential: a status report's level is patched up to it (doc 16).
        var cleared = await GroupAsync(app, "whitelist");
        await Content.ContentKit.ClearanceAsync(app, cleared, Sharing.Confidentiality.Confidential);
        var user = await UserAsync(app, "whitelist", cleared);
        var client = new SyncClient(app.ClientFor(user, "Notes:Create,Persons:Edit,Configuration:Manage,Maps:Create,Apps:Create,AppWrites:Create"));
        var note = Ids.New();
        var person = Ids.New();
        var setting = Ids.New();
        await client.SyncAllAsync([Insert("items", note, Note("Round trip")), Insert("persons", person, new JsonObject { ["displayName"] = "Manual" }),
            Insert("user_settings", setting, new JsonObject { ["key"] = "round-trip", ["value"] = new JsonObject { ["a"] = 1 } })]);
        // The rows of the other tables are made here and patched through the sync.
        var lead = Ids.New();
        var project = Ids.New();
        var f = new Fixture();
        await using (var db = app.NewDb())
        {
            db.Statuses.Add(new StatusEntity { Id = f.LeadStatus, ItemType = ItemType.Lead, Name = $"RT lead {f.Tag}", Category = StatusCategory.Open });
            db.Statuses.Add(new StatusEntity { Id = f.LeadStatus2, ItemType = ItemType.Lead, Name = $"RT lead 2 {f.Tag}", Category = StatusCategory.Active });
            db.Statuses.Add(new StatusEntity { Id = f.ProjectStatus, ItemType = ItemType.Project, Name = $"RT project {f.Tag}", Category = StatusCategory.Active });
            db.Sections.Add(new SectionEntity { Id = f.Section, Name = $"RT {f.Tag}", AppliesTo = ["idea", "project"] });
            db.FieldDefinitions.Add(new FieldDefinitionEntity
            {
                Id = f.Field, SectionId = f.Section, Key = $"rt_{f.Tag}", Label = "Text", Type = FieldType.Text, Config = """{"allowComment": true}""",
            });
            db.Items.Add(new ItemEntity { Id = lead, Type = ItemType.Lead, Title = "Lead", OwnerUserId = user, StatusId = f.LeadStatus, Number = 1 });
            db.Items.Add(new ItemEntity
            {
                Id = project, Type = ItemType.Project, Title = "Project", OwnerUserId = user, StatusId = f.ProjectStatus, Number = 1, TasksEnabled = true,
            });
            db.ItemSections.Add(new ItemSectionEntity { Id = f.ItemSection, ItemId = project, SectionId = f.Section });
            db.FieldValues.Add(new FieldValueEntity { Id = f.FieldValue, ItemId = project, FieldId = f.Field, Value = "\"start\"" });
            db.Milestones.Add(new MilestoneEntity { Id = f.Gate, ItemId = project, Kind = MilestoneKind.Gate, Title = "Gate" });
            db.DodItems.Add(new DodItemEntity { Id = f.Dod, MilestoneId = f.Gate, Text = "Criterion" });
            db.Assignments.Add(new AssignmentEntity { Id = f.Assignment, ItemId = project, PersonId = person });
            db.AssignmentRoles.Add(new AssignmentRoleEntity { Id = f.Role, Name = $"RT role {f.Tag}" });
            // doc 17: a request of the owner's (written straight in: the rules' eligibility is FormRequestTests').
            db.FormRequests.Add(new FormRequestEntity { Id = f.Request, ItemId = project, SectionId = f.Section, PersonId = person, CreatedBy = user });
            db.Files.Add(new FileEntity
            {
                Id = f.Cover, ItemId = note, Purpose = FilePurpose.Cover, FileName = "cover.png", ContentType = "image/png", SizeBytes = 10,
                Sha256 = new string('a', 64),
            });
            db.Maps.Add(new MapEntity { Id = f.Canvas, Kind = MapKind.Canvas, Name = "Canvas", OwnerUserId = user });
            db.Maps.Add(new MapEntity { Id = f.Matrix, Kind = MapKind.Matrix, Name = "Matrix", OwnerUserId = user, Matrix = "{}" });
            db.MapLayers.Add(new MapLayerEntity { Id = f.Layer, MapId = f.Canvas, Name = "Base" });
            db.MapLayers.Add(new MapLayerEntity { Id = f.Layer2, MapId = f.Canvas, Name = "Top", SortOrder = "a5" });
            db.MapElements.Add(new MapElementEntity { Id = f.Rect, MapId = f.Canvas, LayerId = f.Layer, Kind = ElementKind.Rect, Width = 10, Height = 10 });
            db.MapElements.Add(new MapElementEntity
            {
                Id = f.Line, MapId = f.Canvas, LayerId = f.Layer, Kind = ElementKind.Line, Width = 10, Height = 10, Points = "[[0,0],[1,1]]", Z = "a3",
            });
            db.SavedViews.Add(new SavedViewEntity { Id = f.View, OwnerUserId = user, ItemType = ViewItemType.Idea, Name = "Mine" });
            db.Apps.Add(new Apps.AppEntity { Id = f.App, Name = "App", Code = "pgpm.ui([])", OwnerUserId = user, Version = 1 });
            db.ReportTypes.Add(new Reports.ReportTypeEntity { Id = f.ReportType, Name = $"RT type {f.Tag}", AppliesTo = ["project"] });
            db.ReportTypes.Add(new Reports.ReportTypeEntity { Id = f.ReportType2, Name = $"RT type 2 {f.Tag}", AppliesTo = ["idea", "project"] });
            db.StatusReports.Add(new Reports.StatusReportEntity
            {
                Id = f.Report, ItemId = project, TypeId = f.ReportType, Title = "Report", Summary = "What happened", OccurredOn = new DateOnly(2026, 11, 2),
                CreatedBy = user,
            });
            // doc 32 §4: a comment of the user's.
            db.Comments.Add(new Comments.CommentEntity { Id = f.Comment, ItemId = project, Body = "A comment", CreatedBy = user });
            // doc 32 §6, §7: two tasks of the project (tasks on), a subtask below the first.
            db.Items.Add(new ItemEntity { Id = f.Task, Type = ItemType.Task, Title = "Task", OwnerUserId = user, Number = 1, ParentItemId = project, RootItemId = project });
            db.Items.Add(new ItemEntity { Id = f.Task2, Type = ItemType.Task, Title = "Task 2", OwnerUserId = user, Number = 2, ParentItemId = project, RootItemId = project });
            db.Items.Add(new ItemEntity { Id = f.Subtask, Type = ItemType.Task, Title = "Subtask", OwnerUserId = user, Number = 3, ParentItemId = f.Task, RootItemId = project });
            // doc 32 §9: a meeting note of the project.
            db.Items.Add(new ItemEntity
            {
                Id = f.Meeting, Type = ItemType.Meeting, Title = "Steering", OwnerUserId = user, Number = 1, ParentItemId = project, RootItemId = project,
                MeetingStart = new DateTime(2026, 12, 3, 13, 0, 0, DateTimeKind.Utc),
            });
            await db.SaveChangesAsync();
        }
        // docs/29 §4.1: an own entry of the app's storage (the app reads items once patched: a shared one would be guarded).
        await client.SyncAllAsync([Insert("app_records", f.Entry, new JsonObject
        {
            ["appId"] = f.App.ToString(), ["userId"] = user.ToString(), ["collection"] = "round-trip", ["key"] = "k", ["value"] = new JsonObject { ["a"] = 1 },
        })]);

        var rows = new Dictionary<string, Func<string, Guid>>
        {
            ["items"] = key => key.StartsWith("lead", StringComparison.Ordinal) || key == "statusId" ? lead
                : key.StartsWith("project", StringComparison.Ordinal) || key == "statusLine" || key.StartsWith("health", StringComparison.Ordinal)
                    || key is "tasksEnabled" or "taskColumns"
                    ? project
                    // doc 32 §6, §7: a subtask moves within its root; a task's own keys.
                    : key == "parentItemId" ? f.Subtask
                    : key.StartsWith("meeting", StringComparison.Ordinal) ? f.Meeting
                    : key.StartsWith("task", StringComparison.Ordinal) || key == "sortKey" ? f.Task
                    : note,
            ["persons"] = _ => person,
            ["user_settings"] = _ => setting,
            ["saved_views"] = _ => f.View,
            ["files"] = _ => f.Cover,
            ["item_sections"] = _ => f.ItemSection,
            ["field_values"] = _ => f.FieldValue,
            ["milestones"] = _ => f.Gate,
            ["dod_items"] = _ => f.Dod,
            ["assignments"] = _ => f.Assignment,
            ["maps"] = key => key.StartsWith("matrix", StringComparison.Ordinal) ? f.Matrix : f.Canvas,
            ["map_layers"] = _ => f.Layer,
            ["map_elements"] = _ => f.Line,
            ["form_requests"] = _ => f.Request,
            ["status_reports"] = _ => f.Report,
            ["comments"] = _ => f.Comment,
            ["apps"] = _ => f.App,
            ["app_records"] = _ => f.Entry,
        };
        // Values the tables' rules want (a status of the type, a file of the item, a line's points …).
        var samples = new Dictionary<(string, string), JsonNode?>
        {
            [("items", "statusId")] = f.LeadStatus2.ToString(),
            [("items", "imageFileId")] = f.Cover.ToString(),
            [("field_values", "value")] = "round trip",
            [("milestones", "status")] = "in_progress",
            [("milestones", "decision")] = "no_go",
            [("milestones", "onGoStatusId")] = f.ProjectStatus.ToString(),
            [("milestones", "onNoGoStatusId")] = f.ProjectStatus.ToString(),
            [("dod_items", "state")] = "done",
            [("files", "fileName")] = "renamed.png",
            [("map_elements", "layerId")] = f.Layer2.ToString(),
            [("map_elements", "points")] = new JsonArray(new JsonArray(0, 0), new JsonArray(5, 5)),
            [("map_elements", "startElementId")] = f.Rect.ToString(),
            [("map_elements", "endElementId")] = f.Rect.ToString(),
            [("assignments", "roleId")] = f.Role.ToString(),
            // The last of its keys: a cancelled request changes no more.
            [("form_requests", "state")] = "cancelled",
            [("status_reports", "typeId")] = f.ReportType2.ToString(),
            [("status_reports", "level")] = 2,
            [("comments", "level")] = 2,
            // doc 32 §6, §7: a subtask moved to the other task; a board's columns; a task's column and place.
            [("items", "parentItemId")] = f.Task2.ToString(),
            [("items", "taskColumns")] = "[{\"key\":\"open\",\"name\":\"Open\"},{\"key\":\"shipped\",\"name\":\"Shipped\",\"done\":true}]",
            [("items", "taskColumn")] = "shipped",
            [("items", "sortKey")] = "a5",
            [("items", "meetingStart")] = "2026-12-03T14:00:00Z",
            [("items", "meetingEnd")] = "2026-12-03T15:00:00Z",
            // doc 32 §5: the traffic light, from the milestones' suggestion.
            [("items", "health")] = "yellow",
            [("items", "healthSource")] = "milestones",
            // doc 21 §4.8: the review marks it reviewed; then its note changes alone (the owner manages the project).
            [("status_reports", "reviewState")] = "reviewed",
            [("status_reports", "reviewNote")] = "Looks good.",
            // docs/25 §7.1: an icon of the list, known datasets and item types.
            [("apps", "icon")] = "chart-bar",
            [("apps", "datasets")] = new JsonArray("items", "milestones"),
            [("apps", "contexts")] = new JsonArray("project"),
            // docs/30 §4: run or live.
            [("apps", "mode")] = "live",
        };
        // What a review accepts changes only together with marking the report reviewed (ReportReviewTests).
        var together = new HashSet<(string, string)> { ("status_reports", "acceptedMilestones"), ("status_reports", "acceptedCriteria") };
        await using var model = app.NewDb();
        var failures = new List<string>();
        foreach (var table in SyncTables.All)
        {
            foreach (var pattern in table.Patchable)
            {
                if (together.Contains((table.Name, pattern)))
                {
                    continue;
                }
                Assert.IsTrue(rows.ContainsKey(table.Name), $"No row to patch in {table.Name}");
                var key = pattern.EndsWith(".*", StringComparison.Ordinal) ? pattern[..^2] + ".member" : pattern;
                var id = rows[table.Name](key);
                var column = table.Column(model, key.Split('.')[0])!;
                var row = client.Row(table.Name, id);
                if (row is null)
                {
                    failures.Add($"{table.Name}.{key}: the row {id} wasn't delivered");
                    continue;
                }
                var current = key.Contains('.', StringComparison.Ordinal) ? row[column.Key]?[key.Split('.')[1]] : row[key];
                var value = key.Contains('.', StringComparison.Ordinal) ? JsonValue.Create("member value")
                    : samples.TryGetValue((table.Name, key), out var special) ? special?.DeepClone() : Sample(key, column, current);
                var answer = await client.SyncAllAsync([Patch(table.Name, id, row.Int("rev"), (key, current?.DeepClone(), value))]);
                var result = answer.Arr("results")[0]!;
                var back = client.Row(table.Name, id)!;
                var stored = key.Contains('.', StringComparison.Ordinal) ? back[column.Key]?[key.Split('.')[1]] : back[key];
                if (result.Str("status") != "accepted" || !WireJson.Same(WireJson.Normalize(value, key.Contains('.') ? column with { IsJson = false, ClrType = typeof(string) } : column), stored))
                {
                    failures.Add($"{table.Name}.{key}: {result.ToJsonString()} → {stored?.ToJsonString()}");
                }
            }
        }
        Assert.AreEqual("", string.Join("\n", failures));
        await using var check = app.NewDb();
        var stamped = await check.Items.Where(i => i.Id == lead).Select(i => i.StatusChangedAt).SingleAsync();
        Assert.IsNotNull(stamped, "a status change sets status_changed_at");
        var line = await check.Items.Where(i => i.Id == project).Select(i => new { i.StatusLineChangedAt, i.StatusLineChangedBy }).SingleAsync();
        Assert.IsNotNull(line.StatusLineChangedAt, "a status line change sets status_line_changed_at");
        Assert.AreEqual(user, line.StatusLineChangedBy);
        Assert.AreEqual(PersonSource.Manual, await check.Persons.Where(p => p.Id == person).Select(p => p.Source).SingleAsync());
        var gate = await check.Milestones.SingleAsync(m => m.Id == f.Gate);
        Assert.IsNotNull(gate.DecidedAt, "a decision sets decided_at");
        Assert.AreEqual(user, gate.DecidedBy);
    }

    /// <summary>The ids of the round trip's rows.</summary>
    private sealed class Fixture
    {
        public string Tag { get; } = Guid.NewGuid().ToString("N")[..10];
        public Guid LeadStatus { get; } = Ids.New();
        public Guid LeadStatus2 { get; } = Ids.New();
        public Guid ProjectStatus { get; } = Ids.New();
        public Guid Section { get; } = Ids.New();
        public Guid Field { get; } = Ids.New();
        public Guid ItemSection { get; } = Ids.New();
        public Guid FieldValue { get; } = Ids.New();
        public Guid Gate { get; } = Ids.New();
        public Guid Dod { get; } = Ids.New();
        public Guid Assignment { get; } = Ids.New();
        public Guid Role { get; } = Ids.New();
        public Guid Request { get; } = Ids.New();
        public Guid Cover { get; } = Ids.New();
        public Guid Canvas { get; } = Ids.New();
        public Guid Matrix { get; } = Ids.New();
        public Guid Layer { get; } = Ids.New();
        public Guid Layer2 { get; } = Ids.New();
        public Guid Rect { get; } = Ids.New();
        public Guid Line { get; } = Ids.New();
        public Guid App { get; } = Ids.New();
        public Guid Entry { get; } = Ids.New();
        public Guid ReportType { get; } = Ids.New();
        public Guid ReportType2 { get; } = Ids.New();
        public Guid Report { get; } = Ids.New();
        public Guid Comment { get; } = Ids.New();
        public Guid Task { get; } = Ids.New();
        public Guid Task2 { get; } = Ids.New();
        public Guid Subtask { get; } = Ids.New();
        public Guid Meeting { get; } = Ids.New();
        public Guid View { get; } = Ids.New();
    }
}
