using System.Collections.Concurrent;
using System.Text.Json.Nodes;
using System.Threading.Channels;
using Microsoft.Extensions.Options;
using PGPM.Api;
using PGPM.Lib.Helper;

namespace PGPM.Ai.Runs;

/// <summary>What runs a run: the harness of its subject (an app's, docs/25 §9).</summary>
public interface IAiRunner
{
    Task RunAsync(AiRun run, IServiceProvider services, CancellationToken ct);
}

/// <summary>
/// The runs (docs/25 §9.2; PLM's <c>ChatRuns</c>): in memory, each with its event log. A user has at most
/// <c>Ai:RunsPerUser</c> at once and starts at most <c>Ai:RunsPerHour</c>; at most <c>Ai:QueueCapacity</c> wait for one of
/// <c>Ai:Lanes</c>. A finished run is kept for 10 minutes, so that a client that lost its connection picks the answer up again.
/// One app is changed by one run at a time: a second waits (<see cref="AppBusy"/>).
/// </summary>
public sealed class AiRuns(IOptionsMonitor<AiOptions> options)
{
    public const string RunLimit = "ai_run_limit";
    public const string QueueFull = "ai_queue_full";

    private static readonly TimeSpan Kept = TimeSpan.FromMinutes(10);
    private readonly ConcurrentDictionary<Guid, AiRun> runs = new();
    private readonly ConcurrentDictionary<Guid, Queue<DateTime>> started = new();
    private readonly Channel<AiRun> queue = Channel.CreateUnbounded<AiRun>();
    private int waiting;

    public ChannelReader<AiRun> Queue => queue.Reader;

    public AiRun? Find(Guid id) => runs.GetValueOrDefault(id);

    public IEnumerable<AiRun> All => runs.Values;

    /// <summary>Whether another run is changing this app now.</summary>
    public bool AppBusy(Guid appId, Guid except) => runs.Values.Any(r => r.AppId == appId && r.Id != except && !r.Finished && r.State != AiRunState.Queued);

    /// <summary>Takes a place for a new run, or refuses with 429 <c>ai_run_limit</c> / 503 <c>ai_queue_full</c>.</summary>
    public void Admit(AiRun run)
    {
        var o = options.CurrentValue;
        Sweep();
        if (runs.Values.Count(r => r.UserId == run.UserId && !r.Finished) >= Math.Max(1, o.RunsPerUser))
        {
            throw new ApiException(StatusCodes.Status429TooManyRequests, RunLimit, "You have as many runs going as you may: wait for one to end.");
        }
        var hour = started.GetOrAdd(run.UserId, _ => new Queue<DateTime>());
        lock (hour)
        {
            while (hour.Count > 0 && hour.Peek() < Clock.UtcNow.AddHours(-1))
            {
                hour.Dequeue();
            }
            if (hour.Count >= Math.Max(1, o.RunsPerHour))
            {
                throw new ApiException(StatusCodes.Status429TooManyRequests, RunLimit, "You started as many runs this hour as you may.");
            }
            hour.Enqueue(Clock.UtcNow);
        }
        if (Interlocked.Increment(ref waiting) > Math.Max(1, o.QueueCapacity))
        {
            Interlocked.Decrement(ref waiting);
            throw new ApiException(StatusCodes.Status503ServiceUnavailable, QueueFull, "The AI is busy: try again in a minute.");
        }
        runs[run.Id] = run;
        run.Emit("queued", new JsonObject { ["position"] = waiting });
        queue.Writer.TryWrite(run);
    }

    /// <summary>A lane took the run.</summary>
    public void Taken() => Interlocked.Decrement(ref waiting);

    /// <summary>Forgets runs finished more than 10 minutes ago.</summary>
    public void Sweep()
    {
        foreach (var run in runs.Values.Where(r => r.Finished && r.FinishedAt < Clock.UtcNow - Kept).ToList())
        {
            runs.TryRemove(run.Id, out _);
        }
    }
}

/// <summary>
/// The lanes (PLM's <c>ChatRunWorker</c>): <c>Ai:Lanes</c> loops take runs from the queue and hand each to its runner, in a DI
/// scope of its own. Runs in the tests too (it is no background task); on shutdown, runs in flight fail with
/// <c>server_stopping</c>.
/// </summary>
public sealed class AiRunWorker(AiRuns runs, IServiceScopeFactory scopes, IOptionsMonitor<AiOptions> options, ILogger<AiRunWorker> logger)
    : BackgroundService
{
    protected override Task ExecuteAsync(CancellationToken stopping) =>
        Task.WhenAll(Enumerable.Range(0, Math.Max(1, options.CurrentValue.Lanes)).Select(_ => LaneAsync(stopping)));

    private async Task LaneAsync(CancellationToken stopping)
    {
        try
        {
            await foreach (var run in runs.Queue.ReadAllAsync(stopping))
            {
                runs.Taken();
                if (run.StopRequested)
                {
                    run.Finish(AiRunState.Stopped, "stopped", []);
                    continue;
                }
                using var linked = CancellationTokenSource.CreateLinkedTokenSource(stopping, run.Cancel.Token);
                await using var scope = scopes.CreateAsyncScope();
                run.Start();
                logger.LogInformation("AI run {Run} begun for {User} on app {App}", run.Id, run.UserId, run.AppId);
                try
                {
                    await scope.ServiceProvider.GetRequiredService<IAiRunner>().RunAsync(run, scope.ServiceProvider, linked.Token);
                }
                catch (OperationCanceledException) when (stopping.IsCancellationRequested)
                {
                    run.Finish(AiRunState.Failed, "failed", new JsonObject { ["code"] = "server_stopping", ["message"] = "The server is stopping." });
                }
                catch (OperationCanceledException) when (run.Cancel.IsCancellationRequested)
                {
                    run.Finish(AiRunState.Stopped, "stopped", []);
                }
                catch (Exception e)
                {
                    logger.LogError(e, "AI run {Run} failed", run.Id);
                    run.Finish(AiRunState.Failed, "failed", new JsonObject { ["code"] = "error", ["message"] = "Something went wrong on the server." }, e.Message);
                }
                finally
                {
                    run.Finish(AiRunState.Done, "done", new JsonObject { ["reason"] = "stop" });
                    logger.LogInformation("AI run {Run} ended {State} after {Rounds} rounds, {Cost} USD", run.Id, run.State, run.Rounds, run.Cost);
                }
            }
        }
        catch (OperationCanceledException) when (stopping.IsCancellationRequested)
        {
            // Shutting down.
        }
    }
}
