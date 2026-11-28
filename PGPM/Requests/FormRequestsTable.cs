using System.Linq.Expressions;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using PGPM.Api;
using PGPM.Api.V1.Contracts;
using PGPM.Data;
using PGPM.Items;
using PGPM.Lib.Helper;
using PGPM.Sharing;
using PGPM.Sync;

namespace PGPM.Requests;

/// <summary>
/// <c>form_requests</c> (doc 17 §3, §4): a request to fill out one section of an idea or project, for one person on it. Visible
/// like the section's values: the item readable and the section visible. Inserted with <i>edit</i> on the item by a user for whom
/// the section is editable (one delegates what one could do oneself), for a person whose user has at least <i>report</i> and sees
/// the section, the section on the item; one open request per item, section and person – asking again edits it (the later
/// insert's message and due date). Patched while open: the message and due date by the requester (or <i>manage</i>);
/// <c>state</c> → <c>submitted</c> by the requested person's user only, with the section's required fields filled – the server
/// sets who and when, the revision and the snapshot of the values –, → <c>cancelled</c> by the requester or <i>manage</i>. Never
/// deleted by clients (cancelled instead); the system ends it when its person no longer qualifies (<see cref="FormRequestEndings"/>).
/// </summary>
public sealed class FormRequestsTable() : SyncTable<FormRequestEntity>("form_requests")
{
    public const int MaxMessage = 1000;

    public override IReadOnlyList<ParentRef> Parents { get; } =
    [
        new("items", "itemId", DeletedWithParent: true), new("sections", "sectionId", DeletedWithParent: true),
        new("persons", "personId", DeletedWithParent: true),
    ];

    /// <summary>The snapshot is the History's (doc 17 §3): read through <c>GET /api/v1/history/revisions/{id}</c>, never delivered.</summary>
    public override IReadOnlySet<string> Hidden { get; } = new HashSet<string>(StringComparer.Ordinal) { "submittedValues" };

    public override IReadOnlySet<string> ServerOwned { get; } = new HashSet<string>(StringComparer.Ordinal)
    {
        "state", "submittedAt", "submittedBy", "endedWhy", "revision",
    };

    public override IReadOnlySet<string> Patchable { get; } = new HashSet<string>(StringComparer.Ordinal) { "message", "dueOn", "state" };

    /// <summary>A state change is no conflict to decide: it is refused unless the request is still open (<see cref="ValidateAsync"/>).</summary>
    public override IReadOnlySet<string> LastWriterWins { get; } = new HashSet<string>(StringComparer.Ordinal) { "state" };

    /// <summary>The section and the person are the subject; who submitted when is the entry's.</summary>
    public override IReadOnlySet<string> HistoryHidden { get; } = new HashSet<string>(StringComparer.Ordinal)
    {
        "itemId", "sectionId", "personId", "submittedAt", "submittedBy",
    };

    protected override DuplicateMerge Merge => DuplicateMerge.PatchOverwrite;

    protected override IReadOnlyList<string> MergeKeys { get; } = ["message", "dueOn"];

    protected override FormRequestEntity Create() => new();

    public override IQueryable<FormRequestEntity> Visible(IQueryable<FormRequestEntity> rows, Viewer viewer, AccessService access)
    {
        var items = access.ReadableItems(viewer);
        var sections = access.VisibleSections(access.Db.Sections, viewer);
        return rows.Where(r => items.Any(i => i.Id == r.ItemId) && sections.Any(s => s.Id == r.SectionId));
    }

    protected override Guid? ItemOf(FormRequestEntity row) => row.ItemId;

    protected override async Task AuthorizeInsertAsync(SyncWrite w, FormRequestEntity row, SyncMutationIn m, CancellationToken ct)
    {
        var item = await RequireParentItemAsync(w, row.ItemId, ItemAccess.Edit, ct);
        if (item.Type is not (ItemType.Idea or ItemType.Project))
        {
            throw Invalid("itemId", "Requests are for the sections of ideas and projects.");
        }
        if (!await w.Access.VisibleSections(w.Db.Sections.AsNoTracking(), w.Viewer).AnyAsync(s => s.Id == row.SectionId && !s.Deleted, ct))
        {
            throw new SyncRejection(SyncCodes.ParentMissing, "The section doesn't exist (or you may not see it).");
        }
        if (!await FormRequests.SectionOnItemAsync(w.Db, row.ItemId, row.SectionId, ct))
        {
            throw Invalid("sectionId", "The item doesn't show this section.");
        }
        if (!(await w.Access.EditableSectionsAsync(w.Viewer, [row.SectionId], ct)).Contains(row.SectionId))
        {
            throw new SyncRejection(SyncCodes.MissingAccess, "The section is not editable for you: you can only ask for what you could fill out yourself.");
        }
        var name = await w.Db.Persons.AsNoTracking().Where(p => p.Id == row.PersonId && !p.Deleted).Select(p => p.DisplayName).FirstOrDefaultAsync(ct)
            ?? throw new SyncRejection(SyncCodes.ParentMissing, "The person doesn't exist.");
        if (await FormRequests.WhyNotAsync(w.Db, row.ItemId, row.SectionId, row.PersonId, ct) is { } reason)
        {
            throw Invalid("personId", FormRequestReasons.Text(reason, name));
        }
    }

