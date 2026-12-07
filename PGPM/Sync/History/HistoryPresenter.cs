using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using PGPM.Api.V1.Contracts;
using PGPM.Config;
using PGPM.Data;
using PGPM.Items;
using PGPM.Lib.Helper;
using PGPM.Requests;
using PGPM.Sharing;

namespace PGPM.Sync.History;

/// <summary>The History's filters (docs/11 §2.4): what, who, when (<see cref="From"/> inclusive, <see cref="To"/> exclusive).</summary>
public sealed record HistoryFilter(string? What = null, Guid? UserId = null, DateTime? From = null, DateTime? To = null);

/// <summary>An operation's grouping key and its newest row: the unit the History pages over.</summary>
internal sealed class OperationKey
{
    public string Key { get; init; } = "";

    public long Last { get; init; }
}

/// <summary>
/// The History of an item as a diary (docs/11 §4): <c>change_log</c> rows grouped into operations – the rows of one outbox
/// batch (<c>batch_id</c>), else of one request (<c>correlation_id</c>) –, paged over operations, newest first, with the
/// filters run by the database. Each row becomes an entry with its subject in words and its changes with labels; ids in
/// values are named by the operation's <c>refs</c>. Names are read now (renames show the current name, decision #4),
/// deleted and archived ones marked, and only what the viewer may see: the rows of field values, item sections, form requests
/// (doc 17) and a section's embedded files whose section they can't view – by its groups or its confidentiality level
/// (docs/14) – are left out (docs/06 S-01), and so are the status reports above their clearance with their files (doc 16); a
/// link's target they can't read stays <i>a restricted item</i>. A value entered for a form request is marked with it, and a
/// submission carries its revision (doc 17 §2.4, <see cref="RevisionAsync"/>); a milestone or criterion a report completed is
/// marked <i>by report</i> (doc 20 §4.4) – when the viewer sees the report.
/// The visibility rules of the History live here, for the tab and MCP alike; a new table's rows are filtered here too.
/// </summary>
public sealed partial class HistoryPresenter(PgpmDbContext db, Viewer viewer)
{
    /// <summary>The name of an item the viewer may not read.</summary>
    public const string RestrictedItem = "a restricted item";

    public const string FormerUser = "A former user";

    private readonly AccessService access = new(db);

    /// <summary>An item's rows the viewer may see, with the filter; tombstoned rows keep their entries.</summary>
    public IQueryable<ChangeLogEntity> Rows(Guid itemId, HistoryFilter? filter = null)
    {
        var rows = Visible(db.ChangeLog.AsNoTracking().Where(c => c.ItemId == itemId));
        if (filter?.What is { } what)
        {
            rows = what == HistoryWhat.Requests ? RequestRows(rows, itemId) : rows.Where(HistoryCatalog.Filter(what));
        }
        if (filter?.UserId is { } user)
        {
            rows = rows.Where(c => c.UserId == user);
        }
        if (filter?.From is { } from)
        {
            var start = Clock.AsUtc(from);
            rows = rows.Where(c => c.At >= start);
        }
        if (filter?.To is { } to)
        {
            var end = Clock.AsUtc(to);
            rows = rows.Where(c => c.At < end);
        }
        return rows;
    }

    /// <summary>
    /// The rows of <paramref name="rows"/> the viewer may see in a History, of any item or map: field values, item sections, form
    /// requests and a section's files of sections they can view, status reports (and their files) within their clearance, and only
    /// rows worth an entry (<see cref="HistoryCatalog.Shown"/>). The History tab and Recent changes (doc 31) share it.
    /// </summary>
    public IQueryable<ChangeLogEntity> Visible(IQueryable<ChangeLogEntity> rows)
    {
        var fields = access.VisibleFields(db.FieldDefinitions, viewer);
        var sections = access.VisibleSections(db.Sections, viewer);
        var clearance = viewer.Clearance;
        var reports = db.StatusReports.Where(r => r.Level <= clearance);
        return rows
            .Where(c => c.Entity != "field_values" || db.FieldValues.Any(v => v.Id == c.EntityId && fields.Any(f => f.Id == v.FieldId)))
            .Where(c => c.Entity != "item_sections" || db.ItemSections.Any(s => s.Id == c.EntityId && sections.Any(x => x.Id == s.SectionId)))
            // A section's embedded images (docs/14 §2.6, gap 2) with the section.
            .Where(c => c.Entity != "files" || db.Files.Any(f => f.Id == c.EntityId && (f.SectionId == null || sections.Any(x => x.Id == f.SectionId))
                && (f.ReportId == null || reports.Any(r => r.Id == f.ReportId))))
            // Form requests (doc 17) with their section, as its values.
            .Where(c => c.Entity != "form_requests" || db.FormRequests.Any(r => r.Id == c.EntityId && sections.Any(x => x.Id == r.SectionId)))
            // A status report (doc 16) at a level the viewer is cleared for; its row decides, as long as it exists.
            .Where(c => c.Entity != "status_reports" || reports.Any(r => r.Id == c.EntityId))
            // A comment (doc 32 §4.2 #4) the same way: no line, no part of an operation, above the viewer's clearance.
            .Where(c => c.Entity != "comments" || db.Comments.Any(x => x.Id == c.EntityId && x.Level <= clearance))
            .Where(HistoryCatalog.Shown(db));
    }

    /// <summary>
    /// The filter <i>Requests</i> (doc 17 §2.4): the requests' own rows, and the values entered for one – a value of the request's
    /// section changed by its person's user while it was open (from its creation to its submission or end).
    /// </summary>
    private IQueryable<ChangeLogEntity> RequestRows(IQueryable<ChangeLogEntity> rows, Guid itemId)
    {
        var requests = db.FormRequests.Where(r => r.ItemId == itemId);
        return rows.Where(c => c.Action != ChangeActions.Conflict && c.Action != ChangeActions.ConflictResolved
            && (c.Entity == "form_requests" || (c.Entity == "field_values" && requests.Any(r => c.At >= r.CreatedAt
                && (r.State == FormRequestState.Open || c.At <= (r.SubmittedAt ?? r.UpdatedAt))
                && db.Persons.Any(p => p.Id == r.PersonId && p.UserId == c.UserId)
                && db.FieldValues.Any(v => v.Id == c.EntityId && db.FieldDefinitions.Any(f => f.Id == v.FieldId && f.SectionId == r.SectionId))))));
    }

    /// <summary>The operations of the rows: one per batch, else per request, else per row (the system's).</summary>
    private static IQueryable<OperationKey> Operations(IQueryable<ChangeLogEntity> rows) =>
        rows.GroupBy(c => c.BatchId != null ? c.BatchId.Value.ToString() : c.CorrelationId ?? "e" + c.Id.ToString())
            .Select(g => new OperationKey { Key = g.Key, Last = g.Max(c => c.Id) });

