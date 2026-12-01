using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using PGPM.Api;
using PGPM.Api.V1.Contracts;
using PGPM.Data;
using PGPM.Lib.Helper;
using PGPM.Sharing;

namespace PGPM.Ai;

/// <summary>
/// <i>Administration → AI</i> (docs/25 §4.7, PNMTD's <c>AiService</c>): the status with the budget and the spending, the request
/// log with what was sent and answered (withheld above the viewer's clearance), the models and their test, and one's own usage.
/// </summary>
public sealed class AiAdmin(PgpmDbContext db, IOptionsMonitor<AiOptions> options, AiProviderList providers, AiBudget budget, AiClient client)
{
    public async Task<AiStatus> StatusAsync(CancellationToken ct)
    {
        var o = options.CurrentValue;
        var models = await db.AiModels.AsNoTracking().ToListAsync(ct);
        var warnings = new List<string>();
        if (o.Enabled && models.Count(m => m.Enabled) == 0)
        {
            warnings.Add("AI is on, but no model is offered: add one on the Models tab.");
        }
        foreach (var m in models.Where(m => m.Enabled && providers.Find(m.ProviderId) is null))
        {
            warnings.Add($"The model \"{m.Label}\" names the provider \"{m.ProviderId}\", which .env doesn't have.");
        }
        foreach (var p in providers.All.Where(p => !p.KeySet && p.Id == AiProviderList.DefaultId && p.IsOpenRouter))
        {
            if (models.Any(m => m.ProviderId == p.Id && m.Enabled))
            {
                warnings.Add("OpenRouter has no key: Ai__ApiKey is empty.");
            }
        }
        foreach (var use in AiUses.All)
        {
            if (o.Enabled && models.Any(m => m.Enabled && m.Uses.Contains(use)) && !models.Any(m => m.Enabled && m.DefaultFor.Contains(use)))
            {
                warnings.Add($"No model is the default for {use}: the first one offered is used.");
            }
        }
        var (key, first, next, endsAt) = budget.Period();
        var spent = await budget.SpentAsync(ct);
        if (budget.Limit > 0 && spent >= budget.Limit)
        {
            warnings.Add($"The budget is spent until {endsAt:yyyy-MM-dd HH:mm} UTC.");
        }
        return new AiStatus(o.Enabled, ProviderItems(), models.Count(m => m.Enabled), o.DataCollection, o.LogEntries, o.UserDailyUsd, o.RunsPerHour,
            o.MaxRounds, o.RunUsd, o.RunsPerUser, o.MaxClearance, o.ChatDays, warnings,
            new AiBudgetStatus(budget.Limit, budget.Daily ? "day" : "month", key, spent, budget.Limit > 0 ? (double)(spent / budget.Limit) : null, endsAt),
            await SpendingAsync(ct));
    }

    public IReadOnlyList<AiProviderItem> ProviderItems() =>
        providers.All.Select(p => new AiProviderItem(p.Id, p.Label, p.BaseUrl, p.KeySet, p.IsOpenRouter)).ToList();

    private async Task<AiSpendingSummary> SpendingAsync(CancellationToken ct)
    {
        var today = AiBudget.Today;
        var since = today.AddDays(-29);
        var rows = await db.AiSpending.AsNoTracking().Where(s => s.Day >= since).ToListAsync(ct);
        var names = await db.Users.AsNoTracking().Where(u => rows.Select(r => r.UserId).Contains(u.Id))
            .ToDictionaryAsync(u => u.Id, u => u.DisplayName, ct);
        static List<AiSpendingRow> By(IEnumerable<AiSpendingEntity> rows, Func<AiSpendingEntity, string> key) =>
            rows.GroupBy(key).Select(g => new AiSpendingRow(g.Key, g.Sum(r => r.Requests), g.Sum(r => r.Cost)))
                .OrderByDescending(r => r.Cost).ThenByDescending(r => r.Requests).ToList();
        var sinceUtc = Clock.UtcNow.AddDays(-30);
        var cache = await db.AiRequests.AsNoTracking().Where(r => r.At >= sinceUtc && r.PromptTokens > 0)
            .GroupBy(_ => 1).Select(g => new { In = g.Sum(r => (long)(r.PromptTokens ?? 0)), Read = g.Sum(r => (long)(r.CachedTokens ?? 0)) })
            .SingleOrDefaultAsync(ct);
        var editFailures = await db.AiChatMessages.AsNoTracking()
            .CountAsync(m => m.CreatedAt >= sinceUtc && m.Role == "tool" && (m.ToolName == "edit_code" || m.ToolName == "apply_patch") && m.Error != null, ct);
        return new AiSpendingSummary(
            rows.Where(r => r.Day == today).Sum(r => r.Cost), rows.Where(r => r.Day == today).Sum(r => r.Requests),
            rows.Sum(r => r.Cost), rows.Sum(r => r.Requests),
            By(rows, r => r.Purpose), By(rows, r => r.Model),
            By(rows.Where(r => r.UserId != Guid.Empty), r => names.GetValueOrDefault(r.UserId, "(a deleted user)")),
            cache is { In: > 0 } c ? (double)c.Read / c.In : null, editFailures, null);
    }

