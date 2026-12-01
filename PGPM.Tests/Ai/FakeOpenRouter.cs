using System.Collections.Concurrent;
using System.Net;
using System.Text;
using System.Text.Json.Nodes;
using Microsoft.Extensions.DependencyInjection;
using PGPM.Ai;

namespace PGPM.Tests.Ai;

/// <summary>One scripted answer of the fake provider: text, reasoning, tool calls, how it ends, and what it costs.</summary>
public sealed record FakeAnswer
{
    public string Text { get; init; } = "";

    public string Reasoning { get; init; } = "";

    /// <summary>Chat Completions' reasoning details, streamed in two pieces each (their texts split in half).</summary>
    public JsonArray? ReasoningDetails { get; init; }

    public IReadOnlyList<(string Name, string Arguments)> ToolCalls { get; init; } = [];

    /// <summary>Responses API: apply_patch operations (<c>{type, path, diff}</c>).</summary>
    public IReadOnlyList<JsonObject> Patches { get; init; } = [];

    public string? Finish { get; init; }

    /// <summary>An error event after a 200, part way through the stream.</summary>
    public bool BreakMidStream { get; init; }

    /// <summary>The stream ends without its end: cut off.</summary>
    public bool CutOff { get; init; }

    public int In { get; init; } = 120;

    public int Out { get; init; } = 30;

    public int CacheRead { get; init; }

    public decimal Cost { get; init; } = 0.0012m;

    public TimeSpan Delay { get; init; }

    public static FakeAnswer Say(string text) => new() { Text = text };

    public static FakeAnswer Call(string name, string arguments, string text = "") => new() { Text = text, ToolCalls = [(name, arguments)] };
}

/// <summary>
/// OpenRouter as PGPM's AI client sees it (PNMTD's FakeOpenRouter, docs/25 §4.8): Chat Completions and the Responses API, each
/// streamed (SSE in chunks) or whole, answering with <see cref="Next"/>'s scripted answers — tool calls split across chunks,
/// reasoning and reasoning details, usage with cost and cache tokens —, or a scripted failure. Every request is kept.
/// </summary>
public sealed class FakeOpenRouter
{
    /// <summary>Scripted answers, in order; when empty, <see cref="Default"/>.</summary>
    public ConcurrentQueue<Func<JsonNode, FakeAnswer>> Next { get; } = new();

    public Func<JsonNode, FakeAnswer> Default { get; set; } = _ => FakeAnswer.Say("ok");

    /// <summary>Failures for the next requests: an HTTP status, or 0 for a refused connection.</summary>
    public ConcurrentQueue<int> Failures { get; } = new();

    public ConcurrentQueue<(string Url, string Body, string? Authorization, string? Session)> Requests { get; } = new();

    public void Enqueue(FakeAnswer answer) => Next.Enqueue(_ => answer);

    public void Enqueue(Func<JsonNode, FakeAnswer> answer) => Next.Enqueue(answer);

    public JsonNode LastBody => JsonNode.Parse(Requests.Last().Body)!;

    public static readonly Dictionary<string, string?> Settings = new()
    {
        ["Ai:Enabled"] = "true",
        ["Ai:ApiKey"] = "sk-or-test-key-123456",
    };

    public void Install(IServiceCollection services) =>
        services.AddHttpClient(AiClient.HttpClientName).ConfigurePrimaryHttpMessageHandler(() => new Handler(this));

    private sealed class Handler(FakeOpenRouter owner) : HttpMessageHandler
    {
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            var body = await request.Content!.ReadAsStringAsync(ct);
            var url = request.RequestUri!.ToString();
            owner.Requests.Enqueue((url, body, request.Headers.Authorization?.ToString(),
                request.Headers.TryGetValues("x-session-id", out var s) ? s.First() : null));
            if (owner.Failures.TryDequeue(out var status))
            {
                if (status == 0)
                {
                    throw new HttpRequestException("Connection refused (openrouter.ai:443)", null, null);
                }
                return Json((HttpStatusCode)status, new JsonObject { ["error"] = new JsonObject { ["message"] = $"scripted {status}", ["code"] = status } }.ToJsonString());
            }
            var json = JsonNode.Parse(body)!;
            var answer = owner.Next.TryDequeue(out var next) ? next(json) : owner.Default(json);
            if (answer.Delay > TimeSpan.Zero)
            {
                await Task.Delay(answer.Delay, ct);
            }
            var model = json["model"]!.GetValue<string>();
            var stream = json["stream"]?.GetValue<bool>() == true;
            var responses = url.EndsWith("/responses", StringComparison.Ordinal);
            if (responses)
            {
                var whole = ResponseObject(answer, model, owner.Requests.Count);
                return stream ? Sse(ResponseEvents(answer, whole)) : Json(HttpStatusCode.OK, whole.ToJsonString());
            }
            return stream ? Sse(ChatChunks(answer, model, owner.Requests.Count)) : Json(HttpStatusCode.OK, ChatWhole(answer, model, owner.Requests.Count).ToJsonString());
        }

