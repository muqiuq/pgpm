using System.Linq.Expressions;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using PGPM.Api;
using PGPM.Api.V1.Contracts;
using PGPM.Config;
using PGPM.Data;
using PGPM.Lib.Helper;
using PGPM.Sharing;
using PGPM.Sync;

namespace PGPM.Items;

/// <summary>What the tables below an item share: the item decides visibility (read) and changes (edit).</summary>
internal static partial class ItemRules
{
    [GeneratedRegex("^#[0-9a-fA-F]{6}$")]
    public static partial Regex Color();

    public static ApiValidator CheckKey(this ApiValidator v, string? key, string field) =>
        v.Check(FractionalKey.IsValid(key), field, "A fractional index key (docs/02 §10).");

    /// <summary>The project of a milestone, if the milestone is live.</summary>
    public static async Task<Guid?> ItemOfMilestoneAsync(PgpmDbContext db, Guid milestoneId, CancellationToken ct) =>
        await db.Milestones.AsNoTracking().Where(m => m.Id == milestoneId && !m.Deleted).Select(m => (Guid?)m.ItemId).FirstOrDefaultAsync(ct);

    /// <summary>The project of a milestone for the History, from the context's tracked rows or the database.</summary>
    public static Guid? ItemOfMilestone(PgpmDbContext db, Guid milestoneId) =>
        db.Milestones.Local.FirstOrDefault(m => m.Id == milestoneId)?.ItemId
        ?? db.Milestones.IgnoreQueryFilters().AsNoTracking().Where(m => m.Id == milestoneId).Select(m => (Guid?)m.ItemId).FirstOrDefault();
}

/// <summary>
/// <c>assignments</c> (docs/02 §6): a person on an item or a milestone, once each (a duplicate insert is merged into the
/// existing row). Visible and changed with the item (edit); a role that grants access on the item (doc 15 §2.2) needs more –
/// see the section "roles that grant access" below.
/// </summary>
public sealed class AssignmentsTable() : SyncTable<AssignmentEntity>("assignments")
{
    public override IReadOnlyList<ParentRef> Parents { get; } =
    [
        new("items", "itemId", DeletedWithParent: true), new("milestones", "milestoneId", DeletedWithParent: true),
        new("persons", "personId", DeletedWithParent: true),
    ];

    public override IReadOnlySet<string> Patchable { get; } = new HashSet<string>(StringComparer.Ordinal) { "role", "roleId", "sortOrder" };

    /// <summary>The person and the milestone are the History's subject.</summary>
    public override IReadOnlySet<string> HistoryHidden { get; } = new HashSet<string>(StringComparer.Ordinal)
    {
        "itemId", "milestoneId", "personId", "sortOrder",
    };

    protected override AssignmentEntity Create() => new();

    public override IQueryable<AssignmentEntity> Visible(IQueryable<AssignmentEntity> rows, Viewer viewer, AccessService access)
    {
        var items = access.ReadableItems(viewer);
        var milestones = access.Db.Milestones.Where(m => items.Any(i => i.Id == m.ItemId));
        return rows.Where(a => (a.ItemId != null && items.Any(i => i.Id == a.ItemId)) || (a.MilestoneId != null && milestones.Any(m => m.Id == a.MilestoneId)));
    }

    protected override Guid? ItemOf(PgpmDbContext db, AssignmentEntity row) =>
        row.ItemId ?? (row.MilestoneId is { } m ? ItemRules.ItemOfMilestone(db, m) : null);

    private static async Task<Guid> ItemIdAsync(SyncWrite w, AssignmentEntity row, CancellationToken ct) =>
        row.ItemId ?? (row.MilestoneId is { } m ? await ItemRules.ItemOfMilestoneAsync(w.Db, m, ct) : null)
        ?? throw new SyncRejection(SyncCodes.ParentMissing, "The milestone doesn't exist.");

    protected override async Task AuthorizeInsertAsync(SyncWrite w, AssignmentEntity row, SyncMutationIn m, CancellationToken ct)
    {
        if ((row.ItemId is null) == (row.MilestoneId is null))
        {
            throw Invalid("itemId", "Either an item or a milestone.");
        }
        var grants = await GrantsAsync(w, row, row.RoleId, ct);
        await RequireParentItemAsync(w, await ItemIdAsync(w, row, ct), NeededToAssign(grants), ct);
        RefuseMcp(w, grants, null);
        if (!await w.Db.Persons.AnyAsync(p => p.Id == row.PersonId && !p.Deleted, ct))
        {
            throw new SyncRejection(SyncCodes.ParentMissing, "The person doesn't exist.");
        }
    }

