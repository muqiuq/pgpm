using System.Linq.Expressions;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using PGPM.Api;
using PGPM.Api.V1.Contracts;
using PGPM.Auth.Rights;
using PGPM.Data;
using PGPM.Lib.Helper;
using PGPM.Sharing;
using PGPM.Sync;

namespace PGPM.Items;

/// <summary>
/// <c>items</c> (docs/02 §6): visible with read access, patched with edit, deleted (to the Trash) with manage; created with
/// the type's <i>Create</i> right. The server sets the number, the owner, <c>status_changed_at</c>,
/// <c>status_line_changed_at/by</c> and the origin's <c>converted_to_item_id</c>; <c>access</c> is computed per user. Ideas,
/// leads, projects and initiatives need a status of their type (the server fills in the default when none is sent), a
/// project's one allowed by its template. Only projects have a status line (doc 10). An initiative (doc 20 §6.5) is submitted
/// with a form available to the user (<see cref="Initiatives.InitiativeRules"/>): its status is the form's default, its shares
/// the form's; its status changes with <i>Initiatives: Triage</i>.
/// </summary>
public sealed partial class ItemsTable() : SyncTable<ItemEntity>("items")
{
    public override DeleteRootKind DeleteRoot => DeleteRootKind.Item;

    public override IReadOnlySet<string> ServerOwned { get; } = new HashSet<string>(StringComparer.Ordinal)
    {
        "number", "ownerUserId", "statusChangedAt", "convertedToItemId", "statusLineChangedAt", "statusLineChangedBy",
    };

    /// <summary>docs/03 §11.5: not type, number, owner, origin, conversion, template.</summary>
    public override IReadOnlySet<string> Patchable { get; } = new HashSet<string>(StringComparer.Ordinal)
    {
        "title", "description", "color", "imageFileId", "statusId", "pinned", "tags",
        "leadOrganisation", "leadValue", "leadCurrency", "leadProbability", "leadDecisionDate", "leadNextAction", "leadNextActionDue", "leadSource",
        "projectStartDate", "projectEndDate", "statusLine",
    };

    /// <summary>Who wrote the status line when: the change's own entry says that already.</summary>
    public override IReadOnlySet<string> NotInHistory { get; } = new HashSet<string>(StringComparer.Ordinal)
    {
        "statusLineChangedAt", "statusLineChangedBy",
    };

    /// <summary>
    /// The History shows the key and the status's age instead (docs/11 §2.2); P1's server stamps of the status line; an
    /// initiative's form, which never changes and its header shows (doc 20 §6.2).
    /// </summary>
    public override IReadOnlySet<string> HistoryHidden { get; } = new HashSet<string>(StringComparer.Ordinal)
    {
        "type", "number", "statusChangedAt", "statusLineChangedAt", "statusLineChangedBy", "initiativeFormId",
    };

    /// <summary>The types a client may create.</summary>
    public static readonly IReadOnlySet<ItemType> Creatable =
        new HashSet<ItemType> { ItemType.Note, ItemType.Idea, ItemType.Lead, ItemType.Project, ItemType.Initiative };

    /// <summary>
    /// What a type is converted into (docs/01 §8, doc 20 §6.7): ideas and leads into projects, initiatives into ideas, projects and
    /// notes. A new item's origin is of a type that converts into the item's.
    /// </summary>
    public static readonly IReadOnlyDictionary<ItemType, IReadOnlySet<ItemType>> ConvertsTo = new Dictionary<ItemType, IReadOnlySet<ItemType>>
    {
        [ItemType.Idea] = new HashSet<ItemType> { ItemType.Project },
        [ItemType.Lead] = new HashSet<ItemType> { ItemType.Project },
        [ItemType.Initiative] = new HashSet<ItemType> { ItemType.Idea, ItemType.Project, ItemType.Note },
    };

    /// <summary>Whether an item of <paramref name="source"/>'s type converts into one of <paramref name="target"/>'s.</summary>
    public static bool Converts(ItemType source, ItemType target) => ConvertsTo.TryGetValue(source, out var targets) && targets.Contains(target);

    protected override ItemEntity Create() => new();

