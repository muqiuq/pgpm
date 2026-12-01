using System.Diagnostics;
using System.Net.Http.Headers;
using System.Net.ServerSentEvents;
using System.Text;
using System.Text.Json.Nodes;
using Microsoft.Extensions.Options;

namespace PGPM.Ai;

/// <summary>
/// One call to a model (docs/25 §4.2; PNMTD's <c>ChatClient</c> by name and log, PLM's <c>ChatModelClient</c> inside): the
/// payload of the model's transport (<see cref="ChatWire"/>, <see cref="ResponsesWire"/>), streamed when the model allows it, the
/// text and reasoning handed on as they arrive, the answer folded, and <b>every call written to the request log</b> with its
/// outcome, tokens and cost. Nothing is thrown but the caller's own cancellation (Stop), which is logged as
/// <see cref="AiOutcome.Stopped"/> first. The handler follows no redirect: the key would go along with it.
/// </summary>
public sealed class AiClient(IHttpClientFactory http, IOptionsMonitor<AiOptions> options, AiRequestLog log, ILogger<AiClient> logger)
{
    public const string HttpClientName = "ai";

    /// <summary>How much of an error body is read for its words.</summary>
    private const int ErrorBodyBytes = 64 * 1024;

    /// <summary>The most a whole answer may be (PLM's <c>MaxEventBytes</c>).</summary>
    private const int MaxBodyBytes = 8 * 1024 * 1024;

    public async Task<AiCallResult> CallAsync(AiChoice choice, AiPrompt prompt, AiCallContext context, Func<ModelDelta, ValueTask>? onDelta,
        CancellationToken ct)
    {
        var o = options.CurrentValue;
        IAiWire wire = choice.Model.Api == AiApi.Responses ? ResponsesWire.Instance : ChatWire.Instance;
        var streaming = choice.Model.Stream;
        var payload = wire.Build(choice, prompt, o, streaming);
        var request = payload.ToJsonString();
        var entry = new AiRequestEntity
        {
            Purpose = context.Purpose, Role = AiRole.Main, Attempt = context.Attempt, ModelAsked = choice.Model.Model,
            PromptVersion = context.PromptVersion, UserId = context.UserId, ChatId = context.ChatId, RunId = context.RunId,
            SubjectType = context.SubjectType, SubjectId = context.SubjectId, Clearance = context.Clearance,
        };
        var watch = Stopwatch.StartNew();
        AiCallResult result;
        string? answer = null;
        try
        {
            (result, answer) = await SendAsync(choice, wire, request, prompt.SessionId, streaming, onDelta, o, ct);
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            entry.Outcome = AiOutcome.Stopped;
            entry.Error = "Stopped.";
            entry.DurationMs = (int)watch.ElapsedMilliseconds;
            await log.WriteAsync(entry, request, null);
            throw;
        }
        entry.Outcome = result.Outcome;
        entry.Error = result.Error;
        entry.HttpStatus = result.HttpStatus;
        entry.DurationMs = (int)watch.ElapsedMilliseconds;
        entry.ModelServed = result.ModelServed;
        entry.PromptTokens = result.Usage.In;
        entry.CompletionTokens = result.Usage.Out;
        entry.ReasoningTokens = result.Usage.Reasoning;
        entry.CachedTokens = result.Usage.CacheRead;
        entry.CacheWriteTokens = result.Usage.CacheWrite;
        entry.Cost = result.Usage.Cost;
        if (answer is not null && JsonNode.Parse(answer) is JsonObject logged)
        {
            entry.Provider = logged["provider"]?.ToString();
            entry.GenerationId = logged["id"]?.ToString();
        }
        var id = await log.WriteAsync(entry, request, answer);
        if (!result.Ok)
        {
            logger.LogWarning("AI call {Purpose} to {Model} ended {Outcome}: {Error}", context.Purpose, choice.Model.Model, result.Outcome, result.Error);
        }
        return result with { RequestId = id };
    }