    /// <summary>Edit on the item; a change of the role also what the old role needs (the new one's in <see cref="ValidateAsync"/>).</summary>
    protected override async Task AuthorizePatchAsync(SyncWrite w, AssignmentEntity row, IReadOnlyCollection<string> keys, CancellationToken ct)
    {
        var grants = keys.Contains("roleId") ? await GrantsAsync(w, row, row.RoleId, ct) : ItemAccess.None;
        await RequireItemAccessAsync(w, row, await ItemIdAsync(w, row, ct), NeededToAssign(grants), ct);
        RefuseMcp(w, grants, await CurrentAsync(w, row, ct));
    }

    protected override async Task AuthorizeDeleteAsync(SyncWrite w, AssignmentEntity row, CancellationToken ct)
    {
        var grants = await GrantsAsync(w, row, row.RoleId, ct);
        await RequireItemAccessAsync(w, row, await ItemIdAsync(w, row, ct), NeededToAssign(grants), ct);
        RefuseMcp(w, grants, await CurrentAsync(w, row, ct));
    }

    protected override void Validate(AssignmentEntity row, ApiValidator v) =>
        v.Check(row.Role is null || row.Role.Trim().Length is >= 1 and <= 100, "role", "1 to 100 characters, or none.").CheckKey(row.SortOrder, "sortOrder");

    /// <summary>
    /// A role is a configured one that isn't deleted; the new role of a patch needs its level to assign (as the old one did in
    /// <see cref="AuthorizePatchAsync"/>), refused with the row as stored.
    /// </summary>
    protected override async Task ValidateAsync(SyncWrite w, AssignmentEntity row, IReadOnlyCollection<string>? changed, ApiValidator v, CancellationToken ct)
    {
        if (row.RoleId is not { } roleId || (changed is not null && !changed.Contains("roleId")))
        {
            return;
        }
        if (!await w.Db.AssignmentRoles.AnyAsync(r => r.Id == roleId && !r.Deleted, ct))
        {
            v.Add("roleId", "A configured role.");
            return;
        }
        if (changed is null)
        {
            return;
        }
        var grants = await GrantsAsync(w, row, roleId, ct);
        var needed = NeededToAssign(grants);
        if (grants != ItemAccess.None && (await w.Access.ItemAccessAsync(w.Viewer, await ItemIdAsync(w, row, ct), ct) < needed || w.Source == ChangeSource.Mcp))
        {
            var stored = await w.Db.Assignments.AsNoTracking().FirstAsync(a => a.Id == row.Id, ct);
            var current = await CurrentAsync(w, stored, ct);
            RefuseMcp(w, grants, current);
            throw new SyncRejection(SyncCodes.MissingAccess, $"You need {needed.ToString().ToLowerInvariant()} access to the item.", current);
        }
    }

    protected override Expression<Func<AssignmentEntity, bool>> SamePair(AssignmentEntity row)
    {
        if (row.ItemId is { } item)
        {
            return a => a.ItemId == item && a.PersonId == row.PersonId;
        }
        var milestone = row.MilestoneId;
        return a => a.MilestoneId == milestone && a.PersonId == row.PersonId;
    }

    // --- roles that grant access (doc 15 §2.2, §2.5) --------------------------------------------------------------------

    /// <summary>
    /// What a role gives on this assignment: its <c>grants</c> on an item, nothing on a milestone (decision #8), nothing without a
    /// configured, live role.
    /// </summary>
    private static async Task<ItemAccess> GrantsAsync(SyncWrite w, AssignmentEntity row, Guid? roleId, CancellationToken ct) =>
        row.ItemId is null || roleId is not { } id ? ItemAccess.None
        : await w.Db.AssignmentRoles.AsNoTracking().Where(r => r.Id == id && !r.Deleted).Select(r => r.Grants).FirstOrDefaultAsync(ct);

    /// <summary>The assign rule (decision #2): edit on the item for a role granting nothing, read or report; manage for edit or manage.</summary>
    public static ItemAccess NeededToAssign(ItemAccess grants) => grants >= ItemAccess.Edit ? ItemAccess.Manage : ItemAccess.Edit;

    /// <summary>An MCP token never changes access (docs/09 §5): no assignment with a granting role added, changed or removed.</summary>
    private static void RefuseMcp(SyncWrite w, ItemAccess grants, System.Text.Json.Nodes.JsonObject? current)
    {
        if (w.Source == ChangeSource.Mcp && grants != ItemAccess.None)
        {
            throw new SyncRejection(SyncCodes.AccessChangeNotAllowed,
                "The role grants access to the item: an assistant doesn't change who has access. Assign it in PGPM.", current);
        }
    }