    /// <summary>The operation a row belongs to, as the History groups it (its <c>operation</c> parameter; doc 31's History link).</summary>
    internal static string KeyOf(ChangeLogEntity row) => row.BatchId?.ToString() ?? row.CorrelationId ?? "e" + row.Id;

    /// <summary>A page of operations, newest first: never one split across pages. And how many there are.</summary>
    public async Task<(List<HistoryOperation> Items, int Total)> ReadAsync(Guid itemId, HistoryFilter filter, int skip, int take, CancellationToken ct)
    {
        var rows = Rows(itemId, filter);
        var operations = Operations(rows);
        var total = await operations.CountAsync(ct);
        var keys = await operations.OrderByDescending(o => o.Last).Skip(skip).Take(take).Select(o => o.Key).ToListAsync(ct);
        if (keys.Count == 0)
        {
            return ([], total);
        }
        var page = await rows.Where(c => keys.Contains(c.BatchId != null ? c.BatchId.Value.ToString() : c.CorrelationId ?? "e" + c.Id.ToString()))
            .OrderBy(c => c.Id).ToListAsync(ct);
        return (await PresentAsync(itemId, page, keys, filter.What, ct), total);
    }

    /// <summary>The page (of <paramref name="pageSize"/>) that holds an operation; null when the filter leaves it out.</summary>
    public async Task<int?> PageOfAsync(Guid itemId, HistoryFilter filter, string operation, int pageSize, CancellationToken ct)
    {
        var operations = Operations(Rows(itemId, filter));
        var last = await operations.Where(o => o.Key == operation).Select(o => (long?)o.Last).FirstOrDefaultAsync(ct);
        if (last is not { } l)
        {
            return null;
        }
        return await operations.CountAsync(o => o.Last > l, ct) / pageSize + 1;
    }

    /// <summary>Since when the item exists, who changed it, and its timeline: status changes, gate decisions, milestones done.</summary>
    public async Task<HistoryOverview> OverviewAsync(Guid itemId, CancellationToken ct)
    {
        var item = await db.Items.AsNoTracking().Where(i => i.Id == itemId).Select(i => new { i.CreatedAt }).FirstAsync(ct);
        var rows = Rows(itemId);
        var userIds = await rows.Where(c => c.UserId != null).Select(c => c.UserId!.Value).Distinct().ToListAsync(ct);
        var names = await UserNamesAsync(userIds, ct);
        var users = userIds.Select(id => new HistoryUser(id, names.GetValueOrDefault(id, FormerUser)))
            .OrderBy(u => u.Name, StringComparer.CurrentCultureIgnoreCase).ToList();

        var status = new JsonArray(new JsonObject { ["field"] = "statusId" }).ToJsonString();
        var decision = new JsonArray(new JsonObject { ["field"] = "decision" }).ToJsonString();
        var done = new JsonArray(new JsonObject { ["field"] = "status", ["new"] = "done" }).ToJsonString();
        var points = await rows.Where(c => (c.Entity == "items" && c.EntityId == itemId && (c.Action == ChangeActions.Create || c.Action == ChangeActions.Update)
                && EF.Functions.JsonContains(c.Changes, status))
            || (c.Entity == "milestones" && c.Action == ChangeActions.Update
                && (EF.Functions.JsonContains(c.Changes, decision) || EF.Functions.JsonContains(c.Changes, done))))
            .OrderBy(c => c.Id).ToListAsync(ct);
        var statusIds = points.Where(p => p.Entity == "items").Select(p => NewOf(p, "statusId")).OfType<Guid>().Distinct().ToList();
        var statuses = await db.Statuses.AsNoTracking().Where(s => statusIds.Contains(s.Id)).ToDictionaryAsync(s => s.Id, s => s.Name, ct);
        var milestoneIds = points.Where(p => p.Entity == "milestones").Select(p => p.EntityId).Distinct().ToList();
        var milestones = await db.Milestones.AsNoTracking().Where(m => milestoneIds.Contains(m.Id)).ToDictionaryAsync(m => m.Id, m => m.Title, ct);
        var timeline = new List<HistoryTimelineItem>();
        foreach (var p in points)
        {
            var changes = JsonNode.Parse(p.Changes) as JsonArray ?? [];
            if (p.Entity == "items")
            {
                if (NewOf(p, "statusId") is { } s)
                {
                    timeline.Add(new HistoryTimelineItem(p.At, "status", statuses.GetValueOrDefault(s, "?"), KeyOf(p)));
                }
                continue;
            }
            var title = milestones.GetValueOrDefault(p.EntityId, "?");
            if (HistoryText.Text(changes.OfType<JsonObject>().FirstOrDefault(c => Field(c) == "decision")?["new"]) is { } value && value != "pending")
            {
                timeline.Add(new HistoryTimelineItem(p.At, "decision", $"{title}: {HistoryText.Choice(HistoryTypes.GateDecision, value)}", KeyOf(p)));
            }
            if (changes.OfType<JsonObject>().Any(c => Field(c) == "status" && HistoryText.Text(c["new"]) == "done"))
            {
                timeline.Add(new HistoryTimelineItem(p.At, "done", $"{title} done", KeyOf(p)));
            }
        }
        return new HistoryOverview(item.CreatedAt, users, timeline);
    }

    // --- revisions (doc 17 §2.4) --------------------------------------------------------------------------------------