        private static JsonObject Usage(FakeAnswer a) => new()
        {
            ["prompt_tokens"] = a.In, ["completion_tokens"] = a.Out, ["total_tokens"] = a.In + a.Out, ["cost"] = a.Cost,
            ["prompt_tokens_details"] = new JsonObject { ["cached_tokens"] = a.CacheRead },
            ["completion_tokens_details"] = new JsonObject { ["reasoning_tokens"] = a.Reasoning.Length > 0 ? 7 : 0 },
        };

        private static JsonObject ChatWhole(FakeAnswer a, string model, int n)
        {
            var message = new JsonObject { ["role"] = "assistant", ["content"] = a.Text };
            if (a.Reasoning.Length > 0)
            {
                message["reasoning"] = a.Reasoning;
            }
            if (a.ReasoningDetails is not null)
            {
                message["reasoning_details"] = a.ReasoningDetails.DeepClone();
            }
            if (a.ToolCalls.Count > 0)
            {
                message["tool_calls"] = new JsonArray(a.ToolCalls.Select((c, i) => (JsonNode?)new JsonObject
                {
                    ["id"] = $"call_{n}_{i}", ["type"] = "function", ["function"] = new JsonObject { ["name"] = c.Name, ["arguments"] = c.Arguments },
                }).ToArray());
            }
            return new JsonObject
            {
                ["id"] = $"gen-{n}", ["model"] = model, ["provider"] = "FakeProvider",
                ["choices"] = new JsonArray(new JsonObject { ["message"] = message, ["finish_reason"] = a.Finish ?? (a.ToolCalls.Count > 0 ? "tool_calls" : "stop") }),
                ["usage"] = Usage(a),
            };
        }

        private static IEnumerable<string> ChatChunks(FakeAnswer a, string model, int n)
        {
            JsonObject Chunk(JsonObject delta, string? finish = null) => new()
            {
                ["id"] = $"gen-{n}", ["model"] = model, ["provider"] = "FakeProvider",
                ["choices"] = new JsonArray(new JsonObject { ["index"] = 0, ["delta"] = delta, ["finish_reason"] = finish }),
            };
            yield return ": OPENROUTER PROCESSING";
            foreach (var piece in Halves(a.Reasoning))
            {
                yield return Chunk(new JsonObject { ["reasoning"] = piece }).ToJsonString();
            }
            foreach (var detail in a.ReasoningDetails ?? [])
            {
                var text = detail?["text"]?.GetValue<string>() ?? "";
                var first = (JsonObject)detail!.DeepClone();
                first["text"] = text[..(text.Length / 2)];
                first.Remove("signature");
                var second = (JsonObject)detail.DeepClone();
                second["text"] = text[(text.Length / 2)..];
                yield return Chunk(new JsonObject { ["reasoning_details"] = new JsonArray(first) }).ToJsonString();
                yield return Chunk(new JsonObject { ["reasoning_details"] = new JsonArray(second) }).ToJsonString();
            }
            foreach (var piece in Halves(a.Text))
            {
                yield return Chunk(new JsonObject { ["content"] = piece }).ToJsonString();
            }
            if (a.BreakMidStream)
            {
                yield return new JsonObject { ["error"] = new JsonObject { ["message"] = "Provider disconnected", ["code"] = 502 } }.ToJsonString();
                yield break;
            }
            for (var i = 0; i < a.ToolCalls.Count; i++)
            {
                var (name, args) = a.ToolCalls[i];
                yield return Chunk(new JsonObject
                {
                    ["tool_calls"] = new JsonArray(new JsonObject
                    {
                        ["index"] = i, ["id"] = $"call_{n}_{i}", ["type"] = "function",
                        ["function"] = new JsonObject { ["name"] = name, ["arguments"] = args[..(args.Length / 2)] },
                    }),
                }).ToJsonString();
                yield return Chunk(new JsonObject
                {
                    ["tool_calls"] = new JsonArray(new JsonObject { ["index"] = i, ["function"] = new JsonObject { ["arguments"] = args[(args.Length / 2)..] } }),
                }).ToJsonString();
            }
            if (a.CutOff)
            {
                yield break;
            }
            yield return Chunk(new JsonObject(), a.Finish ?? (a.ToolCalls.Count > 0 ? "tool_calls" : "stop")).ToJsonString();
            var usage = Chunk(new JsonObject());
            usage["choices"] = new JsonArray();
            usage["usage"] = Usage(a);
            yield return usage.ToJsonString();
            yield return "[DONE]";
        }

