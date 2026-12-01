using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using PGPM.Ai;
using PGPM.Ai.Runs;
using PGPM.Api;
using PGPM.Auth.Rights;
using PGPM.Data;
using PGPM.Items;
using PGPM.Lib.Helper;
using PGPM.Sharing;

namespace PGPM.Apps.Harness;

/// <summary>A chat of one's own about an app (docs/25 §9.9).</summary>
public sealed record AiChatItem(Guid Id, Guid AppId, string? Title, Guid? ModelId, string? Effort, DateTime CreatedAt, DateTime UpdatedAt,
    Guid? ActiveRunId);

/// <summary>A stored message as the panel draws it: the user's words, the model's text and calls, a tool's step.</summary>
public sealed record AiChatMessageItem(Guid Id, int Seq, int Turn, string Role, string? Content, string? Reasoning, JsonNode? ToolCalls,
    string? ToolCallId, string? ToolName, int? Version, JsonNode? Checks, bool Stopped, string? Error, int TokensIn, int TokensOut, decimal Cost,
    DateTime CreatedAt);

/// <summary>Starts a run: the words, a chat to continue (or a new one), the model and level, and what the browser knows of the app.</summary>
public sealed class AiRunRequest
{
    public Guid AppId { get; set; }

    public Guid? ChatId { get; set; }

    public string Text { get; set; } = "";

    public Guid? ModelId { get; set; }

    public string? Effort { get; set; }

    /// <summary>The answer to the model's question (<c>ask_user</c>): the turn goes on.</summary>
    public bool Answer { get; set; }

    /// <summary>The last run of the app on this device, one line: "error at line 12: …".</summary>
    public string? LastRun { get; set; }
}

public sealed class AiToolResultsRequest
{
    public string CallId { get; set; } = "";

    public JsonArray Results { get; set; } = [];
}

/// <summary>A run started without its stream (<c>?stream=false</c>).</summary>
public sealed record AiRunStarted(Guid RunId, Guid ChatId);

public sealed record AiRunEventItem(long Seq, string Type, JsonObject Data);

/// <summary>A run's events as JSON (<c>?follow=false</c>): the state, whether it has ended, the events after the cursor.</summary>
public sealed record AiRunEvents(AiRunState State, bool Finished, IReadOnlyList<AiRunEventItem> Events);

/// <summary>A run as <i>Administration → AI → Runs</i> lists it (docs/25 §4.7).</summary>
public sealed record AiRunItem(Guid Id, Guid UserId, string? UserName, Guid AppId, string? AppName, string Model, string? Effort, AiRunState State, int Rounds,
    int TokensIn, int TokensOut, int CacheRead, decimal Cost, bool Escalated, string? Checked, DateTime CreatedAt, DateTime? StartedAt, DateTime? FinishedAt,
    string? Error);

/// <summary>
/// The apps' chats (docs/25 §9.2, §9.9): starting a run — the checks of who may (AI: Use, edit on the app, Apps that write: Create
/// for an app that writes), the model, the budgets, the limits —, a user's own chats and their messages, and the runs' list for
/// administrators.
/// </summary>
public sealed class AppChats(PgpmDbContext db, AiModels models, AiRuns runs, AiBudget budget, IOptionsMonitor<AiOptions> options)
{
    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { Converters = { new JsonStringEnumConverter() } };

    public static AiChatMessageItem Item(AiChatMessageEntity m) =>
        new(m.Id, m.Seq, m.Turn, m.Role, m.Content, m.Reasoning, m.ToolCalls is { } c ? JsonNode.Parse(c) : null, m.ToolCallId, m.ToolName, m.Version,
            m.Checks is { } k ? JsonNode.Parse(k) : null, m.Stopped, m.Error, m.TokensIn, m.TokensOut, m.Cost, m.CreatedAt);

    public async Task<AiRun> StartAsync(Viewer viewer, AiRunRequest request, string language, CancellationToken ct)
    {
        if (!viewer.Rights.Has(Area.Ai, Level.Use))
        {
            throw ApiException.MissingRight(Area.Ai, Level.Use);
        }
        var text = request.Text?.Trim() ?? "";
        // Ai:MaxInputChars (PNMTD's cap): the most a person's own words to the AI may have.
        var max = Math.Max(1, options.CurrentValue.MaxInputChars);
        new ApiValidator().Check(text.Length >= 1 && text.Length <= max, "text", $"1 to {max:N0} characters.")
            .Check(request.LastRun is null || request.LastRun.Length <= 4_000, "lastRun", "At most 4,000 characters.").ThrowIfInvalid();
        var access = new AccessService(db);
        await access.RequireAppAsync(viewer, request.AppId, ItemAccess.Edit, ct);
        var app = await db.Apps.AsNoTracking().SingleAsync(a => a.Id == request.AppId, ct);
        if (app.Deleted)
        {
            throw ApiException.Conflict("app_deleted", "The app is in the trash.");
        }
        if (app.Write && !viewer.Rights.Has(Area.AppWrites, Level.Create))
        {
            throw ApiException.MissingRight(Area.AppWrites, Level.Create);
        }
        if (runs.AppBusy(app.Id, Guid.Empty))
        {
            throw ApiException.Conflict("ai_app_busy", "The AI is already working on this app: wait for it, or stop it.");
        }
        AiChatEntity chat;
        if (request.ChatId is { } chatId)
        {
            chat = await db.AiChats.SingleOrDefaultAsync(c => c.Id == chatId && c.UserId == viewer.UserId && c.SubjectId == app.Id && c.DeletedAt == null, ct)
                ?? throw ApiException.NotFound("Chat");
        }
        else
        {
            chat = new AiChatEntity
            {
                Id = Ids.New(), UserId = viewer.UserId, SubjectType = "app", SubjectId = app.Id, CreatedAt = Clock.UtcNow, UpdatedAt = Clock.UtcNow,
            };
            db.AiChats.Add(chat);
        }
        var choice = await models.ResolveAsync(request.ModelId ?? chat.ModelId, AiUses.AppChat, request.Effort ?? chat.Effort, ct);
        try
        {
            await budget.EnsureAvailableAsync(viewer.UserId, ct);
        }
        catch (AiBudgetExceededException e)
        {
            throw new ApiException(StatusCodes.Status429TooManyRequests, e.User ? "ai_user_budget_exhausted" : "ai_budget_exhausted", e.Message,
                extensions: new Dictionary<string, object?> { ["until"] = e.Until });
        }
        chat.ModelId = choice.Model.Id;
        chat.Effort = request.Effort ?? chat.Effort;
        chat.UpdatedAt = Clock.UtcNow;
        await db.SaveChangesAsync(ct);
        var run = new AiRun(Ids.New(), viewer.UserId, chat.Id, app.Id, choice.Model.Label, choice.Effort)
        {
            Input = new AppRunInput(viewer, choice, text, request.Answer, request.LastRun, language),
        };
        runs.Admit(run);
        return run;
    }