    private async Task<(AiCallResult Result, string? Answer)> SendAsync(AiChoice choice, IAiWire wire, string request, string? session, bool streaming,
        Func<ModelDelta, ValueTask>? onDelta, AiOptions o, CancellationToken ct)
    {
        var provider = choice.Provider;
        var idleLimit = TimeSpan.FromSeconds(Math.Max(5, o.IdleTimeoutSeconds));
        var totalLimit = streaming ? TimeSpan.FromMinutes(Math.Max(1, o.CallTimeoutMinutes)) : TimeSpan.FromSeconds(Math.Max(5, o.TimeoutSeconds));
        using var idle = new CancellationTokenSource();
        if (streaming)
        {
            idle.CancelAfter(idleLimit);
        }
        using var total = new CancellationTokenSource(totalLimit);
        using var limits = CancellationTokenSource.CreateLinkedTokenSource(ct, idle.Token, total.Token);
        AiCallResult Fail(AiOutcome outcome, string error, int? status = null) =>
            new(outcome, "", "", [], null, AiUsage.None, null, null, error, null, wire.Api, status);
        string TimedOut() => idle.IsCancellationRequested ? $"{provider.Label} sent nothing for {idleLimit.TotalSeconds:0} s."
            : $"{provider.Label} took longer than {(streaming ? $"{totalLimit.TotalMinutes:0} min" : $"{totalLimit.TotalSeconds:0} s")} to answer.";

        HttpResponseMessage? response = null;
        for (var attempt = 1; ; attempt++)
        {
            try
            {
                response = await PostAsync(wire.Url(provider), provider, request, session, limits.Token);
            }
            catch (OperationCanceledException) when (!ct.IsCancellationRequested)
            {
                return (Fail(AiOutcome.Timeout, TimedOut()), null);
            }
            catch (HttpRequestException e)
            {
                return (Fail(AiOutcome.ConnectError, e.HttpRequestError is HttpRequestError.NameResolutionError or HttpRequestError.ConnectionError
                    or HttpRequestError.SecureConnectionError or HttpRequestError.ProxyTunnelError
                    ? $"Could not reach {provider.Label}."
                    : $"{provider.Label} closed the connection without answering."), null);
            }
            var status = (int)response.StatusCode;
            // 429 and 503 honour Retry-After once, when it is short (docs/25 §9.7); a 402 never.
            if (attempt == 1 && status is 429 or 503 && response.Headers.RetryAfter?.Delta is { } wait && wait <= TimeSpan.FromSeconds(20))
            {
                response.Dispose();
                await Task.Delay(wait, limits.Token);
                continue;
            }
            break;
        }

        using (response)
        {
            var status = (int)response.StatusCode;
            if (status is >= 300 and < 400)
            {
                return (Fail(AiOutcome.HttpError, $"{provider.Label} answered with a redirect. PGPM does not follow one with an API key attached: "
                    + "point the configured URL at the real endpoint.", status), null);
            }
            if (status != 200)
            {
                string? said = null;
                try
                {
                    await response.Content.LoadIntoBufferAsync(ErrorBodyBytes, limits.Token);
                    said = await response.Content.ReadAsStringAsync(limits.Token);
                }
                catch (Exception e) when (e is HttpRequestException or IOException || (e is OperationCanceledException && !ct.IsCancellationRequested))
                {
                    // Longer than that, cut off or too slow: the status alone, then.
                }
                var words = AiWire.Words(said) is { } w ? Unkeyed(w, provider.Key) : null;
                return (Fail(AiOutcome.HttpError, words is null ? $"HTTP {status}." : $"HTTP {status}: {words}", status), said);
            }

            var reader = wire.Reader(provider.Label);
            try
            {
                if (!streaming)
                {
                    await response.Content.LoadIntoBufferAsync(MaxBodyBytes, limits.Token);
                    reader.ReadWhole(await response.Content.ReadAsStringAsync(limits.Token));
                    return Done(reader.End(done: true), wire, status);
                }
                await using var stream = new ActivityStream(await response.Content.ReadAsStreamAsync(limits.Token), () => idle.CancelAfter(idleLimit));
                var done = false;
                await foreach (var item in SseParser.Create(stream).EnumerateAsync(limits.Token))
                {
                    if (item.Data == "[DONE]")
                    {
                        done = true;
                        break;
                    }
                    foreach (var delta in reader.Read(item.Data))
                    {
                        if (onDelta is not null)
                        {
                            await onDelta(delta);
                        }
                    }
                }
                return Done(reader.End(done), wire, status);
            }
            catch (OperationCanceledException) when (!ct.IsCancellationRequested)
            {
                return (Fail(AiOutcome.Timeout, TimedOut(), status), null);
            }
            catch (AiWireException e)
            {
                return (Fail(e.Outcome, Unkeyed(e.Message, provider.Key), status), null);
            }
            catch (HttpRequestException e) when (e.HttpRequestError == HttpRequestError.ConfigurationLimitExceeded)
            {
                return (Fail(AiOutcome.InvalidOutput, $"{provider.Label} answered with more than PGPM takes for one answer.", status), null);
            }
            catch (Exception e) when (e is HttpRequestException or IOException)
            {
                return (Fail(AiOutcome.ConnectError, $"The connection to {provider.Label} broke part way through the answer.", status), null);
            }
            catch (System.Text.Json.JsonException)
            {
                return (Fail(AiOutcome.InvalidOutput, $"{provider.Label} sent something that is not JSON.", status), null);
            }
        }
    }

