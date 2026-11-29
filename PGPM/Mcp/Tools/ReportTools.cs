using System.Globalization;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using PGPM.Audit;
using PGPM.Auth.Rights;
using PGPM.Data;
using PGPM.Files;
using PGPM.Items;
using PGPM.Lib.Helper;
using PGPM.Reports;
using PGPM.Sharing;
using static PGPM.Mcp.Tools.ToolArgs;

namespace PGPM.Mcp.Tools;

/// <summary>
/// The status report tools (doc 16 §6): <c>list_reports</c> – the reports on the items the token reads, newest first, at the
/// levels its user is cleared for – and <c>create_report</c>, which needs a write token and <i>report</i> access, at
/// <i>Normal</i> unless a level up to the user's clearance is given (decision #9), and on a project may complete milestones and
/// meet their criteria (doc 20 §4.6, the table's rules). <c>get_item</c>'s last three reports are <see cref="Recent"/>, the types
/// <c>list_config</c>'s <see cref="Types"/>.
/// </summary>
public static class ReportTools
{
    /// <summary>When to use which of the seeded types (core and innovation-ai), for the descriptions.</summary>
    private const string SeededTypes =
        "The seeded types: Progress update (regular news), Milestone reached and Closing report (projects), Delay, Scope change, " +
        "Budget or cost change, Staffing change and Quality problem or incident (projects), Risk identified, Blocker – help needed and " +
        "Decision needed (whenever someone must act), External change, Stakeholder feedback, Lessons learned, Customer contact (leads), " +
        "Experiment result (AI use cases). Types marked needsAttention (a delay, a blocker, a risk, a decision needed …) are highlighted.";

    public static IReadOnlyList<ToolSpec> All =>
    [
        new("list_reports", "List status reports",
            "Status reports on the ideas, leads and projects you may read, newest first (by when it happened): type, title, short and long " +
            "description, date, author, confidentiality. Filter by item, type, since a date, or only those of types that need attention. " +
            SeededTypes,
            ToolArgs.Schema([
                Text("item", "Only this item's: its id or key (P-3)"),
                Text("type", "Only this type's: id or name (list_config include=reportTypes)"),
                Text("since", "Only what happened on or after this date, yyyy-MM-dd"),
                Bool("attentionOnly", "Only reports of types that need attention"),
                .. PageArgs,
            ]),
            null, Level.None, ToolKind.Read, ListAsync),
        new("create_report", "Write a status report",
            "Writes a status report on an idea, lead or project you have report access to (a project owner may report without editing): " +
            "a type that applies to the item, a title (one line, at most 200 characters), a short description (plain text, at most 500), " +
            "an optional long description (Markdown) and when it happened (default today). statusLine (projects only) also sets the " +
            "project's status line. Confidentiality is Normal unless you give level (2 Confidential, 3 Strictly confidential), at most " +
            "your clearance. On a project, completes marks plain milestones done (completed on occurredOn) and meets marks " +
            "Definition-of-Done criteria done – with report access, as the report; a gate's decision stays its deciders' (record_gate_decision). " +
            "What is done, cancelled or deleted meanwhile is skipped: the answer says what was applied. Milestone reached is the type " +
            "for it. " + SeededTypes,
            ToolArgs.Schema(
                Text("item", "The idea, lead or project: id or key (P-3)", required: true),
                Text("type", "The report type: id or name (list_config include=reportTypes)", required: true),
                Text("title", "1 to 200 characters, one line", required: true),
                Text("summary", "The short description: plain text, 1 to 500 characters", required: true),
                Text("body", "The long description: Markdown"),
                Text("occurredOn", "When it happened, yyyy-MM-dd; default today"),
                Text("statusLine", "Projects: the new status line, one line of at most 200 characters"),
                Int("level", "Confidentiality: 1 Normal (default), 2 Confidential, 3 Strictly confidential – at most your clearance"),
                Texts("completes", "Projects: the plain milestones the report completes – their titles or ids (get_item); at most 50"),
                Texts("meets", "Projects: the Definition-of-Done criteria it meets – their texts or ids (get_item; a text several milestones " +
                    "have: the id); at most 200")),
            null, Level.None, ToolKind.Write, CreateAsync)
        {
            AuditEvents = [AuditEvents.McpItemUpdated],
        },
    ];