    public AiRun Own(Guid runId, Guid userId) =>
        runs.Find(runId) is { } run && run.UserId == userId ? run : throw ApiException.NotFound("Run");

    public async Task<IReadOnlyList<AiChatItem>> ChatsAsync(Viewer viewer, Guid appId, CancellationToken ct)
    {
        await new AccessService(db).RequireAppAsync(viewer, appId, ItemAccess.Edit, ct);
        var chats = await db.AiChats.AsNoTracking().Where(c => c.UserId == viewer.UserId && c.SubjectId == appId && c.DeletedAt == null)
            .OrderByDescending(c => c.UpdatedAt).Take(100).ToListAsync(ct);
        return [.. chats.Select(c => new AiChatItem(c.Id, c.SubjectId, c.Title, c.ModelId, c.Effort, c.CreatedAt, c.UpdatedAt,
            runs.All.FirstOrDefault(r => r.ChatId == c.Id && !r.Finished)?.Id))];
    }

    public async Task<IReadOnlyList<AiChatMessageItem>> MessagesAsync(Viewer viewer, Guid chatId, CancellationToken ct)
    {
        var chat = await db.AiChats.AsNoTracking().SingleOrDefaultAsync(c => c.Id == chatId && c.UserId == viewer.UserId && c.DeletedAt == null, ct)
            ?? throw ApiException.NotFound("Chat");
        // Losing edit access hides the app's chats (docs/25 §9.9).
        await new AccessService(db).RequireAppAsync(viewer, chat.SubjectId, ItemAccess.Edit, ct);
        var messages = await db.AiChatMessages.AsNoTracking().Where(m => m.ChatId == chatId).OrderBy(m => m.Seq).ToListAsync(ct);
        return [.. messages.Select(Item)];
    }

    public async Task DeleteAsync(Viewer viewer, Guid chatId, CancellationToken ct)
    {
        var chat = await db.AiChats.SingleOrDefaultAsync(c => c.Id == chatId && c.UserId == viewer.UserId && c.DeletedAt == null, ct)
            ?? throw ApiException.NotFound("Chat");
        chat.DeletedAt = Clock.UtcNow;
        await db.SaveChangesAsync(ct);
    }

    public async Task<IReadOnlyList<AiRunItem>> RunsAsync(CancellationToken ct)
    {
        runs.Sweep();
        var all = runs.All.OrderByDescending(r => r.CreatedAt).ToList();
        var userIds = all.Select(r => r.UserId).Distinct().ToList();
        var appIds = all.Select(r => r.AppId).Distinct().ToList();
        var users = await db.Users.AsNoTracking().Where(u => userIds.Contains(u.Id)).ToDictionaryAsync(u => u.Id, u => u.DisplayName, ct);
        var apps = await db.Apps.AsNoTracking().Where(a => appIds.Contains(a.Id)).ToDictionaryAsync(a => a.Id, a => a.Name, ct);
        return [.. all.Select(r => new AiRunItem(r.Id, r.UserId, users.GetValueOrDefault(r.UserId), r.AppId, apps.GetValueOrDefault(r.AppId), r.Model,
            r.Effort, r.State, r.Rounds, r.TokensIn, r.TokensOut, r.CacheRead, r.Cost, r.Escalated, r.Checked, r.CreatedAt, r.StartedAt, r.FinishedAt, r.Error))];
    }

    /// <summary>Deletes chats whose last message is older than <c>Ai:ChatDays</c> (the log pruner, docs/25 §9.9).</summary>
    public Task<int> PruneAsync(CancellationToken ct) => PruneAsync(db, options.CurrentValue.ChatDays, ct);

    public static async Task<int> PruneAsync(PgpmDbContext db, int days, CancellationToken ct)
    {
        var before = Clock.UtcNow.AddDays(-Math.Max(1, days));
        return await db.AiChats.Where(c => c.UpdatedAt < before || c.DeletedAt < before).ExecuteDeleteAsync(ct);
    }
}
