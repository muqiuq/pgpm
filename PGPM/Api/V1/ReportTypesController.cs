using Microsoft.AspNetCore.Mvc;
using PGPM.Api.V1.Contracts;
using PGPM.Audit;
using PGPM.Auth.Rights;
using PGPM.Reports;
using PGPM.Sharing;

namespace PGPM.Api.V1;

/// <summary>
/// The types of status reports (doc 16 §2.3, <i>Administration → Statuses → Report types</i>): <i>Configuration: Manage</i>.
/// Every user reads them from the sync; the list here adds how many reports each has. A type in use is archived, not deleted.
/// </summary>
[Route("api/v1/config/report-types")]
[RequireRight(Area.Configuration, Level.Manage)]
public sealed class ReportTypesController(ReportTypeService types) : V1ControllerBase
{
    [HttpGet]
    public async Task<IReadOnlyList<ReportTypeItem>> List(CancellationToken ct) => await types.ListAsync(ct);

    [HttpPost]
    [Audit(AuditEvents.ConfigCreated)]
    public async Task<ReportTypeItem> Create(ReportTypeRequest request, CancellationToken ct) =>
        await types.CreateAsync(await Viewer.OfAsync(HttpContext, ct), request, ct);

    [HttpPut("{id:guid}")]
    [Audit(AuditEvents.ConfigUpdated)]
    public async Task<ReportTypeItem> Update(Guid id, ReportTypeRequest request, CancellationToken ct) =>
        await types.UpdateAsync(await Viewer.OfAsync(HttpContext, ct), id, request, ct);

    /// <summary>Not offered for new reports any more; the reports keep it.</summary>
    [HttpPost("{id:guid}/archive")]
    [Audit(AuditEvents.ConfigArchived)]
    public async Task<ReportTypeItem> Archive(Guid id, CancellationToken ct) => await types.ArchiveAsync(await Viewer.OfAsync(HttpContext, ct), id, true, ct);

    [HttpPost("{id:guid}/unarchive")]
    [Audit(AuditEvents.ConfigUnarchived)]
    public async Task<ReportTypeItem> Unarchive(Guid id, CancellationToken ct) =>
        await types.ArchiveAsync(await Viewer.OfAsync(HttpContext, ct), id, false, ct);

    /// <summary>Every type's id in the new order.</summary>
    [HttpPut("order")]
    [Audit(AuditEvents.ConfigReordered)]
    public async Task<IReadOnlyList<ReportTypeItem>> Order(ReportTypeOrderRequest request, CancellationToken ct) =>
        await types.OrderAsync(await Viewer.OfAsync(HttpContext, ct), request, ct);

    /// <summary>Only a type without reports (409 <c>report_type_in_use</c>).</summary>
    [HttpDelete("{id:guid}")]
    [Audit(AuditEvents.ConfigDeleted)]
    public async Task<IActionResult> Delete(Guid id, CancellationToken ct)
    {
        await types.DeleteAsync(await Viewer.OfAsync(HttpContext, ct), id, ct);
        return NoContent();
    }
}