    /// <summary>
    /// A submitted revision of a section and the one before it, of any request of the item and section (doc 17 §2.4, decision
    /// #11), with the section's fields to show the values; null when the viewer may not see it – an item they can't read, a
    /// section they can't see – or the request isn't submitted.
    /// </summary>
    public async Task<HistoryRevision?> RevisionAsync(Guid requestId, CancellationToken ct)
    {
        var request = await db.FormRequests.AsNoTracking().FirstOrDefaultAsync(r => r.Id == requestId && r.Revision != null && r.SubmittedAt != null, ct);
        if (request is null || await access.ItemAccessAsync(viewer, request.ItemId, ct) < ItemAccess.Read)
        {
            return null;
        }
        var section = await access.VisibleSections(db.Sections.AsNoTracking(), viewer).FirstOrDefaultAsync(s => s.Id == request.SectionId, ct);
        if (section is null)
        {
            return null;
        }
        var previous = await db.FormRequests.AsNoTracking()
            .Where(r => r.ItemId == request.ItemId && r.SectionId == request.SectionId && r.Revision < request.Revision && r.SubmittedAt != null)
            .OrderByDescending(r => r.Revision).FirstOrDefaultAsync(ct);
        FormRequestEntity[] both = previous is null ? [request] : [request, previous];
        var values = both.ToDictionary(r => r.Id, r => JsonNode.Parse(r.SubmittedValues ?? "{}") as JsonObject ?? []);
        var used = values.Values.SelectMany(v => v.Select(m => m.Key)).ToHashSet(StringComparer.Ordinal);
        var fields = (await db.FieldDefinitions.AsNoTracking().Where(f => f.SectionId == section.Id && f.Type != FieldType.Score).ToListAsync(ct))
            .Where(f => !f.Deleted || used.Contains(f.Id.ToString())).OrderBy(f => f.SortOrder)
            // Fields of the same sort order by their id, as the client orders them (local/fields.ts).
            .ThenBy(f => f.Id.ToString(), StringComparer.Ordinal).ToList();
        var personFields = fields.Where(f => f.Type == FieldType.Person).Select(f => f.Id.ToString()).ToHashSet(StringComparer.Ordinal);
        var personIds = values.Values.SelectMany(v => v.Where(m => personFields.Contains(m.Key)).SelectMany(m => IdsIn(m.Value))).Distinct().ToList();
        personIds.AddRange(both.Select(r => r.PersonId));
        var persons = await db.Persons.AsNoTracking().Where(p => personIds.Contains(p.Id)).Select(p => new { p.Id, p.DisplayName, p.Deleted }).ToListAsync(ct);
        var users = await UserNamesAsync(both.SelectMany(r => new[] { r.CreatedBy, r.SubmittedBy }).OfType<Guid>(), ct);
        string Person(Guid id) => persons.FirstOrDefault(p => p.Id == id) is { } p ? Mark(p.DisplayName, false, p.Deleted) : "A person";
        RevisionItem Item(FormRequestEntity r) => new(r.Id, r.Revision!.Value, r.SubmittedAt!.Value,
            r.SubmittedBy is { } by ? new HistoryUser(by, users.GetValueOrDefault(by, FormerUser)) : null, Person(r.PersonId),
            r.CreatedBy is { } requester ? users.GetValueOrDefault(requester, FormerUser) : FormerUser, values[r.Id]);
        return new HistoryRevision(request.ItemId, section.Id, section.Name,
            [.. fields.Select(f => new RevisionField(f.Id, f.Key, f.Label, EnumText.Of(f.Type), JsonNode.Parse(f.Config), f.SortOrder, f.IsArchived, f.Deleted))],
            Item(request), previous is null ? null : Item(previous),
            persons.ToDictionary(p => p.Id.ToString(), p => new HistoryRef(HistoryRefKinds.Person, p.DisplayName, false, p.Deleted), StringComparer.Ordinal));
    }

    private static Guid? NewOf(ChangeLogEntity row, string field) =>
        (JsonNode.Parse(row.Changes) as JsonArray)?.OfType<JsonObject>().FirstOrDefault(c => Field(c) == field)?["new"] is { } value
        && IdsIn(value).Select(id => (Guid?)id).FirstOrDefault() is { } id ? id : null;

    // --- presenting a page --------------------------------------------------------------------------------------------

    /// <summary>A row with its changes parsed.</summary>
    private sealed record Parsed(ChangeLogEntity Row, JsonNode? Changes)
    {
        public IEnumerable<JsonObject> List => Changes switch
        {
            JsonArray a => a.OfType<JsonObject>(),
            JsonObject o => [o],
            _ => [],
        };
    }

    /// <summary>What a page's rows name, read once per page (deleted rows included).</summary>
    private sealed class Lookups
    {
        public Dictionary<Guid, Guid> ValueFields { get; init; } = [];

        /// <summary>The apps the page's changes came through (docs/25 §8.3): name, and whether deleted.</summary>
        public Dictionary<Guid, (string Name, bool Deleted)> AppNames { get; init; } = [];

        public Dictionary<Guid, FieldDefinitionEntity> Fields { get; init; } = [];

        public Dictionary<Guid, (string Name, bool Archived, bool Deleted)> Sections { get; init; } = [];

        public Dictionary<Guid, Guid> ItemSections { get; init; } = [];

        public Dictionary<Guid, (Guid PersonId, Guid? MilestoneId)> Assignments { get; init; } = [];

        /// <summary>What the configured roles of the page's assignments grant (doc 15), by role id: none for those that grant nothing.</summary>
        public Dictionary<Guid, ItemAccess> RoleGrants { get; init; } = [];

        public Dictionary<Guid, (string Title, MilestoneKind Kind, DateOnly? Due, bool Deleted)> Milestones { get; init; } = [];

        public Dictionary<Guid, (string Text, Guid MilestoneId, bool Deleted)> Dods { get; init; } = [];

        public Dictionary<Guid, (string Name, Files.FilePurpose Purpose, bool Deleted)> Files { get; init; } = [];

        public Dictionary<Guid, (Guid To, LinkRelation Relation)> Links { get; init; } = [];

        /// <summary>The item's form requests (doc 17), each with its person's user and the requester's name.</summary>
        public List<RequestInfo> Requests { get; init; } = [];

        /// <summary>The page's status reports (doc 16): their type's name and their title.</summary>
        public Dictionary<Guid, (string Type, string Title, bool Deleted)> Reports { get; set; } = [];

        /// <summary>
        /// The milestones and criteria a report on the page completed (doc 20 §4.4), by the report's operation: their changes there
        /// are <i>by report</i>.
        /// </summary>
        public HashSet<(string Operation, Guid Id)> ByReport { get; } = [];

        public Dictionary<Guid, (string Name, bool Deleted)> Groups { get; set; } = [];

        public Dictionary<Guid, (string Name, bool Deleted)> Persons { get; set; } = [];

        /// <summary>The types of the items the viewer may read, by id.</summary>
        public Dictionary<Guid, ItemType> ItemTypes { get; } = [];

        public Dictionary<string, HistoryRef> Refs { get; } = new(StringComparer.Ordinal);
    }

    /// <summary>A form request as the History marks entries with it: whose, for which section, while when it was open.</summary>
    private sealed record RequestInfo(Guid Id, Guid SectionId, Guid PersonId, Guid? PersonUser, Guid? CreatedBy, DateTime From, DateTime? Until,
        int? Revision)
    {
        public string Requester { get; set; } = FormerUser;
    }