    public async Task<Paged<AiRequestItem>> RequestsAsync(AiRequestQuery q, CancellationToken ct)
    {
        var rows = db.AiRequests.AsNoTracking();
        if (!string.IsNullOrWhiteSpace(q.Purpose))
        {
            rows = rows.Where(r => r.Purpose == q.Purpose);
        }
        if (q.Role is { } role)
        {
            rows = rows.Where(r => r.Role == role);
        }
        if (!string.IsNullOrWhiteSpace(q.Model))
        {
            rows = rows.Where(r => r.ModelAsked == q.Model || r.ModelServed == q.Model);
        }
        if (q.Outcome is { } outcome)
        {
            rows = rows.Where(r => r.Outcome == outcome);
        }
        if (q.UserId is { } user)
        {
            rows = rows.Where(r => r.UserId == user);
        }
        if (q.RunId is { } run)
        {
            rows = rows.Where(r => r.RunId == run);
        }
        var page = await Paging.PageAsync(rows.OrderByDescending(r => r.Id), q, ct);
        var names = await NamesAsync(page.Items, ct);
        return new Paged<AiRequestItem>([.. page.Items.Select(r => Item(r, names))], page.Page, page.PageSize, page.TotalCount);
    }

    public async Task<AiRequestDetail> RequestAsync(long id, Viewer viewer, CancellationToken ct)
    {
        var r = await db.AiRequests.AsNoTracking().SingleOrDefaultAsync(x => x.Id == id, ct) ?? throw ApiException.NotFound("Request");
        var same = r.RunId is { } run
            ? await db.AiRequests.AsNoTracking().Where(x => x.RunId == run && x.Id != id).OrderBy(x => x.Id).Take(100).ToListAsync(ct)
            : r.WorkId is { } work ? await db.AiRequests.AsNoTracking().Where(x => x.WorkId == work && x.Id != id).OrderBy(x => x.Id).Take(100).ToListAsync(ct)
            : [];
        var names = await NamesAsync([r, .. same], ct);
        var withheld = r.UserId != viewer.UserId && r.Clearance > viewer.Clearance;
        return new AiRequestDetail(Item(r, names), withheld ? null : AiRequestLog.Gunzip(r.Request), withheld ? null : AiRequestLog.Gunzip(r.Response),
            r.Truncated, withheld, r.PromptVersion, r.GenerationId, r.ReasoningTokens, [.. same.Select(x => Item(x, names))]);
    }

    private async Task<Dictionary<Guid, string>> NamesAsync(IEnumerable<AiRequestEntity> rows, CancellationToken ct)
    {
        var ids = rows.Where(r => r.UserId is not null).Select(r => r.UserId!.Value).Distinct().ToList();
        return ids.Count == 0 ? [] : await db.Users.AsNoTracking().Where(u => ids.Contains(u.Id)).ToDictionaryAsync(u => u.Id, u => u.DisplayName, ct);
    }

    private static AiRequestItem Item(AiRequestEntity r, IReadOnlyDictionary<Guid, string> names) =>
        new(r.Id, r.At, r.Purpose, r.Role, r.Attempt, r.ModelAsked, r.ModelServed, r.Provider, r.Outcome, r.HttpStatus, r.DurationMs, r.PromptTokens,
            r.CompletionTokens, r.CachedTokens, r.CacheWriteTokens, r.Cost, r.WorkId, r.Error, r.UserId,
            r.UserId is { } u ? names.GetValueOrDefault(u) : null, r.ChatId, r.RunId, r.SubjectType, r.SubjectId);