    protected override Task PrepareInsertAsync(SyncWrite w, FormRequestEntity row, CancellationToken ct)
    {
        row.State = FormRequestState.Open;
        row.SubmittedAt = null;
        row.SubmittedBy = null;
        row.EndedWhy = null;
        row.Revision = null;
        row.SubmittedValues = null;
        return Task.CompletedTask;
    }

    /// <summary>The message and due date: by the requester with edit, or with manage – while the request is open.</summary>
    protected override async Task AuthorizePatchAsync(SyncWrite w, FormRequestEntity row, IReadOnlyCollection<string> keys, CancellationToken ct)
    {
        if (!keys.Any(k => k is "message" or "dueOn"))
        {
            return;
        }
        if (row.State != FormRequestState.Open)
        {
            throw Invalid("state", $"The request is {Data.EnumText.Of(row.State)}: request again.", await CurrentAsync(w, row, ct));
        }
        await RequireRequesterAsync(w, row, ct);
    }

    /// <summary>The requester (who created it) with edit on the item, or anyone with manage: <c>missing_access</c> otherwise.</summary>
    private async Task RequireRequesterAsync(SyncWrite w, FormRequestEntity row, CancellationToken ct)
    {
        var access = await w.Access.ItemAccessAsync(w.Viewer, row.ItemId, ct);
        if (access >= ItemAccess.Manage || (access >= ItemAccess.Edit && row.CreatedBy == w.Viewer.UserId))
        {
            return;
        }
        throw new SyncRejection(SyncCodes.MissingAccess, "Only the requester or someone who manages the item changes the request.",
            await CurrentAsync(w, await StoredAsync(w, row, ct), ct));
    }

    private static async Task<FormRequestEntity> StoredAsync(SyncWrite w, FormRequestEntity row, CancellationToken ct) =>
        await w.Db.FormRequests.AsNoTracking().FirstOrDefaultAsync(r => r.Id == row.Id, ct) ?? row;

    protected override void Validate(FormRequestEntity row, ApiValidator v) =>
        v.Check(row.Message is null || row.Message.Trim().Length is >= 1 and <= MaxMessage && row.Message.Length <= MaxMessage, "message",
            $"1 to {MaxMessage:N0} characters, or none.");

    /// <summary>
    /// A change of <c>state</c>, from <c>open</c> only: <c>submitted</c> by the requested person's user, with every required field of
    /// the section filled (refused naming those that aren't); <c>cancelled</c> by the requester or manage; never back to open.
    /// </summary>
    protected override async Task ValidateAsync(SyncWrite w, FormRequestEntity row, IReadOnlyCollection<string>? changed, ApiValidator v, CancellationToken ct)
    {
        if (changed is null || !changed.Contains("state"))
        {
            return;
        }
        var stored = await StoredAsync(w, row, ct);
        if (stored.State != FormRequestState.Open)
        {
            throw Invalid("state", $"The request is {Data.EnumText.Of(stored.State)}: request again.", await CurrentAsync(w, stored, ct));
        }
        switch (row.State)
        {
            case FormRequestState.Submitted:
                if (w.Viewer.PersonId != row.PersonId || await w.Access.ItemAccessAsync(w.Viewer, row.ItemId, ct) < ItemAccess.Report)
                {
                    throw new SyncRejection(SyncCodes.MissingAccess, "Only the requested person submits the request.", await CurrentAsync(w, stored, ct));
                }
                var missing = await FormRequests.MissingAsync(w.Db, row.ItemId, row.SectionId, ct);
                if (missing.Count > 0)
                {
                    v.Add("state", $"These required fields have no value yet: {string.Join(", ", missing)}.");
                }
                break;
            case FormRequestState.Cancelled:
                await RequireRequesterAsync(w, row, ct);
                break;
            default:
                v.Add("state", "A request isn't reopened: request again.");
                break;
        }
    }

    /// <summary>The server's part of a state change: who submitted when, the revision and the snapshot; why it was cancelled.</summary>
    protected override async Task AfterPatchAsync(SyncWrite w, FormRequestEntity row, IReadOnlyCollection<string> applied, CancellationToken ct)
    {
        if (!applied.Contains("state"))
        {
            return;
        }
        if (row.State == FormRequestState.Submitted)
        {
            row.SubmittedAt = Clock.UtcNow;
            row.SubmittedBy = w.Viewer.UserId;
            row.Revision = await FormRequests.NextRevisionAsync(w.Db, row.ItemId, row.SectionId, ct);
            row.SubmittedValues = await FormRequests.SnapshotAsync(w.Db, row.ItemId, row.SectionId, ct);
        }
        else if (row.State == FormRequestState.Cancelled)
        {
            row.EndedWhy = FormRequestEnding.Cancelled;
        }
    }

    protected override Expression<Func<FormRequestEntity, bool>>? SamePair(FormRequestEntity row) =>
        row.State != FormRequestState.Open ? null
        : r => r.ItemId == row.ItemId && r.SectionId == row.SectionId && r.PersonId == row.PersonId && r.State == FormRequestState.Open;
}