    private async Task<List<HistoryOperation>> PresentAsync(Guid itemId, List<ChangeLogEntity> rows, List<string> order, string? what, CancellationToken ct)
    {
        var item = await db.Items.AsNoTracking().Where(i => i.Id == itemId).Select(i => new { i.Type, i.Number, i.ProjectTemplateId, i.OriginItemId })
            .FirstAsync(ct);
        // The server's completion of a new item (docs/14 §2.6): what its creator couldn't see, added as the system.
        var completed = item.ProjectTemplateId is not null ? "Added by the template" : item.OriginItemId is not null ? "Carried over by the conversion"
            : "Added by default";
        var parsed = rows.Select(r => new Parsed(r, JsonNode.Parse(r.Changes))).ToList();
        var lookups = await LookupsAsync(itemId, parsed, ct);
        var durations = await StatusDurationsAsync(itemId, parsed, ct);
        var users = await UserNamesAsync(rows.Select(r => r.UserId).OfType<Guid>(), ct);
        var byKey = parsed.GroupBy(p => KeyOf(p.Row)).ToDictionary(g => g.Key, g => g.ToList(), StringComparer.Ordinal);
        var result = new List<HistoryOperation>();
        foreach (var key in order)
        {
            if (!byKey.TryGetValue(key, out var group))
            {
                continue;
            }
            var used = new HashSet<string>(StringComparer.Ordinal);
            var entries = group.Select(p => Entry(p, item.Type, lookups, durations, what, used))
                .Where(e => e.Changes.Count > 0 || e.Action is not (ChangeActions.Update or ChangeActions.Share)).ToList();
            var refs = used.Where(lookups.Refs.ContainsKey).ToDictionary(id => id, id => lookups.Refs[id], StringComparer.Ordinal);
            var first = group[0].Row;
            var user = first.UserId is { } u ? new HistoryUser(u, users.GetValueOrDefault(u, FormerUser)) : null;
            var (kind, headline, summary) = Describe(itemId, item.Type, item.Number, group, entries, refs, lookups, completed);
            result.Add(new HistoryOperation(key, group.Max(p => p.Row.At), group.Select(p => p.Row.ClientChangedAt).Min(), user,
                first.Source.ToString().ToLowerInvariant(), kind, headline, summary, entries, refs)
            {
                App = first.AppId is { } app
                    ? lookups.AppNames.TryGetValue(app, out var named) ? new HistoryRef("app", named.Name, false, named.Deleted) : new HistoryRef("app", "an app", false, true)
                    : null,
            });
        }
        return result;
    }

