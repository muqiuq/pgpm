namespace PGPM.Ai;

/// <summary>
/// A request that did not give a usable answer (PNMTD's): <see cref="Retryable"/> or not (HTTP 400: PGPM's own bug; an answer
/// whose budget went on thinking).
/// </summary>
public class AiRequestException(AiOutcome outcome, string message, bool retryable = true, int? status = null) : Exception(message)
{
    public AiOutcome Outcome { get; } = outcome;

    public bool Retryable { get; } = retryable;

    public int? Status { get; } = status;
}

/// <summary>The budget is spent until <see cref="Until"/> (PNMTD's; docs/25 §4.4): the global one or the user's day.</summary>
public sealed class AiBudgetExceededException(DateTime until, bool user)
    : Exception(user ? $"Your AI budget for today is spent until {until:yyyy-MM-dd HH:mm} UTC." : $"The AI budget is spent until {until:yyyy-MM-dd HH:mm} UTC.")
{
    public DateTime Until { get; } = until;

    /// <summary>The user's day limit, not the instance's budget.</summary>
    public bool User { get; } = user;
}

/// <summary>AI is off, or the model's provider is not configured.</summary>
public sealed class AiNotConfiguredException(string message) : Exception(message);
