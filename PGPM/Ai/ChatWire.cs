using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace PGPM.Ai;

/// <summary>A transport's request and answer (docs/25 §9.7): the payload of a call, and a reader that folds the answer.</summary>
internal interface IAiWire
{
    AiApi Api { get; }

    string Url(AiProvider provider);

    JsonObject Build(AiChoice choice, AiPrompt prompt, AiOptions options, bool stream);

    IAiReader Reader(string label);
}

/// <summary>Reads one answer: streamed events one by one, or a whole body, then <see cref="End"/>.</summary>
internal interface IAiReader
{
    IEnumerable<ModelDelta> Read(string data);

    void ReadWhole(string body);

    /// <summary>The answer is over; one that stops without its end was cut off (an <see cref="AiWireException"/>).</summary>
    AiAnswer End(bool done);
}

/// <summary>A whole answer: what the harness works with, the model's message in its transport's form, and what the log keeps.</summary>
internal sealed record AiAnswer(string Text, string Reasoning, List<AiToolCall> Calls, string? Finish, AiUsage Usage, string? ModelServed,
    string? Provider, string? GenerationId, JsonNode Native, JsonNode Logged);

/// <summary>An answer the provider broke off, or one that isn't what the transport says it is.</summary>
internal sealed class AiWireException(AiOutcome outcome, string message) : Exception(message)
{
    public AiOutcome Outcome { get; } = outcome;
}

/// <summary>Shared pieces of both transports.</summary>
internal static class AiWire
{
    public const int WordsLength = 400;

    /// <summary>OpenRouter's provider preferences (PNMTD's, docs/25 §9.7).</summary>
    public static JsonObject? ProviderPreferences(AiChoice choice, AiOptions options)
    {
        if (!choice.Provider.IsOpenRouter)
        {
            return null;
        }
        // allow_fallbacks: when the first provider fails or is down, OpenRouter tries the next one (within the rules here).
        var prefs = new JsonObject
        {
            ["allow_fallbacks"] = true, ["require_parameters"] = true, ["data_collection"] = options.DataCollection,
        };
        if (choice.Model.Zdr)
        {
            prefs["zdr"] = true;
        }
        return prefs;
    }

    /// <summary>What went wrong, in the provider's words (PLM's <c>Words</c>): <c>error.message</c>, <c>error</c>, <c>detail</c>.</summary>
    public static string? Words(string? body)
    {
        if (string.IsNullOrWhiteSpace(body))
        {
            return null;
        }
        try
        {
            using var doc = JsonDocument.Parse(body);
            return Words(doc.RootElement);
        }
        catch (JsonException)
        {
            return Cut(body.Trim(), 300);
        }
    }

    public static string? Words(JsonElement envelope)
    {
        if (envelope.ValueKind != JsonValueKind.Object)
        {
            return null;
        }
        var error = envelope.TryGetProperty("error", out var given) ? given : default;
        var said = new[]
        {
            error.ValueKind == JsonValueKind.Object ? Str(error, "message") : null,
            error.ValueKind == JsonValueKind.String ? error.GetString() : null,
            Str(envelope, "detail"),
            Str(envelope, "message"),
        }.FirstOrDefault(w => !string.IsNullOrWhiteSpace(w))?.Trim();
        return said is null ? null : Cut(said, WordsLength);
    }

    public static string Cut(string text, int length) =>
        text.Length <= length ? text : text[..(char.IsHighSurrogate(text[length - 1]) ? length - 1 : length)];

    public static string? Str(JsonElement holder, string property) =>
        holder.ValueKind == JsonValueKind.Object && holder.TryGetProperty(property, out var value) && value.ValueKind == JsonValueKind.String
            ? value.GetString()
            : null;

    public static int? Int(JsonElement holder, params string[] path)
    {
        var value = holder;
        foreach (var step in path)
        {
            if (value.ValueKind != JsonValueKind.Object || !value.TryGetProperty(step, out value))
            {
                return null;
            }
        }
        return value.ValueKind == JsonValueKind.Number && value.TryGetInt32(out var count) ? count : null;
    }