    /// <summary>Reads everything the page's subjects and values name, then the names of their references.</summary>
    private async Task<Lookups> LookupsAsync(Guid itemId, List<Parsed> parsed, CancellationToken ct)
    {
        List<Guid> Of(string table) => parsed.Where(p => p.Row.Entity == table).Select(p => p.Row.EntityId).Distinct().ToList();
        var valueIds = Of("field_values");
        var sectionRowIds = Of("item_sections");
        var assignmentIds = Of("assignments");
        var dodIds = Of("dod_items");
        var linkIds = Of("item_links");
        var reportIds = Of("status_reports");
        var roleIds = parsed.Where(p => p.Row.Entity == "assignments").SelectMany(p => p.List).Where(c => Field(c) == "roleId")
            .SelectMany(c => IdsIn(c["old"]).Concat(IdsIn(c["new"]))).Distinct().ToList();
        var appIds = parsed.Where(p => p.Row.AppId != null).Select(p => p.Row.AppId!.Value).Distinct().ToList();
        var lookups = new Lookups
        {
            AppNames = appIds.Count == 0 ? []
                : await db.Apps.IgnoreQueryFilters().AsNoTracking().Where(a => appIds.Contains(a.Id)).ToDictionaryAsync(a => a.Id, a => (a.Name, a.Deleted), ct),
            RoleGrants = roleIds.Count == 0 ? []
                : await db.AssignmentRoles.AsNoTracking().Where(r => roleIds.Contains(r.Id)).ToDictionaryAsync(r => r.Id, r => r.Grants, ct),
            ValueFields = (await db.FieldValues.AsNoTracking().Where(v => valueIds.Contains(v.Id)).Select(v => new { v.Id, v.FieldId }).ToListAsync(ct))
                .ToDictionary(v => v.Id, v => v.FieldId),
            ItemSections = (await db.ItemSections.AsNoTracking().Where(s => sectionRowIds.Contains(s.Id)).Select(s => new { s.Id, s.SectionId })
                .ToListAsync(ct)).ToDictionary(s => s.Id, s => s.SectionId),
            Assignments = (await db.Assignments.AsNoTracking().Where(a => assignmentIds.Contains(a.Id)).Select(a => new { a.Id, a.PersonId, a.MilestoneId })
                .ToListAsync(ct)).ToDictionary(a => a.Id, a => (a.PersonId, a.MilestoneId)),
            Dods = (await db.DodItems.AsNoTracking().Where(d => dodIds.Contains(d.Id)).Select(d => new { d.Id, d.Text, d.MilestoneId, d.Deleted })
                .ToListAsync(ct)).ToDictionary(d => d.Id, d => (d.Text, d.MilestoneId, d.Deleted)),
            Links = (await db.ItemLinks.AsNoTracking().Where(l => linkIds.Contains(l.Id)).Select(l => new { l.Id, l.ToItemId, l.Relation })
                .ToListAsync(ct)).ToDictionary(l => l.Id, l => (l.ToItemId, l.Relation)),
            // Only when the page has requests or values (doc 17): a request's rows and the values entered for it.
            Requests = !parsed.Any(p => p.Row.Entity is "form_requests" or "field_values") ? []
                : (await db.FormRequests.AsNoTracking().Where(r => r.ItemId == itemId)
                    .Select(r => new
                    {
                        r.Id, r.SectionId, r.PersonId, r.CreatedBy, r.CreatedAt, r.State, r.SubmittedAt, r.UpdatedAt, r.Revision,
                        User = db.Persons.Where(p => p.Id == r.PersonId).Select(p => p.UserId).FirstOrDefault(),
                    }).ToListAsync(ct))
                .Select(r => new RequestInfo(r.Id, r.SectionId, r.PersonId, r.User, r.CreatedBy, r.CreatedAt,
                    r.State == FormRequestState.Open ? null : r.SubmittedAt ?? r.UpdatedAt, r.Revision)).ToList(),
        };
        foreach (var (id, name) in await UserNamesAsync(lookups.Requests.Select(r => r.CreatedBy).OfType<Guid>(), ct))
        {
            lookups.Requests.Where(r => r.CreatedBy == id).ToList().ForEach(r => r.Requester = name);
        }
        var fieldIds = lookups.ValueFields.Values.Distinct().ToList();
        foreach (var field in await db.FieldDefinitions.AsNoTracking().Where(f => fieldIds.Contains(f.Id)).ToListAsync(ct))
        {
            lookups.Fields[field.Id] = field;
        }
        var sectionIds = lookups.Fields.Values.Select(f => f.SectionId).Concat(lookups.ItemSections.Values).Concat(lookups.Requests.Select(r => r.SectionId))
            .Distinct().ToList();
        foreach (var s in await db.Sections.AsNoTracking().Where(s => sectionIds.Contains(s.Id)).Select(s => new { s.Id, s.Name, s.IsArchived, s.Deleted })
                     .ToListAsync(ct))
        {
            lookups.Sections[s.Id] = (s.Name, s.IsArchived, s.Deleted);
        }
        var milestoneIds = Of("milestones").Concat(lookups.Assignments.Values.Select(a => a.MilestoneId).OfType<Guid>())
            .Concat(lookups.Dods.Values.Select(d => d.MilestoneId)).Distinct().ToList();
        foreach (var m in await db.Milestones.AsNoTracking().Where(m => milestoneIds.Contains(m.Id)).Select(m => new { m.Id, m.Title, m.Kind, m.DueDate, m.Deleted })
                     .ToListAsync(ct))
        {
            lookups.Milestones[m.Id] = (m.Title, m.Kind, m.DueDate, m.Deleted);
        }
        var fileIds = Of("files");
        foreach (var f in await db.Files.AsNoTracking().Where(f => fileIds.Contains(f.Id)).Select(f => new { f.Id, f.FileName, f.Purpose, f.Deleted })
                     .ToListAsync(ct))
        {
            lookups.Files[f.Id] = (f.FileName, f.Purpose, f.Deleted);
        }

        var reports = await db.StatusReports.AsNoTracking().Where(r => reportIds.Contains(r.Id)).Select(r => new { r.Id, r.TypeId, r.Title, r.Deleted })
            .ToListAsync(ct);
        var reportTypeIds = reports.Select(r => r.TypeId).Distinct().ToList();
        var reportTypes = await db.ReportTypes.AsNoTracking().Where(t => reportTypeIds.Contains(t.Id)).ToDictionaryAsync(t => t.Id, t => t.Name, ct);
        lookups.Reports = reports.ToDictionary(r => r.Id, r => (reportTypes.GetValueOrDefault(r.TypeId, "Report"), r.Title, r.Deleted));
        // What a report's review accepted, as the server applied it (doc 21 §4.5) – in its create when a reviewer submitted it
        // reviewed, in the review's patch otherwise; a report from before the reviews named what it completed itself (doc 20 §4.4).
        foreach (var p in parsed.Where(p => p.Row.Entity == "status_reports" && p.Row.Action is ChangeActions.Create or ChangeActions.Update))
        {
            var fields = p.Row.Action == ChangeActions.Create
                ? new[] { "completesMilestones", "meetsCriteria", "acceptedMilestones", "acceptedCriteria" }
                : ["acceptedMilestones", "acceptedCriteria"];
            foreach (var id in p.List.Where(c => fields.Contains(Field(c))).SelectMany(c => IdsIn(c["new"])))
            {
                lookups.ByReport.Add((KeyOf(p.Row), id));
            }
        }

        // The ids in values, by what they name.
        var ids = new Dictionary<string, HashSet<Guid>>(StringComparer.Ordinal);
        void Add(string kind, JsonNode? value)
        {
            foreach (var id in IdsIn(value))
            {
                (ids.TryGetValue(kind, out var set) ? set : ids[kind] = []).Add(id);
            }
        }
        foreach (var p in parsed)
        {
            foreach (var change in p.List)
            {
                var field = Field(change);
                if (field is null)
                {
                    continue;
                }
                if (p.Row.Action == ChangeActions.Share)
                {
                    Add(HistoryRefKinds.Group, change["groupId"]);
                    continue;
                }
                var type = TypeOf(p.Row, field, lookups);
                var kind = type switch
                {
                    HistoryTypes.Status or HistoryTypes.User or HistoryTypes.Template or HistoryTypes.Item or HistoryTypes.ReportType => type,
                    "person" => HistoryRefKinds.Person,
                    _ => null,
                };
                if (kind is not null)
                {
                    foreach (var member in new[] { "old", "new", "yours", "theirs" })
                    {
                        Add(kind, change[member]);
                    }
                }
            }
        }
        foreach (var a in lookups.Assignments.Values)
        {
            Add(HistoryRefKinds.Person, a.PersonId.ToString());
        }
        foreach (var r in lookups.Requests)
        {
            Add(HistoryRefKinds.Person, r.PersonId.ToString());
        }
        foreach (var l in lookups.Links.Values)
        {
            Add(HistoryRefKinds.Item, l.To.ToString());
        }
        List<Guid> Ids(string kind) => ids.TryGetValue(kind, out var set) ? [.. set] : [];

        var statusIds = Ids(HistoryRefKinds.Status);
        foreach (var s in await db.Statuses.AsNoTracking().Where(s => statusIds.Contains(s.Id)).Select(s => new { s.Id, s.Name, s.IsArchived, s.Deleted })
                     .ToListAsync(ct))
        {
            lookups.Refs[s.Id.ToString()] = new HistoryRef(HistoryRefKinds.Status, s.Name, s.IsArchived, s.Deleted);
        }
        var typeIds = Ids(HistoryRefKinds.ReportType);
        foreach (var t in await db.ReportTypes.AsNoTracking().Where(t => typeIds.Contains(t.Id)).Select(t => new { t.Id, t.Name, t.IsArchived, t.Deleted })
                     .ToListAsync(ct))
        {
            lookups.Refs[t.Id.ToString()] = new HistoryRef(HistoryRefKinds.ReportType, t.Name, t.IsArchived, t.Deleted);
        }
        var templateIds = Ids(HistoryRefKinds.Template);
        foreach (var t in await db.ProjectTemplates.AsNoTracking().Where(t => templateIds.Contains(t.Id))
                     .Select(t => new { t.Id, t.Name, t.IsArchived, t.Deleted }).ToListAsync(ct))
        {
            lookups.Refs[t.Id.ToString()] = new HistoryRef(HistoryRefKinds.Template, t.Name, t.IsArchived, t.Deleted);
        }
        foreach (var (id, name) in await UserNamesAsync(Ids(HistoryRefKinds.User), ct))
        {
            lookups.Refs[id.ToString()] = new HistoryRef(HistoryRefKinds.User, name, false, false);
        }
        foreach (var id in Ids(HistoryRefKinds.User).Where(id => !lookups.Refs.ContainsKey(id.ToString())))
        {
            lookups.Refs[id.ToString()] = new HistoryRef(HistoryRefKinds.User, FormerUser, false, true);
        }
        var personIds = Ids(HistoryRefKinds.Person);
        lookups.Persons = (await db.Persons.AsNoTracking().Where(p => personIds.Contains(p.Id)).Select(p => new { p.Id, p.DisplayName, p.Deleted })
            .ToListAsync(ct)).ToDictionary(p => p.Id, p => (p.DisplayName, p.Deleted));
        foreach (var (id, (name, deleted)) in lookups.Persons)
        {
            lookups.Refs[id.ToString()] = new HistoryRef(HistoryRefKinds.Person, name, false, deleted);
        }
        var groupIds = Ids(HistoryRefKinds.Group);
        lookups.Groups = (await db.Groups.IgnoreQueryFilters().AsNoTracking().Where(g => groupIds.Contains(g.Id)).Select(g => new { g.Id, g.Name, g.Deleted })
            .ToListAsync(ct)).ToDictionary(g => g.Id, g => (g.Name, g.Deleted));
        // Items: named only when the viewer may read them.
        var itemIds = Ids(HistoryRefKinds.Item);
        var readable = await access.Readable(db.Items.AsNoTracking(), viewer).Where(i => itemIds.Contains(i.Id))
            .Select(i => new { i.Id, i.Type, i.Number, i.Title, i.Deleted }).ToListAsync(ct);
        foreach (var i in readable)
        {
            lookups.Refs[i.Id.ToString()] = new HistoryRef(HistoryRefKinds.Item, $"{ItemKey(i.Type, i.Number)} {i.Title}", false, i.Deleted);
            lookups.ItemTypes[i.Id] = i.Type;
        }
        foreach (var id in itemIds.Where(id => !lookups.Refs.ContainsKey(id.ToString())))
        {
            lookups.Refs[id.ToString()] = new HistoryRef(HistoryRefKinds.Item, RestrictedItem, false, false);
        }
        return lookups;
    }