    /// <summary><c>get_item</c>'s <c>reports</c>: the last three the token sees (type, title, date, author); none for notes.</summary>
    public static readonly ItemDetailPart Recent = new("reports", async (item, ctx, db, ct) =>
    {
        if (item.Type == ItemType.Note)
        {
            return null;
        }
        var reports = await Newest(ReportRules.Visible(db.StatusReports.AsNoTracking(), ctx.Viewer, ctx.Access(db)).Where(r => r.ItemId == item.Id && !r.Deleted))
            .Take(3).ToListAsync(ct);
        var views = await ViewsAsync(reports, ctx, db, withItem: false, ct);
        return new JsonArray([.. views.Select(v => (JsonNode)new JsonObject
        {
            ["id"] = v["id"]?.DeepClone(), ["type"] = v["type"]?["name"]?.DeepClone(), ["title"] = v["title"]?.DeepClone(),
            ["occurredOn"] = v["occurredOn"]?.DeepClone(), ["author"] = v["author"]?.DeepClone(),
        })]);
    });

    /// <summary><c>list_config</c>'s <c>reportTypes</c>: the types offered for new reports, in their order, with their templates.</summary>
    public static readonly ConfigPart Types = new("reportTypes", async (_, db, ct) =>
    {
        var types = await db.ReportTypes.AsNoTracking().Where(t => !t.Deleted && !t.IsArchived).OrderBy(t => t.SortOrder).ThenBy(t => t.Name).ToListAsync(ct);
        return new JsonArray([.. types.Select(t => (JsonNode)new JsonObject
        {
            ["id"] = t.Id.ToString(), ["name"] = t.Name, ["description"] = t.Description,
            ["appliesTo"] = new JsonArray([.. t.AppliesTo.Select(a => (JsonNode)a)]), ["needsAttention"] = t.NeedsAttention, ["template"] = t.BodyTemplate,
        })]);
    });

    private static IQueryable<StatusReportEntity> Newest(IQueryable<StatusReportEntity> reports) =>
        reports.OrderByDescending(r => r.OccurredOn).ThenByDescending(r => r.CreatedAt).ThenByDescending(r => r.Id);

    private static async Task<object> ListAsync(JsonElement args, ToolContext ctx, PgpmDbContext db, CancellationToken ct)
    {
        var paging = ToolPaging.From(args);
        var access = ctx.Access(db);
        var items = access.Readable(db.Items.AsNoTracking(), ctx.Viewer).Where(i => !i.Deleted);
        var reports = ReportRules.Visible(db.StatusReports.AsNoTracking(), ctx.Viewer, access).Where(r => !r.Deleted && items.Any(i => i.Id == r.ItemId));
        if (OptionalText(args, "item", 64) is { Length: > 0 } itemArg)
        {
            var item = await ItemViews.FindAsync(itemArg, ctx, db, ct);
            reports = reports.Where(r => r.ItemId == item.Id);
            ctx.Target("item", item.Id, item.Title);
        }
        if (OptionalText(args, "type", 200) is { Length: > 0 } typeArg)
        {
            var type = await TypeAsync(db, typeArg, archivedToo: true, ct);
            reports = reports.Where(r => r.TypeId == type.Id);
        }
        if (OptionalDate(args, "since") is { } since)
        {
            reports = reports.Where(r => r.OccurredOn >= since);
        }
        if (OptionalBool(args, "attentionOnly") == true)
        {
            var attention = db.ReportTypes.Where(t => t.NeedsAttention).Select(t => t.Id);
            reports = reports.Where(r => attention.Contains(r.TypeId));
        }
        var page = await paging.ReadAsync(Newest(reports), ct);
        ctx.Summary = $"{page.Total} reports";
        return new { items = await ViewsAsync(page.Items, ctx, db, withItem: true, ct), nextCursor = page.NextCursor, total = page.Total };
    }

