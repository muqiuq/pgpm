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

/// <summary>
/// <c>pgpm.ai(prompt, {system, model, maxTokens})</c> from an app (docs/25 P36), and a live app's <c>ev.ai.ask</c> and
/// <c>ev.ai.stream</c> (docs/30 §7.1): a prompt, or the dialogue as <see cref="Messages"/>; with <see cref="Stream"/>, the answer
/// comes as server-sent events.
/// </summary>
public sealed class AppAiRequest
{
    public Guid AppId { get; set; }

    /// <summary>One question; exactly one of it and <see cref="Messages"/>.</summary>
    public string? Prompt { get; set; }

    /// <summary>The dialogue so far, oldest first (1 to 40 messages, at most 256 KiB together with <see cref="System"/>).</summary>
    public List<AppAiMessage>? Messages { get; set; }

    public string? System { get; set; }

    /// <summary>A model's label, as an administrator named it; the default of <c>app.ai</c> when left out.</summary>
    public string? Model { get; set; }

    public int? MaxTokens { get; set; }

    /// <summary>
    /// The answer as <c>text/event-stream</c> (docs/30 §7.1): <c>data: {"delta":"…"}</c> per part, then <c>data: {"done":true,"text":"…"}</c>,
    /// or <c>data: {"error":"…","message":"…"}</c> when it fails after the first part.
    /// </summary>
    public bool Stream { get; set; }
}

/// <summary>One message of a dialogue with the AI from an app (docs/30 §7.1): the user's or the model's.</summary>
public sealed class AppAiMessage
{
    /// <summary><c>user</c> or <c>assistant</c>.</summary>
    public string Role { get; set; } = "";

    public string Text { get; set; } = "";
}

public sealed record AppAiAnswer(string Text, string Model);

/// <summary>
/// AI inside apps (docs/25 P36; PLM's <c>ai_complete</c>): only for an app with the <c>ai</c> flag the user may use, only with
/// <i>AI: Use</i>, on the user's own day limit, logged and priced as <c>app.ai</c> with the app's id. No tools, no thinking unless
/// the model has a default level. At most 120 questions per user and hour across all apps. A run app's worker waits for the whole
/// answer; a live app may have it streamed, its parts handed on as they arrive, and logged once as the completion they add up to
/// (docs/30 §7.1).
/// </summary>
public sealed class AppAi(PgpmDbContext db, AiModels models, AiClient client, AiBudget budget)
{
    public const int PerHour = 120;
    public const int MaxMessages = 40;
    public const int MaxChars = 256 * 1024;
    private static readonly ConcurrentDictionary<Guid, Queue<DateTime>> Asked = new();

    /// <summary>
    /// Asks the model. With <paramref name="onText"/>, the answer's parts are handed on as they arrive (the whole answer at once from
    /// a model that doesn't stream); everything that can refuse the question refuses before the first part.
    /// </summary>
    public async Task<AppAiAnswer> AskAsync(Viewer viewer, AppAiRequest request, Func<string, ValueTask>? onText, CancellationToken ct)
    {
        if (!viewer.Rights.Has(Area.Ai, Level.Use))
        {
            throw ApiException.MissingRight(Area.Ai, Level.Use);
        }
        var messages = request.Messages;
        var chars = (request.Prompt?.Length ?? 0) + (messages?.Sum(m => m?.Text?.Length ?? 0) ?? 0) + (request.System?.Length ?? 0);
        new ApiValidator()
            .Check((request.Prompt is not null) != (messages is not null), "prompt", "Exactly one of prompt and messages.")
            .Check(request.Prompt is null || !string.IsNullOrWhiteSpace(request.Prompt), "prompt", "A prompt.")
            .Check(messages is null || messages.Count is >= 1 and <= MaxMessages, "messages", $"1 to {MaxMessages} messages.")
            .Check(messages is null || messages.All(m => m is { Role: "user" or "assistant" } && !string.IsNullOrWhiteSpace(m.Text)), "messages",
                "Each message a role (user or assistant) and a text.")
            .Check(chars <= MaxChars, request.Prompt is null ? "messages" : "prompt", "Prompt or messages and system together at most 256 Ki characters.")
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
        var handedOn = false;
        Func<ModelDelta, ValueTask>? onDelta = onText is null ? null : async delta =>
        {
            if (delta is ModelDelta.Text { Delta.Length: > 0 } text)
            {
                handedOn = true;
                await onText(text.Delta);
            }
        };
        var result = await client.CallAsync(choice, new AiPrompt
        {
            System = request.System is { Length: > 0 } system ? [new AiSystemPart(system)] : [],
            Messages = messages is null
                ? [AiMessage.User(request.Prompt!)]
                : [.. messages.Select(m => m.Role == "assistant" ? AiMessage.Assistant(m.Text) : AiMessage.User(m.Text))],
            MaxTokens = request.MaxTokens is { } max ? Math.Min(max, choice.Model.MaxTokens) : null,
        }, new AiCallContext(AiPurposes.AppAi, viewer.UserId, SubjectType: "app", SubjectId: app.Id, Clearance: viewer.Clearance), onDelta, ct);
        if (!result.Ok)
        {
            throw new ApiException(StatusCodes.Status502BadGateway, "ai_failed", result.Error ?? "The model didn't answer.");
        }
        if (onText is not null && !handedOn && result.Text.Length > 0)
        {
            await onText(result.Text);
        }
        return new AppAiAnswer(result.Text, choice.Model.Label);
    }
}
