using System.Text.Json.Nodes;
using System.Threading.Channels;
using PGPM.Lib.Helper;

namespace PGPM.Ai.Runs;

/// <summary>Where a run stands (docs/25 §9.2).</summary>
public enum AiRunState { Queued, Running, WaitingClient, WaitingUser, Done, Failed, Stopped }

/// <summary>One event of a run's log: numbered from 1, its type, its JSON.</summary>
public sealed record AiRunEvent(long Seq, string Type, JsonObject Data);

/// <summary>
/// One run of the chat (docs/25 §9.2; PLM's <c>ChatRun</c>): who, which chat and app, the state, and the numbered event log a
/// client follows over SSE and picks up again from <c>after</c>. Subscribers get bounded channels; one that falls behind is
/// dropped and resumes from the log. Text and reasoning deltas are merged into the event before them, so that the log stays
/// small; <c>message</c> events are the truth. A browser answers the run's client tools through <see cref="AnswerClient"/>.
/// </summary>
public sealed class AiRun(Guid id, Guid userId, Guid chatId, Guid appId, string model, string? effort)
{
    private const int MaxEventChars = 4 * 1024 * 1024;
    private readonly Lock gate = new();
    private readonly List<AiRunEvent> events = [];
    private readonly List<Channel<AiRunEvent>> subscribers = [];
    private int chars;
    private TaskCompletionSource<JsonArray>? client;
    private string? clientCallId;

    public Guid Id { get; } = id;

    public Guid UserId { get; } = userId;

    public Guid ChatId { get; } = chatId;

    public Guid AppId { get; } = appId;

    public string Model { get; } = model;

    public string? Effort { get; set; } = effort;

    /// <summary>What the runner needs to start (the apps' chat: <c>AppRunInput</c>).</summary>
    public object? Input { get; init; }

    public AiRunState State { get; private set; } = AiRunState.Queued;

    public DateTime CreatedAt { get; } = Clock.UtcNow;

    public DateTime? StartedAt { get; private set; }

    public DateTime? FinishedAt { get; private set; }

    public int Rounds { get; set; }

    public int TokensIn { get; set; }

    public int TokensOut { get; set; }

    public int CacheRead { get; set; }

    public decimal Cost { get; set; }

    public bool Escalated { get; set; }

    /// <summary>The verification of the last version: <c>clean</c>, <c>warnings</c>, <c>errors</c>, or null without a change.</summary>
    public string? Checked { get; set; }

    public string? Error { get; private set; }

    /// <summary>Stop: the lane's token fires, which cancels the provider's request (it stops billing).</summary>
    public CancellationTokenSource Cancel { get; } = new();

    /// <summary>Stop was pressed before the run was taken: it is stopped as soon as it is.</summary>
    public bool StopRequested { get; private set; }

    public bool Finished => State is AiRunState.Done or AiRunState.Failed or AiRunState.Stopped or AiRunState.WaitingUser;

    public void Start()
    {
        lock (gate)
        {
            State = AiRunState.Running;
            StartedAt = Clock.UtcNow;
        }
    }

    public void Stop()
    {
        StopRequested = true;
        Cancel.Cancel();
        lock (gate)
        {
            client?.TrySetCanceled();
        }
    }

    /// <summary>Ends the run: the last event, the subscribers' channels completed.</summary>
    public void Finish(AiRunState state, string type, JsonObject data, string? error = null)
    {
        lock (gate)
        {
            if (Finished)
            {
                return;
            }
            State = state;
            Error = error;
            FinishedAt = Clock.UtcNow;
        }
        Emit(type, data);
        lock (gate)
        {
            foreach (var s in subscribers)
            {
                s.Writer.TryComplete();
            }
            subscribers.Clear();
        }
    }

    public void Emit(string type, JsonObject data)
    {
        AiRunEvent added;
        List<Channel<AiRunEvent>> to;
        lock (gate)
        {
            // Consecutive pieces of text (of reasoning) become one event: the log stays small, a replay draws the same.
            if (type is "text" or "reasoning" && events.Count > 0 && events[^1].Type == type && subscribers.Count == 0)
            {
                var last = events[^1];
                last.Data["delta"] = last.Data["delta"]!.GetValue<string>() + data["delta"]!.GetValue<string>();
                chars += data["delta"]!.GetValue<string>().Length;
                return;
            }
            var size = data.ToJsonString().Length;
            if (chars + size > MaxEventChars && type is "text" or "reasoning")
            {
                return;
            }
            chars += size;
            added = new AiRunEvent(events.Count + 1, type, data);
            events.Add(added);
            to = [.. subscribers];
        }
        foreach (var s in to)
        {
            if (!s.Writer.TryWrite(added))
            {
                // Fell behind: dropped; it resumes from the log.
                lock (gate)
                {
                    subscribers.Remove(s);
                }
                s.Writer.TryComplete();
            }
        }
    }

    /// <summary>The events after <paramref name="after"/>, then everything new until the run ends (or the subscriber falls behind).</summary>
    public async IAsyncEnumerable<AiRunEvent> FollowAsync(long after, [System.Runtime.CompilerServices.EnumeratorCancellation] CancellationToken ct)
    {
        var channel = Channel.CreateBounded<AiRunEvent>(new BoundedChannelOptions(4096) { FullMode = BoundedChannelFullMode.DropWrite });
        List<AiRunEvent> backlog;
        bool done;
        lock (gate)
        {
            backlog = events.Where(e => e.Seq > after).ToList();
            done = Finished;
            if (!done)
            {
                subscribers.Add(channel);
            }
        }
        var last = after;
        foreach (var e in backlog)
        {
            last = e.Seq;
            yield return e;
        }
        if (done)
        {
            yield break;
        }
        await foreach (var e in channel.Reader.ReadAllAsync(ct))
        {
            if (e.Seq > last)
            {
                last = e.Seq;
                yield return e;
            }
        }
    }

    public IReadOnlyList<AiRunEvent> Snapshot()
    {
        lock (gate)
        {
            return [.. events];
        }
    }

    /// <summary>
    /// Sends the browser its tools (<c>client_call</c>) and waits for its answers, at most <paramref name="wait"/>: null when it
    /// didn't answer in time (docs/25 §9.2).
    /// </summary>
    public async Task<JsonArray?> AskClientAsync(JsonArray calls, TimeSpan wait, CancellationToken ct)
    {
        var callId = Ids.New().ToString();
        var pending = new TaskCompletionSource<JsonArray>(TaskCreationOptions.RunContinuationsAsynchronously);
        lock (gate)
        {
            client = pending;
            clientCallId = callId;
            State = AiRunState.WaitingClient;
        }
        Emit("client_call", new JsonObject { ["id"] = callId, ["calls"] = calls });
        try
        {
            return await pending.Task.WaitAsync(wait, ct);
        }
        catch (TimeoutException)
        {
            return null;
        }
        finally
        {
            lock (gate)
            {
                client = null;
                clientCallId = null;
                if (State == AiRunState.WaitingClient)
                {
                    State = AiRunState.Running;
                }
            }
        }
    }

    /// <summary>The browser's answers to the pending <c>client_call</c>; false when none is pending under that id.</summary>
    public bool AnswerClient(string callId, JsonArray results)
    {
        lock (gate)
        {
            return client is not null && clientCallId == callId && client.TrySetResult(results);
        }
    }
}
