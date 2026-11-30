using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using PGPM.Api;
using PGPM.Api.V1.Contracts;
using PGPM.Audit;
using PGPM.Config;
using PGPM.Data;
using PGPM.Items;
using PGPM.Lib.Helper;
using PGPM.Sharing;
using PGPM.Sync;

namespace PGPM.Initiatives;

/// <summary>
/// The initiative forms' administration (doc 20 §6.4, <i>Configuration: Manage</i>): create, edit, order, archive; delete only a
/// form no initiative was submitted with (a form in use is archived). Every write goes through a <see cref="SyncWrite"/> (source
/// <c>admin</c>), so every device receives it live; the audit log has every change. A form asks only for what any submitter may
/// see (<see cref="InitiativeForms.Fits"/>).
/// </summary>
public sealed class InitiativeFormService(PgpmDbContext db, SyncWriter writer, IHttpContextAccessor accessor)
{
    public const int MaxFields = 100;

    public const int MaxGroups = 100;

    private async Task<SyncWrite> BeginAsync(Viewer viewer, CancellationToken ct) =>
        await writer.BeginAsync(viewer, ChangeSource.Admin, accessor.HttpContext?.TraceIdentifier, ct);

    private static void Audit(Guid id, string name, string summary)
    {
        AuditLog.Target(new AuditTarget(ConfigService.AuditSubject, id, $"Initiative form {name}"));
        AuditLog.Summary($"Initiative form {name}: {summary}");
    }

