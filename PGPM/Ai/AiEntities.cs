using System.Text.Json.Serialization;
using PGPM.Audit;

namespace PGPM.Ai;

/// <summary>Which model a request went to (PNMTD's <c>AiRole</c>): every chat call is <see cref="Main"/>.</summary>
public enum AiRole
{
    [JsonStringEnumMemberName("main")] Main,
    [JsonStringEnumMemberName("verify")] Verify,
    [JsonStringEnumMemberName("guard")] Guard,
}

/// <summary>
/// How a request ended (PNMTD's <c>AiOutcome</c>, docs/25 §4.5): <see cref="Stopped"/> is the user's Stop (its tokens still
/// count), <see cref="Length"/> an answer whose budget went on thinking (retrying doesn't help).
/// </summary>
public enum AiOutcome
{
    [JsonStringEnumMemberName("ok")] Ok,
    [JsonStringEnumMemberName("http_error")] HttpError,
    [JsonStringEnumMemberName("timeout")] Timeout,
    [JsonStringEnumMemberName("connect_error")] ConnectError,
    [JsonStringEnumMemberName("invalid_output")] InvalidOutput,
    [JsonStringEnumMemberName("blocked_by_guard")] BlockedByGuard,
    [JsonStringEnumMemberName("stopped")] Stopped,
    [JsonStringEnumMemberName("length")] Length,
}

/// <summary>The transport a model is called over (docs/25 §9.7, D-N5).</summary>
public enum AiApi
{
    /// <summary>Chat Completions: every OpenAI-compatible server.</summary>
    [JsonStringEnumMemberName("chat")] Chat,

    /// <summary>OpenRouter's Responses API: images inside tool results, <c>apply_patch</c>.</summary>
    [JsonStringEnumMemberName("responses")] Responses,
}

/// <summary>How a model changes code (docs/25 §9.3.1): <c>edit_code</c>, or OpenRouter's <c>apply_patch</c> (Responses only).</summary>
public enum AiEditFormat
{
    [JsonStringEnumMemberName("replace")] Replace,
    [JsonStringEnumMemberName("patch")] Patch,
}

/// <summary>
/// A model an administrator offers (docs/25 §4.1, <c>ai_models</c>): which provider of <c>.env</c> serves it, under which name,
/// with which thinking levels and settings, and what it may be picked for. Never a key.
/// </summary>
[Audited]
public sealed class AiModelEntity
{
    public Guid Id { get; set; }

    public string Label { get; set; } = "";

    /// <summary>An id of <see cref="AiOptions"/>' providers (<c>default</c> for <c>Ai__BaseUrl</c>/<c>Ai__ApiKey</c>).</summary>
    public string ProviderId { get; set; } = AiProviderList.DefaultId;

    /// <summary>The provider's name of the model: <c>anthropic/claude-sonnet-4.5</c>.</summary>
    public string Model { get; set; } = "";

    /// <summary>The profile of docs/25 §9.8: <c>anthropic, openai, google, deepseek, qwen, other</c>.</summary>
    public string Family { get; set; } = "other";

    /// <summary>The thinking levels offered (<see cref="AiEfforts.All"/>); empty: no <c>reasoning</c> is sent.</summary>
    public List<string> Efforts { get; set; } = [];

    public string? DefaultEffort { get; set; }

    /// <summary>Per answer, thinking included.</summary>
    public int MaxTokens { get; set; } = 16_000;

    public int? ContextTokens { get; set; }

    /// <summary>Null: not sent (reasoning models).</summary>
    public decimal? Temperature { get; set; }

    public bool Stream { get; set; } = true;

    public bool Tools { get; set; } = true;

    public bool Vision { get; set; }

    public bool CacheControl { get; set; }

    public bool Zdr { get; set; }

    public AiApi Api { get; set; } = AiApi.Chat;

    public AiEditFormat EditFormat { get; set; } = AiEditFormat.Replace;

    /// <summary>Where <i>Try a stronger model</i> goes (docs/25 §9.5).</summary>
    public Guid? StrongerModelId { get; set; }

    /// <summary>What it may be picked for (<see cref="AiUses"/>).</summary>
    public List<string> Uses { get; set; } = [];

    /// <summary>The uses it is the default for: one model per use.</summary>
    public List<string> DefaultFor { get; set; } = [];

    public bool Enabled { get; set; } = true;

    public int SortOrder { get; set; }

    [AuditIgnore]
    public DateTime CreatedAt { get; set; }

    [AuditIgnore]
    public DateTime UpdatedAt { get; set; }
}

/// <summary>The thinking levels (OpenRouter's <c>reasoning.effort</c>).</summary>
public static class AiEfforts
{
    public static readonly IReadOnlyList<string> All = ["none", "minimal", "low", "medium", "high", "xhigh"];

    /// <summary>The level above <paramref name="effort"/> among <paramref name="offered"/> (the ladder, docs/25 §9.5), or null.</summary>
    public static string? Above(string? effort, IReadOnlyList<string> offered)
    {
        var ordered = All.Where(offered.Contains).ToList();
        var at = effort is null ? -1 : ordered.IndexOf(effort);
        return at >= 0 && at + 1 < ordered.Count ? ordered[at + 1] : null;
    }
}

/// <summary>What a model may be used for: each AI feature names its own.</summary>
public static class AiUses
{
    /// <summary>The chat that builds apps (docs/25 P35).</summary>
    public const string AppChat = "app.chat";

    /// <summary><c>pgpm.ai()</c> inside an app (docs/25 P36).</summary>
    public const string AppAi = "app.ai";

    public static readonly IReadOnlyList<string> All = [AppChat, AppAi];
}

