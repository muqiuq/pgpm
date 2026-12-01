using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace PGPM.Ai;

/// <summary>
/// OpenRouter's Responses API (docs/25 §9.7, D-N5): stateless on OpenRouter, so every request carries the turn's items itself
/// (the model's output items replayed as they came, reasoning items included). Tool results may carry pictures
/// (<c>input_image</c> in <c>function_call_output</c>), and a model with <c>edit_format = patch</c> gets
/// <c>openrouter:apply_patch</c>: its <c>apply_patch_call</c> items are applied by PGPM and answered with
/// <c>apply_patch_call_output</c>. The streamed events show text and reasoning as they come; <c>response.completed</c> is the
/// answer.
/// </summary>
internal sealed class ResponsesWire : IAiWire
{
    public static readonly ResponsesWire Instance = new();

    public AiApi Api => AiApi.Responses;

    public string Url(AiProvider provider) => provider.ResponsesUrl;

    public JsonObject Build(AiChoice choice, AiPrompt prompt, AiOptions options, bool stream)
    {
        var m = choice.Model;
        var body = new JsonObject { ["model"] = m.Model };
        if (prompt.System.Count > 0)
        {
            body["instructions"] = string.Join("\n\n", prompt.System.Select(s => s.Text));
        }
        if (m.Temperature is { } t)
        {
            body["temperature"] = t;
        }
        body["max_output_tokens"] = prompt.MaxTokens ?? m.MaxTokens;
        body["input"] = Input(prompt);
        var tools = new JsonArray();
        if (m.Tools)
        {
            foreach (var tool in prompt.Tools)
            {
                tools.Add(new JsonObject
                {
                    ["type"] = "function", ["name"] = tool.Name, ["description"] = tool.Description,
                    ["parameters"] = tool.Parameters.DeepClone(), ["strict"] = false,
                });
            }
            if (prompt.PatchTool)
            {
                tools.Add(new JsonObject { ["type"] = "openrouter:apply_patch" });
            }
        }
        if (tools.Count > 0)
        {
            body["tools"] = tools;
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
        }
        if (AiWire.ProviderPreferences(choice, options) is { } prefs)
        {
            body["provider"] = prefs;
        }
        return body;
    }

    private static JsonArray Input(AiPrompt prompt)
    {
        var items = new JsonArray();
        foreach (var message in prompt.Messages)
        {
            switch (message.Role)
            {
                case "user":
                    var content = new JsonArray(new JsonObject { ["type"] = "input_text", ["text"] = message.Text ?? "" });
                    foreach (var image in message.Images)
                    {
                        content.Add(new JsonObject { ["type"] = "input_image", ["image_url"] = image.DataUrl });
                    }
                    items.Add(new JsonObject { ["type"] = "message", ["role"] = "user", ["content"] = content });
                    break;
                case "assistant" when message.Native is JsonArray native && message.NativeApi == AiApi.Responses:
                    foreach (var item in native)
                    {
                        items.Add(item?.DeepClone());
                    }
                    break;
                case "assistant":
                    if (!string.IsNullOrEmpty(message.Text))
                    {
                        items.Add(new JsonObject
                        {
                            ["type"] = "message", ["role"] = "assistant",
                            ["content"] = new JsonArray(new JsonObject { ["type"] = "output_text", ["text"] = message.Text }),
                        });
                    }
                    foreach (var call in message.ToolCalls)
                    {
                        items.Add(call.Kind == AiToolCall.ApplyPatch
                            ? new JsonObject { ["type"] = "apply_patch_call", ["call_id"] = call.Id, ["operation"] = JsonNode.Parse(call.Arguments) }
                            : new JsonObject { ["type"] = "function_call", ["call_id"] = call.Id, ["name"] = call.Name, ["arguments"] = call.Arguments });
                    }
                    break;
                case "tool" when message.ToolKind == AiToolCall.ApplyPatch:
                    items.Add(new JsonObject
                    {
                        ["type"] = "apply_patch_call_output", ["call_id"] = message.ToolCallId, ["status"] = message.ToolStatus ?? "completed",
                        ["output"] = message.Text ?? "",
                    });
                    break;
                case "tool":
                    JsonNode output = message.Images.Count == 0
                        ? JsonValue.Create(message.Text ?? "")!
                        : new JsonArray([
                            new JsonObject { ["type"] = "input_text", ["text"] = message.Text ?? "" },
                            .. message.Images.Select(i => (JsonNode)new JsonObject { ["type"] = "input_image", ["image_url"] = i.DataUrl }),
                        ]);
                    items.Add(new JsonObject { ["type"] = "function_call_output", ["call_id"] = message.ToolCallId, ["output"] = output });
                    break;
            }
        }
        return items;
    }

    public IAiReader Reader(string label) => new AnswerReader(label);

    private sealed class AnswerReader(string label) : IAiReader
    {
        private readonly StringBuilder streamedText = new();
        private readonly StringBuilder streamedReasoning = new();
        private JsonObject? response;
        private bool incomplete;

