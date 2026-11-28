using System.Globalization;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using PGPM.Audit;
using PGPM.Auth.Rights;
using PGPM.Data;
using PGPM.Items;
using PGPM.Lib.Helper;
using PGPM.Requests;
using PGPM.Sync;
using static PGPM.Mcp.Tools.ToolArgs;

namespace PGPM.Mcp.Tools;

/// <summary>
/// Form requests (doc 17 §4, decision #9): <c>list_requests</c>, <c>create_request</c> and <c>submit_request</c>, so that an
/// assistant can help a project owner fill out a requested section – the values themselves go through <c>update_item</c>'s
/// <c>fields</c>, under the same rule as the browser's. Requests are seen like the section's values (the item readable, the
/// section visible); creating and submitting are mutations of <c>form_requests</c> through the sync, checked there.
/// </summary>
public static class RequestTools
{
    public static readonly IReadOnlyList<string> States = ["open", "submitted", "cancelled", "all"];

    public static IReadOnlyList<ToolSpec> All =>
    [
        new("list_requests", "List form requests",
            "Form requests to fill out a section of an idea or project: those for you (mine), those you sent (sent), or both when neither is " +
            "given; open ones unless state says otherwise. Each with the item, the section, the person asked, who asked, the message, the due " +
            "date (overdue when passed), its state and, once submitted, its revision. Fill one out with update_item (fields), then submit_request.",
            ToolArgs.Schema([
                Bool("mine", "Requests for you"),
                Bool("sent", "Requests you sent"),
                Choice("state", "open (default), submitted, cancelled or all", States),
                .. PageArgs,
            ]),
            null, Level.None, ToolKind.Read, ListAsync),
        new("create_request", "Request a section",
            "Asks a person on an idea or project you may edit to fill out one of its sections you may edit (one delegates what one could do " +
            "oneself): a person whose account has at least report access to the item and sees the section. Asking a person again while their " +
            "request is open changes its message and due date.",
            ToolArgs.Schema(
                Text("item", ItemTools.ItemArg, required: true),
                Text("section", "The section: its id or name (get_item lists the item's sections)", required: true),
                Text("person", "The person to ask: an id (get_item's persons), or an e-mail", required: true),
                Text("message", "What to fill out and why, plain text, at most 1,000 characters"),
                Text("dueOn", "By when, yyyy-MM-dd")),
            null, Level.None, ToolKind.Write, CreateAsync)
        {
            AuditEvents = [AuditEvents.McpItemUpdated],
            Idempotent = true,
        },
        new("submit_request", "Submit a form request",
            "Submits an open request for you once its section is filled out: every required field of the section needs a value (the answer " +
            "names those that don't). The requester sees it as a revision in the item's History; the section is no longer yours to change.",
            ToolArgs.Schema(Id("id", "The request (list_requests)")),
            null, Level.None, ToolKind.Write, SubmitAsync)
        {
            AuditEvents = [AuditEvents.McpItemUpdated],
        },
    ];

    /// <summary>A request as a tool shows it, and the section it is for.</summary>
    public sealed record RequestView(Guid SectionId, JsonObject Json);

    /// <summary>The open requests of these sections of an item (<c>get_item</c>'s sections), oldest first.</summary>
    public static async Task<List<RequestView>> OpenAsync(PgpmDbContext db, Guid itemId, IReadOnlyCollection<Guid> sectionIds, CancellationToken ct)
    {
        var ids = sectionIds.ToList();
        var rows = await db.FormRequests.AsNoTracking()
            .Where(r => r.ItemId == itemId && ids.Contains(r.SectionId) && r.State == FormRequestState.Open && !r.Deleted).OrderBy(r => r.CreatedAt)
            .ToListAsync(ct);
        var names = await NamesAsync(db, rows, ct);
        return [.. rows.Select(r => new RequestView(r.SectionId, Describe(r, names, null, null)))];
    }

    private sealed record Names(Dictionary<Guid, string> Persons, Dictionary<Guid, string> Users, Dictionary<Guid, string> Sections);