        private static JsonObject ResponseObject(FakeAnswer a, string model, int n)
        {
            var output = new JsonArray();
            if (a.Reasoning.Length > 0)
            {
                output.Add(new JsonObject
                {
                    ["type"] = "reasoning", ["id"] = $"rs_{n}", ["encrypted_content"] = "opaque",
                    ["summary"] = new JsonArray(new JsonObject { ["type"] = "summary_text", ["text"] = a.Reasoning }),
                });
            }
            if (a.Text.Length > 0)
            {
                output.Add(new JsonObject
                {
                    ["type"] = "message", ["id"] = $"msg_{n}", ["role"] = "assistant",
                    ["content"] = new JsonArray(new JsonObject { ["type"] = "output_text", ["text"] = a.Text }),
                });
            }
            for (var i = 0; i < a.ToolCalls.Count; i++)
            {
                output.Add(new JsonObject
                {
                    ["type"] = "function_call", ["id"] = $"fc_{n}_{i}", ["call_id"] = $"call_{n}_{i}", ["name"] = a.ToolCalls[i].Name,
                    ["arguments"] = a.ToolCalls[i].Arguments,
                });
            }
            for (var i = 0; i < a.Patches.Count; i++)
            {
                output.Add(new JsonObject
                {
                    ["type"] = "apply_patch_call", ["id"] = $"apc_{n}_{i}", ["call_id"] = $"patch_{n}_{i}", ["status"] = "completed",
                    ["operation"] = a.Patches[i].DeepClone(),
                });
            }
            var response = new JsonObject
            {
                ["id"] = $"resp_{n}", ["object"] = "response", ["model"] = model, ["provider"] = "FakeProvider",
                ["status"] = a.Finish == "length" ? "incomplete" : "completed", ["output"] = output,
                ["usage"] = new JsonObject
                {
                    ["input_tokens"] = a.In, ["output_tokens"] = a.Out, ["cost"] = a.Cost,
                    ["input_tokens_details"] = new JsonObject { ["cached_tokens"] = a.CacheRead },
                    ["output_tokens_details"] = new JsonObject { ["reasoning_tokens"] = a.Reasoning.Length > 0 ? 7 : 0 },
                },
            };
            if (a.Finish == "length")
            {
                response["incomplete_details"] = new JsonObject { ["reason"] = "max_output_tokens" };
            }
            return response;
        }

        private static IEnumerable<string> ResponseEvents(FakeAnswer a, JsonObject whole)
        {
            yield return new JsonObject { ["type"] = "response.created" }.ToJsonString();
            foreach (var piece in Halves(a.Reasoning))
            {
                yield return new JsonObject { ["type"] = "response.reasoning_summary_text.delta", ["delta"] = piece }.ToJsonString();
            }
            foreach (var piece in Halves(a.Text))
            {
                yield return new JsonObject { ["type"] = "response.output_text.delta", ["delta"] = piece }.ToJsonString();
            }
            if (a.BreakMidStream)
            {
                yield return new JsonObject { ["type"] = "error", ["message"] = "Provider disconnected" }.ToJsonString();
                yield break;
            }
            if (a.CutOff)
            {
                yield break;
            }
            yield return new JsonObject { ["type"] = a.Finish == "length" ? "response.incomplete" : "response.completed", ["response"] = whole.DeepClone() }
                .ToJsonString();
        }

        private static IEnumerable<string> Halves(string text) =>
            text.Length == 0 ? [] : text.Length == 1 ? [text] : [text[..(text.Length / 2)], text[(text.Length / 2)..]];

        private static HttpResponseMessage Sse(IEnumerable<string> events)
        {
            var builder = new StringBuilder();
            foreach (var e in events)
            {
                builder.Append(e.StartsWith(':') ? $"{e}\n\n" : $"data: {e}\n\n");
            }
            return new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(builder.ToString(), Encoding.UTF8, "text/event-stream") };
        }

        private static HttpResponseMessage Json(HttpStatusCode status, string body) =>
            new(status) { Content = new StringContent(body, Encoding.UTF8, "application/json") };
    }
}