        public IEnumerable<ModelDelta> Read(string data)
        {
            var deltas = new List<ModelDelta>();
            if (JsonNode.Parse(data) is not JsonObject e)
            {
                throw new AiWireException(AiOutcome.InvalidOutput, $"{label} sent something that is not JSON.");
            }
            var type = e["type"]?.GetValueKind() == JsonValueKind.String ? e["type"]!.GetValue<string>() : "";
            switch (type)
            {
                case "response.output_text.delta" when e["delta"]?.GetValueKind() == JsonValueKind.String:
                    var t = e["delta"]!.GetValue<string>();
                    streamedText.Append(t);
                    deltas.Add(new ModelDelta.Text(t));
                    break;
                case "response.reasoning_text.delta" or "response.reasoning_summary_text.delta" when e["delta"]?.GetValueKind() == JsonValueKind.String:
                    var r = e["delta"]!.GetValue<string>();
                    streamedReasoning.Append(r);
                    deltas.Add(new ModelDelta.Reasoning(r));
                    break;
                case "response.output_item.added" when e["item"] is JsonObject item:
                    var itemType = item["type"]?.GetValue<string>();
                    if (itemType == "function_call" && item["name"]?.GetValue<string>() is { } name)
                    {
                        deltas.Add(new ModelDelta.ToolStarted(name));
                    }
                    else if (itemType == "apply_patch_call")
                    {
                        deltas.Add(new ModelDelta.ToolStarted(AiToolCall.ApplyPatch));
                    }
                    break;
                case "response.completed":
                    response = e["response"] as JsonObject;
                    break;
                case "response.incomplete":
                    response = e["response"] as JsonObject;
                    incomplete = true;
                    break;
                case "response.failed" or "error":
                    var words = (e["response"]?["error"]?["message"] ?? e["error"]?["message"] ?? e["message"])?.ToString();
                    throw new AiWireException(AiOutcome.HttpError, $"{label} failed part way through: {words ?? "no reason given"}");
            }
            return deltas;
        }

        public void ReadWhole(string body)
        {
            if (AiWire.Parse(body) is { } doc)
            {
                using (doc)
                {
                    if (doc.RootElement.ValueKind == JsonValueKind.Object && doc.RootElement.TryGetProperty("error", out var err)
                        && err.ValueKind != JsonValueKind.Null)
                    {
                        throw new AiWireException(AiOutcome.HttpError, $"{label} answered with an error: {AiWire.Words(doc.RootElement) ?? "no reason given"}");
                    }
                }
            }
            response = JsonNode.Parse(body) as JsonObject ?? throw new AiWireException(AiOutcome.InvalidOutput, $"{label} returned something that is not JSON.");
            incomplete = response["status"]?.ToString() == "incomplete";
        }

        public AiAnswer End(bool done)
        {
            if (response is null)
            {
                throw new AiWireException(AiOutcome.ConnectError, $"{label} ended the answer part way through.");
            }
            var output = response["output"] as JsonArray ?? [];
            var text = new StringBuilder();
            var reasoning = new StringBuilder();
            var calls = new List<AiToolCall>();
            foreach (var item in output.OfType<JsonObject>())
            {
                switch (item["type"]?.ToString())
                {
                    case "message":
                        foreach (var part in (item["content"] as JsonArray ?? []).OfType<JsonObject>())
                        {
                            if (part["type"]?.ToString() == "output_text")
                            {
                                text.Append(part["text"]?.ToString());
                            }
                        }
                        break;
                    case "reasoning":
                        foreach (var part in (item["summary"] as JsonArray ?? []).Concat(item["content"] as JsonArray ?? []).OfType<JsonObject>())
                        {
                            if (part["text"]?.ToString() is { Length: > 0 } piece)
                            {
                                reasoning.Append(reasoning.Length > 0 ? "\n\n" : "").Append(piece);
                            }
                        }
                        break;
                    case "function_call":
                        calls.Add(new AiToolCall(item["call_id"]?.ToString() ?? $"call_{Guid.NewGuid():N}", item["name"]?.ToString() ?? "",
                            item["arguments"]?.ToString() is { Length: > 0 } args ? args : "{}"));
                        break;
                    case "apply_patch_call":
                        calls.Add(new AiToolCall(item["call_id"]?.ToString() ?? $"call_{Guid.NewGuid():N}", AiToolCall.ApplyPatch,
                            item["operation"]?.ToJsonString() ?? "{}", AiToolCall.ApplyPatch));
                        break;
                }
            }
            if (text.Length == 0)
            {
                text.Append(streamedText);
            }
            if (reasoning.Length == 0)
            {
                reasoning.Append(streamedReasoning);
            }
            var u = response["usage"] as JsonObject;
            var usage = u is null
                ? AiUsage.None
                : new AiUsage(Num(u, "input_tokens"), Num(u, "output_tokens"), Num(u, "output_tokens_details", "reasoning_tokens"),
                    Num(u, "input_tokens_details", "cached_tokens"), Num(u, "input_tokens_details", "cache_write_tokens"),
                    u["cost"] is JsonValue c && c.TryGetValue<decimal>(out var cost) ? cost : null);
            var reason = response["incomplete_details"]?["reason"]?.ToString();
            var finish = incomplete ? reason is "max_output_tokens" ? "length" : reason ?? "length" : calls.Count > 0 ? "tool_calls" : "stop";
            var native = new JsonArray(output.Select(i => i?.DeepClone()).ToArray());
            return new AiAnswer(text.ToString(), reasoning.ToString(), calls.Where(c => c.Name.Length > 0).ToList(), finish, usage,
                response["model"]?.ToString(), response["provider"]?.ToString(), response["id"]?.ToString(), native, response.DeepClone());
        }

        private static int Num(JsonObject holder, params string[] path)
        {
            JsonNode? node = holder;
            foreach (var step in path)
            {
                node = node?[step];
            }
            return node is JsonValue v && v.TryGetValue<int>(out var n) ? n : 0;
        }
    }
}