    private static string? Text(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();

    /// <summary>Every form, archived ones too, in their order, with how many initiatives each has.</summary>
    public async Task<IReadOnlyList<InitiativeFormItem>> ListAsync(CancellationToken ct)
    {
        var forms = await db.InitiativeForms.AsNoTracking().Where(f => !f.Deleted).OrderBy(f => f.SortOrder).ThenBy(f => f.Name).ToListAsync(ct);
        return await ItemsAsync(forms, ct);
    }

    public async Task<InitiativeFormItem> GetAsync(Guid id, CancellationToken ct)
    {
        var form = await db.InitiativeForms.AsNoTracking().FirstOrDefaultAsync(f => f.Id == id && !f.Deleted, ct) ?? throw ApiException.NotFound("Initiative form");
        return (await ItemsAsync([form], ct))[0];
    }

    public async Task<InitiativeFormItem> CreateAsync(Viewer viewer, InitiativeFormRequest r, CancellationToken ct)
    {
        await using var write = await BeginAsync(viewer, ct);
        using var _ = ChangeContext.Use(write.Context());
        var plan = await ValidateAsync(write, r, null, ct);
        var form = new InitiativeFormEntity
        {
            Id = Ids.New(),
            SortOrder = (await db.InitiativeForms.Where(f => !f.Deleted).MaxAsync(f => (int?)f.SortOrder, ct) ?? 0) + 10,
        };
        db.InitiativeForms.Add(form);
        // Before the values: a disabled form may share an enabled one's name, which the unique index allows only once it is disabled.
        form.IsArchived = r.Enabled == false;
        await ApplyAsync(write, form, r, plan, ct);
        Audit(form.Id, form.Name, "created");
        await db.SaveChangesAsync(ct);
        await write.CommitAsync(ct);
        return await GetAsync(form.Id, ct);
    }

    public async Task<InitiativeFormItem> UpdateAsync(Viewer viewer, Guid id, InitiativeFormRequest r, CancellationToken ct)
    {
        await using var write = await BeginAsync(viewer, ct);
        using var _ = ChangeContext.Use(write.Context());
        var form = await db.InitiativeForms.FirstOrDefaultAsync(f => f.Id == id && !f.Deleted, ct) ?? throw ApiException.NotFound("Initiative form");
        var plan = await ValidateAsync(write, r, form, ct);
        if (r.Enabled is { } enabled)
        {
            // Before the values (the unique index, as when creating). Enabling needs no more checks than the request's: its fields
            // fit, its default status is live and its name free (validated).
            form.IsArchived = !enabled;
        }
        await ApplyAsync(write, form, r, plan, ct);
        Audit(form.Id, form.Name, "updated");
        await db.SaveChangesAsync(ct);
        await write.CommitAsync(ct);
        return await GetAsync(id, ct);
    }

    /// <summary>Archived: not offered for new initiatives any more; the initiatives keep it. Unarchived: its fields must still fit.</summary>
    public async Task<InitiativeFormItem> ArchiveAsync(Viewer viewer, Guid id, bool archived, CancellationToken ct)
    {
        await using var write = await BeginAsync(viewer, ct);
        using var _ = ChangeContext.Use(write.Context());
        var form = await db.InitiativeForms.FirstOrDefaultAsync(f => f.Id == id && !f.Deleted, ct) ?? throw ApiException.NotFound("Initiative form");
        if (!archived && form.IsArchived)
        {
            await RequireUniqueNameAsync(form.Name, id, ct);
            var fieldIds = await db.InitiativeFormFields.AsNoTracking().Where(f => f.FormId == id && !f.Deleted).Select(f => f.FieldId).ToListAsync(ct);
            var unfit = (await InitiativeForms.FieldsAsync(db, fieldIds, ct)).Where(f => InitiativeForms.Fits(f.Field, f.Section, f.Restricted) is not null)
                .Select(f => f.Field.Key).ToList();
            if (unfit.Count > 0)
            {
                throw ApiException.Conflict("initiative_form_unfit",
                    $"Fields of the form are no longer for submitters (a section's level, groups or item types changed): {string.Join(", ", unfit)}.");
            }
            if (!await db.Statuses.AnyAsync(s => s.Id == form.DefaultStatusId && !s.Deleted && !s.IsArchived, ct))
            {
                throw ApiException.Conflict("initiative_form_unfit", "The form's default status is archived: choose another one first.");
            }
        }
        form.IsArchived = archived;
        Audit(form.Id, form.Name, archived ? "archived" : "unarchived");
        await db.SaveChangesAsync(ct);
        await write.CommitAsync(ct);
        return await GetAsync(id, ct);
    }

    /// <summary>
    /// A copy of the form (doc 23 §5): intro, labels, flags, default status, its fields with modes and presets, <i>Goes to</i> and
    /// <i>Available to</i>. <i>Copy of …</i>, disabled – so its name needn't be unique until it is enabled –, after the last form,
    /// without a package key.
    /// </summary>
    public async Task<InitiativeFormItem> DuplicateAsync(Viewer viewer, Guid id, CancellationToken ct)
    {
        await using var write = await BeginAsync(viewer, ct);
        using var _ = ChangeContext.Use(write.Context());
        var source = await db.InitiativeForms.AsNoTracking().FirstOrDefaultAsync(f => f.Id == id && !f.Deleted, ct) ?? throw ApiException.NotFound("Initiative form");
        var copy = new InitiativeFormEntity
        {
            Id = Ids.New(), Name = CopyNames.Of(source.Name, 100), Intro = source.Intro, TitleLabel = source.TitleLabel,
            DescriptionLabel = source.DescriptionLabel, DescriptionRequired = source.DescriptionRequired, AllowFiles = source.AllowFiles,
            DefaultStatusId = source.DefaultStatusId, IsArchived = true,
            SortOrder = (await db.InitiativeForms.Where(f => !f.Deleted).MaxAsync(f => (int?)f.SortOrder, ct) ?? 0) + 10,
        };
        db.InitiativeForms.Add(copy);
        db.InitiativeFormFields.AddRange((await db.InitiativeFormFields.AsNoTracking().Where(f => f.FormId == id && !f.Deleted).OrderBy(f => f.SortOrder).ToListAsync(ct))
            .Select(f => new InitiativeFormFieldEntity
            {
                Id = Ids.New(), FormId = copy.Id, FieldId = f.FieldId, Mode = f.Mode, PresetValue = f.PresetValue, SortOrder = f.SortOrder,
            }));
        db.InitiativeFormShares.AddRange((await db.InitiativeFormShares.AsNoTracking().Where(s => s.FormId == id && !s.Deleted).ToListAsync(ct))
            .Select(s => new InitiativeFormShareEntity { Id = Ids.New(), FormId = copy.Id, GroupId = s.GroupId, Access = s.Access }));
        db.InitiativeFormGroups.AddRange((await db.InitiativeFormGroups.AsNoTracking().Where(g => g.FormId == id && !g.Deleted).ToListAsync(ct))
            .Select(g => new InitiativeFormGroupEntity { Id = Ids.New(), FormId = copy.Id, GroupId = g.GroupId }));
        Audit(copy.Id, copy.Name, $"duplicated from {source.Name}");
        await db.SaveChangesAsync(ct);
        await write.CommitAsync(ct);
        return await GetAsync(copy.Id, ct);
    }

    /// <summary>All forms in their new order: sort orders 10, 20, 30 …</summary>
    public async Task<IReadOnlyList<InitiativeFormItem>> OrderAsync(Viewer viewer, InitiativeFormOrderRequest r, CancellationToken ct)
    {
        await using var write = await BeginAsync(viewer, ct);
        using var _ = ChangeContext.Use(write.Context());
        var forms = await db.InitiativeForms.Where(f => !f.Deleted).ToListAsync(ct);
        var wanted = r.Ids ?? [];
        new ApiValidator().Check(wanted.Count == forms.Count && wanted.Distinct().Count() == wanted.Count && wanted.All(i => forms.Any(f => f.Id == i)),
            "ids", "Every id of the list once.").ThrowIfInvalid();
        for (var i = 0; i < wanted.Count; i++)
        {
            forms.First(f => f.Id == wanted[i]).SortOrder = (i + 1) * 10;
        }
        AuditLog.Summary("Initiative forms reordered");
        await db.SaveChangesAsync(ct);
        await write.CommitAsync(ct);
        return await ListAsync(ct);
    }

    /// <summary>Only a form no initiative was submitted with – deleted ones in the Trash included (409 <c>initiative_form_in_use</c>: archive it).</summary>
    public async Task DeleteAsync(Viewer viewer, Guid id, CancellationToken ct)
    {
        await using var write = await BeginAsync(viewer, ct);
        using var _ = ChangeContext.Use(write.Context());
        var form = await db.InitiativeForms.FirstOrDefaultAsync(f => f.Id == id && !f.Deleted, ct) ?? throw ApiException.NotFound("Initiative form");
        if (await db.Items.AnyAsync(i => i.InitiativeFormId == id, ct))
        {
            throw ApiException.Conflict("initiative_form_in_use", $"Initiatives were submitted with {form.Name}: archive it instead.");
        }
        var batch = write.NewBatch(DeleteRootKind.Other, "initiative_forms", id);
        await SyncTables.Get("initiative_forms").MarkDeletedAsync(write, form, batch.Id, ct);
        Audit(form.Id, form.Name, "deleted");
        await db.SaveChangesAsync(ct);
        await write.CommitAsync(ct);
    }

    /// <summary>
    /// A configuration package's form (<c>PackageImporter</c>, docs/03 §17), in the import's write: checked as a request here is –
    /// its fields against the sections as they are, a section kept as a local edit included –, created with the package's id or
    /// updated, at the package's order, and offered again (an import unarchives what it brings). 400 and 409 as the endpoints; the
    /// import's audit entry names the package.
    /// </summary>
    internal async Task ImportAsync(SyncWrite write, Guid id, bool create, InitiativeFormRequest r, int sortOrder, CancellationToken ct)
    {
        var form = create ? null : await db.InitiativeForms.FirstAsync(f => f.Id == id && !f.Deleted, ct);
        var plan = await ValidateAsync(write, r, form, ct);
        if (form is null)
        {
            form = new InitiativeFormEntity { Id = id };
            db.InitiativeForms.Add(form);
        }
        else if (form.IsArchived)
        {
            await RequireUniqueNameAsync(r.Name!, id, ct);
        }
        form.SortOrder = sortOrder;
        form.IsArchived = false;
        await ApplyAsync(write, form, r, plan, ct);
        await db.SaveChangesAsync(ct);
    }

    private sealed record Plan(List<(Guid FieldId, InitiativeFieldMode Mode, string? Preset)> Fields, List<(Guid GroupId, ItemAccess Access)> Shares,
        List<Guid> Groups);

    /// <summary>The request checked against doc 20 §6.4's rules: 400 with the field, 409 <c>duplicate_name</c>.</summary>
    private async Task<Plan> ValidateAsync(SyncWrite write, InitiativeFormRequest r, InitiativeFormEntity? form, CancellationToken ct)
    {
        var fields = r.Fields ?? [];
        var shares = r.GoesTo ?? [];
        var groups = r.AvailableTo ?? [];
        var fieldIds = fields.Select(f => f.FieldId ?? Guid.Empty).ToList();
        var shareGroups = shares.Select(s => s.GroupId ?? Guid.Empty).ToList();
        var known = (await db.Groups.AsNoTracking().Where(g => shareGroups.Contains(g.Id) || groups.Contains(g.Id)).Select(g => g.Id).ToListAsync(ct)).ToHashSet();
        var status = r.DefaultStatusId is { } statusId ? await db.Statuses.AsNoTracking().FirstOrDefaultAsync(s => s.Id == statusId && !s.Deleted, ct) : null;
        var v = new ApiValidator()
            .Check(r.Name is { } n && n.Trim().Length is >= 1 and <= 100, "name", "1 to 100 characters.")
            .Check(r.Intro is null || r.Intro.Length <= 2000, "intro", "At most 2,000 characters.")
            .Check(Text(r.TitleLabel) is null || r.TitleLabel!.Trim().Length <= 100, "titleLabel", "At most 100 characters.")
            .Check(Text(r.DescriptionLabel) is null || r.DescriptionLabel!.Trim().Length <= 100, "descriptionLabel", "At most 100 characters.")
            .Check(status is { ItemType: ItemType.Initiative, IsArchived: false }, "defaultStatusId", "An initiative status that isn't archived.")
            .Check(fields.Count <= MaxFields && fieldIds.Distinct().Count() == fieldIds.Count && fields.All(f => f.FieldId is not null && f.Mode is not null),
                "fields", $"At most {MaxFields} fields, each once, with its mode (ask, require or preset).")
            .Check(shares.Count <= MaxGroups && shareGroups.Distinct().Count() == shareGroups.Count && shareGroups.All(known.Contains)
                && shares.All(s => s.Access is ItemAccess.Read or ItemAccess.Report or ItemAccess.Edit or ItemAccess.Manage), "goesTo",
                "Existing groups, each once, with read, report, edit or manage.")
            .Check(shares.Any(s => s.Access is ItemAccess.Edit or ItemAccess.Manage), "goesTo", "At least one group with edit (or manage): someone triages.")
            .Check(groups.Count <= MaxGroups && groups.Distinct().Count() == groups.Count && groups.All(known.Contains), "availableTo",
                "Existing groups, each once; none: everyone with Initiatives: Create.");
        var visible = (await write.Access.VisibleFields(db.FieldDefinitions.AsNoTracking(), write.Viewer).Where(f => fieldIds.Contains(f.Id))
            .Select(f => f.Id).ToListAsync(ct)).ToHashSet();
        var found = (await InitiativeForms.FieldsAsync(db, fieldIds, ct)).ToDictionary(f => f.Field.Id);
        var plan = new List<(Guid, InitiativeFieldMode, string?)>();
        foreach (var f in fields.Where(f => f.FieldId is not null && f.Mode is not null))
        {
            if (!found.TryGetValue(f.FieldId!.Value, out var x) || !visible.Contains(x.Field.Id) || x.Field.IsArchived)
            {
                v.Add("fields", "Unknown field (or archived, or one you can't see).");
                continue;
            }
            if (InitiativeForms.Fits(x.Field, x.Section, x.Restricted) is { } why)
            {
                v.Add("fields", $"{x.Field.Key}: {why}");
                continue;
            }
            var preset = f.PresetValue is null || f.PresetValue.GetValueKind() == JsonValueKind.Null ? null : f.PresetValue;
            if (f.Mode != InitiativeFieldMode.Preset)
            {
                if (preset is not null)
                {
                    v.Add("fields", $"{x.Field.Key}: only a preset has a value.");
                }
                plan.Add((x.Field.Id, f.Mode!.Value, null));
                continue;
            }
            if (x.Field.Type == FieldType.Person)
            {
                v.Add("fields", $"{x.Field.Key}: person fields aren't preset.");
            }
            else if (preset is null || preset is JsonValue s && s.GetValueKind() == JsonValueKind.String && s.GetValue<string>().Trim().Length == 0
                     || preset is JsonArray { Count: 0 })
            {
                v.Add("fields", $"{x.Field.Key}: a preset has a value.");
            }
            else if (FieldValueRules.Check(x.Field.Type, JsonNode.Parse(x.Field.Config) as JsonObject, preset, out _) is { } error)
            {
                v.Add("fields", $"{x.Field.Key}: {error}");
            }
            plan.Add((x.Field.Id, InitiativeFieldMode.Preset, preset?.ToJsonString(WireJson.Options)));
        }
        v.ThrowIfInvalid();
        // Unique among the enabled forms: checked when the form is (or becomes) enabled.
        if (r.Enabled ?? (form is null || !form.IsArchived))
        {
            await RequireUniqueNameAsync(r.Name!, form?.Id, ct);
        }
        return new Plan(plan, [.. shares.Select(s => (s.GroupId!.Value, s.Access!.Value))], groups);
    }

    private async Task RequireUniqueNameAsync(string name, Guid? except, CancellationToken ct)
    {
        var normalized = name.Trim().ToLower();
        if (await db.InitiativeForms.AnyAsync(f => !f.Deleted && !f.IsArchived && f.Id != except && f.Name.ToLower() == normalized, ct))
        {
            throw ApiException.Conflict("duplicate_name", "Another initiative form has this name.");
        }
    }

    /// <summary>The request's values into the form, and its lists as the plan has them: removed rows tombstoned in one delete batch.</summary>
    private async Task ApplyAsync(SyncWrite write, InitiativeFormEntity form, InitiativeFormRequest r, Plan plan, CancellationToken ct)
    {
        form.Name = r.Name!.Trim();
        form.Intro = Text(r.Intro) is null ? null : r.Intro;
        form.TitleLabel = Text(r.TitleLabel);
        form.DescriptionLabel = Text(r.DescriptionLabel);
        form.DescriptionRequired = r.DescriptionRequired ?? false;
        form.AllowFiles = r.AllowFiles ?? false;
        form.DefaultStatusId = r.DefaultStatusId!.Value;
        await db.SaveChangesAsync(ct);

        DeleteBatchEntity? batch = null;
        Guid Batch() => (batch ??= write.NewBatch(DeleteRootKind.Other, "initiative_forms", form.Id)).Id;

        var fields = await db.InitiativeFormFields.Where(f => f.FormId == form.Id && !f.Deleted).ToListAsync(ct);
        foreach (var gone in fields.Where(f => plan.Fields.All(p => p.FieldId != f.FieldId)))
        {
            (gone.Deleted, gone.DeleteBatchId) = (true, Batch());
        }
        for (var i = 0; i < plan.Fields.Count; i++)
        {
            var (fieldId, mode, preset) = plan.Fields[i];
            var row = fields.FirstOrDefault(f => f.FieldId == fieldId);
            if (row is null)
            {
                row = new InitiativeFormFieldEntity { Id = Ids.New(), FormId = form.Id, FieldId = fieldId };
                db.InitiativeFormFields.Add(row);
            }
            row.Mode = mode;
            if (!WireJson.Same(row.PresetValue is null ? null : JsonNode.Parse(row.PresetValue), preset is null ? null : JsonNode.Parse(preset)))
            {
                row.PresetValue = preset;
            }
            row.SortOrder = (i + 1) * 10;
        }

        var shares = await db.InitiativeFormShares.Where(s => s.FormId == form.Id && !s.Deleted).ToListAsync(ct);
        foreach (var gone in shares.Where(s => plan.Shares.All(p => p.GroupId != s.GroupId)))
        {
            (gone.Deleted, gone.DeleteBatchId) = (true, Batch());
        }
        foreach (var (groupId, access) in plan.Shares)
        {
            if (shares.FirstOrDefault(s => s.GroupId == groupId) is { } row)
            {
                row.Access = access;
            }
            else
            {
                db.InitiativeFormShares.Add(new InitiativeFormShareEntity { Id = Ids.New(), FormId = form.Id, GroupId = groupId, Access = access });
            }
        }

        var groups = await db.InitiativeFormGroups.Where(g => g.FormId == form.Id && !g.Deleted).ToListAsync(ct);
        foreach (var gone in groups.Where(g => !plan.Groups.Contains(g.GroupId)))
        {
            (gone.Deleted, gone.DeleteBatchId) = (true, Batch());
        }
        db.InitiativeFormGroups.AddRange(plan.Groups.Where(id => groups.All(g => g.GroupId != id))
            .Select(id => new InitiativeFormGroupEntity { Id = Ids.New(), FormId = form.Id, GroupId = id }));
    }

    private async Task<List<InitiativeFormItem>> ItemsAsync(IReadOnlyList<InitiativeFormEntity> forms, CancellationToken ct)
    {
        var ids = forms.Select(f => f.Id).ToList();
        var fields = (await db.InitiativeFormFields.AsNoTracking().Where(f => ids.Contains(f.FormId) && !f.Deleted).OrderBy(f => f.SortOrder).ToListAsync(ct))
            .ToLookup(f => f.FormId);
        var shares = (await db.InitiativeFormShares.AsNoTracking().Where(s => ids.Contains(s.FormId) && !s.Deleted)
            .Join(db.Groups, s => s.GroupId, g => g.Id, (s, g) => new { s.FormId, s.GroupId, g.Name, s.Access }).ToListAsync(ct)).ToLookup(s => s.FormId);
        var groups = (await db.InitiativeFormGroups.AsNoTracking().Where(x => ids.Contains(x.FormId) && !x.Deleted)
            .Join(db.Groups, x => x.GroupId, g => g.Id, (x, g) => new { x.FormId, x.GroupId, g.Name }).ToListAsync(ct)).ToLookup(x => x.FormId);
        var counts = await db.Items.AsNoTracking().Where(i => i.InitiativeFormId != null && ids.Contains(i.InitiativeFormId.Value) && !i.Deleted)
            .GroupBy(i => i.InitiativeFormId!.Value).Select(g => new { g.Key, Count = g.Count() }).ToDictionaryAsync(g => g.Key, g => g.Count, ct);
        return [.. forms.Select(f => new InitiativeFormItem(f.Id, f.Name, f.Intro, f.TitleLabel, f.DescriptionLabel, f.DescriptionRequired, f.AllowFiles,
            f.DefaultStatusId,
            [.. fields[f.Id].Select(x => new InitiativeFormFieldItem(x.FieldId, x.Mode, x.PresetValue is null ? null : JsonNode.Parse(x.PresetValue)))],
            [.. shares[f.Id].OrderBy(s => s.Name).Select(s => new InitiativeFormShareItem(s.GroupId, s.Name, s.Access))],
            [.. groups[f.Id].OrderBy(g => g.Name).Select(g => new InitiativeFormGroupItem(g.GroupId, g.Name))],
            f.SortOrder, f.IsArchived, f.Rev, counts.GetValueOrDefault(f.Id)))];
    }
}

/// <summary>
/// What the forms ask of the field catalogue (doc 20 §6.4): their fields stay those any submitter may fill – of sections that
/// apply to initiatives, at level Normal, without groups –, so a change of a section (or a field's section) that breaks this
/// is refused, naming the forms (409 <c>used_by_initiative_form</c>, as matrix maps refuse a level change, doc 14 §2.4).
/// </summary>
public static class InitiativeForms
{
    /// <summary>A field with its section and whether groups restrict the section (any <c>section_groups</c> row).</summary>
    public sealed record FieldInSection(FieldDefinitionEntity Field, SectionEntity Section, bool Restricted);