/// <summary>The purposes of the request log (docs/25 §4.3).</summary>
public static class AiPurposes
{
    public const string AppChat = "app.chat";
    public const string AppTitle = "app.title";
    public const string AppAi = "app.ai";
    public const string Test = "ai.test";
}

/// <summary>
/// One HTTP request to a model (PNMTD's <c>ai_requests</c>, docs/25 §4.3), whatever its outcome: the raw request and the answer
/// it added up to, gzipped and cut at 1 MiB each; PGPM adds who asked, in which chat and run, about what, and with which
/// clearance. The newest <c>Ai:LogEntries</c> are kept.
/// </summary>
[NotAudited("the AI's request log")]
public sealed class AiRequestEntity
{
    public long Id { get; set; }

    public DateTime At { get; set; }

    public Guid? WorkId { get; set; }

    public string Purpose { get; set; } = "";

    public AiRole Role { get; set; }

    public int Attempt { get; set; } = 1;

    public string ModelAsked { get; set; } = "";

    public string? ModelServed { get; set; }

    public string? Provider { get; set; }

    public string? GenerationId { get; set; }

    public string? PromptVersion { get; set; }

    public byte[] Request { get; set; } = [];

    public byte[]? Response { get; set; }

    public bool Truncated { get; set; }

    public int? HttpStatus { get; set; }

    public AiOutcome Outcome { get; set; }

    public string? Error { get; set; }

    public int DurationMs { get; set; }

    public int? PromptTokens { get; set; }

    public int? CompletionTokens { get; set; }

    public int? ReasoningTokens { get; set; }

    public int? CachedTokens { get; set; }

    public int? CacheWriteTokens { get; set; }

    public decimal? Cost { get; set; }

    public Guid? UserId { get; set; }

    public Guid? ChatId { get; set; }

    public Guid? RunId { get; set; }

    public string? SubjectType { get; set; }

    public Guid? SubjectId { get; set; }

    /// <summary>The caller's clearance (1–3): the bodies are withheld from viewers below it (doc 14).</summary>
    public short Clearance { get; set; } = 1;
}

/// <summary>Spending per local day, purpose, model and user (PNMTD's <c>ai_spending</c> plus the user, docs/25 §4.4); no user: <see cref="Guid.Empty"/>.</summary>
[NotAudited("the AI's spending")]
public sealed class AiSpendingEntity
{
    public DateOnly Day { get; set; }

    public string Purpose { get; set; } = "";

    public string Model { get; set; } = "";

    public Guid UserId { get; set; }

    public int Requests { get; set; }

    public decimal Cost { get; set; }
}

/// <summary>Which budget thresholds of a period were reported (PNMTD's <c>ai_budget_state</c>): each once.</summary>
[NotAudited("the AI's spending")]
public sealed class AiBudgetStateEntity
{
    public string Period { get; set; } = "";

    public bool Notified80 { get; set; }

    public bool Notified90 { get; set; }

    public bool Notified100 { get; set; }
}

/// <summary>
/// A chat of one user about one subject (docs/25 §9.9, <c>ai_chats</c>): an app. Server-only and its user's alone: it holds what
/// the AI saw of their data. <see cref="Notes"/> are the build notes the next turn starts from.
/// </summary>
[NotAudited("a user's own chat")]
public sealed class AiChatEntity
{
    public Guid Id { get; set; }

    public Guid UserId { get; set; }

    public string SubjectType { get; set; } = "app";

    public Guid SubjectId { get; set; }

    public string? Title { get; set; }

    public Guid? ModelId { get; set; }

    public string? Effort { get; set; }

    /// <summary>The earlier turns condensed (docs/25 §9.6): requests, answers, one line per change.</summary>
    public string? Notes { get; set; }

    public DateTime CreatedAt { get; set; }

    public DateTime UpdatedAt { get; set; }

    public DateTime? DeletedAt { get; set; }
}

/// <summary>
/// One message of a chat (docs/25 §9.9): the user's, the model's (with its tool calls and, for the turn's replay, its native
/// form and reasoning details), or a tool's result. Reasoning text is shown, never sent back.
/// </summary>
[NotAudited("a user's own chat")]
public sealed class AiChatMessageEntity
{
    public Guid Id { get; set; }

    public Guid ChatId { get; set; }

    public int Seq { get; set; }

    /// <summary>The user message that opened the turn has the turn's number; everything in the turn shares it.</summary>
    public int Turn { get; set; }

    /// <summary><c>user</c>, <c>assistant</c>, <c>tool</c>.</summary>
    public string Role { get; set; } = "user";

    public string? Content { get; set; }

    public string? Reasoning { get; set; }

    /// <summary>jsonb: the transport's own form of an assistant message, replayed within its turn (docs/25 §9.6).</summary>
    public string? Native { get; set; }

    /// <summary><c>chat</c> or <c>responses</c>: which transport <see cref="Native"/> is for.</summary>
    public string? NativeApi { get; set; }

    /// <summary>jsonb: <c>[{id, name, arguments, kind}]</c>.</summary>
    public string? ToolCalls { get; set; }

    public string? ToolCallId { get; set; }

    public string? ToolName { get; set; }

    /// <summary>The app version a code change of this message made.</summary>
    public int? Version { get; set; }

    /// <summary>jsonb: the checks of a code change (docs/25 §9.4), for the chat's step line.</summary>
    public string? Checks { get; set; }

    public bool Stopped { get; set; }

    public string? Error { get; set; }

    public List<long> RequestIds { get; set; } = [];

    public int TokensIn { get; set; }

    public int TokensOut { get; set; }

    public decimal Cost { get; set; }

    public DateTime CreatedAt { get; set; }
}