    [GeneratedRegex("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")]
    private static partial Regex UuidPattern();

    /// <summary>The ids in a value: a uuid, or a list of them (a person field).</summary>
    private static IEnumerable<Guid> IdsIn(JsonNode? value) => value switch
    {
        JsonValue v when v.GetValueKind() == JsonValueKind.String && Guid.TryParse(v.GetValue<string>(), out var id) => [id],
        JsonArray a => a.SelectMany(IdsIn),
        _ => [],
    };

    /// <summary>Whether a value holds an id anywhere: an unknown key's value is never shown then.</summary>
    private static bool HoldsId(JsonNode? value) => value switch
    {
        JsonValue v => v.GetValueKind() == JsonValueKind.String && UuidPattern().IsMatch(v.GetValue<string>()),
        JsonArray a => a.Any(HoldsId),
        JsonObject o => o.Any(m => HoldsId(m.Value)),
        _ => false,
    };

    /// <summary>The item's key as its page shows it: <c>N-12</c>, <c>P-0042</c>.</summary>
    public static string ItemKey(ItemType type, int? number) =>
        number is not { } n ? ItemEntity.Prefix(type) : type == ItemType.Project ? $"P-{n:D4}" : $"{ItemEntity.Prefix(type)}-{n}";

    private async Task<Dictionary<Guid, string>> UserNamesAsync(IEnumerable<Guid> ids, CancellationToken ct)
    {
        var list = ids.Distinct().ToList();
        return list.Count == 0 ? [] : await db.Users.AsNoTracking().Where(u => list.Contains(u.Id)).ToDictionaryAsync(u => u.Id, u => u.DisplayName, ct);
    }

    /// <summary>
    /// How long the item was in the previous status, per status change on the page (one query): the whole days since the
    /// item's status was set before, by its create or its last change.
    /// </summary>
    private async Task<Dictionary<long, int>> StatusDurationsAsync(Guid itemId, List<Parsed> parsed, CancellationToken ct)
    {
        var changes = parsed.Where(p => p.Row.Entity == "items" && p.Row.Action == ChangeActions.Update && p.List.Any(c => Field(c) == "statusId"))
            .Select(p => p.Row).ToList();
        if (changes.Count == 0)
        {
            return [];
        }
        var last = changes.Max(c => c.Id);
        var status = new JsonArray(new JsonObject { ["field"] = "statusId" }).ToJsonString();
        var before = await db.ChangeLog.AsNoTracking()
            .Where(c => c.ItemId == itemId && c.Entity == "items" && c.EntityId == itemId && c.Id < last
                && (c.Action == ChangeActions.Create || c.Action == ChangeActions.Update) && EF.Functions.JsonContains(c.Changes, status))
            .OrderBy(c => c.Id).Select(c => new { c.Id, c.At }).ToListAsync(ct);
        var result = new Dictionary<long, int>();
        foreach (var change in changes)
        {
            if (before.LastOrDefault(b => b.Id < change.Id) is { } previous && (int)Math.Floor((change.At - previous.At).TotalDays) is var days and > 0)
            {
                result[change.Id] = days;
            }
        }
        return result;
    }

    private static string? Field(JsonObject change) => change["field"] is JsonValue v && v.GetValueKind() == JsonValueKind.String ? v.GetValue<string>() : null;

    /// <summary>How a key's values are read: a field value's by its field's type, the rest by the catalog.</summary>
    private static string TypeOf(ChangeLogEntity row, string field, Lookups lookups)
    {
        if (row.Entity == "field_values" && field == "value")
        {
            return lookups.ValueFields.TryGetValue(row.EntityId, out var fieldId) && lookups.Fields.TryGetValue(fieldId, out var f)
                ? EnumText.Of(f.Type) : HistoryTypes.Raw;
        }
        return HistoryCatalog.FieldOf(row.Entity, field).Type;
    }