    public static async Task<List<FieldInSection>> FieldsAsync(PgpmDbContext db, IReadOnlyCollection<Guid> fieldIds, CancellationToken ct) =>
        (await db.FieldDefinitions.AsNoTracking().Where(f => fieldIds.Contains(f.Id) && !f.Deleted)
            .Join(db.Sections.Where(s => !s.Deleted), f => f.SectionId, s => s.Id,
                (f, s) => new { Field = f, Section = s, Restricted = db.SectionGroups.Any(g => g.SectionId == s.Id) })
            .ToListAsync(ct)).Select(x => new FieldInSection(x.Field, x.Section, x.Restricted)).ToList();

    /// <summary>Why a form may not ask for the field (null: it may).</summary>
    public static string? Fits(FieldDefinitionEntity field, SectionEntity section, bool restricted) =>
        field.Type == FieldType.Score ? "scores are computed, never asked."
        : section.IsArchived ? $"its section {section.Name} is archived."
        : !section.AppliesTo.Contains(EnumText.Of(ItemType.Initiative)) ? $"its section {section.Name} doesn't apply to initiatives."
        : section.Level != Confidentiality.Normal ? $"its section {section.Name} isn't at level Normal."
        : restricted ? $"groups restrict who sees or edits its section {section.Name}."
        : null;

