using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using PGPM.Apps;
using PGPM.Apps.Harness;
using PGPM.Audit;
using PGPM.Auth.Rights;
using PGPM.Data;
using PGPM.Sync;
using static PGPM.Mcp.Tools.ToolArgs;

namespace PGPM.Mcp.Tools;

/// <summary>
/// Apps for a user's own assistant (docs/25 P38): <c>list_apps</c>, <c>get_app</c> (the code with line numbers, version,
/// datasets, flags), <c>edit_app_code</c> (string replacement, exactly as the chat's edit tool: one match, lenient, all or
/// nothing) and <c>write_app_code</c>. A change is parsed first (an edit that breaks the syntax is refused), then made as the
/// token's user through the sync's write unit — validated, versioned, live everywhere —, with the version the assistant
/// last read (<c>expectedVersion</c>). A token never has <i>Apps that write</i> (McpRights), so the code of an app that writes
/// is never an assistant's to change; nor are the flags.
/// </summary>
public static class McpAppTools
{
    public static IReadOnlyList<ToolSpec> All =>
    [
        new("list_apps", "List apps",
            "Apps you may use: small JavaScript programs that show your data as KPIs, charts and tables (docs: get_app's reference). Each with its " +
            "id, name, your access, whether it writes, its version and a link.",
            ToolArgs.Schema([Text("text", "Words in the name or description"), .. PageArgs]),
            null, Level.None, ToolKind.Read, ListAsync),
        new("get_app", "Get an app",
            "One app: its code with line numbers (they are not part of the code), its version, the datasets it reads and its flags.",
            ToolArgs.Schema(Id("id", "The app's id (list_apps)")),
            null, Level.None, ToolKind.Read, GetAsync),
        new("edit_app_code", "Edit an app's code",
            "Changes an app you may edit: each edit replaces old_string, which must occur exactly once (without line numbers), with new_string; all " +
            "edits apply or none. Give the version you read (get_app): another one means someone changed it meanwhile. An edit that breaks the " +
            "syntax is refused. Apps that write can't be changed here.",
            ToolArgs.Schema(
                Id("id", "The app's id"),
                Int("expectedVersion", "The version you read (get_app)", required: true),
                Objects("edits", "The replacements", Text("old_string", "The exact code to replace", required: true),
                    Text("new_string", "What goes in its place", required: true), Bool("replace_all", "Every occurrence")),
                Text("summary", "One line: what the change does")),
            null, Level.None, ToolKind.Write, EditAsync)
        {
            AuditEvents = [AuditEvents.McpAppChanged],
        },
        new("write_app_code", "Write an app's code",
            "Replaces an app's whole code (a new app's first version, or a rewrite), with the datasets it reads. Give the version you read.",
            ToolArgs.Schema(
                Id("id", "The app's id"),
                Int("expectedVersion", "The version you read (get_app)", required: true),
                Text("code", "The whole JavaScript code", required: true),
                Texts("datasets", "The datasets it reads", AppDatasets.All),
                Text("summary", "One line: what this version does")),
            null, Level.None, ToolKind.Write, WriteAsync)
        {
            AuditEvents = [AuditEvents.McpAppChanged],
        },
    ];

    private static async Task<AppEntity> FindAsync(ToolContext ctx, PgpmDbContext db, Guid id, CancellationToken ct) =>
        await ctx.Access(db).ReadableApps(db.Apps.AsNoTracking(), ctx.Viewer).FirstOrDefaultAsync(a => a.Id == id && !a.Deleted, ct)
        ?? throw ToolException.NotFound("app");