    private static async Task<object> CreateAsync(JsonElement args, ToolContext ctx, PgpmDbContext db, CancellationToken ct)
    {
        var item = await ItemViews.FindAsync(TextOf(args, "item", 1, 64), ctx, db, ct);
        var type = await TypeAsync(db, TextOf(args, "type", 1, 200), archivedToo: false, ct);
        var level = OptionalInt(args, "level") ?? Confidentiality.Normal;
        if (level is < Confidentiality.Normal or > Confidentiality.StrictlyConfidential)
        {
            throw ToolException.Invalid("level is 1 (Normal), 2 (Confidential) or 3 (Strictly confidential).");
        }
        var title = TextOf(args, "title", 1, ReportRules.MaxTitle);
        var (completes, meets) = await MilestonesOfAsync(db, item, TextsOf(args, "completes", ReportRules.MaxCompletes, 300),
            TextsOf(args, "meets", ReportRules.MaxMeets, 500), ct);
        var row = new JsonObject
        {
            ["itemId"] = item.Id.ToString(),
            ["typeId"] = type.Id.ToString(),
            ["title"] = title,
            ["summary"] = TextOf(args, "summary", 1, ReportRules.MaxSummary),
            ["body"] = OptionalText(args, "body", Config.FieldValueRules.MaxText, trim: false) is { Length: > 0 } body ? body : null,
            ["occurredOn"] = (OptionalDate(args, "occurredOn") ?? ItemTools.Today()).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
            ["level"] = level,
            ["statusLine"] = OptionalText(args, "statusLine", 200) is { Length: > 0 } line ? line : null,
            ["completesMilestones"] = new JsonArray([.. completes.Select(m => (JsonNode)m.ToString())]),
            ["meetsCriteria"] = new JsonArray([.. meets.Select(d => (JsonNode)d.ToString())]),
        };
        var id = await ctx.WriteAsync(db, write => ToolWrites.InsertAsync(write, "status_reports", row, Ids.New(), ct), ct);
        ctx.Summary = $"reported on {ItemViews.KeyOf(item)}: {type.Name} – {title}";
        ctx.Target("item", item.Id, item.Title);
        var report = await db.StatusReports.AsNoTracking().SingleAsync(r => r.Id == id, ct);
        var view = (await ViewsAsync([report], ctx, db, withItem: true, ct))[0];
        // doc 20 §4.4: what was done meanwhile is skipped, not refused – said so.
        var skipped = completes.Count - report.CompletesMilestones.Count + meets.Count - report.MeetsCriteria.Count;
        var did = string.Concat(view["completed"] is JsonArray done ? $"; completed {string.Join(", ", done.Select(t => t!.GetValue<string>()))}" : "",
            view["criteriaMet"] is JsonArray met ? $"; criteria met: {string.Join(", ", met.Select(t => t!.GetValue<string>()))}" : "",
            skipped > 0 ? $"; {skipped} skipped (done, cancelled or deleted meanwhile, or a gate)" : "");
        return new { message = $"Reported {type.Name} – \"{title}\" on {ItemViews.KeyOf(item)}{did}", report = view };
    }

    /// <summary>
    /// <c>create_report</c>'s <c>completes</c> and <c>meets</c> (doc 20 §4.6): the project's live milestones by id or title, their
    /// criteria by id or text, ignoring case. Among several of the same name the open one; several open ones, or none, are refused.
    /// The table decides the rest (a gate, one done meanwhile: skipped).
    /// </summary>
    private static async Task<(List<Guid> Milestones, List<Guid> Criteria)> MilestonesOfAsync(PgpmDbContext db, ItemEntity item,
        IReadOnlyList<string> completes, IReadOnlyList<string> meets, CancellationToken ct)
    {
        if (completes.Count + meets.Count == 0)
        {
            return ([], []);
        }
        if (item.Type != ItemType.Project)
        {
            throw ToolException.Invalid("Only projects have milestones: completes and meets are for projects.");
        }
        var milestones = await db.Milestones.AsNoTracking().Where(m => m.ItemId == item.Id && !m.Deleted).ToListAsync(ct);
        var ids = milestones.Select(m => m.Id).ToList();
        var criteria = await db.DodItems.AsNoTracking().Where(d => ids.Contains(d.MilestoneId) && !d.Deleted).ToListAsync(ct);
        static bool Open(MilestoneEntity m) => m.Status is MilestoneStatus.Planned or MilestoneStatus.InProgress;
        Guid One<T>(IReadOnlyList<T> rows, Func<T, Guid> idOf, Func<T, string> textOf, Func<T, bool> open, string value, string what)
        {
            var found = rows.Where(r => Guid.TryParse(value, out var id) ? idOf(r) == id : string.Equals(textOf(r).Trim(), value.Trim(), StringComparison.OrdinalIgnoreCase))
                .ToList();
            if (found.Count > 1 && found.Count(open) == 1)
            {
                found = [.. found.Where(open)];
            }
            return found.Count switch
            {
                0 => throw ToolException.NotFound($"{what} {value} of {ItemViews.KeyOf(item)} (get_item)"),
                1 => idOf(found[0]),
                _ => throw ToolException.Invalid($"Several {what}s of {ItemViews.KeyOf(item)} are called {value}: give the id (get_item)."),
            };
        }
        var byId = milestones.ToDictionary(m => m.Id);
        return (
            [.. completes.Select(c => One(milestones, m => m.Id, m => m.Title, Open, c, "milestone")).Distinct()],
            [.. meets.Select(c => One(criteria, d => d.Id, d => d.Text, d => d.State == DodState.Open && Open(byId[d.MilestoneId]), c, "criterion")).Distinct()]);
    }