    public override IQueryable<ItemEntity> Visible(IQueryable<ItemEntity> rows, Viewer viewer, AccessService access) => access.Readable(rows, viewer);

    protected override Guid? ItemOf(ItemEntity row) => row.Id;

    protected override async Task AddComputedAsync(PullScope scope, IReadOnlyList<(ItemEntity Row, JsonObject Wire)> rows, CancellationToken ct)
    {
        if (rows.Count == 0)
        {
            return;
        }
        var access = await scope.Access.ItemAccessAsync(scope.Viewer, rows.Select(r => r.Row.Id).ToList(), ct);
        foreach (var (row, wire) in rows)
        {
            wire["access"] = access.GetValueOrDefault(row.Id, ItemAccess.None).ToString().ToLowerInvariant();
        }
    }

    protected override async Task AuthorizeInsertAsync(SyncWrite w, ItemEntity row, SyncMutationIn m, CancellationToken ct)
    {
        if (!Creatable.Contains(row.Type))
        {
            throw new SyncRejection(SyncCodes.NotSupported, $"Items of type {row.Type.ToString().ToLowerInvariant()} can't be created yet.");
        }
        var area = AreaOf(row.Type);
        if (!w.Viewer.Rights.Has(area, Level.Create))
        {
            throw new SyncRejection(SyncCodes.MissingRight, $"You need {RightsCatalog.Of(area).Label}: Create.");
        }
        if (row.Type == ItemType.Initiative)
        {
            await Initiatives.InitiativeRules.AuthorizeInsertAsync(w, row, ct);
        }
        // doc 20 §6.5: converting an initiative is triage – Initiatives: Triage, as its status. An origin the user can't read is
        // refused by the validation, without saying what it is.
        if (row.OriginItemId is { } originId
            && await w.Db.Items.AsNoTracking().Where(i => i.Id == originId && !i.Deleted).Select(i => (ItemType?)i.Type).FirstOrDefaultAsync(ct)
                is ItemType.Initiative)
        {
            var access = await w.Access.ItemAccessAsync(w.Viewer, originId, ct);
            if (access < ItemAccess.Read)
            {
                return; // Origin validation rejects an unreadable item without revealing its type.
            }
            Initiatives.InitiativeRules.AuthorizeConversion(w);
            if (access < ItemAccess.Edit)
            {
                throw new SyncRejection(SyncCodes.MissingAccess, "Converting an initiative requires edit access to it.");
            }
        }
    }

    /// <summary>The rights area whose <i>Create</i> creates items of the type.</summary>
    public static Area AreaOf(ItemType type) => type switch
    {
        ItemType.Note => Area.Notes,
        ItemType.Idea => Area.Ideas,
        ItemType.Lead => Area.Leads,
        ItemType.Project => Area.Projects,
        ItemType.Initiative => Area.Initiatives,
        _ => throw new ArgumentOutOfRangeException(nameof(type), type, "No such item type."),
    };

    protected override async Task PrepareInsertAsync(SyncWrite w, ItemEntity row, CancellationToken ct)
    {
        row.OwnerUserId = w.Viewer.UserId;
        row.Number = await NextNumberAsync(w.Db, row.Type, ct);
        if (row.Type == ItemType.Initiative)
        {
            // doc 20 §6.5: the form decides the status, not the submitter.
            row.StatusId = await Initiatives.InitiativeRules.StatusAsync(w.Db, row.InitiativeFormId!.Value, ct);
        }
        if (row.StatusId is null && row.Type != ItemType.Note)
        {
            row.StatusId = await DefaultStatusAsync(w.Db, row.Type, row.ProjectTemplateId, ct);
        }
        row.StatusChangedAt = row.StatusId is null ? null : Clock.UtcNow;
        row.ConvertedToItemId = null;
        StampStatusLine(w, row);
    }

    /// <summary>The status line's author and time: the user and now, or none without a line (doc 10 §3).</summary>
    private static void StampStatusLine(SyncWrite w, ItemEntity row)
    {
        row.StatusLineChangedAt = row.StatusLine is null ? null : Clock.UtcNow;
        row.StatusLineChangedBy = row.StatusLine is null ? null : w.Viewer.UserId;
    }

