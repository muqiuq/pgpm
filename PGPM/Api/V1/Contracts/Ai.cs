using PGPM.Ai;

namespace PGPM.Api.V1.Contracts;

/// <summary>A provider of <c>.env</c> as the <i>Settings</i> tab shows it: never its key, only whether one is set.</summary>
public sealed record AiProviderItem(string Id, string Label, string BaseUrl, bool KeySet, bool IsOpenRouter);

/// <summary>The instance's budget this period (PNMTD's <c>AiBudgetStatus</c>).</summary>
public sealed record AiBudgetStatus(decimal Usd, string Period, string PeriodKey, decimal Spent, double? Share, DateTime PeriodEndsAt);

public sealed record AiSpendingRow(string Name, int Requests, decimal Cost);

/// <summary>Today and the last 30 days (PNMTD's <c>AiSpendingSummary</c> plus users and the cache, docs/25 §4.7).</summary>
public sealed record AiSpendingSummary(decimal Today, int RequestsToday, decimal Last30Days, int Requests30Days, IReadOnlyList<AiSpendingRow> ByPurpose,
    IReadOnlyList<AiSpendingRow> ByModel, IReadOnlyList<AiSpendingRow> ByUser, double? CacheHitRate, int EditFailures30Days, double? CleanRunShare);

/// <summary><i>Administration → AI → Settings</i> (PNMTD's <c>AiStatus</c>, docs/25 §4.7).</summary>
public sealed record AiStatus(bool Enabled, IReadOnlyList<AiProviderItem> Providers, int Models, string DataCollection, int LogEntries,
    decimal UserDailyUsd, int RunsPerHour, int MaxRounds, decimal RunUsd, int RunsPerUser, int MaxClearance, int ChatDays,
    IReadOnlyList<string> Warnings, AiBudgetStatus Budget, AiSpendingSummary Spending);

/// <summary>A row of the request log (PNMTD's <c>AiRequestItem</c>, plus who, which run and chat, what about).</summary>
public sealed record AiRequestItem(long Id, DateTime At, string Purpose, AiRole Role, int Attempt, string ModelAsked, string? ModelServed, string? Provider,
    AiOutcome Outcome, int? HttpStatus, int DurationMs, int? PromptTokens, int? CompletionTokens, int? CachedTokens, int? CacheWriteTokens, decimal? Cost,
    Guid? WorkId, string? Error, Guid? UserId, string? UserName, Guid? ChatId, Guid? RunId, string? SubjectType, Guid? SubjectId);

/// <summary>
/// One request with what was sent and answered (PNMTD's <c>AiRequestDetail</c>): <see cref="Withheld"/> for another user's request
/// with a higher clearance than the viewer's (docs/25 §4.3), whose bodies are kept back.
/// </summary>
public sealed record AiRequestDetail(AiRequestItem Item, string? Request, string? Response, bool Truncated, bool Withheld, string? PromptVersion,
    string? GenerationId, int? ReasoningTokens, IReadOnlyList<AiRequestItem> SameRun);

public sealed class AiRequestQuery : PageQuery
{
    public string? Purpose { get; set; }

    public AiRole? Role { get; set; }

    public string? Model { get; set; }

    public AiOutcome? Outcome { get; set; }

    public Guid? UserId { get; set; }

    public Guid? RunId { get; set; }
}

/// <summary>A model as administrators see and write it (docs/25 §4.1).</summary>
public sealed record AiModelItem(Guid Id, string Label, string ProviderId, bool ProviderFound, string Model, string Family, IReadOnlyList<string> Efforts,
    string? DefaultEffort, int MaxTokens, int? ContextTokens, decimal? Temperature, bool Stream, bool Tools, bool Vision, bool CacheControl, bool Zdr,
    AiApi Api, AiEditFormat EditFormat, Guid? StrongerModelId, IReadOnlyList<string> Uses, IReadOnlyList<string> DefaultFor, bool Enabled, int SortOrder,
    DateTime UpdatedAt);

/// <summary>What the <i>Models</i> tab's form offers: the providers, families, levels and uses.</summary>
public sealed record AiModelOptions(IReadOnlyList<AiProviderItem> Providers, IReadOnlyList<string> Families, IReadOnlyList<string> Efforts,
    IReadOnlyList<string> Uses);

/// <summary>A model as a user picks it (docs/25 §4.1): never its provider's address or key.</summary>
public sealed record AiModelChoiceItem(Guid Id, string Label, IReadOnlyList<string> Efforts, string? DefaultEffort, bool Vision, bool IsDefault);

/// <summary>
/// <i>Test</i> on the <i>Models</i> tab (docs/25 §4.7, PNMTD's Debug → Test the AI): whether the model answered over its transport,
/// called the tool it was asked to, and showed its thinking.
/// </summary>
public sealed record AiModelTestResult(bool Ok, AiOutcome Outcome, string Detail, int DurationMs, decimal? Cost, string? ModelServed, bool ToolCall,
    bool Reasoning, long? RequestId);

public sealed record AiUsageDay(DateOnly Day, int Requests, decimal Cost);

/// <summary>One's own AI usage (docs/25 §4.4, Account → AI usage): today against the day's limit, and the last 31 days.</summary>
public sealed record AiUsageReport(decimal Today, decimal? DayLimit, DateTime TodayEndsAt, IReadOnlyList<AiUsageDay> Days);