    public static decimal? Dec(JsonElement holder, string property) =>
        holder.ValueKind == JsonValueKind.Object && holder.TryGetProperty(property, out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetDecimal(out var d)
            ? d
            : null;

    public static JsonDocument? Parse(string? json)
    {
        if (string.IsNullOrEmpty(json))
        {
            return null;
        }
        try
        {
            return JsonDocument.Parse(json);
        }
        catch (JsonException)
        {
            return null;
        }
    }
}

/// <summary>
/// Chat Completions (docs/25 §9.7; PLM's <c>ChatPayload</c> and <c>ModelChunks</c>, Cookie's reasoning details): the payload in
/// a cache-stable order, and the stream folded — text, reasoning in the shapes the providers use, reasoning details merged by
/// index for the replay, tool calls assembled by index, usage with cost and cache tokens, an error chunk after a 200.
/// </summary>
internal sealed class ChatWire : IAiWire
{
    public static readonly ChatWire Instance = new();

    public AiApi Api => AiApi.Chat;

    public string Url(AiProvider provider) => provider.ChatUrl;

    public JsonObject Build(AiChoice choice, AiPrompt prompt, AiOptions options, bool stream)
    {
        var m = choice.Model;
        var body = new JsonObject { ["model"] = m.Model };
        if (m.Temperature is { } t)
        {
            body["temperature"] = t;
        }
        body["max_tokens"] = prompt.MaxTokens ?? m.MaxTokens;
        body["messages"] = Messages(prompt, m.CacheControl);
        if (prompt.Tools.Count > 0 && m.Tools)
        {
            body["tools"] = new JsonArray(prompt.Tools.Select(ToolJson).ToArray<JsonNode?>());
            // Only what differs from the defaults (auto, parallel): with OpenRouter's require_parameters every parameter sent
            // must be supported, and some providers (Google's) take neither.
            if (prompt.ToolChoice is { } toolChoice && toolChoice != "auto")
            {
                body["tool_choice"] = toolChoice;
            }
            if (!prompt.ParallelToolCalls)
            {
                body["parallel_tool_calls"] = false;
            }
        }
        if (choice.Effort is { } effort && m.Efforts.Contains(effort))
        {
            body["reasoning"] = new JsonObject { ["effort"] = effort };
        }
        if (stream)
        {
            body["stream"] = true;
            body["stream_options"] = new JsonObject { ["include_usage"] = true };
        }
        if (AiWire.ProviderPreferences(choice, options) is { } prefs)
        {
            body["provider"] = prefs;
        }
        return body;
    }

    private static JsonObject ToolJson(AiToolSpec t) => new()
    {
        ["type"] = "function",
        ["function"] = new JsonObject { ["name"] = t.Name, ["description"] = t.Description, ["parameters"] = t.Parameters.DeepClone() },
    };

    private static JsonArray Messages(AiPrompt prompt, bool cacheControl)
    {
        var list = new JsonArray();
        if (prompt.System.Count > 0)
        {
            if (cacheControl)
            {
                var parts = new JsonArray();
                foreach (var part in prompt.System)
                {
                    var p = new JsonObject { ["type"] = "text", ["text"] = part.Text };
                    if (part.Cache)
                    {
                        p["cache_control"] = new JsonObject { ["type"] = "ephemeral" };
                    }
                    parts.Add(p);
                }
                list.Add(new JsonObject { ["role"] = "system", ["content"] = parts });
            }
            else
            {
                list.Add(new JsonObject { ["role"] = "system", ["content"] = string.Join("\n\n", prompt.System.Select(s => s.Text)) });
            }
        }
        foreach (var message in prompt.Messages)
        {
            switch (message.Role)
            {
                case "user":
                    list.Add(new JsonObject { ["role"] = "user", ["content"] = Content(message.Text, message.Images, cacheControl && message.Cache) });
                    break;
                case "assistant" when message.Native is JsonObject native && message.NativeApi == AiApi.Chat:
                    list.Add(native.DeepClone());
                    break;
                case "assistant":
                    var a = new JsonObject { ["role"] = "assistant", ["content"] = message.Text ?? "" };
                    if (message.ToolCalls.Count > 0)
                    {
                        a["tool_calls"] = new JsonArray(message.ToolCalls.Select(c => (JsonNode?)new JsonObject
                        {
                            ["id"] = c.Id,
                            ["type"] = "function",
                            ["function"] = new JsonObject { ["name"] = c.Name, ["arguments"] = c.Arguments },
                        }).ToArray());
                    }
                    list.Add(a);
                    break;
                case "tool":
                    list.Add(new JsonObject
                    {
                        ["role"] = "tool", ["tool_call_id"] = message.ToolCallId, ["name"] = message.ToolName,
                        ["content"] = message.Text ?? "",
                    });
                    // Chat Completions takes pictures in user messages only (docs/25 §9.4 layer 7).
                    if (message.Images.Count > 0)
                    {
                        list.Add(new JsonObject
                        {
                            ["role"] = "user",
                            ["content"] = Content($"The picture {message.ToolName} took, as drawn.", message.Images, false),
                        });
                    }
                    break;
            }
        }
        return list;
    }