    private static HistoryEntry Entry(Parsed p, ItemType itemType, Lookups lookups, IReadOnlyDictionary<long, int> durations, string? what, HashSet<string> used)
    {
        var row = p.Row;
        var table = SyncTables.Find(row.Entity);
        var hidden = table?.HistoryHidden ?? new HashSet<string>();
        var changes = new List<HistoryChange>();
        void Use(params JsonNode?[] values)
        {
            foreach (var id in values.SelectMany(IdsIn))
            {
                used.Add(id.ToString());
            }
        }
        switch (row.Action)
        {
            case ChangeActions.Conflict:
            case ChangeActions.ConflictResolved:
                foreach (var c in p.List)
                {
                    var field = Field(c);
                    var change = field is null ? new HistoryChange(null, "The whole row", HistoryTypes.Raw, null, null)
                        : Change(row, field, c["theirs"]?.DeepClone(), c["yours"]?.DeepClone(), itemType, lookups);
                    Use(change.Old, change.New);
                    changes.Add(change with
                    {
                        By = HistoryText.Text(c["by"]),
                        Resolution = row.Action == ChangeActions.ConflictResolved ? HistoryText.Text(c["resolution"]) : null,
                    });
                }
                break;
            case ChangeActions.Share:
                foreach (var c in p.List)
                {
                    var group = IdsIn(c["groupId"]).FirstOrDefault() is var groupId && lookups.Groups.TryGetValue(groupId, out var known)
                        ? Mark(known.Name, false, known.Deleted) : "A deleted group";
                    changes.Add(new HistoryChange("share", group, HistoryTypes.Access, c["old"]?.DeepClone(), c["new"]?.DeepClone()));
                }
                break;
            case ChangeActions.Create:
            case ChangeActions.Update:
                foreach (var c in p.List)
                {
                    // The filter Requests selects whole rows (the values entered for a request): their keys stay.
                    if (Field(c) is not { } field || hidden.Contains(field)
                        || (what is not null && what != HistoryWhat.Requests && row.Action == ChangeActions.Update
                            && HistoryCatalog.WhatOf(row.Entity, field) != what))
                    {
                        continue;
                    }
                    var change = Change(row, field, c["old"]?.DeepClone(), c["new"]?.DeepClone(), itemType, lookups);
                    if ((row.Action == ChangeActions.Create && change.New is null) || (change.Type == HistoryTypes.Access && change.Old is null && change.New is null))
                    {
                        continue;
                    }
                    if (field == "statusId" && row.Entity == "items" && durations.TryGetValue(row.Id, out var days))
                    {
                        change = change with { AfterDays = days };
                    }
                    if (field == "decision" && row.Entity == "milestones" && Late(row, change.New, lookups) is { } late)
                    {
                        change = change with { LateDays = late };
                    }
                    Use(change.Old, change.New);
                    changes.Add(change);
                }
                break;
        }
        return new HistoryEntry(row.Entity, row.EntityId, row.Action, Subject(row, lookups), changes)
        {
            Detail = Detail(row, lookups),
            FieldId = row.Entity == "field_values" && lookups.ValueFields.TryGetValue(row.EntityId, out var fieldId) ? fieldId : null,
            Request = RequestOf(row, lookups),
            ByReport = row.Entity is "milestones" or "dod_items" && row.Action == ChangeActions.Update && lookups.ByReport.Contains((KeyOf(row), row.EntityId))
                ? true : null,
        };
    }

    /// <summary>
    /// The form request an entry is (doc 17 §2.4), or a value's was entered for: of the value's section, by the request's person's
    /// user, while it was open – the newest such request.
    /// </summary>
    private static HistoryRequest? RequestOf(ChangeLogEntity row, Lookups lookups)
    {
        RequestInfo? request = null;
        if (row.Entity == "form_requests")
        {
            request = lookups.Requests.FirstOrDefault(r => r.Id == row.EntityId);
        }
        else if (row.Entity == "field_values" && row.Action is not (ChangeActions.Conflict or ChangeActions.ConflictResolved) && row.UserId is { } user
            && lookups.ValueFields.TryGetValue(row.EntityId, out var fieldId) && lookups.Fields.TryGetValue(fieldId, out var field))
        {
            request = lookups.Requests.Where(r => r.SectionId == field.SectionId && r.PersonUser == user && row.At >= r.From && (r.Until is null || row.At <= r.Until))
                .MaxBy(r => r.From);
        }
        if (request is null)
        {
            return null;
        }
        var section = lookups.Sections.TryGetValue(request.SectionId, out var s) ? Mark(s.Name, s.Archived, false) : "A section";
        var person = lookups.Persons.TryGetValue(request.PersonId, out var p) ? Mark(p.Name, false, p.Deleted) : "a person";
        return new HistoryRequest(request.Id, section, person, request.Requester, request.Revision);
    }

    /// <summary>One key's change: label and type, a field value's configuration, an unknown key's id never shown.</summary>
    private static HistoryChange Change(ChangeLogEntity row, string field, JsonNode? old, JsonNode? @new, ItemType itemType, Lookups lookups)
    {
        if (row.Entity == "field_values" && field == "value" && lookups.ValueFields.TryGetValue(row.EntityId, out var fieldId)
            && lookups.Fields.TryGetValue(fieldId, out var definition))
        {
            return new HistoryChange(field, Mark(definition.Label, definition.IsArchived, definition.Deleted), EnumText.Of(definition.Type), old, @new)
            {
                Config = JsonNode.Parse(definition.Config),
            };
        }
        var known = HistoryCatalog.FieldOf(row.Entity, field);
        if (row.Entity == "assignments" && field == "roleId")
        {
            // doc 15: a role is shown as the access it grants on the item – none on a milestone (decision #8), nothing when it grants none.
            var onItem = !(lookups.Assignments.TryGetValue(row.EntityId, out var a) && a.MilestoneId is not null);
            JsonNode? Grants(JsonNode? id) => onItem && IdsIn(id).FirstOrDefault() is var roleId && lookups.RoleGrants.TryGetValue(roleId, out var g)
                && g != ItemAccess.None ? EnumText.Of(g) : null;
            return new HistoryChange(field, known.Label, known.Type, Grants(old), Grants(@new));
        }
        var label = row.Entity == "items" && field == "description" && itemType == ItemType.Note ? "Content" : known.Label;
        if (known.Type == HistoryTypes.Raw && (HoldsId(old) || HoldsId(@new)))
        {
            // Never an id: only that it changed.
            return new HistoryChange(field, label, HistoryTypes.Changed, old is null ? null : true, @new is null ? null : true);
        }
        return new HistoryChange(field, label, known.Type, old, @new);
    }

    /// <summary>A gate decision's days after the gate's due date (the server's day), when it came late.</summary>
    private static int? Late(ChangeLogEntity row, JsonNode? decision, Lookups lookups) =>
        HistoryText.Text(decision) is { } value && value != "pending" && lookups.Milestones.TryGetValue(row.EntityId, out var m) && m.Due is { } due
        && DateOnly.FromDateTime(Clock.ToLocal(row.At)).DayNumber - due.DayNumber is var days and > 0 ? days : null;

    private static string Mark(string name, bool archived, bool deleted) => deleted ? $"{name} (deleted)" : archived ? $"{name} (archived)" : name;