    /// <summary>A report type by id or name (not case-sensitive); archived ones only to filter by.</summary>
    private static async Task<ReportTypeEntity> TypeAsync(PgpmDbContext db, string value, bool archivedToo, CancellationToken ct)
    {
        var types = db.ReportTypes.AsNoTracking().Where(t => !t.Deleted && (archivedToo || !t.IsArchived));
        var name = value.Trim().ToLower();
        return (Guid.TryParse(value, out var id) ? await types.FirstOrDefaultAsync(t => t.Id == id, ct) : null)
            ?? await types.OrderBy(t => t.IsArchived).FirstOrDefaultAsync(t => t.Name.ToLower() == name, ct)
            ?? throw ToolException.NotFound($"report type {value} (list_config include=reportTypes)");
    }

    /// <summary>Reports as the tools show them: type, texts, date, level, author, attachments, a link to the report.</summary>
    private static async Task<List<JsonObject>> ViewsAsync(IReadOnlyList<StatusReportEntity> reports, ToolContext ctx, PgpmDbContext db, bool withItem,
        CancellationToken ct)
    {
        var typeIds = reports.Select(r => r.TypeId).Distinct().ToList();
        var types = await db.ReportTypes.AsNoTracking().Where(t => typeIds.Contains(t.Id)).ToDictionaryAsync(t => t.Id, ct);
        var names = await ItemViews.NamesAsync(db, reports.Select(r => r.CreatedBy), ct);
        var ids = reports.Select(r => r.Id).ToList();
        var attachments = await db.Files.AsNoTracking().Where(f => f.ReportId != null && ids.Contains(f.ReportId.Value) && !f.Deleted
                && f.Purpose == FilePurpose.Attachment)
            .GroupBy(f => f.ReportId!.Value).Select(g => new { g.Key, Count = g.Count() }).ToDictionaryAsync(g => g.Key, g => g.Count, ct);
        var items = withItem ? await ItemDetails.RefsAsync(reports.Select(r => r.ItemId), ctx, db, ct) : [];
        var pages = await db.Items.AsNoTracking().Where(i => reports.Select(r => r.ItemId).Contains(i.Id)).ToDictionaryAsync(i => i.Id, i => i.Type, ct);
        // doc 20 §4.3: what a report completed, by name.
        var milestoneIds = reports.SelectMany(r => r.CompletesMilestones).Distinct().ToList();
        var titles = milestoneIds.Count == 0 ? []
            : await db.Milestones.AsNoTracking().Where(m => milestoneIds.Contains(m.Id)).ToDictionaryAsync(m => m.Id, m => m.Title, ct);
        var criterionIds = reports.SelectMany(r => r.MeetsCriteria).Distinct().ToList();
        var texts = criterionIds.Count == 0 ? []
            : await db.DodItems.AsNoTracking().Where(d => criterionIds.Contains(d.Id)).ToDictionaryAsync(d => d.Id, d => d.Text, ct);
        return [.. reports.Select(r =>
        {
            var type = types.GetValueOrDefault(r.TypeId);
            var json = new JsonObject
            {
                ["id"] = r.Id.ToString(),
                ["type"] = new JsonObject { ["id"] = r.TypeId.ToString(), ["name"] = type?.Name, ["needsAttention"] = type?.NeedsAttention ?? false },
                ["title"] = r.Title,
                ["summary"] = r.Summary,
                ["body"] = r.Body,
                ["occurredOn"] = r.OccurredOn.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                ["confidentiality"] = Confidentiality.Name(r.Level),
                ["level"] = r.Level,
                ["author"] = r.CreatedBy is { } by ? names.GetValueOrDefault(by) : null,
                ["createdAt"] = r.CreatedAt,
                ["edited"] = r.Rev > 1,
                ["attachments"] = attachments.GetValueOrDefault(r.Id),
                ["url"] = pages.TryGetValue(r.ItemId, out var itemType) && ItemKinds.Of(itemType) is { } kind
                    ? ctx.Link($"{kind.Page}/{r.ItemId}/reports/{r.Id}") : null,
            };
            if (r.CompletesMilestones.Count > 0)
            {
                json["completed"] = new JsonArray([.. r.CompletesMilestones.Select(id => (JsonNode)titles.GetValueOrDefault(id, "a deleted milestone"))]);
            }
            if (r.MeetsCriteria.Count > 0)
            {
                json["criteriaMet"] = new JsonArray([.. r.MeetsCriteria.Select(id => (JsonNode)texts.GetValueOrDefault(id, "a deleted criterion"))]);
            }
            if (withItem)
            {
                json["item"] = items[r.ItemId].DeepClone();
            }
            return json;
        })];
    }
}