    /// <summary>The template's default status, else the type's default (docs/01 §5).</summary>
    private static async Task<Guid?> DefaultStatusAsync(PgpmDbContext db, ItemType type, Guid? templateId, CancellationToken ct)
    {
        if (type == ItemType.Project && templateId is { } t
            && await db.ProjectTemplates.AsNoTracking().Where(p => p.Id == t).Select(p => p.DefaultStatusId).FirstOrDefaultAsync(ct) is { } fromTemplate)
        {
            return fromTemplate;
        }
        return await db.Statuses.AsNoTracking().Where(s => s.ItemType == type && s.IsDefault && !s.Deleted && !s.IsArchived)
            .Select(s => (Guid?)s.Id).FirstOrDefaultAsync(ct);
    }

    /// <summary>
    /// A conversion (docs/01 §8, doc 20 §6.7): the origin – an idea or a lead, or an initiative – the user can edit is marked as
    /// converted to the new item. Then what the device couldn't add – sections, defaults and carried values the user can't see –
    /// comes from the server (<see cref="ItemCompletion"/>, docs/14 §2.6).
    /// </summary>
    protected override async Task AfterInsertAsync(SyncWrite w, ItemEntity row, CancellationToken ct)
    {
        if (row.Type == ItemType.Initiative)
        {
            await Initiatives.InitiativeRules.AddSharesAsync(w, row, ct);
        }
        if (row.OriginItemId is { } originId && await w.Access.ItemAccessAsync(w.Viewer, originId, ct) >= ItemAccess.Edit
            && await w.Db.Items.FirstOrDefaultAsync(i => i.Id == originId && !i.Deleted, ct) is { } origin)
        {
            origin.ConvertedToItemId = row.Id;
        }
        await ItemCompletion.CompleteAsync(w, row, ct);
    }

    protected override async Task ValidateAsync(SyncWrite w, ItemEntity row, IReadOnlyCollection<string>? changed, ApiValidator v, CancellationToken ct)
    {
        if (row.StatusId is { } statusId && (changed is null || changed.Contains("statusId")))
        {
            var status = await w.Db.Statuses.AsNoTracking().FirstOrDefaultAsync(s => s.Id == statusId && !s.Deleted, ct);
            if (status is null || status.ItemType != row.Type)
            {
                v.Add("statusId", $"A status of {row.Type.ToString().ToLowerInvariant()}s.");
            }
            else if (status.IsArchived)
            {
                v.Add("statusId", "The status is archived.");
            }
            else if (row.Type == ItemType.Project && row.ProjectTemplateId is { } templateId
                && await Config.ConfigLookups.AllowedStatusesAsync(w.Db, templateId, ct) is { } allowed && !allowed.Contains(statusId))
            {
                v.Add("statusId", "The project's template doesn't allow this status.");
            }
        }
        // A disabled template too (doc 23 decision #4): disabled means not offered, and the device applied it already – offline
        // before it was disabled, or as the original's when duplicating a project.
        if (changed is null && row.ProjectTemplateId is { } template
            && !await w.Db.ProjectTemplates.AnyAsync(p => p.Id == template && !p.Deleted, ct))
        {
            v.Add("projectTemplateId", "No such template.");
        }
        if (row.ImageFileId is { } fileId && (changed is null || changed.Contains("imageFileId"))
            && !await w.Db.Files.AnyAsync(f => f.Id == fileId && f.ItemId == row.Id && !f.Deleted && f.ContentType.StartsWith("image/"), ct))
        {
            v.Add("imageFileId", "An image file of this item.");
        }
        if (changed is null && row.OriginItemId is { } originId)
        {
            var origin = await w.Db.Items.AsNoTracking().Where(i => i.Id == originId && !i.Deleted).Select(i => (ItemType?)i.Type).FirstOrDefaultAsync(ct);
            if (origin is not { } from || !Converts(from, row.Type) || await w.Access.ItemAccessAsync(w.Viewer, originId, ct) < ItemAccess.Read)
            {
                v.Add("originItemId",
                    "An item's origin is what it was converted from, an item you can read: a project's an idea, a lead or an initiative; an idea's or a note's an initiative.");
            }
        }
    }