    private static async Task<Names> NamesAsync(PgpmDbContext db, IReadOnlyCollection<FormRequestEntity> rows, CancellationToken ct)
    {
        var persons = rows.Select(r => r.PersonId).Distinct().ToList();
        var sections = rows.Select(r => r.SectionId).Distinct().ToList();
        return new Names(
            await db.Persons.AsNoTracking().Where(p => persons.Contains(p.Id)).ToDictionaryAsync(p => p.Id, p => p.DisplayName, ct),
            await ItemViews.NamesAsync(db, rows.SelectMany(r => new[] { r.CreatedBy, r.SubmittedBy }), ct),
            await db.Sections.AsNoTracking().Where(s => sections.Contains(s.Id)).ToDictionaryAsync(s => s.Id, s => s.Name, ct));
    }

    private static JsonObject Describe(FormRequestEntity r, Names names, ItemEntity? item, ToolContext? ctx)
    {
        var today = DateOnly.FromDateTime(Clock.ToLocal(Clock.UtcNow));
        var json = new JsonObject { ["id"] = r.Id.ToString() };
        if (item is not null && ctx is not null)
        {
            json["item"] = new JsonObject
            {
                ["id"] = item.Id.ToString(), ["key"] = ItemViews.KeyOf(item), ["title"] = item.Title,
                ["url"] = ctx.Link($"{ItemKinds.Of(item.Type)!.Page}/{item.Id}"),
            };
        }
        json["section"] = new JsonObject { ["id"] = r.SectionId.ToString(), ["name"] = names.Sections.GetValueOrDefault(r.SectionId) };
        json["person"] = new JsonObject { ["id"] = r.PersonId.ToString(), ["name"] = names.Persons.GetValueOrDefault(r.PersonId) };
        json["requestedBy"] = r.CreatedBy is { } by ? names.Users.GetValueOrDefault(by) : null;
        json["requestedAt"] = r.CreatedAt;
        json["message"] = r.Message;
        json["dueOn"] = r.DueOn?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        json["overdue"] = r.State == FormRequestState.Open && r.DueOn is { } due && due < today;
        json["state"] = ToolConfig.EnumText(r.State);
        if (r.State == FormRequestState.Submitted)
        {
            json["submittedAt"] = r.SubmittedAt;
            json["submittedBy"] = r.SubmittedBy is { } s ? names.Users.GetValueOrDefault(s) : null;
            json["revision"] = r.Revision;
        }
        if (r.EndedWhy is { } why)
        {
            json["endedWhy"] = ToolConfig.EnumText(why);
        }
        json["rev"] = r.Rev;
        return json;
    }

    private static async Task<object> ListAsync(JsonElement args, ToolContext ctx, PgpmDbContext db, CancellationToken ct)
    {
        var paging = ToolPaging.From(args);
        var mine = OptionalBool(args, "mine") == true;
        var sent = OptionalBool(args, "sent") == true;
        if (!mine && !sent)
        {
            (mine, sent) = (true, true);
        }
        var state = OptionalChoice(args, "state", States) ?? "open";
        var me = ctx.Viewer.UserId;
        var person = ctx.Viewer.PersonId;
        var table = (FormRequestsTable)SyncTables.Get("form_requests");
        var rows = table.Visible(db.FormRequests.AsNoTracking(), ctx.Viewer, ctx.Access(db)).Where(r => !r.Deleted && ((mine && person != null && r.PersonId == person) || (sent && r.CreatedBy == me))
            && db.Items.Any(i => i.Id == r.ItemId && !i.Deleted));
        if (state != "all")
        {
            var wanted = EnumText.Parse<FormRequestState>(state);
            rows = rows.Where(r => r.State == wanted);
        }
        var page = await paging.ReadAsync(rows.OrderBy(r => r.State).ThenBy(r => r.DueOn == null).ThenBy(r => r.DueOn).ThenByDescending(r => r.CreatedAt), ct);
        var itemIds = page.Items.Select(r => r.ItemId).Distinct().ToList();
        var items = await db.Items.AsNoTracking().Where(i => itemIds.Contains(i.Id)).ToDictionaryAsync(i => i.Id, ct);
        var names = await NamesAsync(db, page.Items, ct);
        ctx.Summary = $"{page.Items.Count} of {page.Total} {state} requests";
        return new JsonObject
        {
            ["requests"] = new JsonArray([.. page.Items.Select(r => (JsonNode)Describe(r, names, items[r.ItemId], ctx))]),
            ["total"] = page.Total,
            ["nextCursor"] = page.NextCursor,
        };
    }