    /// <summary>
    /// A whole answer. One whose budget went on thinking — <c>length</c> with no text and no tool call — is
    /// <see cref="AiOutcome.Length"/>: retrying doesn't help (docs/25 §9.7).
    /// </summary>
    private static (AiCallResult, string?) Done(AiAnswer a, IAiWire wire, int status)
    {
        var logged = a.Logged.ToJsonString();
        if (a.Finish == "length" && a.Text.Trim().Length == 0 && a.Calls.Count == 0)
        {
            return (new AiCallResult(AiOutcome.Length, "", a.Reasoning, [], a.Finish, a.Usage, null, a.ModelServed,
                "The model spent its whole answer on thinking: raise its max tokens, or lower the thinking level.", a.Native, wire.Api, status), logged);
        }
        return (new AiCallResult(AiOutcome.Ok, a.Text, a.Reasoning, a.Calls, a.Finish, a.Usage, null, a.ModelServed, null, a.Native, wire.Api, status), logged);
    }

    private async Task<HttpResponseMessage> PostAsync(string url, AiProvider provider, string request, string? session, CancellationToken ct)
    {
        using var message = new HttpRequestMessage(HttpMethod.Post, url) { Content = new StringContent(request, Encoding.UTF8) };
        message.Content.Headers.ContentType = new MediaTypeHeaderValue("application/json");
        if (provider.Key.Length > 0)
        {
            message.Headers.Authorization = new AuthenticationHeaderValue("Bearer", provider.Key);
        }
        message.Headers.Add("X-Title", "PGPM");
        message.Headers.Add("HTTP-Referer", "https://github.com/muqiuq/pgpm");
        if (session is not null && provider.IsOpenRouter)
        {
            message.Headers.Add("x-session-id", session);
        }
        return await http.CreateClient(HttpClientName).SendAsync(message, HttpCompletionOption.ResponseHeadersRead, ct);
    }

    /// <summary>A provider's words without the key (PLM's <c>Unkeyed</c>): a proxy may quote the key it was sent.</summary>
    public static string Unkeyed(string words, string key) =>
        key.Length < 8 ? words : words.Replace(key, "…", StringComparison.Ordinal);

    /// <summary>A response body that says whenever bytes arrive: OpenRouter fills a long think with SSE comments.</summary>
    private sealed class ActivityStream(Stream inner, Action arrived) : Stream
    {
        public override bool CanRead => true;
        public override bool CanSeek => false;
        public override bool CanWrite => false;
        public override long Length => throw new NotSupportedException();

        public override long Position
        {
            get => throw new NotSupportedException();
            set => throw new NotSupportedException();
        }

        public override int Read(byte[] buffer, int offset, int count) => Seen(inner.Read(buffer, offset, count));

        public override async ValueTask<int> ReadAsync(Memory<byte> buffer, CancellationToken cancellationToken = default) =>
            Seen(await inner.ReadAsync(buffer, cancellationToken));

        public override Task<int> ReadAsync(byte[] buffer, int offset, int count, CancellationToken cancellationToken) =>
            ReadAsync(buffer.AsMemory(offset, count), cancellationToken).AsTask();

        public override void Flush()
        {
        }

        public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();

        public override void SetLength(long value) => throw new NotSupportedException();

        public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                inner.Dispose();
            }
            base.Dispose(disposing);
        }

        private int Seen(int read)
        {
            if (read > 0)
            {
                arrived();
            }
            return read;
        }
    }
}