    /// <summary>The type's next display number (docs/02 §6 <c>number_counters</c>), in the push's transaction.</summary>
    public static async Task<int> NextNumberAsync(PgpmDbContext db, ItemType type, CancellationToken ct)
    {
        var key = type.ToString().ToLowerInvariant();
        return (await db.Database.SqlQuery<int>($"""
            INSERT INTO number_counters (type, next_value) VALUES ({key}, 2)
            ON CONFLICT (type) DO UPDATE SET next_value = number_counters.next_value + 1
            RETURNING next_value - 1 AS "Value"
            """).ToListAsync(ct)).Single();
    }

    protected override async Task AuthorizePatchAsync(SyncWrite w, ItemEntity row, IReadOnlyCollection<string> keys, CancellationToken ct)
    {
        await RequireItemAccessAsync(w, row, row.Id, ItemAccess.Edit, ct);
        if (row.Type == ItemType.Initiative && keys.Contains("statusId"))
        {
            Initiatives.InitiativeRules.AuthorizeStatusChange(w);
        }
    }

    protected override Task AfterPatchAsync(SyncWrite w, ItemEntity row, IReadOnlyCollection<string> applied, CancellationToken ct)
    {
        if (applied.Contains("statusId"))
        {
            row.StatusChangedAt = Clock.UtcNow;
        }
        if (applied.Contains("statusLine"))
        {
            StampStatusLine(w, row);
        }
        return Task.CompletedTask;
    }

    protected override Task AuthorizeDeleteAsync(SyncWrite w, ItemEntity row, CancellationToken ct) =>
        RequireItemAccessAsync(w, row, row.Id, ItemAccess.Manage, ct);

    [GeneratedRegex("^#[0-9a-fA-F]{6}$")]
    private static partial Regex ColorPattern();

    /// <summary>A status line: not blank, at most 200 characters, no line breaks or other control characters (U+2028/U+2029 too).</summary>
    public static bool IsStatusLine(string text) =>
        !string.IsNullOrWhiteSpace(text) && text.Length <= 200 && !text.Any(c => char.IsControl(c) || c is '\u2028' or '\u2029');

    [GeneratedRegex("^[A-Z]{3}$")]
    private static partial Regex CurrencyPattern();

    protected override void Validate(ItemEntity row, ApiValidator v)
    {
        v.Check(!string.IsNullOrWhiteSpace(row.Title) && row.Title.Length <= 300, "title", "1 to 300 characters.")
            .Check(row.Description is null || row.Description.Length <= 1_000_000, "description", "At most 1,000,000 characters.")
            .Check(row.Color is null || ColorPattern().IsMatch(row.Color), "color", "A colour #rrggbb.")
            .Check(row.Tags.Count <= 50 && row.Tags.All(t => t.Trim().Length is >= 1 and <= 50) && row.Tags.Distinct().Count() == row.Tags.Count,
                "tags", "At most 50 different tags of 1 to 50 characters.");
        var isLead = row.Type == ItemType.Lead;
        var isProject = row.Type == ItemType.Project;
        v.Check(row.Type == ItemType.Note ? row.StatusId is null : row.StatusId is not null, "statusId",
                row.Type == ItemType.Note ? "Notes have no status." : "A status is required.")
            .Check(row.Type == ItemType.Note || !row.Pinned, "pinned", "Only notes are pinned.")
            .Check(isLead || (row.LeadOrganisation is null && row.LeadValue is null && row.LeadCurrency is null && row.LeadProbability is null
                && row.LeadDecisionDate is null && row.LeadNextAction is null && row.LeadNextActionDue is null && row.LeadSource is null),
                "type", "Lead fields are for leads.")
            .Check(isProject || (row.ProjectStartDate is null && row.ProjectEndDate is null && row.ProjectTemplateId is null), "type",
                "Project fields are for projects.")
            .Check(row.LeadProbability is null or (>= 0 and <= 100), "leadProbability", "0 to 100.")
            .Check(row.LeadCurrency is null || CurrencyPattern().IsMatch(row.LeadCurrency), "leadCurrency", "An ISO 4217 code (CHF).")
            .Check(row.LeadValue is null || (Math.Abs(row.LeadValue.Value) < 1_000_000_000_000m && decimal.Round(row.LeadValue.Value, 2) == row.LeadValue.Value),
                "leadValue", "Below 1,000,000,000,000, at most two decimals.")
            .Check(row.ProjectStartDate is null || row.ProjectEndDate is null || row.ProjectEndDate >= row.ProjectStartDate, "projectEndDate",
                "Not before the start.")
            .Check(isProject || row.StatusLine is null, "statusLine", "Only projects have a status line.")
            .Check((row.Type == ItemType.Initiative) == (row.InitiativeFormId is not null), "initiativeFormId",
                row.Type == ItemType.Initiative ? "An initiative is submitted with a form." : "Only initiatives have a form.")
            .Check(row.StatusLine is null || IsStatusLine(row.StatusLine), "statusLine", "1 to 200 characters on one line.");
        foreach (var (key, text) in new[] { ("leadOrganisation", row.LeadOrganisation), ("leadNextAction", row.LeadNextAction), ("leadSource", row.LeadSource) })
        {
            v.Check(text is null || text.Length <= 500, key, "At most 500 characters.");
        }
    }
}