    private static JsonNode Content(string? text, IReadOnlyList<AiImage> images, bool cache)
    {
        if (images.Count == 0 && !cache)
        {
            return JsonValue.Create(text ?? "")!;
        }
        var parts = new JsonArray();
        var t = new JsonObject { ["type"] = "text", ["text"] = text ?? "" };
        if (cache)
        {
            t["cache_control"] = new JsonObject { ["type"] = "ephemeral" };
        }
        parts.Add(t);
        foreach (var image in images)
        {
            parts.Add(new JsonObject { ["type"] = "image_url", ["image_url"] = new JsonObject { ["url"] = image.DataUrl } });
        }
        return parts;
    }

    public IAiReader Reader(string label) => new AnswerReader(label);

    private sealed class AnswerReader(string label) : IAiReader
    {
        private readonly StringBuilder text = new();
        private readonly StringBuilder reasoning = new();
        private readonly List<JsonObject> details = [];
        private readonly SortedDictionary<int, PendingCall> calls = new();
        private string? finish;
        private AiUsage usage = AiUsage.None;
        private string? modelServed;
        private string? provider;
        private string? generationId;

        public IEnumerable<ModelDelta> Read(string data)
        {
            var deltas = new List<ModelDelta>();
            using var document = AiWire.Parse(data) ?? throw new AiWireException(AiOutcome.InvalidOutput, $"{label} sent something that is not JSON.");
            var chunk = document.RootElement;
            if (chunk.ValueKind != JsonValueKind.Object)
            {
                return deltas;
            }
            if (chunk.TryGetProperty("error", out var error) && error.ValueKind != JsonValueKind.Null)
            {
                throw new AiWireException(AiOutcome.HttpError, $"{label} failed part way through: {AiWire.Words(chunk) ?? "no reason given"}");
            }
            Envelope(chunk);
            if (Choice(chunk) is { } choice)
            {
                if (choice.TryGetProperty("delta", out var delta) && delta.ValueKind == JsonValueKind.Object)
                {
                    var plain = AiWire.Str(delta, "reasoning") ?? AiWire.Str(delta, "reasoning_content");
                    var detailText = Details(delta);
                    if (plain is { Length: > 0 })
                    {
                        reasoning.Append(plain);
                        deltas.Add(new ModelDelta.Reasoning(plain));
                    }
                    else if (detailText.Length > 0)
                    {
                        reasoning.Append(detailText);
                        deltas.Add(new ModelDelta.Reasoning(detailText));
                    }
                    if (AiWire.Str(delta, "content") is { Length: > 0 } t)
                    {
                        text.Append(t);
                        deltas.Add(new ModelDelta.Text(t));
                    }
                    if (delta.TryGetProperty("tool_calls", out var calls) && calls.ValueKind == JsonValueKind.Array)
                    {
                        deltas.AddRange(Assemble(calls));
                    }
                }
                if (AiWire.Str(choice, "finish_reason") is { Length: > 0 } f)
                {
                    finish = f == "error" ? throw new AiWireException(AiOutcome.HttpError, $"{label} failed part way through.") : f;
                }
            }
            Usage(chunk);
            return deltas;
        }

