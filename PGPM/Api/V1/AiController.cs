using System.Text;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using PGPM.Ai;
using PGPM.Api.V1.Contracts;
using PGPM.Audit;
using PGPM.Auth;
using PGPM.Auth.Rights;
using PGPM.Sharing;

namespace PGPM.Api.V1;

/// <summary>
/// <i>Administration → AI</i> (docs/25 §4.7, PNMTD's <c>AiController</c>): the status and the request log with <i>AI: View</i>, the
/// models and their test with <i>AI: Manage</i>; the models a user may pick, and one's own usage, with <i>AI: Use</i>.
/// </summary>
[Route("api/v1/ai")]
[Authorize]
public sealed class AiController(AiAdmin admin, AiModels models) : V1ControllerBase
{
    [HttpGet("status")]
    [RequireRight(Area.Ai, Level.View)]
    public Task<AiStatus> Status(CancellationToken ct) => admin.StatusAsync(ct);

    [HttpGet("requests")]
    [RequireRight(Area.Ai, Level.View)]
    public Task<Paged<AiRequestItem>> Requests([FromQuery] AiRequestQuery query, CancellationToken ct) => admin.RequestsAsync(query, ct);

    [HttpGet("requests/{id:long}")]
    [RequireRight(Area.Ai, Level.View)]
    public async Task<AiRequestDetail> RequestDetail(long id, CancellationToken ct) => await admin.RequestAsync(id, await Viewer.OfAsync(HttpContext, ct), ct);

    /// <summary>The models of a use, for picking one (<c>?use=app.chat</c>); without <c>use</c>, every model with its settings (<i>AI: Manage</i>).</summary>
    [HttpGet("models/choices")]
    [RequireRight(Area.Ai, Level.Use)]
    public async Task<IReadOnlyList<AiModelChoiceItem>> Choices([FromQuery] string use, CancellationToken ct)
    {
        if (!AiUses.All.Contains(use))
        {
            throw ApiException.Invalid("use", $"One of {string.Join(", ", AiUses.All)}.");
        }
        var offered = await models.ForUseAsync(use, ct);
        return [.. offered.Select(m => new AiModelChoiceItem(m.Id, m.Label, m.Efforts, AiModels.EffortFor(m, null), m.Vision, m.DefaultFor.Contains(use)))];
    }

    [HttpGet("models")]
    [RequireRight(Area.Ai, Level.View)]
    public async Task<IReadOnlyList<AiModelItem>> Models(CancellationToken ct) => [.. (await models.AllAsync(ct)).Select(admin.ModelItem)];

    [HttpGet("models/options")]
    [RequireRight(Area.Ai, Level.View)]
    public AiModelOptions ModelOptions() => admin.ModelOptions();

    [HttpPost("models")]
    [RequireRight(Area.Ai, Level.Manage)]
    [Audit(AuditEvents.AiModelCreated)]
    public async Task<AiModelItem> Create(AiModelInput input, CancellationToken ct) => admin.ModelItem(await models.CreateAsync(input, ct));

    [HttpPut("models/{id:guid}")]
    [RequireRight(Area.Ai, Level.Manage)]
    [Audit(AuditEvents.AiModelUpdated)]
    public async Task<AiModelItem> Update(Guid id, AiModelInput input, CancellationToken ct) => admin.ModelItem(await models.UpdateAsync(id, input, ct));

    [HttpDelete("models/{id:guid}")]
    [RequireRight(Area.Ai, Level.Manage)]
    [Audit(AuditEvents.AiModelDeleted)]
    public async Task<IActionResult> Delete(Guid id, CancellationToken ct)
    {
        await models.DeleteAsync(id, ct);
        return NoContent();
    }

    [HttpPost("models/{id:guid}/test")]
    [RequireRight(Area.Ai, Level.Manage)]
    [Audit(AuditEvents.AiModelTested)]
    public Task<AiModelTestResult> Test(Guid id, CancellationToken ct) =>
        admin.TestAsync(id, User.UserId() ?? throw ApiException.Unauthorized(), ct);

    /// <summary>
    /// <c>pgpm.ai()</c> from an app (docs/25 P36): a run app's worker asks synchronously and gets <c>{text, model}</c>. With
    /// <c>stream: true</c> (a live app's <c>ev.ai</c>, docs/30 §7.1) the answer is <c>text/event-stream</c>: <c>data: {"delta":"…"}</c>
    /// per part, then <c>data: {"done":true,"text":"…"}</c>; a failure after the first part is <c>data: {"error":"…","message":"…"}</c>,
    /// one before it the usual problem. The caller going away stops the request upstream.
    /// </summary>
    [HttpPost("complete")]
    [RequireRight(Area.Ai, Level.Use)]
    [NotAudited("an app's question: in the AI's request log")]
    public async Task<ActionResult<Apps.Harness.AppAiAnswer>> Complete(Apps.Harness.AppAiRequest request, [FromServices] Apps.Harness.AppAi ai,
        CancellationToken ct)
    {
        var viewer = await Viewer.OfAsync(HttpContext, ct);
        if (!request.Stream)
        {
            return await ai.AskAsync(viewer, request, null, ct);
        }
        var started = false;
        async ValueTask SendAsync(JsonObject data)
        {
            if (!started)
            {
                started = true;
                Response.ContentType = "text/event-stream";
                Response.Headers.CacheControl = "no-store";
                Response.Headers["X-Accel-Buffering"] = "no";
            }
            await Response.Body.WriteAsync(Encoding.UTF8.GetBytes($"data: {data.ToJsonString()}\n\n"), ct);
            await Response.Body.FlushAsync(ct);
        }
        try
        {
            var answer = await ai.AskAsync(viewer, request, part => SendAsync(new JsonObject { ["delta"] = part }), ct);
            await SendAsync(new JsonObject { ["done"] = true, ["text"] = answer.Text });
        }
        catch (ApiException e) when (started)
        {
            await SendAsync(new JsonObject { ["error"] = e.Code, ["message"] = e.Message });
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            // The app stopped asking (Stop, the session's end): the request upstream is stopped and logged as such.
        }
        return new EmptyResult();
    }

    [HttpGet("usage")]
    [RequireRight(Area.Ai, Level.Use)]
    public Task<AiUsageReport> Usage(CancellationToken ct) => admin.UsageAsync(User.UserId() ?? throw ApiException.Unauthorized(), ct);
}
