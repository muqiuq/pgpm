namespace PGPM.Ai;

/// <summary>
/// What one model call yields, piece by piece (PLM's <c>ModelDelta</c>): text and reasoning as they are written, for showing;
/// the whole answer comes at the end as <see cref="AiCallResult"/>.
/// </summary>
public abstract record ModelDelta
{
    public sealed record Text(string Delta) : ModelDelta;

    /// <summary>The model's working, for reading.</summary>
    public sealed record Reasoning(string Delta) : ModelDelta;

    /// <summary>A tool call has begun: its name, for a step line before its arguments are complete.</summary>
    public sealed record ToolStarted(string Name) : ModelDelta;
}