    /// <summary>The names of the forms (archived ones too) that ask for a field of the section, or for one of these fields.</summary>
    public static async Task<List<string>> UsingAsync(PgpmDbContext db, Guid? sectionId, IReadOnlyCollection<Guid>? fieldIds, CancellationToken ct)
    {
        var ids = fieldIds?.ToList() ?? [];
        var fields = sectionId is { } section
            ? db.FieldDefinitions.Where(f => !f.Deleted && f.SectionId == section)
            : db.FieldDefinitions.Where(f => !f.Deleted && ids.Contains(f.Id));
        return await db.InitiativeForms.AsNoTracking()
            .Where(form => !form.Deleted && db.InitiativeFormFields.Any(x => x.FormId == form.Id && !x.Deleted && fields.Any(f => f.Id == x.FieldId)))
            .OrderBy(form => form.Name).Select(form => form.Name).ToListAsync(ct);
    }

    /// <summary>
    /// A section about to apply to <paramref name="appliesTo"/>, at <paramref name="level"/>, <paramref name="restricted"/> or not:
    /// refused (409 <c>used_by_initiative_form</c>) when forms ask for its fields and it would no longer fit.
    /// </summary>
    public static async Task RequireSectionFitsAsync(PgpmDbContext db, Guid sectionId, IReadOnlyCollection<string> appliesTo, short level, bool restricted,
        CancellationToken ct)
    {
        if (appliesTo.Contains(EnumText.Of(ItemType.Initiative)) && level == Confidentiality.Normal && !restricted)
        {
            return;
        }
        if (await UsingAsync(db, sectionId, null, ct) is { Count: > 0 } forms)
        {
            throw Refusal(forms);
        }
    }