/// <summary>
/// <c>item_shares</c> (docs/02 §4): visible with the item, inserted by a client only together with a new item of the same
/// batch (the create dialog's <i>Share with</i>); changed later through <c>PUT /api/v1/items/{id}/shares</c>. Not deleted
/// with its item: the shares say who sees the tombstone and who may restore it.
/// </summary>
public sealed class ItemSharesTable() : SyncTable<ItemShareEntity>("item_shares")
{
    public override bool History => false;

    /// <summary>Not deleted with the item; deleted with the group (and never restored without it).</summary>
    public override IReadOnlyList<ParentRef> Parents { get; } =
        [new("items", "itemId", DeletedWithParent: false), new("groups", "groupId", DeletedWithParent: true)];

    protected override ItemShareEntity Create() => new();

    public override IQueryable<ItemShareEntity> Visible(IQueryable<ItemShareEntity> rows, Viewer viewer, AccessService access)
    {
        var readable = access.ReadableItems(viewer);
        return rows.Where(s => readable.Any(i => i.Id == s.ItemId));
    }

    protected override Guid? ItemOf(ItemShareEntity row) => row.ItemId;

    protected override async Task AuthorizeInsertAsync(SyncWrite w, ItemShareEntity row, SyncMutationIn m, CancellationToken ct)
    {
        if (!await w.Db.Items.AnyAsync(i => i.Id == row.ItemId && !i.Deleted, ct))
        {
            throw new SyncRejection(SyncCodes.ParentMissing, "The item doesn't exist.");
        }
        if (!await w.InsertedInBatchAsync(w.CurrentBatch, "items", row.ItemId, ct))
        {
            throw new SyncRejection(SyncCodes.MissingAccess,
                "Shares are created with a new item (same batch); later changes go online through PUT /api/v1/items/{id}/shares.");
        }
        if (!await w.Db.Groups.AnyAsync(g => g.Id == row.GroupId, ct))
        {
            throw new SyncRejection(SyncCodes.ParentMissing, "The group doesn't exist.");
        }
        await Initiatives.InitiativeRules.AuthorizeShareAsync(w, row, ct);
    }

    protected override Task AfterInsertAsync(SyncWrite w, ItemShareEntity row, CancellationToken ct)
    {
        w.Log(SyncTables.Get("items"), row.ItemId, row.ItemId, ChangeActions.Share,
            new JsonArray(SharingService.ShareChange(row.GroupId, null, row.Access)));
        return Task.CompletedTask;
    }

    protected override void Validate(ItemShareEntity row, ApiValidator v) =>
        v.Check(row.Access != ItemAccess.None, "access", "read, report, edit or manage.");

    protected override Expression<Func<ItemShareEntity, bool>> SamePair(ItemShareEntity row) =>
        s => s.ItemId == row.ItemId && s.GroupId == row.GroupId;
}
