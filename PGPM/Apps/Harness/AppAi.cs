using System.Collections.Concurrent;
using Microsoft.EntityFrameworkCore;
using PGPM.Ai;
using PGPM.Api;
using PGPM.Auth.Rights;
using PGPM.Data;
using PGPM.Items;
using PGPM.Lib.Helper;
using PGPM.Sharing;

namespace PGPM.Apps.Harness;

/// <summary><c>pgpm.ai(prompt, {system, model, maxTokens})</c> from an app (docs/25 P36).</summary>
public sealed class AppAiRequest
{
    public Guid AppId { get; set; }

    public string Prompt { get; set; } = "";

    public string? System { get; set; }

    /// <summary>A model's label, as an administrator named it; the default of <c>app.ai</c> when left out.</summary>
    public string? Model { get; set; }

    public int? MaxTokens { get; set; }
}

public sealed record AppAiAnswer(string Text, string Model);

/// <summary>
/// AI inside apps (docs/25 P36; PLM's <c>ai_complete</c>): only for an app with the <c>ai</c> flag the user may use, only with
/// <i>AI: Use</i>, on the user's own day limit, logged and priced as <c>app.ai</c> with the app's id. No tools, not streamed by the
/// caller (the worker waits synchronously), no thinking unless the model has a default level. At most 120 questions per user and
/// hour across all apps.
/// </summary>
public sealed class AppAi(PgpmDbContext db, AiModels models, AiClient client, AiBudget budget)
{
    public const int PerHour = 120;
    private static readonly ConcurrentDictionary<Guid, Queue<DateTime>> Asked = new();

    public async Task<AppAiAnswer> AskAsync(Viewer viewer, AppAiRequest request, CancellationToken ct)
    {
        if (!viewer.Rights.Has(Area.Ai, Level.Use))
        {
            throw ApiException.MissingRight(Area.Ai, Level.Use);
        }
        new ApiValidator()
            .Check(!string.IsNullOrWhiteSpace(request.Prompt), "prompt", "A prompt.")
            .Check(request.Prompt.Length + (request.System?.Length ?? 0) <= 256 * 1024, "prompt", "Prompt and system together at most 256 Ki characters.")
            .Check(request.MaxTokens is null or >= 1 and <= 32_000, "maxTokens", "1 to 32,000.")
            .ThrowIfInvalid();
        await new AccessService(db).RequireAppAsync(viewer, request.AppId, ItemAccess.Read, ct);
        var app = await db.Apps.AsNoTracking().SingleAsync(a => a.Id == request.AppId, ct);
        if (!app.Ai)
        {
            throw ApiException.Forbidden("This app may not ask the AI: its owner switches that on.");
        }
        var hour = Asked.GetOrAdd(viewer.UserId, _ => new Queue<DateTime>());
        lock (hour)
        {
            while (hour.Count > 0 && hour.Peek() < Clock.UtcNow.AddHours(-1))
            {
                hour.Dequeue();
            }
            if (hour.Count >= PerHour)
            {
                throw new ApiException(StatusCodes.Status429TooManyRequests, ApiErrorCodes.RateLimited, "Too many AI questions this hour.");
            }
            hour.Enqueue(Clock.UtcNow);
        }
        Guid? modelId = null;
        if (request.Model is { Length: > 0 } label)
        {
            var offered = await models.ForUseAsync(AiUses.AppAi, ct);
            modelId = offered.FirstOrDefault(m => string.Equals(m.Label, label, StringComparison.OrdinalIgnoreCase))?.Id
                ?? throw ApiException.Invalid("model", $"Offered for apps: {string.Join(", ", offered.Select(m => m.Label))}.");
        }
        AiChoice choice;
        try
        {
            choice = await models.ResolveAsync(modelId, AiUses.AppAi, null, ct);
        }
        catch (ApiException e) when (e.Code is AiModels.AiOff or AiModels.ModelUnknown)
        {
            throw new ApiException(StatusCodes.Status503ServiceUnavailable, "ai_not_configured", e.Message);
        }
        try
        {
            await budget.EnsureAvailableAsync(viewer.UserId, ct);
        }
        catch (AiBudgetExceededException e)
        {
            throw new ApiException(StatusCodes.Status429TooManyRequests, e.User ? "ai_user_budget_exhausted" : "ai_budget_exhausted", e.Message);
        }
        var result = await client.CallAsync(choice, new AiPrompt
        {
            System = request.System is { Length: > 0 } system ? [new AiSystemPart(system)] : [],
            Messages = [AiMessage.User(request.Prompt)],
            MaxTokens = request.MaxTokens is { } max ? Math.Min(max, choice.Model.MaxTokens) : null,
        }, new AiCallContext(AiPurposes.AppAi, viewer.UserId, SubjectType: "app", SubjectId: app.Id, Clearance: viewer.Clearance), null, ct);
        if (!result.Ok)
        {
            throw new ApiException(StatusCodes.Status502BadGateway, "ai_failed", result.Error ?? "The model didn't answer.");
        }
        return new AppAiAnswer(result.Text, choice.Model.Label);
    }
}