    public override async Task<SyncMutationResult> InsertAsync(SyncWrite w, SyncMutationIn m, CancellationToken ct) =>
        await WithAccessChangeAsync(w, IdIn(m.Row, "itemId"), null, IdIn(m.Row, "roleId"), () => base.InsertAsync(w, m, ct), ct);

    public override async Task<SyncMutationResult> PatchAsync(SyncWrite w, SyncMutationIn m, CancellationToken ct)
    {
        var stored = await w.Db.Assignments.AsNoTracking().Where(a => a.Id == m.Id).Select(a => new { a.ItemId, a.RoleId }).FirstOrDefaultAsync(ct);
        var role = m.Changes?.TryGetValue("roleId", out var change) == true ? IdIn(change, "new") : stored?.RoleId;
        return await WithAccessChangeAsync(w, stored?.ItemId, stored?.RoleId, role, () => base.PatchAsync(w, m, ct), ct);
    }

    /// <summary>A person removed from the item ends the open form requests for them (doc 17 §2.5), whatever the role.</summary>
    public override async Task<SyncMutationResult> DeleteAsync(SyncWrite w, SyncMutationIn m, CancellationToken ct)
    {
        var stored = await w.Db.Assignments.AsNoTracking().Where(a => a.Id == m.Id && !a.Deleted).Select(a => new { a.ItemId, a.RoleId })
            .FirstOrDefaultAsync(ct);
        var result = await WithAccessChangeAsync(w, stored?.ItemId, stored?.RoleId, null, () => base.DeleteAsync(w, m, ct), ct);
        if (stored?.ItemId is { } item && result.Status == SyncStatus.Accepted)
        {
            await Requests.FormRequestEndings.CheckItemAsync(w.Db, item, ct);
        }
        return result;
    }

    /// <summary>
    /// A change of an item assignment whose role grants access, before or after (docs/02 §11.5, as a share's): once accepted,
    /// the item's subtree is re-stamped – a person who just got access receives it, the others its new <c>access</c> – and the
    /// users who lost access entirely get an eviction.
    /// </summary>
    private static async Task<SyncMutationResult> WithAccessChangeAsync(SyncWrite w, Guid? itemId, Guid? oldRole, Guid? newRole,
        Func<Task<SyncMutationResult>> apply, CancellationToken ct)
    {
        var granting = itemId is not null && (oldRole is not null || newRole is not null)
            && await w.Access.GrantingRoles().AnyAsync(r => r.Id == oldRole || r.Id == newRole, ct);
        var before = granting ? await w.Access.UsersWithItemAccessAsync(itemId!.Value, ct) : null;
        var result = await apply();
        if (before is null || result.Status is not (SyncStatus.Accepted or SyncStatus.Partial) || result.MergedInto is not null)
        {
            return result;
        }
        await w.Access.RestampAsync("items", itemId!.Value, ct);
        var after = await w.Access.UsersWithItemAccessAsync(itemId.Value, ct);
        await w.Access.EvictAsync([.. before.Except(after)], DeleteRootKind.Item, itemId.Value, ct);
        await w.Db.SaveChangesAsync(ct);
        // A role's access gone or lowered ends the requests its person can't answer any more (doc 17 §2.5).
        await Requests.FormRequestEndings.CheckItemAsync(w.Db, itemId.Value, ct);
        return result;
    }

    /// <summary>A uuid member of a mutation's row or change, if it holds one.</summary>
    private static Guid? IdIn(System.Text.Json.Nodes.JsonObject? json, string key) =>
        json?[key] is System.Text.Json.Nodes.JsonValue v && v.GetValueKind() == JsonValueKind.String && Guid.TryParse(v.GetValue<string>(), out var id)
            ? id : null;
}

/// <summary>
/// <c>item_links</c> (docs/02 §6, docs/01 §4.7): belongs to its source item (edit to add or remove, read to see); the target
/// must be readable when the link is made. Deleting either item tombstones the link in that delete's batch.
/// </summary>
public sealed class ItemLinksTable() : SyncTable<ItemLinkEntity>("item_links")
{
    public override IReadOnlyList<ParentRef> Parents { get; } =
        [new("items", "fromItemId", DeletedWithParent: true), new("items", "toItemId", DeletedWithParent: true)];

    /// <summary>The relation and its target are the History's subject.</summary>
    public override IReadOnlySet<string> HistoryHidden { get; } = new HashSet<string>(StringComparer.Ordinal) { "fromItemId", "toItemId", "relation" };

    protected override ItemLinkEntity Create() => new();

    public override IQueryable<ItemLinkEntity> Visible(IQueryable<ItemLinkEntity> rows, Viewer viewer, AccessService access)
    {
        var items = access.ReadableItems(viewer);
        return rows.Where(l => items.Any(i => i.Id == l.FromItemId));
    }

