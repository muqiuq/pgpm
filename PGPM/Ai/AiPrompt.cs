using System.Text.Json.Nodes;

namespace PGPM.Ai;

/// <summary>
/// One call's prompt, the same for both transports (docs/25 §9.7): the system parts (a part with <see cref="AiSystemPart.Cache"/>
/// ends a cached prefix, docs/25 §9.6), the conversation, the tools. The transport turns it into its own payload.
/// </summary>
public sealed class AiPrompt
{
    public required IReadOnlyList<AiSystemPart> System { get; init; }

    public required IReadOnlyList<AiMessage> Messages { get; init; }

    /// <summary>Byte-identical in every request of a session (docs/25 §9.3): the cache depends on it.</summary>
    public IReadOnlyList<AiToolSpec> Tools { get; init; } = [];

    /// <summary>OpenRouter's <c>openrouter:apply_patch</c> (Responses only, <c>edit_format = patch</c>).</summary>
    public bool PatchTool { get; init; }

    /// <summary><c>auto</c>, or <c>none</c> for the closing summary at the cap (docs/25 §9.5).</summary>
    public string ToolChoice { get; init; } = "auto";

    public bool ParallelToolCalls { get; init; } = true;

    /// <summary>OpenRouter keeps a session on one provider, so that its cache stays warm (docs/25 §9.6): the chat's id.</summary>
    public string? SessionId { get; init; }

    /// <summary>Instead of the model's own.</summary>
    public int? MaxTokens { get; init; }
}

public sealed record AiSystemPart(string Text, bool Cache = false);

public sealed record AiToolSpec(string Name, string Description, JsonObject Parameters);

/// <summary>A picture for a model that sees images: a PNG or JPEG, base64.</summary>
public sealed record AiImage(string MediaType, string Base64)
{
    public string DataUrl => $"data:{MediaType};base64,{Base64}";
}

/// <summary>
/// A tool call as the model made it: a function (<see cref="Kind"/> <c>function</c>, <see cref="Arguments"/> its JSON), or
/// OpenRouter's apply_patch (<c>apply_patch</c>, <see cref="Arguments"/> the operation's JSON).
/// </summary>
public sealed record AiToolCall(string Id, string Name, string Arguments, string Kind = "function")
{
    public const string ApplyPatch = "apply_patch";
}

/// <summary>
/// One message: the user's (text, pictures), the model's (text, tool calls, and its transport's own form for the turn's replay,
/// reasoning details and items included), or a tool's result (text, pictures; an apply_patch result's status).
/// </summary>
public sealed class AiMessage
{
    public required string Role { get; init; }

    public string? Text { get; init; }

    public IReadOnlyList<AiImage> Images { get; init; } = [];

    public IReadOnlyList<AiToolCall> ToolCalls { get; init; } = [];

    public string? ToolCallId { get; init; }

    public string? ToolName { get; init; }

    /// <summary><c>function</c> or <c>apply_patch</c>: how a tool result answers its call.</summary>
    public string ToolKind { get; init; } = "function";

    /// <summary>An apply_patch result: <c>completed</c> or <c>failed</c>.</summary>
    public string? ToolStatus { get; init; }

    /// <summary>The model's message as its transport gave it, replayed as it is within the turn (docs/25 §9.6).</summary>
    public JsonNode? Native { get; init; }

    public AiApi? NativeApi { get; init; }

    /// <summary>A cache breakpoint after this message (Anthropic): the end of the stable part of a conversation.</summary>
    public bool Cache { get; init; }

    public static AiMessage User(string text, IReadOnlyList<AiImage>? images = null, bool cache = false) =>
        new() { Role = "user", Text = text, Images = images ?? [], Cache = cache };

    public static AiMessage Assistant(string? text, IReadOnlyList<AiToolCall>? calls = null, JsonNode? native = null, AiApi? api = null) =>
        new() { Role = "assistant", Text = text, ToolCalls = calls ?? [], Native = native, NativeApi = api };

    public static AiMessage ToolResult(AiToolCall call, string text, IReadOnlyList<AiImage>? images = null, string? status = null) =>
        new()
        {
            Role = "tool", ToolCallId = call.Id, ToolName = call.Name, Text = text, Images = images ?? [], ToolKind = call.Kind,
            ToolStatus = status,
        };
}

/// <summary>The model, its provider and the thinking level of one call.</summary>
public sealed record AiChoice(AiModelEntity Model, AiProvider Provider, string? Effort);

/// <summary>What a call is about, for the request log (docs/25 §4.3).</summary>
public sealed record AiCallContext(string Purpose, Guid? UserId = null, Guid? ChatId = null, Guid? RunId = null, string? SubjectType = null,
    Guid? SubjectId = null, short Clearance = 1, string? PromptVersion = null, int Attempt = 1);

/// <summary>Tokens of one call: in, out, thinking, read from and written to the provider's cache; the cost where the provider says it.</summary>
public sealed record AiUsage(int In, int Out, int Reasoning, int CacheRead, int CacheWrite, decimal? Cost)
{
    public static readonly AiUsage None = new(0, 0, 0, 0, 0, null);
}

/// <summary>
/// One call's answer (docs/25 §4.2): its outcome; text, reasoning and tool calls; the model's message in its transport's form
/// (<see cref="Native"/>) for the turn's replay; the usage and the log entry.
/// </summary>
public sealed record AiCallResult(AiOutcome Outcome, string Text, string Reasoning, IReadOnlyList<AiToolCall> ToolCalls, string? FinishReason,
    AiUsage Usage, long? RequestId, string? ModelServed, string? Error, JsonNode? Native, AiApi Api, int? HttpStatus = null)
{
    public bool Ok => Outcome == AiOutcome.Ok;
}