    /// <summary>A field about to move to <paramref name="section"/>: refused when forms ask for it and the section doesn't fit.</summary>
    public static async Task RequireFieldFitsAsync(PgpmDbContext db, FieldDefinitionEntity field, SectionEntity section, CancellationToken ct)
    {
        var restricted = await db.SectionGroups.AnyAsync(g => g.SectionId == section.Id, ct);
        if (Fits(field, section, restricted) is not null && await UsingAsync(db, null, [field.Id], ct) is { Count: > 0 } forms)
        {
            throw Refusal(forms);
        }
    }

    private static ApiException Refusal(IReadOnlyList<string> forms) =>
        new(StatusCodes.Status409Conflict, "used_by_initiative_form",
            "Initiative forms ask for its fields, which every submitter fills in – sections that apply to initiatives, at level Normal, " +
            $"without groups: {string.Join(", ", forms)}.", extensions: new Dictionary<string, object?> { ["forms"] = forms });

    /// <summary>
    /// A group deleted (<c>GroupService</c>): the forms' shares with it and their <i>available to</i> rows go in its delete batch; a
    /// form it was the last <i>available to</i> group of is archived – it was for that group's members, not for everyone.
    /// </summary>
    public static async Task GroupDeletedAsync(PgpmDbContext db, Guid groupId, Guid batchId, CancellationToken ct)
    {
        foreach (var share in await db.InitiativeFormShares.Where(s => s.GroupId == groupId && !s.Deleted).ToListAsync(ct))
        {
            (share.Deleted, share.DeleteBatchId) = (true, batchId);
        }
        var rows = await db.InitiativeFormGroups.Where(g => g.GroupId == groupId && !g.Deleted).ToListAsync(ct);
        foreach (var row in rows)
        {
            (row.Deleted, row.DeleteBatchId) = (true, batchId);
        }
        var formIds = rows.Select(r => r.FormId).Distinct().ToList();
        foreach (var form in await db.InitiativeForms.Where(f => formIds.Contains(f.Id) && !f.Deleted && !f.IsArchived
                     && !db.InitiativeFormGroups.Any(g => g.FormId == f.Id && !g.Deleted && g.GroupId != groupId)).ToListAsync(ct))
        {
            form.IsArchived = true;
        }
    }
}