    private static async Task<object> CreateAsync(JsonElement args, ToolContext ctx, PgpmDbContext db, CancellationToken ct)
    {
        var item = await ItemViews.FindAsync(TextOf(args, "item", 1, 64), ctx, db, ct);
        if (!ItemKinds.HasSections(item.Type))
        {
            throw ToolException.Invalid($"A {ItemKinds.Of(item.Type)!.Name} has no sections to fill out.");
        }
        var config = await ctx.ConfigAsync(db, ct);
        var sectionArg = TextOf(args, "section", 1, 200);
        var section = config.SectionList.FirstOrDefault(s => Guid.TryParse(sectionArg, out var id) && s.Id == id)
            ?? config.SectionList.FirstOrDefault(s => string.Equals(s.Name.Trim(), sectionArg, StringComparison.OrdinalIgnoreCase))
            ?? throw ToolException.NotFound($"section {sectionArg}");
        var personId = await ToolConfig.PersonIdAsync(db, ctx, TextOf(args, "person", 1, 200), ct);
        var message = OptionalText(args, "message", FormRequestsTable.MaxMessage) is { Length: > 0 } m ? m : null;
        var dueOn = OptionalDate(args, "dueOn");
        var id = await ctx.WriteAsync(db, write => ToolWrites.InsertAsync(write, "form_requests", new JsonObject
        {
            ["itemId"] = item.Id.ToString(), ["sectionId"] = section.Id.ToString(), ["personId"] = personId.ToString(), ["message"] = message,
            ["dueOn"] = dueOn?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
        }, Ids.New(), ct), ct);
        return await AnswerAsync(ctx, db, id, item, $"requested {section.Name}", ct);
    }

    private static async Task<object> SubmitAsync(JsonElement args, ToolContext ctx, PgpmDbContext db, CancellationToken ct)
    {
        var id = IdOf(args);
        var table = (FormRequestsTable)SyncTables.Get("form_requests");
        var visible = await table.Visible(db.FormRequests.AsNoTracking(), ctx.Viewer, ctx.Access(db)).FirstOrDefaultAsync(r => r.Id == id && !r.Deleted, ct)
            ?? throw ToolException.NotFound("request");
        var item = await db.Items.AsNoTracking().SingleAsync(i => i.Id == visible.ItemId, ct);
        await ctx.WriteAsync(db, async write =>
        {
            var row = await write.Db.FormRequests.AsNoTracking().SingleAsync(r => r.Id == id, ct);
            if (row.State != FormRequestState.Open)
            {
                throw ToolException.Invalid($"The request is {ToolConfig.EnumText(row.State)} already.");
            }
            return await ToolWrites.PatchAsync(write, "form_requests", row, new Dictionary<string, JsonNode?> { ["state"] = "submitted" }, ct);
        }, ct);
        return await AnswerAsync(ctx, db, id, item, "submitted", ct);
    }

    private static async Task<object> AnswerAsync(ToolContext ctx, PgpmDbContext db, Guid id, ItemEntity item, string outcome, CancellationToken ct)
    {
        var row = await db.FormRequests.AsNoTracking().SingleAsync(r => r.Id == id, ct);
        var names = await NamesAsync(db, [row], ct);
        var key = ItemViews.KeyOf(item);
        var text = $"{key} {item.Title}: {outcome} from {names.Persons.GetValueOrDefault(row.PersonId)}"
            + (row.Revision is { } revision ? $" (revision {revision})" : "");
        ctx.Summary = text;
        ctx.Target("item", item.Id, item.Title);
        AuditLog.Target(AuditTarget.Item(item.Id, item.Title));
        AuditLog.Summary(text);
        return Describe(row, names, item, ctx);
    }
}