    protected override Guid? ItemOf(ItemLinkEntity row) => row.FromItemId;

    protected override async Task AuthorizeInsertAsync(SyncWrite w, ItemLinkEntity row, SyncMutationIn m, CancellationToken ct)
    {
        await RequireParentItemAsync(w, row.FromItemId, ItemAccess.Edit, ct);
        if (row.ToItemId != row.FromItemId)
        {
            await RequireParentItemAsync(w, row.ToItemId, ItemAccess.Read, ct);
        }
    }

    protected override Task AuthorizeDeleteAsync(SyncWrite w, ItemLinkEntity row, CancellationToken ct) =>
        RequireItemAccessAsync(w, row, row.FromItemId, ItemAccess.Edit, ct);

    protected override void Validate(ItemLinkEntity row, ApiValidator v) =>
        v.Check(row.FromItemId != row.ToItemId, "toItemId", "An item doesn't link to itself.");

    protected override Expression<Func<ItemLinkEntity, bool>> SamePair(ItemLinkEntity row) =>
        l => l.FromItemId == row.FromItemId && l.ToItemId == row.ToItemId && l.Relation == row.Relation;
}

/// <summary>
/// <c>item_sections</c> (docs/02 §7.6): the sections an idea or a project shows; the section applies to the item's type.
/// Removing one keeps its values. Visible with the item and the section.
/// </summary>
public sealed class ItemSectionsTable() : SyncTable<ItemSectionEntity>("item_sections")
{
    public override IReadOnlyList<ParentRef> Parents { get; } =
        [new("items", "itemId", DeletedWithParent: true), new("sections", "sectionId", DeletedWithParent: true)];

    public override IReadOnlySet<string> Patchable { get; } = new HashSet<string>(StringComparer.Ordinal) { "sortOrder" };

    /// <summary>The section is the History's subject: <i>added</i>, <i>removed</i>.</summary>
    public override IReadOnlySet<string> HistoryHidden { get; } = new HashSet<string>(StringComparer.Ordinal) { "itemId", "sectionId", "sortOrder" };

    protected override ItemSectionEntity Create() => new();

    public override IQueryable<ItemSectionEntity> Visible(IQueryable<ItemSectionEntity> rows, Viewer viewer, AccessService access)
    {
        var items = access.ReadableItems(viewer);
        var sections = access.VisibleSections(access.Db.Sections, viewer);
        return rows.Where(s => items.Any(i => i.Id == s.ItemId) && sections.Any(x => x.Id == s.SectionId));
    }

    protected override Guid? ItemOf(ItemSectionEntity row) => row.ItemId;

    protected override async Task AuthorizeInsertAsync(SyncWrite w, ItemSectionEntity row, SyncMutationIn m, CancellationToken ct)
    {
        var item = await RequireParentItemAsync(w, row.ItemId, ItemAccess.Edit, ct);
        var section = await w.Access.VisibleSections(w.Db.Sections.AsNoTracking(), w.Viewer).FirstOrDefaultAsync(s => s.Id == row.SectionId && !s.Deleted, ct)
            ?? throw new SyncRejection(SyncCodes.ParentMissing, "The section doesn't exist.");
        if (section.IsArchived || !section.AppliesTo.Contains(item.Type.ToString().ToLowerInvariant()))
        {
            throw Invalid("sectionId", $"The section {(section.IsArchived ? "is archived" : $"doesn't apply to {item.Type.ToString().ToLowerInvariant()}s")}.");
        }
    }

    protected override Task AuthorizePatchAsync(SyncWrite w, ItemSectionEntity row, IReadOnlyCollection<string> keys, CancellationToken ct) =>
        RequireItemAccessAsync(w, row, row.ItemId, ItemAccess.Edit, ct);

    /// <summary>
    /// Removing a section takes edit on the item and the section editable for the user: one takes off only what one may
    /// change – an initiative's submitter can't remove the triage team's section, an editor not the compliance section
    /// (doc 20 §9, S-40). Its values stay, hidden until the section is back.
    /// </summary>
    protected override async Task AuthorizeDeleteAsync(SyncWrite w, ItemSectionEntity row, CancellationToken ct)
    {
        await RequireItemAccessAsync(w, row, row.ItemId, ItemAccess.Edit, ct);
        if (!(await w.Access.EditableSectionsAsync(w.Viewer, [row.SectionId], ct)).Contains(row.SectionId))
        {
            throw new SyncRejection(SyncCodes.MissingAccess, "The section is not editable for you, so you can't remove it.", await CurrentAsync(w, row, ct));
        }
    }

    /// <summary>A removed section ends the open form requests for it (doc 17 §2.5, <c>section_removed</c>).</summary>
    public override async Task<SyncMutationResult> DeleteAsync(SyncWrite w, SyncMutationIn m, CancellationToken ct)
    {
        var result = await base.DeleteAsync(w, m, ct);
        if (result.Status == SyncStatus.Accepted
            && await w.Db.ItemSections.AsNoTracking().Where(s => s.Id == m.Id && s.Deleted).Select(s => (Guid?)s.ItemId).FirstOrDefaultAsync(ct) is { } item)
        {
            await Requests.FormRequestEndings.CheckItemAsync(w.Db, item, ct);
        }
        return result;
    }

    protected override Expression<Func<ItemSectionEntity, bool>> SamePair(ItemSectionEntity row) =>
        s => s.ItemId == row.ItemId && s.SectionId == row.SectionId;
}

/// <summary>
/// <c>field_values</c> (docs/02 §7.5): a value of a field of an idea or project, in the shape of the field's type, and a
/// one-line comment where the field allows one (docs/08) – two keys, so that a change of each is checked on its own; the
/// field's section must be visible (to see it) and editable (to change it), as well as the item. A second insert of the
/// same pair becomes a patch of the existing row's <c>value</c> and <c>comment</c> (old = null: may conflict). Editable means
/// the item's question (<see cref="AccessService.EditableSectionsAsync(Viewer, Guid, IReadOnlyCollection{Guid}, CancellationToken)"/>):
/// with <i>edit</i>, or with <i>report</i> while an open form request names the user's person for the section (doc 17 §4).
/// </summary>
public sealed class FieldValuesTable() : SyncTable<FieldValueEntity>("field_values")
{
    public override IReadOnlyList<ParentRef> Parents { get; } =
        [new("items", "itemId", DeletedWithParent: true), new("field_definitions", "fieldId", DeletedWithParent: true)];