        public void ReadWhole(string body)
        {
            using var document = AiWire.Parse(body) ?? throw new AiWireException(AiOutcome.InvalidOutput, $"{label} returned something that is not JSON.");
            var envelope = document.RootElement;
            if (envelope.ValueKind == JsonValueKind.Object && envelope.TryGetProperty("error", out var error) && error.ValueKind != JsonValueKind.Null)
            {
                throw new AiWireException(AiOutcome.HttpError, $"{label} answered with an error: {AiWire.Words(envelope) ?? "no reason given"}");
            }
            Envelope(envelope);
            if (Choice(envelope) is not { } choice || !choice.TryGetProperty("message", out var message) || message.ValueKind != JsonValueKind.Object)
            {
                throw new AiWireException(AiOutcome.InvalidOutput, $"{label} returned no message.");
            }
            var plain = AiWire.Str(message, "reasoning") ?? AiWire.Str(message, "reasoning_content");
            var detailText = Details(message);
            reasoning.Append(plain is { Length: > 0 } ? plain : detailText);
            text.Append(AiWire.Str(message, "content") ?? "");
            if (message.TryGetProperty("tool_calls", out var calls) && calls.ValueKind == JsonValueKind.Array)
            {
                _ = Assemble(calls).ToList();
            }
            finish = AiWire.Str(choice, "finish_reason") ?? "stop";
            Usage(envelope);
        }

        public AiAnswer End(bool done)
        {
            if (!done && finish is null)
            {
                throw new AiWireException(AiOutcome.ConnectError, $"{label} ended the answer part way through.");
            }
            var whole = calls.Values.Where(c => c.Name.Length > 0)
                .Select(c => new AiToolCall(c.Id.Length > 0 ? c.Id : $"call_{Guid.NewGuid():N}", c.Name, c.Arguments.Length > 0 ? c.Arguments.ToString() : "{}"))
                .ToList();
            var native = new JsonObject { ["role"] = "assistant", ["content"] = text.ToString() };
            if (whole.Count > 0)
            {
                native["tool_calls"] = new JsonArray(whole.Select(c => (JsonNode?)new JsonObject
                {
                    ["id"] = c.Id, ["type"] = "function", ["function"] = new JsonObject { ["name"] = c.Name, ["arguments"] = c.Arguments },
                }).ToArray());
            }
            if (details.Count > 0)
            {
                native["reasoning_details"] = new JsonArray(details.Select(d => (JsonNode?)d.DeepClone()).ToArray());
            }
            var logged = new JsonObject
            {
                ["id"] = generationId,
                ["model"] = modelServed,
                ["provider"] = provider,
                ["choices"] = new JsonArray(new JsonObject
                {
                    ["message"] = Logged(native),
                    ["finish_reason"] = finish ?? "stop",
                }),
                ["usage"] = new JsonObject
                {
                    ["prompt_tokens"] = usage.In, ["completion_tokens"] = usage.Out, ["reasoning_tokens"] = usage.Reasoning,
                    ["cached_tokens"] = usage.CacheRead, ["cache_write_tokens"] = usage.CacheWrite, ["cost"] = usage.Cost,
                },
            };
            return new AiAnswer(text.ToString(), reasoning.ToString(), whole, finish ?? "stop", usage, modelServed, provider, generationId, native, logged);
        }

        /// <summary>The message as the log keeps it: its reasoning as text too.</summary>
        private JsonObject Logged(JsonObject native)
        {
            var copy = (JsonObject)native.DeepClone();
            if (reasoning.Length > 0)
            {
                copy["reasoning"] = reasoning.ToString();
            }
            return copy;
        }

        private void Envelope(JsonElement chunk)
        {
            generationId ??= AiWire.Str(chunk, "id");
            modelServed ??= AiWire.Str(chunk, "model");
            provider ??= AiWire.Str(chunk, "provider");
        }

        /// <summary>The structured working: kept for the replay (merged by index and type), its readable part returned.</summary>
        private string Details(JsonElement holder)
        {
            if (!holder.TryGetProperty("reasoning_details", out var given) || given.ValueKind != JsonValueKind.Array)
            {
                return "";
            }
            var readable = new StringBuilder();
            foreach (var block in given.EnumerateArray())
            {
                if (block.ValueKind != JsonValueKind.Object || JsonNode.Parse(block.GetRawText()) is not JsonObject piece)
                {
                    continue;
                }
                readable.Append(AiWire.Str(block, "text") ?? AiWire.Str(block, "summary") ?? "");
                Merge(piece);
            }
            return readable.ToString();
        }

