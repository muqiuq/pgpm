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

    /// <summary><c>pgpm.ai()</c> from an app (docs/25 P36): its worker asks synchronously.</summary>
    [HttpPost("complete")]
    [RequireRight(Area.Ai, Level.Use)]
    [NotAudited("an app's question: in the AI's request log")]
    public async Task<Apps.Harness.AppAiAnswer> Complete(Apps.Harness.AppAiRequest request, [FromServices] Apps.Harness.AppAi ai, CancellationToken ct) =>
        await ai.AskAsync(await Viewer.OfAsync(HttpContext, ct), request, ct);

    [HttpGet("usage")]
    [RequireRight(Area.Ai, Level.Use)]
    public Task<AiUsageReport> Usage(CancellationToken ct) => admin.UsageAsync(User.UserId() ?? throw ApiException.Unauthorized(), ct);
}