    /// <summary>What a row is about, in words (docs/11 §2.2): never an id, never a name the viewer may not see.</summary>
    private static string? Subject(ChangeLogEntity row, Lookups lookups)
    {
        var deleting = row.Action == ChangeActions.Delete;
        string Section(Guid id) => lookups.Sections.TryGetValue(id, out var s) ? Mark(s.Name, s.Archived, s.Deleted && !deleting) : "A section";
        string Milestone(Guid? id) => id is { } m && lookups.Milestones.TryGetValue(m, out var x) ? Mark(x.Title, false, x.Deleted && !deleting) : "A milestone";
        string Person(Guid id) => lookups.Persons.TryGetValue(id, out var p) ? Mark(p.Name, false, p.Deleted) : "A person";
        return row.Entity switch
        {
            "items" => null,
            "field_values" => lookups.ValueFields.TryGetValue(row.EntityId, out var fieldId) && lookups.Fields.TryGetValue(fieldId, out var f)
                ? $"{Section(f.SectionId)} › {Mark(f.Label, f.IsArchived, f.Deleted)}" : "A field",
            "item_sections" => lookups.ItemSections.TryGetValue(row.EntityId, out var sectionId) ? Section(sectionId) : "A section",
            "assignments" => lookups.Assignments.TryGetValue(row.EntityId, out var a)
                ? Person(a.PersonId) + (a.MilestoneId is { } on ? $" on {Milestone(on)}" : "") : "A person",
            "milestones" => Milestone(row.EntityId),
            "dod_items" => lookups.Dods.TryGetValue(row.EntityId, out var d) ? $"{Milestone(d.MilestoneId)} › {Mark(d.Text, false, d.Deleted && !deleting)}"
                : "A criterion",
            "files" => lookups.Files.TryGetValue(row.EntityId, out var file) ? Mark(file.Name, false, file.Deleted && !deleting) : "A file",
            "item_links" => lookups.Links.TryGetValue(row.EntityId, out var l)
                ? $"{HistoryText.Relation(l.Relation)} {lookups.Refs.GetValueOrDefault(l.To.ToString())?.Name ?? RestrictedItem}" : "A link",
            "form_requests" => lookups.Requests.FirstOrDefault(r => r.Id == row.EntityId) is { } r
                ? $"{Section(r.SectionId)} from {Person(r.PersonId)}" : "A request",
            // doc 16 §2.6: Delay – "Vendor contract signed two weeks late".
            "status_reports" => lookups.Reports.TryGetValue(row.EntityId, out var r)
                ? Mark($"{r.Type} – \"{r.Title}\"", false, r.Deleted && !deleting) : "A report",
            "comments" => "Comment",
            _ => HistoryCatalog.Humanize(row.Entity),
        };
    }

    private static string? Detail(ChangeLogEntity row, Lookups lookups) => row.Entity switch
    {
        "files" => lookups.Files.TryGetValue(row.EntityId, out var f) ? EnumText.Of(f.Purpose) : null,
        "milestones" => lookups.Milestones.TryGetValue(row.EntityId, out var m) ? EnumText.Of(m.Kind) : null,
        "dod_items" => null,
        "assignments" => lookups.Assignments.TryGetValue(row.EntityId, out var a) && a.MilestoneId is not null ? "milestone" : null,
        _ => null,
    };

    /// <summary>The operation's kind, its headline (plain text, MCP's line) and a create's counts.</summary>
    private static (string Kind, string Headline, string? Summary) Describe(Guid itemId, ItemType type, int? number, List<Parsed> rows,
        List<HistoryEntry> entries, IReadOnlyDictionary<string, HistoryRef> refs, Lookups lookups, string completed)
    {
        var own = rows.Where(p => p.Row.Entity == "items" && p.Row.EntityId == itemId).ToList();
        var label = EnumText.Of(type);
        var key = ItemKey(type, number);
        if (own.FirstOrDefault(p => p.Row.Action == ChangeActions.Create) is { } created)
        {
            var values = created.List.Where(c => Field(c) is not null).GroupBy(c => Field(c)!).ToDictionary(g => g.Key, g => g.First()["new"], StringComparer.Ordinal);
            Guid? IdOf(string field) => IdsIn(values.GetValueOrDefault(field)).Select(id => (Guid?)id).FirstOrDefault();
            var origin = IdOf("originItemId") is { } o ? lookups.Refs.GetValueOrDefault(o.ToString()) : null;
            var originType = IdOf("originItemId") is { } t && lookups.ItemTypes.TryGetValue(t, out var ot) ? $"{EnumText.Of(ot)} " : "";
            var template = IdOf("projectTemplateId") is { } p ? lookups.Refs.GetValueOrDefault(p.ToString())?.Name : null;
            var headline = $"Created {label} {key}" + (origin is not null ? $" from {originType}{origin.Name}" : "")
                + (template is not null ? $" from template {template}" : "");
            return (origin is null ? "create" : "convert", headline, CreateSummary(entries));
        }
        if (own.Any(p => p.Row.Action == ChangeActions.Delete))
        {
            return ("delete", $"Deleted {label} {key}", null);
        }
        if (own.Any(p => p.Row.Action == ChangeActions.Restore))
        {
            return ("restore", $"Restored {label} {key} from the Trash", null);
        }
        var lines = HistoryText.Lines(entries, refs);
        var text = lines.Count == 0 ? "Changed" : lines.Count <= 3 ? string.Join("; ", lines) : $"{string.Join("; ", lines.Take(3))}; and {lines.Count - 3} more";
        if (rows.All(p => p.Row.Source == ChangeSource.System && p.Row.Action == ChangeActions.Create && p.Row.Entity is "item_sections" or "field_values" or "files"))
        {
            text = $"{completed}: {text}";
        }
        var kind = rows.All(p => p.Row.Action is ChangeActions.Conflict or ChangeActions.ConflictResolved) ? "conflict"
            : rows.All(p => p.Row.Action == ChangeActions.Share) ? "share" : "change";
        return (kind, text, null);
    }

    /// <summary>A create's counts (docs/11 §2.2): <i>5 sections · 7 milestones and gates · shared with Innovation team (edit)</i>.</summary>
    private static string? CreateSummary(List<HistoryEntry> entries)
    {
        static string Count(int n, string one, string many) => n == 1 ? $"1 {one}" : $"{n} {many}";
        var created = entries.Where(e => e.Action == ChangeActions.Create).ToList();
        var parts = new List<string>();
        var sections = created.Count(e => e.Entity == "item_sections");
        if (sections > 0)
        {
            parts.Add(Count(sections, "section", "sections"));
        }
        var milestones = created.Count(e => e.Entity == "milestones" && e.Detail != "gate");
        var gates = created.Count(e => e.Entity == "milestones" && e.Detail == "gate");
        if (milestones + gates > 0)
        {
            parts.Add(gates == 0 ? Count(milestones, "milestone", "milestones") : milestones == 0 ? Count(gates, "gate", "gates")
                : $"{milestones + gates} milestones and gates");
        }
        var persons = created.Count(e => e.Entity == "assignments");
        if (persons > 0)
        {
            parts.Add(Count(persons, "person", "persons"));
        }
        var files = created.Count(e => e.Entity == "files");
        if (files > 0)
        {
            parts.Add(Count(files, "file", "files"));
        }
        var links = created.Count(e => e.Entity == "item_links");
        if (links > 0)
        {
            parts.Add(Count(links, "link", "links"));
        }
        var shares = entries.Where(e => e.Action == ChangeActions.Share).SelectMany(e => e.Changes).Where(c => c.New is not null)
            .Select(c => $"{c.Label} ({HistoryText.Text(c.New)})").ToList();
        if (shares.Count > 0)
        {
            parts.Add($"shared with {string.Join(", ", shares)}");
        }
        return parts.Count == 0 ? null : string.Join(" · ", parts);
    }
}