    private static async Task<object> ListAsync(JsonElement args, ToolContext ctx, PgpmDbContext db, CancellationToken ct)
    {
        var paging = ToolPaging.From(args);
        var apps = ctx.Access(db).ReadableApps(db.Apps.AsNoTracking(), ctx.Viewer).Where(a => !a.Deleted);
        if (Api.SearchText.Pattern(OptionalText(args, "text", 200)) is { } pattern)
        {
            apps = apps.Where(a => EF.Functions.ILike(a.Name, pattern, @"\") || (a.Description != null && EF.Functions.ILike(a.Description, pattern, @"\")));
        }
        var page = await paging.ReadAsync(apps.OrderByDescending(a => a.UpdatedAt).ThenBy(a => a.Id), ct);
        var access = await ctx.Access(db).AppAccessAsync(ctx.Viewer, page.Items.Select(a => a.Id).ToList(), ct);
        ctx.Summary = $"{page.Total} apps";
        return new
        {
            items = page.Items.Select(a => new
            {
                id = a.Id, name = a.Name, description = a.Description, access = access.GetValueOrDefault(a.Id).ToString().ToLowerInvariant(),
                writes = a.Write, version = a.Version, datasets = a.Datasets, url = ctx.Link($"apps/{a.Id}"),
            }),
            nextCursor = page.NextCursor,
            total = page.Total,
        };
    }

    private static async Task<object> GetAsync(JsonElement args, ToolContext ctx, PgpmDbContext db, CancellationToken ct)
    {
        var app = await FindAsync(ctx, db, IdOf(args), ct);
        ctx.Target("app", app.Id, app.Name);
        ctx.Summary = $"app {app.Name} v{app.Version}";
        return new
        {
            id = app.Id, name = app.Name, description = app.Description, version = app.Version, datasets = app.Datasets,
            flags = new { write = app.Write, saveNew = app.SaveNew, delete = app.Delete, ai = app.Ai },
            code = app.Code.Length == 0 ? "" : CodeEdits.Numbered(app.Code), url = ctx.Link($"apps/{app.Id}"),
        };
    }

    private static async Task<object> EditAsync(JsonElement args, ToolContext ctx, PgpmDbContext db, CancellationToken ct)
    {
        var app = await FindAsync(ctx, db, IdOf(args), ct);
        if (!Has(args, "edits") || args.GetProperty("edits").ValueKind != JsonValueKind.Array)
        {
            throw ToolException.Invalid("edits: a list of {old_string, new_string}.");
        }
        var edits = args.GetProperty("edits").EnumerateArray().Select(e => new StringEdit(
            e.TryGetProperty("old_string", out var o) ? o.GetString() ?? "" : "", e.TryGetProperty("new_string", out var n) ? n.GetString() ?? "" : "",
            e.TryGetProperty("replace_all", out var r) && r.ValueKind == JsonValueKind.True)).ToList();
        string code;
        try
        {
            code = CodeEdits.Apply(app.Code, edits).Code;
        }
        catch (EditException e)
        {
            throw ToolException.Invalid(e.Message);
        }
        if (JsCheck.Parse(code, out var syntax) is null && JsCheck.Parse(app.Code, out _) is not null)
        {
            throw ToolException.Invalid($"This edit would break the syntax at line {syntax!.Line}:{syntax.Column}: {syntax.Message}\n{syntax.Frame}");
        }
        return await ChangeAsync(ctx, db, app, IntOf(args, "expectedVersion"), new AppCodeChange(code), OptionalText(args, "summary", 200), ct);
    }

    private static async Task<object> WriteAsync(JsonElement args, ToolContext ctx, PgpmDbContext db, CancellationToken ct)
    {
        var app = await FindAsync(ctx, db, IdOf(args), ct);
        var code = OptionalText(args, "code", AppsTable.MaxCodeChars, trim: false) ?? throw ToolException.Invalid("code: the whole code.");
        List<string>? datasets = Has(args, "datasets") ? [.. args.GetProperty("datasets").EnumerateArray().Select(d => d.GetString() ?? "")] : null;
        return await ChangeAsync(ctx, db, app, IntOf(args, "expectedVersion"), new AppCodeChange(code, datasets), OptionalText(args, "summary", 200), ct);
    }

    private static async Task<object> ChangeAsync(ToolContext ctx, PgpmDbContext db, AppEntity app, int expected, AppCodeChange change, string? summary,
        CancellationToken ct)
    {
        var service = new AppService(db, ctx.Services.GetRequiredService<SyncWriter>(), ctx.Services.GetRequiredService<IHttpContextAccessor>());
        AppCodeResult result;
        try
        {
            using var note = AppVersionNote.Use(new AppVersionNote(null, summary ?? "Changed by an assistant (MCP)"));
            result = await service.ChangeAsync(ctx.Viewer, app.Id, expected, change, ChangeSource.Mcp, ct);
        }
        catch (Api.ApiException e)
        {
            throw new ToolException(e.Code, e.Message);
        }
        var warnings = JsCheck.Parse(result.App.Code, out var syntax) is { } program
            ? JsCheck.Lint(program, AppPrompt.ApiNames, result.App.Datasets, null).Select(w => $"line {w.Line}: {w.Message}").ToList()
            : [$"syntax error at line {syntax!.Line}: {syntax.Message}"];
        ctx.Target("app", app.Id, app.Name);
        ctx.Summary = $"changed app {app.Name} to v{result.Version}";
        return new { id = app.Id, version = result.Version, warnings, url = ctx.Link($"apps/{app.Id}") };
    }
}
