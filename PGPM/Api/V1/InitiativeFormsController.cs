using Microsoft.AspNetCore.Mvc;
using PGPM.Api.V1.Contracts;
using PGPM.Audit;
using PGPM.Auth.Rights;
using PGPM.Initiatives;
using PGPM.Sharing;

namespace PGPM.Api.V1;

/// <summary>
/// The initiative forms (doc 20 §6.4, <i>Administration → Initiative forms</i>): <i>Configuration: Manage</i>. Every user reads
/// them from the sync; the list here adds how many initiatives each has. A form in use is archived, not deleted.
/// </summary>
[Route("api/v1/config/initiative-forms")]
[RequireRight(Area.Configuration, Level.Manage)]
public sealed class InitiativeFormsController(InitiativeFormService forms) : V1ControllerBase
{
    [HttpGet]
    public async Task<IReadOnlyList<InitiativeFormItem>> List(CancellationToken ct) => await forms.ListAsync(ct);

    [HttpGet("{id:guid}")]
    public async Task<InitiativeFormItem> Get(Guid id, CancellationToken ct) => await forms.GetAsync(id, ct);

    [HttpPost]
    [Audit(AuditEvents.ConfigCreated)]
    public async Task<InitiativeFormItem> Create(InitiativeFormRequest request, CancellationToken ct) =>
        await forms.CreateAsync(await Viewer.OfAsync(HttpContext, ct), request, ct);

    [HttpPut("{id:guid}")]
    [Audit(AuditEvents.ConfigUpdated)]
    public async Task<InitiativeFormItem> Update(Guid id, InitiativeFormRequest request, CancellationToken ct) =>
        await forms.UpdateAsync(await Viewer.OfAsync(HttpContext, ct), id, request, ct);

    /// <summary>Not offered for new initiatives any more; the initiatives keep it.</summary>
    [HttpPost("{id:guid}/archive")]
    [Audit(AuditEvents.ConfigArchived)]
    public async Task<InitiativeFormItem> Archive(Guid id, CancellationToken ct) => await forms.ArchiveAsync(await Viewer.OfAsync(HttpContext, ct), id, true, ct);

    /// <summary>Offered again, if its fields still fit (409 <c>initiative_form_unfit</c>).</summary>
    [HttpPost("{id:guid}/unarchive")]
    [Audit(AuditEvents.ConfigUnarchived)]
    public async Task<InitiativeFormItem> Unarchive(Guid id, CancellationToken ct) =>
        await forms.ArchiveAsync(await Viewer.OfAsync(HttpContext, ct), id, false, ct);

    /// <summary>A copy of the form with its fields, <i>Goes to</i> and <i>Available to</i> (doc 23 §5): <i>Copy of …</i>, disabled.</summary>
    [HttpPost("{id:guid}/duplicate")]
    [Audit(AuditEvents.ConfigCreated)]
    public async Task<InitiativeFormItem> Duplicate(Guid id, CancellationToken ct) => await forms.DuplicateAsync(await Viewer.OfAsync(HttpContext, ct), id, ct);

    /// <summary>Every form's id in the new order.</summary>
    [HttpPut("order")]
    [Audit(AuditEvents.ConfigReordered)]
    public async Task<IReadOnlyList<InitiativeFormItem>> Order(InitiativeFormOrderRequest request, CancellationToken ct) =>
        await forms.OrderAsync(await Viewer.OfAsync(HttpContext, ct), request, ct);

    /// <summary>Only a form no initiative was submitted with (409 <c>initiative_form_in_use</c>).</summary>
    [HttpDelete("{id:guid}")]
    [Audit(AuditEvents.ConfigDeleted)]
    public async Task<IActionResult> Delete(Guid id, CancellationToken ct)
    {
        await forms.DeleteAsync(await Viewer.OfAsync(HttpContext, ct), id, ct);
        return NoContent();
    }
}