        /// <summary>A streamed block's pieces share an index and type: their texts are joined, the rest taken as last given.</summary>
        private void Merge(JsonObject piece)
        {
            var index = piece["index"]?.GetValueKind() == JsonValueKind.Number ? piece["index"]!.GetValue<int>() : (int?)null;
            var type = piece["type"]?.GetValueKind() == JsonValueKind.String ? piece["type"]!.GetValue<string>() : null;
            var last = details.Count > 0 ? details[^1] : null;
            var lastIndex = last?["index"]?.GetValueKind() == JsonValueKind.Number ? last["index"]!.GetValue<int>() : (int?)null;
            var lastType = last?["type"]?.GetValueKind() == JsonValueKind.String ? last["type"]!.GetValue<string>() : null;
            if (last is null || index is null || index != lastIndex || type != lastType)
            {
                details.Add(piece);
                return;
            }
            foreach (var (key, value) in piece)
            {
                if (key is "text" or "summary" or "data" && value?.GetValueKind() == JsonValueKind.String
                    && last[key]?.GetValueKind() == JsonValueKind.String)
                {
                    last[key] = last[key]!.GetValue<string>() + value.GetValue<string>();
                }
                else if (key != "index" && value is not null)
                {
                    last[key] = value.DeepClone();
                }
            }
        }

        private IEnumerable<ModelDelta> Assemble(JsonElement given)
        {
            var started = new List<ModelDelta>();
            var place = 0;
            foreach (var call in given.EnumerateArray())
            {
                var index = call.ValueKind == JsonValueKind.Object && call.TryGetProperty("index", out var i) && i.ValueKind == JsonValueKind.Number
                    && i.TryGetInt32(out var n) ? n : place;
                place++;
                if (call.ValueKind != JsonValueKind.Object)
                {
                    continue;
                }
                if (!calls.TryGetValue(index, out var pending))
                {
                    calls[index] = pending = new PendingCall();
                }
                if (pending.Id.Length == 0 && AiWire.Str(call, "id") is { Length: > 0 } id)
                {
                    pending.Id = id;
                }
                if (call.TryGetProperty("function", out var function) && function.ValueKind == JsonValueKind.Object)
                {
                    if (pending.Name.Length == 0 && AiWire.Str(function, "name") is { Length: > 0 } name)
                    {
                        pending.Name = name;
                        started.Add(new ModelDelta.ToolStarted(name));
                    }
                    pending.Arguments.Append(AiWire.Str(function, "arguments"));
                }
            }
            return started;
        }

        private void Usage(JsonElement chunk)
        {
            if (!chunk.TryGetProperty("usage", out var u) || u.ValueKind != JsonValueKind.Object)
            {
                return;
            }
            usage = new AiUsage(
                AiWire.Int(u, "prompt_tokens") ?? 0,
                AiWire.Int(u, "completion_tokens") ?? 0,
                AiWire.Int(u, "completion_tokens_details", "reasoning_tokens") ?? 0,
                AiWire.Int(u, "prompt_tokens_details", "cached_tokens") ?? AiWire.Int(u, "cache_read_input_tokens") ?? AiWire.Int(u, "cached_tokens") ?? 0,
                AiWire.Int(u, "prompt_tokens_details", "cache_write_tokens") ?? AiWire.Int(u, "cache_creation_input_tokens") ?? 0,
                AiWire.Dec(u, "cost"));
        }

        private static JsonElement? Choice(JsonElement envelope) =>
            envelope.ValueKind == JsonValueKind.Object && envelope.TryGetProperty("choices", out var choices) && choices.ValueKind == JsonValueKind.Array
                && choices.GetArrayLength() > 0 && choices[0].ValueKind == JsonValueKind.Object
                ? choices[0]
                : null;

        private sealed class PendingCall
        {
            public string Id { get; set; } = "";
            public string Name { get; set; } = "";
            public StringBuilder Arguments { get; } = new();
        }
    }
}