    public override IReadOnlySet<string> Patchable { get; } = new HashSet<string>(StringComparer.Ordinal) { "value", "comment" };

    protected override DuplicateMerge Merge => DuplicateMerge.PatchFromNull;

    protected override IReadOnlyList<string> MergeKeys { get; } = ["value", "comment"];

    /// <summary>The field (<i>Section › Field</i>) is the History's subject.</summary>
    public override IReadOnlySet<string> HistoryHidden { get; } = new HashSet<string>(StringComparer.Ordinal) { "itemId", "fieldId" };

    protected override FieldValueEntity Create() => new();

    public override IQueryable<FieldValueEntity> Visible(IQueryable<FieldValueEntity> rows, Viewer viewer, AccessService access)
    {
        var items = access.ReadableItems(viewer);
        var fields = access.VisibleFields(access.Db.FieldDefinitions, viewer);
        return rows.Where(v => items.Any(i => i.Id == v.ItemId) && fields.Any(f => f.Id == v.FieldId));
    }

    protected override Guid? ItemOf(FieldValueEntity row) => row.ItemId;

    private static async Task<FieldDefinitionEntity> FieldAsync(SyncWrite w, Guid fieldId, CancellationToken ct) =>
        await w.Access.VisibleFields(w.Db.FieldDefinitions.AsNoTracking(), w.Viewer).FirstOrDefaultAsync(f => f.Id == fieldId && !f.Deleted, ct)
        ?? throw new SyncRejection(SyncCodes.ParentMissing, "The field doesn't exist (or you may not see it).");

    /// <summary>
    /// The field's section editable on the item for the user – with edit, or a request for them (doc 17): <c>missing_access</c>
    /// otherwise, saying which of the two is missing.
    /// </summary>
    private static async Task RequireSectionEditAsync(SyncWrite w, Guid itemId, FieldDefinitionEntity field, JsonObject? current, CancellationToken ct)
    {
        if (!(await w.Access.EditableSectionsAsync(w.Viewer, itemId, [field.SectionId], ct)).Contains(field.SectionId))
        {
            throw new SyncRejection(SyncCodes.MissingAccess, await w.Access.ItemAccessAsync(w.Viewer, itemId, ct) < ItemAccess.Edit
                ? "You need edit access to the item (or an open request for this section)." : "The field's section is not editable for you.", current);
        }
    }