    public AiModelItem ModelItem(AiModelEntity m) =>
        new(m.Id, m.Label, m.ProviderId, providers.Find(m.ProviderId) is not null, m.Model, m.Family, m.Efforts, m.DefaultEffort, m.MaxTokens,
            m.ContextTokens, m.Temperature, m.Stream, m.Tools, m.Vision, m.CacheControl, m.Zdr, m.Api, m.EditFormat, m.StrongerModelId, m.Uses,
            m.DefaultFor, m.Enabled, m.SortOrder, m.UpdatedAt);

    public AiModelOptions ModelOptions() => new(ProviderItems(), AiModels.Families, AiEfforts.All, AiUses.All);

    public async Task<AiUsageReport> UsageAsync(Guid userId, CancellationToken ct)
    {
        var today = AiBudget.Today;
        var since = today.AddDays(-30);
        var rows = await db.AiSpending.AsNoTracking().Where(s => s.UserId == userId && s.Day >= since)
            .GroupBy(s => s.Day).Select(g => new { Day = g.Key, Requests = g.Sum(s => s.Requests), Cost = g.Sum(s => s.Cost) }).ToListAsync(ct);
        var days = rows.OrderByDescending(d => d.Day).Select(d => new AiUsageDay(d.Day, d.Requests, d.Cost)).ToList();
        return new AiUsageReport(days.Where(d => d.Day == today).Sum(d => d.Cost), budget.UserLimit > 0 ? budget.UserLimit : null, AiBudget.TodayEndsAt, days);
    }

    /// <summary>
    /// <i>Test</i> (docs/25 §4.7): one short question over the model's own transport, with one tool to call. It tells whether the
    /// model answers, calls tools, and shows its thinking (at its default level), and what it costs. Logged as <c>ai.test</c>.
    /// </summary>
    public async Task<AiModelTestResult> TestAsync(Guid modelId, Guid userId, CancellationToken ct)
    {
        if (!options.CurrentValue.Usable)
        {
            throw ApiException.Conflict(AiModels.AiOff, "AI is off on this server (Ai__Enabled).");
        }
        var model = await db.AiModels.AsNoTracking().SingleOrDefaultAsync(m => m.Id == modelId, ct) ?? throw ApiException.NotFound("Model");
        var provider = providers.Find(model.ProviderId)
            ?? throw ApiException.Conflict(AiModels.ModelUnknown, $"The provider \"{model.ProviderId}\" is not in .env.");
        var choice = new AiChoice(model, provider, AiModels.EffortFor(model, null));
        var tool = new AiToolSpec("ping", "Answers pong. Call it when asked to.", new JsonObject
        {
            ["type"] = "object",
            ["properties"] = new JsonObject { ["word"] = new JsonObject { ["type"] = "string" } },
            ["required"] = new JsonArray("word"),
        });
        var prompt = new AiPrompt
        {
            System = [new AiSystemPart("You are being tested. Do exactly what you are asked, briefly.")],
            Messages = [AiMessage.User(model.Tools ? "Call the tool ping with the word \"ok\"." : "Answer with the word ok.")],
            Tools = model.Tools ? [tool] : [],
            MaxTokens = Math.Min(model.MaxTokens, Math.Max(2_000, model.Efforts.Count > 0 ? 8_000 : 200)),
        };
        var started = Clock.UtcNow;
        var result = await client.CallAsync(choice, prompt, new AiCallContext(AiPurposes.Test, UserId: userId), null, ct);
        var called = result.ToolCalls.Any(c => c.Name == "ping");
        var detail = !result.Ok ? result.Error ?? result.Outcome.ToString()
            : model.Tools && !called ? "It answered, but didn't call the tool: tool calls may not work with this model or transport."
            : model.Tools ? "It answered and called the tool."
            : $"It answered: {AiWire.Cut(result.Text.Trim(), 80)}";
        return new AiModelTestResult(result.Ok && (!model.Tools || called), result.Outcome, detail, (int)(Clock.UtcNow - started).TotalMilliseconds,
            result.Usage.Cost, result.ModelServed, called, result.Reasoning.Length > 0, result.RequestId);
    }
}
