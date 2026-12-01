using System.Text;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using PGPM.Ai;
using PGPM.Ai.Runs;
using PGPM.Apps.Harness;
using PGPM.Audit;
using PGPM.Auth;
using PGPM.Auth.Rights;
using PGPM.Sharing;

namespace PGPM.Api.V1;

/// <summary>
/// The apps' chat (docs/25 §9.2): <c>POST /api/v1/ai/runs</c> starts a run and its response is the run's SSE stream from event 0;
/// <c>GET …/events?after=</c> picks it up again after a reload or a lost connection; <c>POST …/stop</c>; the browser answers the
/// run's tools through <c>POST …/tool-results</c>. A user's own chats and their messages; the runs for <i>AI: View</i>.
/// </summary>
[Route("api/v1/ai")]
[Authorize]
public sealed class AiRunsController(AppChats chats, AiRuns runs) : V1ControllerBase
{
    private static readonly TimeSpan Heartbeat = TimeSpan.FromSeconds(15);

    private Guid Me => User.UserId() ?? throw ApiException.Unauthorized();

    [HttpPost("runs")]
    [RequireRight(Area.Ai, Level.Use)]
    [NotAudited("a chat of one's own: its requests are in the AI's request log")]
    public async Task Start(AiRunRequest request, [FromQuery] bool stream = true, CancellationToken ct = default)
    {
        var language = Request.Headers.AcceptLanguage.ToString().Split(',').FirstOrDefault()?.Split(';')[0].Trim() is { Length: > 0 } l ? l : "en";
        var run = await chats.StartAsync(await Viewer.OfAsync(HttpContext, ct), request, language, ct);
        if (!stream)
        {
            // Without the stream (a proxy that holds SSE back, the tests): the run's id, then its events by polling.
            await Response.WriteAsJsonAsync(new AiRunStarted(run.Id, run.ChatId), AppChats.Json, ct);
            return;
        }
        await StreamAsync(run, 0, ct);
    }

    /// <summary>The run's events after <c>after</c>: as SSE until the run ends, or (<c>follow=false</c>) as JSON, what there is now.</summary>
    [HttpGet("runs/{id:guid}/events")]
    [RequireRight(Area.Ai, Level.Use)]
    public async Task Events(Guid id, [FromQuery] long after, [FromQuery] bool follow = true, CancellationToken ct = default)
    {
        var run = chats.Own(id, Me);
        if (!follow)
        {
            var events = run.Snapshot().Where(e => e.Seq > after).Select(e => new AiRunEventItem(e.Seq, e.Type, e.Data)).ToList();
            await Response.WriteAsJsonAsync(new AiRunEvents(run.State, run.Finished, events), AppChats.Json, ct);
            return;
        }
        await StreamAsync(run, after, ct);
    }

    [HttpPost("runs/{id:guid}/stop")]
    [RequireRight(Area.Ai, Level.Use)]
    [NotAudited("one's own run")]
    public IActionResult Stop(Guid id)
    {
        chats.Own(id, Me).Stop();
        return NoContent();
    }

    /// <summary>Another user's run, stopped by an administrator.</summary>
    [HttpPost("runs/{id:guid}/stop-any")]
    [RequireRight(Area.Ai, Level.Manage)]
    [Audit(AuditEvents.AiRunStopped)]
    public IActionResult StopAny(Guid id)
    {
        (runs.Find(id) ?? throw ApiException.NotFound("Run")).Stop();
        return NoContent();
    }

    [HttpPost("runs/{id:guid}/tool-results")]
    [RequireRight(Area.Ai, Level.Use)]
    [NotAudited("the browser's answer to its run")]
    public IActionResult ToolResults(Guid id, AiToolResultsRequest request) =>
        chats.Own(id, Me).AnswerClient(request.CallId, request.Results) ? NoContent() : throw ApiException.Conflict("ai_not_waiting", "The run isn't waiting for that.");

    [HttpGet("runs")]
    [RequireRight(Area.Ai, Level.View)]
    public Task<IReadOnlyList<AiRunItem>> Runs(CancellationToken ct) => chats.RunsAsync(ct);

    [HttpGet("apps/{appId:guid}/chats")]
    [RequireRight(Area.Ai, Level.Use)]
    public async Task<IReadOnlyList<AiChatItem>> Chats(Guid appId, CancellationToken ct) => await chats.ChatsAsync(await Viewer.OfAsync(HttpContext, ct), appId, ct);

    [HttpGet("chats/{id:guid}/messages")]
    [RequireRight(Area.Ai, Level.Use)]
    public async Task<IReadOnlyList<AiChatMessageItem>> Messages(Guid id, CancellationToken ct) =>
        await chats.MessagesAsync(await Viewer.OfAsync(HttpContext, ct), id, ct);

    [HttpDelete("chats/{id:guid}")]
    [RequireRight(Area.Ai, Level.Use)]
    [NotAudited("a chat of one's own")]
    public async Task<IActionResult> DeleteChat(Guid id, CancellationToken ct)
    {
        await chats.DeleteAsync(await Viewer.OfAsync(HttpContext, ct), id, ct);
        return NoContent();
    }

    /// <summary>
    /// The run's events as SSE (PLM's <c>chat_run</c>): <c>id</c> is the event's number, a <c>ping</c> every 15 s repeats the last
    /// id, and nothing buffers it on the way (<c>X-Accel-Buffering: no</c>). Ends with the run.
    /// </summary>
    private async Task StreamAsync(AiRun run, long after, CancellationToken ct)
    {
        Response.ContentType = "text/event-stream";
        Response.Headers.CacheControl = "no-store";
        Response.Headers["X-Accel-Buffering"] = "no";
        Response.Headers["X-Run-Id"] = run.Id.ToString();
        await Response.Body.FlushAsync(ct);
        var last = after;
        await using var events = run.FollowAsync(after, ct).GetAsyncEnumerator(ct);
        Task<bool>? next = null;
        while (true)
        {
            next ??= events.MoveNextAsync().AsTask();
            var done = await Task.WhenAny(next, Task.Delay(Heartbeat, ct));
            if (done != next)
            {
                await WriteAsync(last, "ping", new JsonObject(), ct);
                continue;
            }
            if (!await next)
            {
                break;
            }
            next = null;
            var e = events.Current;
            last = e.Seq;
            await WriteAsync(e.Seq, e.Type, e.Data, ct);
        }
    }

    private async Task WriteAsync(long id, string type, JsonObject data, CancellationToken ct)
    {
        var text = $"id: {id}\nevent: {type}\ndata: {data.ToJsonString()}\n\n";
        await Response.Body.WriteAsync(Encoding.UTF8.GetBytes(text), ct);
        await Response.Body.FlushAsync(ct);
    }
}