    protected override async Task AuthorizeInsertAsync(SyncWrite w, FieldValueEntity row, SyncMutationIn m, CancellationToken ct)
    {
        var item = await RequireParentItemAsync(w, row.ItemId, ItemAccess.Read, ct);
        if (await w.Access.ItemAccessAsync(w.Viewer, item.Id, ct) < ItemAccess.Report)
        {
            throw new SyncRejection(SyncCodes.MissingAccess, "You need edit access to the item.");
        }
        var field = await FieldAsync(w, row.FieldId, ct);
        var section = await w.Db.Sections.AsNoTracking().FirstAsync(s => s.Id == field.SectionId, ct);
        if (field.Type == FieldType.Score)
        {
            throw Invalid("fieldId", "Score values are computed, never stored.");
        }
        if (!section.AppliesTo.Contains(item.Type.ToString().ToLowerInvariant()))
        {
            throw Invalid("fieldId", $"The field's section doesn't apply to {item.Type.ToString().ToLowerInvariant()}s.");
        }
        await RequireSectionEditAsync(w, item.Id, field, null, ct);
    }

    protected override async Task AuthorizePatchAsync(SyncWrite w, FieldValueEntity row, IReadOnlyCollection<string> keys, CancellationToken ct) =>
        await RequireSectionEditAsync(w, row.ItemId, await FieldAsync(w, row.FieldId, ct), await CurrentAsync(w, row, ct), ct);

    protected override async Task AuthorizeDeleteAsync(SyncWrite w, FieldValueEntity row, CancellationToken ct) =>
        await RequireSectionEditAsync(w, row.ItemId, await FieldAsync(w, row.FieldId, ct), await CurrentAsync(w, row, ct), ct);

    protected override void Validate(FieldValueEntity row, ApiValidator v)
    {
        if (FieldValueRules.CheckComment(row.Comment) is { } error)
        {
            v.Add("comment", error);
        }
    }

    /// <summary>
    /// The value in the field's shape (when it changes: a comment alone leaves it as it is), <i>required</i> for the value only
    /// – a new row may carry just a comment –, and a comment only where the field allows one: otherwise
    /// <c>comment_not_allowed</c> with the row as stored (clearing it is always accepted, docs/08 §4).
    /// </summary>
    protected override async Task ValidateAsync(SyncWrite w, FieldValueEntity row, IReadOnlyCollection<string>? changed, ApiValidator v, CancellationToken ct)
    {
        var field = await FieldAsync(w, row.FieldId, ct);
        var config = JsonNode.Parse(field.Config) as JsonObject;
        if (row.Comment is not null && (changed is null || changed.Contains("comment")) && !FieldValueRules.AllowsComment(config))
        {
            var stored = changed is null ? null : await w.Db.FieldValues.AsNoTracking().FirstOrDefaultAsync(r => r.Id == row.Id, ct);
            throw new SyncRejection(SyncCodes.CommentNotAllowed, $"{field.Label} takes no comment.",
                stored is null ? null : await CurrentAsync(w, stored, ct));
        }
        if (changed is not null && !changed.Contains("value"))
        {
            return;
        }
        var value = JsonNode.Parse(row.Value);
        if (FieldValueRules.Check(field.Type, config, value, out var persons) is { } error)
        {
            v.Add("value", error);
            return;
        }
        var empty = value is null || value.GetValueKind() == JsonValueKind.Null || value is JsonValue s && s.GetValueKind() == JsonValueKind.String
            && s.GetValue<string>().Trim().Length == 0 || value is JsonArray { Count: 0 };
        if (field.Required && empty && !(changed is null && row.Comment is not null && (value is null || value.GetValueKind() == JsonValueKind.Null)))
        {
            v.Add("value", "The field is required.");
        }
        if (persons.Count > 0 && await w.Db.Persons.CountAsync(p => persons.Contains(p.Id) && !p.Deleted, ct) != persons.Count)
        {
            v.Add("value", "Unknown person.");
        }
    }

    protected override Expression<Func<FieldValueEntity, bool>> SamePair(FieldValueEntity row) =>
        f => f.ItemId == row.ItemId && f.FieldId == row.FieldId;
}

/// <summary>
/// <c>milestones</c> (docs/02 §8): milestones and gates of a project, changed with edit on it – a plain milestone's status with
/// report access too (doc 20 §4.8). The server sets
/// <c>completedAt</c> (status done), <c>decidedAt</c>/<c>decidedBy</c> (a decision other than pending); a decision and status
/// suggestions only for gates.
/// </summary>
public sealed class MilestonesTable() : SyncTable<MilestoneEntity>("milestones")
{
    public override IReadOnlyList<ParentRef> Parents { get; } = [new("items", "itemId", DeletedWithParent: true)];

    public override IReadOnlySet<string> ServerOwned { get; } = new HashSet<string>(StringComparer.Ordinal) { "completedAt", "decidedAt", "decidedBy" };

    /// <summary>docs/03 §11.5: everything but the item and the kind (and the server's stamps).</summary>
    public override IReadOnlySet<string> Patchable { get; } = new HashSet<string>(StringComparer.Ordinal)
    {
        "title", "description", "dueDate", "status", "decision", "decisionNote", "onGoStatusId", "onNoGoStatusId", "color", "sortOrder",
    };

    /// <summary>The server's stamps; the kind is in the subject (<i>Gate G1</i>).</summary>
    public override IReadOnlySet<string> HistoryHidden { get; } = new HashSet<string>(StringComparer.Ordinal)
    {
        "itemId", "kind", "sortOrder", "completedAt", "decidedAt", "decidedBy",
    };

    protected override MilestoneEntity Create() => new();

    public override IQueryable<MilestoneEntity> Visible(IQueryable<MilestoneEntity> rows, Viewer viewer, AccessService access)
    {
        var items = access.ReadableItems(viewer);
        return rows.Where(m => items.Any(i => i.Id == m.ItemId));
    }

    protected override Guid? ItemOf(MilestoneEntity row) => row.ItemId;

    protected override async Task AuthorizeInsertAsync(SyncWrite w, MilestoneEntity row, SyncMutationIn m, CancellationToken ct)
    {
        var item = await RequireParentItemAsync(w, row.ItemId, ItemAccess.Edit, ct);
        if (!ItemTypeCatalog.Of(item.Type).HasMilestones)
        {
            throw Invalid("itemId", "Milestones belong to projects.");
        }
    }

    protected override Task PrepareInsertAsync(SyncWrite w, MilestoneEntity row, CancellationToken ct)
    {
        row.CompletedAt = row.Status == MilestoneStatus.Done ? Clock.UtcNow : null;
        Decided(w, row);
        return Task.CompletedTask;
    }

    private static void Decided(SyncWrite w, MilestoneEntity row)
    {
        var decided = row.Decision is { } d && d != GateDecision.Pending;
        row.DecidedAt = decided ? Clock.UtcNow : null;
        row.DecidedBy = decided ? w.Viewer.UserId : null;
    }

    /// <summary>
    /// What <i>report</i> access changes on a plain milestone (doc 20 §4.8, the project owner filling out the milestones): its
    /// status. Everything else, and a gate's status and decision, need edit.
    /// </summary>
    private static readonly HashSet<string> ReportPatchable = new(StringComparer.Ordinal) { "status" };

    protected override Task AuthorizePatchAsync(SyncWrite w, MilestoneEntity row, IReadOnlyCollection<string> keys, CancellationToken ct) =>
        RequireItemAccessAsync(w, row, row.ItemId,
            row.Kind == MilestoneKind.Milestone && keys.All(ReportPatchable.Contains) ? ItemAccess.Report : ItemAccess.Edit, ct);

    protected override Task AfterPatchAsync(SyncWrite w, MilestoneEntity row, IReadOnlyCollection<string> applied, CancellationToken ct)
    {
        if (applied.Contains("status"))
        {
            row.CompletedAt = row.Status == MilestoneStatus.Done ? row.CompletedAt ?? Clock.UtcNow : null;
        }
        if (applied.Contains("decision"))
        {
            Decided(w, row);
        }
        return Task.CompletedTask;
    }

    protected override Task AuthorizeDeleteAsync(SyncWrite w, MilestoneEntity row, CancellationToken ct) =>
        RequireItemAccessAsync(w, row, row.ItemId, ItemAccess.Edit, ct);

    protected override void Validate(MilestoneEntity row, ApiValidator v)
    {
        var gate = row.Kind == MilestoneKind.Gate;
        v.Check(!string.IsNullOrWhiteSpace(row.Title) && row.Title.Length <= 300, "title", "1 to 300 characters.")
            .Check(row.Description is null || row.Description.Length <= FieldValueRules.MaxText, "description", "At most 1,000,000 characters.")
            .Check(gate || row.Decision is null, "decision", "Only gates have a decision.")
            .Check(gate || (row.OnGoStatusId is null && row.OnNoGoStatusId is null), "onGoStatusId", "Only gates suggest statuses.")
            .Check(row.DecisionNote is null || row.DecisionNote.Length <= 4000, "decisionNote", "At most 4,000 characters.")
            .Check(row.Color is null || ItemRules.Color().IsMatch(row.Color), "color", "A colour #rrggbb.")
            .CheckKey(row.SortOrder, "sortOrder");
    }

    protected override async Task ValidateAsync(SyncWrite w, MilestoneEntity row, IReadOnlyCollection<string>? changed, ApiValidator v, CancellationToken ct)
    {
        foreach (var (key, id) in new[] { ("onGoStatusId", row.OnGoStatusId), ("onNoGoStatusId", row.OnNoGoStatusId) })
        {
            if (id is { } statusId && (changed is null || changed.Contains(key))
                && !await w.Db.Statuses.AnyAsync(s => s.Id == statusId && s.ItemType == ItemType.Project && !s.Deleted, ct))
            {
                v.Add(key, "A project status.");
            }
        }
    }
}

/// <summary>
/// <c>dod_items</c> (docs/02 §8): a milestone's Definition-of-Done criteria, changed with edit on its project – their state and
/// note (ticking them, the evidence) with report access too (doc 20 §4.8); <c>na</c> needs a note; the server stamps who
/// changed the state when.
/// </summary>
public sealed class DodItemsTable() : SyncTable<DodItemEntity>("dod_items")
{
    public override IReadOnlyList<ParentRef> Parents { get; } = [new("milestones", "milestoneId", DeletedWithParent: true)];

    public override IReadOnlySet<string> ServerOwned { get; } = new HashSet<string>(StringComparer.Ordinal) { "stateChangedBy", "stateChangedAt" };

    public override IReadOnlySet<string> Patchable { get; } = new HashSet<string>(StringComparer.Ordinal) { "text", "state", "note", "sortOrder" };

    /// <summary>The milestone is in the subject (<i>Milestone › criterion</i>); who changed the state when is the entry's.</summary>
    public override IReadOnlySet<string> HistoryHidden { get; } = new HashSet<string>(StringComparer.Ordinal)
    {
        "milestoneId", "sortOrder", "stateChangedBy", "stateChangedAt",
    };

    protected override DodItemEntity Create() => new();

    public override IQueryable<DodItemEntity> Visible(IQueryable<DodItemEntity> rows, Viewer viewer, AccessService access)
    {
        var items = access.ReadableItems(viewer);
        var milestones = access.Db.Milestones.Where(m => items.Any(i => i.Id == m.ItemId));
        return rows.Where(d => milestones.Any(m => m.Id == d.MilestoneId));
    }

    protected override Guid? ItemOf(PgpmDbContext db, DodItemEntity row) => ItemRules.ItemOfMilestone(db, row.MilestoneId);

    private static async Task<Guid> ItemIdAsync(SyncWrite w, DodItemEntity row, CancellationToken ct) =>
        await ItemRules.ItemOfMilestoneAsync(w.Db, row.MilestoneId, ct) ?? throw new SyncRejection(SyncCodes.ParentMissing, "The milestone doesn't exist.");

    protected override async Task AuthorizeInsertAsync(SyncWrite w, DodItemEntity row, SyncMutationIn m, CancellationToken ct) =>
        await RequireParentItemAsync(w, await ItemIdAsync(w, row, ct), ItemAccess.Edit, ct);

    protected override Task PrepareInsertAsync(SyncWrite w, DodItemEntity row, CancellationToken ct)
    {
        if (row.State != DodState.Open)
        {
            row.StateChangedAt = Clock.UtcNow;
            row.StateChangedBy = w.Viewer.UserId;
        }
        else
        {
            row.StateChangedAt = null;
            row.StateChangedBy = null;
        }
        return Task.CompletedTask;
    }

    /// <summary>What <i>report</i> access changes on a criterion (doc 20 §4.8): its state and note; its text and place need edit.</summary>
    private static readonly HashSet<string> ReportPatchable = new(StringComparer.Ordinal) { "state", "note" };

    protected override async Task AuthorizePatchAsync(SyncWrite w, DodItemEntity row, IReadOnlyCollection<string> keys, CancellationToken ct) =>
        await RequireItemAccessAsync(w, row, await ItemIdAsync(w, row, ct),
            keys.All(ReportPatchable.Contains) ? ItemAccess.Report : ItemAccess.Edit, ct);

    protected override Task AfterPatchAsync(SyncWrite w, DodItemEntity row, IReadOnlyCollection<string> applied, CancellationToken ct)
    {
        if (applied.Contains("state"))
        {
            row.StateChangedAt = Clock.UtcNow;
            row.StateChangedBy = w.Viewer.UserId;
        }
        return Task.CompletedTask;
    }

    protected override async Task AuthorizeDeleteAsync(SyncWrite w, DodItemEntity row, CancellationToken ct) =>
        await RequireItemAccessAsync(w, row, await ItemIdAsync(w, row, ct), ItemAccess.Edit, ct);

    protected override void Validate(DodItemEntity row, ApiValidator v) =>
        v.Check(!string.IsNullOrWhiteSpace(row.Text) && row.Text.Length <= 500, "text", "1 to 500 characters.")
            .Check(row.Note is null || row.Note.Length <= 2000, "note", "At most 2,000 characters.")
            .Check(row.State != DodState.Na || !string.IsNullOrWhiteSpace(row.Note), "note", "n/a needs a note (the evidence).")
            .CheckKey(row.SortOrder, "sortOrder");
}
