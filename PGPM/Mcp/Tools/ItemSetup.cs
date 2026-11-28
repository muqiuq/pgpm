using System.Globalization;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using PGPM.Config;
using PGPM.Data;
using PGPM.Items;
using PGPM.Lib.Helper;
using PGPM.Sync;

namespace PGPM.Mcp.Tools;

/// <summary>A project template with its parts as a device has them (the client's <c>TemplateParts</c>): defaults of visible fields only.</summary>
public sealed record TemplateParts(
    ProjectTemplateEntity Template,
    IReadOnlyList<Guid> StatusIds,
    IReadOnlyList<TemplateSectionEntity> Sections,
    IReadOnlyList<TemplateFieldDefaultEntity> Defaults,
    IReadOnlyList<TemplateMilestoneEntity> Milestones);

/// <summary>What the set-up made: sections, values, milestones.</summary>
public sealed record SetupResult(int Sections, int Values, int Milestones);

/// <summary>The source's sections, values and their comments (docs/08) a conversion carries (by field id).</summary>
public sealed record Carried(IReadOnlyList<Guid> SectionIds, IReadOnlyDictionary<Guid, JsonNode?> Values,
    IReadOnlyDictionary<Guid, string>? Comments = null);

/// <summary>
/// What the client does in the create dialog's batch (PGPM.WebUI/src/local/templates.ts <c>setUp</c>), on the server for the
/// MCP tools, through the same write unit: a new idea gets the sections <i>default for ideas</i>, a project without template
/// those <i>default for projects</i>, a project from a template its sections, field defaults, milestones and gates (due =
/// start + offset, the DoD criteria, the gates' status suggestions). Values go in only where the user may edit the section;
/// carried and given values come before the template's defaults, those before the fields' own.
/// </summary>
public static class ItemSetup
{
    /// <summary>A live template by id or name (not case-sensitive), not archived.</summary>
    public static async Task<TemplateParts> TemplateAsync(PgpmDbContext db, ToolConfig config, string value, CancellationToken ct)
    {
        var name = value.Trim();
        var templates = db.ProjectTemplates.AsNoTracking().Where(t => !t.Deleted && !t.IsArchived);
        var template = (Guid.TryParse(name, out var id) ? await templates.FirstOrDefaultAsync(t => t.Id == id, ct) : null)
            ?? (await templates.ToListAsync(ct)).FirstOrDefault(t => string.Equals(t.Name.Trim(), name, StringComparison.OrdinalIgnoreCase))
            ?? throw ToolException.NotFound($"project template {value} (list_config has them)");
        return await PartsAsync(db, config, template, ct);
    }

    public static async Task<TemplateParts> PartsAsync(PgpmDbContext db, ToolConfig config, ProjectTemplateEntity template, CancellationToken ct)
    {
        var statuses = await db.TemplateStatuses.AsNoTracking().Where(s => s.TemplateId == template.Id && !s.Deleted).Select(s => s.StatusId).ToListAsync(ct);
        var sections = await db.TemplateSections.AsNoTracking().Where(s => s.TemplateId == template.Id && !s.Deleted).OrderBy(s => s.SortOrder)
            .ToListAsync(ct);
        var defaults = (await db.TemplateFieldDefaults.AsNoTracking().Where(d => d.TemplateId == template.Id && !d.Deleted).ToListAsync(ct))
            .Where(d => config.FieldById.ContainsKey(d.FieldId)).ToList();
        var milestones = (await db.TemplateMilestones.AsNoTracking().Where(m => m.TemplateId == template.Id && !m.Deleted).ToListAsync(ct))
            .OrderBy(m => m.SortOrder, StringComparer.Ordinal).ThenBy(m => m.Id).ToList();
        return new TemplateParts(template, statuses, sections, defaults, milestones);
    }

    /// <summary>
    /// A new project's status (the client's <c>templateStatus</c>): of the allowed ones, the template's default, else the
    /// project default, else the first.
    /// </summary>
    public static Guid? ProjectStatus(ToolConfig config, TemplateParts? template)
    {
        var allowed = config.StatusesOf(ItemType.Project).Where(s => template is not { StatusIds.Count: > 0 } t || t.StatusIds.Contains(s.Id)).ToList();
        return (allowed.FirstOrDefault(s => s.Id == template?.Template.DefaultStatusId) ?? allowed.FirstOrDefault(s => s.IsDefault) ?? allowed.FirstOrDefault())?.Id;
    }

    /// <summary>The template's default shares, at most edit (an MCP token shares no more, docs/03 §15 #60), of groups that exist.</summary>
    public static async Task<List<(Guid Group, string Access)>> DefaultSharesAsync(PgpmDbContext db, TemplateParts template, CancellationToken ct)
    {
        var shares = new List<(Guid, string)>();
        if (JsonNode.Parse(template.Template.DefaultShares) is not JsonArray list)
        {
            return shares;
        }
        var groups = (await db.Groups.AsNoTracking().Select(g => g.Id).ToListAsync(ct)).ToHashSet();
        foreach (var entry in list.OfType<JsonObject>())
        {
            if (entry["groupId"] is JsonValue g && g.GetValueKind() == JsonValueKind.String && Guid.TryParse(g.GetValue<string>(), out var group)
                && groups.Contains(group) && shares.All(s => s.Item1 != group))
            {
                var access = entry["access"] is JsonValue a && a.GetValueKind() == JsonValueKind.String ? a.GetValue<string>() : "edit";
                shares.Add((group, access is "read" or "report" ? access : "edit"));
            }
        }
        return shares;
    }

    private static bool Fits(SectionEntity? section, ItemType type) => section is not null && !section.IsArchived && ToolConfig.AppliesTo(section, type);

    /// <summary>The sections, values and milestones of a new idea or project, in the write unit of its insert (the same batch).</summary>
    public static async Task<SetupResult> SetUpAsync(SyncWrite write, ToolConfig config, Guid itemId, ItemType type, TemplateParts? template, DateOnly? start,
        Carried? carried, Guid batch, CancellationToken ct)
    {
        if (!ItemKinds.HasSections(type))
        {
            return new SetupResult(0, 0, 0);
        }
        var wanted = template is not null
            ? template.Sections.Select(t => config.Sections.GetValueOrDefault(t.SectionId)).Where(s => Fits(s, type)).Select(s => s!).ToList()
            : config.SectionList.Where(s => Fits(s, type) && s.DefaultFor.Contains(ToolConfig.EnumText(type))).ToList();
        foreach (var id in carried?.SectionIds ?? [])
        {
            if (config.Sections.GetValueOrDefault(id) is { } section && Fits(section, type) && wanted.All(s => s.Id != id))
            {
                wanted.Add(section);
            }
        }
        var present = (await write.Db.ItemSections.AsNoTracking().Where(s => s.ItemId == itemId && !s.Deleted).Select(s => s.SectionId).ToListAsync(ct))
            .ToHashSet();
        var sections = 0;
        var order = 0;
        foreach (var section in wanted)
        {
            order += 10;
            if (present.Add(section.Id))
            {
                await ToolWrites.InsertAsync(write, "item_sections", new JsonObject
                {
                    ["itemId"] = itemId.ToString(), ["sectionId"] = section.Id.ToString(), ["sortOrder"] = order,
                }, batch, ct);
                sections++;
            }
        }

        var values = new Dictionary<Guid, JsonNode?>();
        foreach (var d in template?.Defaults ?? [])
        {
            values[d.FieldId] = JsonNode.Parse(d.Value);
        }
        foreach (var (fieldId, value) in carried?.Values ?? new Dictionary<Guid, JsonNode?>())
        {
            values[fieldId] = value?.DeepClone();
        }
        var comments = carried?.Comments ?? new Dictionary<Guid, string>();
        var all = wanted.ToList();
        foreach (var fieldId in (carried?.Values.Keys ?? []).Concat(comments.Keys))
        {
            if (config.FieldById.GetValueOrDefault(fieldId) is { } field && config.Sections.GetValueOrDefault(field.SectionId) is { } section
                && Fits(section, type) && all.All(s => s.Id != section.Id))
            {
                all.Add(section);
            }
        }
        var filled = await FillAsync(write, config, itemId, all, values, comments, batch, ct);

        var milestones = 0;
        if (template is not null)
        {
            string? last = null;
            foreach (var m in template.Milestones)
            {
                last = FractionalKey.After(last);
                var gate = m.Kind == MilestoneKind.Gate;
                var milestone = await ToolWrites.InsertAsync(write, "milestones", new JsonObject
                {
                    ["itemId"] = itemId.ToString(),
                    ["kind"] = ToolConfig.EnumText(m.Kind),
                    ["title"] = m.Title.Trim(),
                    ["description"] = m.Description,
                    ["dueDate"] = start is { } s && m.OffsetDays is { } offset ? s.AddDays(offset).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture) : null,
                    ["status"] = "planned",
                    ["decision"] = gate ? "pending" : null,
                    ["onGoStatusId"] = gate ? m.OnGoStatusId?.ToString() : null,
                    ["onNoGoStatusId"] = gate ? m.OnNoGoStatusId?.ToString() : null,
                    ["sortOrder"] = last,
                }, batch, ct);
                await AddDodAsync(write, milestone, DodTexts(m.Dod), batch, ct);
                milestones++;
            }
        }
        return new SetupResult(sections, filled, milestones);
    }

    /// <summary>A template milestone's criteria (<c>dod</c>: a list of texts).</summary>
    public static IReadOnlyList<string> DodTexts(string dod) =>
        JsonNode.Parse(dod) is JsonArray list
            ? [.. list.Where(t => t?.GetValueKind() == JsonValueKind.String).Select(t => t!.GetValue<string>().Trim()).Where(t => t.Length > 0)]
            : [];

    /// <summary>DoD criteria after the milestone's last one, open.</summary>
    public static async Task AddDodAsync(SyncWrite write, Guid milestoneId, IReadOnlyList<string> texts, Guid batch, CancellationToken ct)
    {
        var keys = await write.Db.DodItems.AsNoTracking().Where(d => d.MilestoneId == milestoneId && !d.Deleted).Select(d => d.SortOrder).ToListAsync(ct);
        var last = keys.Count == 0 ? null : keys.Max(StringComparer.Ordinal);
        foreach (var text in texts)
        {
            last = FractionalKey.After(last);
            await ToolWrites.InsertAsync(write, "dod_items", new JsonObject
            {
                ["milestoneId"] = milestoneId.ToString(), ["text"] = text, ["state"] = "open", ["sortOrder"] = last,
            }, batch, ct);
        }
    }

    /// <summary>
    /// The client's <c>fillDefaults</c>: in the sections the user may edit, every field without a value gets the given one or
    /// its default – not scores, archived fields, empty or invalid values –, and the given comment where the field takes one
    /// (a comment without a value too, docs/08 §2.2).
    /// </summary>
    private static async Task<int> FillAsync(SyncWrite write, ToolConfig config, Guid itemId, IReadOnlyList<SectionEntity> sections,
        IReadOnlyDictionary<Guid, JsonNode?> values, IReadOnlyDictionary<Guid, string> comments, Guid batch, CancellationToken ct)
    {
        var existing = (await write.Db.FieldValues.AsNoTracking().Where(v => v.ItemId == itemId && !v.Deleted).Select(v => v.FieldId).ToListAsync(ct))
            .ToHashSet();
        var count = 0;
        foreach (var section in sections.Where(s => config.EditableSections.Contains(s.Id)))
        {
            foreach (var field in config.Fields.Where(f => f.SectionId == section.Id))
            {
                if (field.Type == FieldType.Score || field.IsArchived || existing.Contains(field.Id))
                {
                    continue;
                }
                var fieldConfig = JsonNode.Parse(field.Config) as JsonObject;
                var value = values.TryGetValue(field.Id, out var given) ? given : field.DefaultValue is { } d ? JsonNode.Parse(d) : null;
                if (IsEmpty(value) || FieldValueRules.Check(field.Type, fieldConfig, value, out _) is not null)
                {
                    value = null;
                }
                var comment = FieldValueRules.AllowsComment(fieldConfig) ? comments.GetValueOrDefault(field.Id) : null;
                if (value is null && comment is null)
                {
                    continue;
                }
                var row = new JsonObject { ["itemId"] = itemId.ToString(), ["fieldId"] = field.Id.ToString(), ["value"] = value?.DeepClone() };
                if (comment is not null)
                {
                    row["comment"] = comment;
                }
                await ToolWrites.InsertAsync(write, "field_values", row, batch, ct);
                existing.Add(field.Id);
                count++;
            }
        }
        return count;
    }

    private static bool IsEmpty(JsonNode? value) =>
        value is null || value.GetValueKind() == JsonValueKind.Null
        || value is JsonValue s && s.GetValueKind() == JsonValueKind.String && s.GetValue<string>().Trim().Length == 0
        || value is JsonArray { Count: 0 };

    /// <summary>
    /// The <c>fields</c> argument (a field's key or label → its value) for an item of the type: fields the user sees, of
    /// sections that apply to the type and that they may edit (<c>missing_access</c> otherwise), not scores nor archived. With
    /// <paramref name="itemId"/>, the item's question: a section an open form request names the user's person for is editable too
    /// (doc 17 §4).
    /// </summary>
    public static async Task<List<(FieldDefinitionEntity Field, JsonNode? Value)>> FieldsArgAsync(JsonElement args, ToolContext ctx, PgpmDbContext db,
        ItemType type, CancellationToken ct, Guid? itemId = null)
    {
        var result = new List<(FieldDefinitionEntity, JsonNode?)>();
        foreach (var (field, arg, config) in await FieldArgsAsync(args, "fields", "its value", ctx, db, type, itemId, ct))
        {
            result.Add((field, await config.ParseAsync(db, ctx, field, arg, ct)));
        }
        return result;
    }

    /// <summary>
    /// The <c>field_comments</c> argument (a field's key or label → a line of text; null removes it), for the same fields as
    /// <see cref="FieldsArgAsync"/> that take a comment (<c>allowComment</c>, docs/08 §6): one line of up to 500 characters,
    /// trimmed (empty: none).
    /// </summary>
    public static async Task<List<(FieldDefinitionEntity Field, string? Comment)>> CommentsArgAsync(JsonElement args, ToolContext ctx, PgpmDbContext db,
        ItemType type, CancellationToken ct, Guid? itemId = null)
    {
        var result = new List<(FieldDefinitionEntity, string?)>();
        foreach (var (field, arg, _) in await FieldArgsAsync(args, "field_comments", "its comment", ctx, db, type, itemId, ct))
        {
            if (!FieldValueRules.AllowsComment(JsonNode.Parse(field.Config) as JsonObject))
            {
                throw ToolException.Invalid($"{field.Key} takes no comment (list_config: allowComment).");
            }
            var text = arg.ValueKind switch
            {
                JsonValueKind.Null => null,
                JsonValueKind.String => arg.GetString()!.Trim() is { Length: > 0 } t ? t : null,
                _ => throw ToolException.Invalid($"{field.Key}: a comment is a text, or null to remove it."),
            };
            if (FieldValueRules.CheckComment(text) is { } error)
            {
                throw ToolException.Invalid($"{field.Key}'s comment: {error}");
            }
            result.Add((field, text));
        }
        return result;
    }

    /// <summary>An object argument by field (key or label): each field once, visible for the type, not archived, in a section the user may edit.</summary>
    private static async Task<List<(FieldDefinitionEntity Field, JsonElement Arg, ToolConfig Config)>> FieldArgsAsync(JsonElement args, string name,
        string what, ToolContext ctx, PgpmDbContext db, ItemType type, Guid? itemId, CancellationToken ct)
    {
        if (!ToolArgs.Has(args, name))
        {
            return [];
        }
        var given = args.GetProperty(name);
        if (given.ValueKind != JsonValueKind.Object)
        {
            throw ToolException.Invalid($"{name} is an object: a field's key (or label) → {what}.");
        }
        if (!ItemKinds.HasSections(type))
        {
            throw ToolException.Invalid($"A {ToolConfig.EnumText(type)} has no configured fields.");
        }
        var config = await ctx.ConfigAsync(db, ct);
        IReadOnlySet<Guid> editable = itemId is { } item
            ? await ctx.Access(db).EditableSectionsAsync(ctx.Viewer, item, [.. config.Sections.Keys], ct) : config.EditableSections;
        var result = new List<(FieldDefinitionEntity, JsonElement, ToolConfig)>();
        foreach (var property in given.EnumerateObject())
        {
            var field = config.ResolveField(property.Name, type);
            if (field.IsArchived)
            {
                throw ToolException.Invalid($"{field.Key} is archived: it can't be changed.");
            }
            if (!editable.Contains(field.SectionId))
            {
                throw new ToolException(SyncCodes.MissingAccess, $"{field.Key} is in the section {config.Sections[field.SectionId].Name}, which you may not edit.");
            }
            if (result.Any(r => r.Item1.Id == field.Id))
            {
                throw ToolException.Invalid($"{field.Key} is given twice.");
            }
            result.Add((field, property.Value, config));
        }
        return result;
    }

    /// <summary>
    /// Field values and their comments on an existing item, as its edit page sets them: a new row inserted, a changed one
    /// patched – the value and the comment each only when given –, a row left with neither removed; the field's section is
    /// added to the item when it doesn't show it yet (its values would be hidden otherwise). Answers what changed: field keys,
    /// <c>comment:&lt;key&gt;</c> for comments.
    /// </summary>
    public static async Task<List<string>> ApplyFieldsAsync(SyncWrite write, ToolConfig config, Guid itemId,
        IReadOnlyList<(FieldDefinitionEntity Field, JsonNode? Value)> values, IReadOnlyList<(FieldDefinitionEntity Field, string? Comment)> comments,
        CancellationToken ct)
    {
        var changed = new List<string>();
        if (values.Count == 0 && comments.Count == 0)
        {
            return changed;
        }
        var batch = Ids.New();
        var shown = await write.Db.ItemSections.AsNoTracking().Where(s => s.ItemId == itemId && !s.Deleted).ToListAsync(ct);
        var order = shown.Count == 0 ? 0 : shown.Max(s => s.SortOrder);
        foreach (var field in values.Select(v => v.Field).Concat(comments.Select(c => c.Field)).DistinctBy(f => f.Id))
        {
            var (hasValue, value) = values.FirstOrDefault(x => x.Field.Id == field.Id) is { Field: not null } given ? (true, given.Value) : (false, null);
            var (hasComment, comment) = comments.FirstOrDefault(x => x.Field.Id == field.Id) is { Field: not null } note ? (true, note.Comment) : (false, null);
            var existing = await write.Db.FieldValues.AsNoTracking().FirstOrDefaultAsync(v => v.ItemId == itemId && v.FieldId == field.Id && !v.Deleted, ct);
            var before = existing is null ? null : JsonNode.Parse(existing.Value);
            if ((hasValue ? value : before) is null && (hasComment ? comment : existing?.Comment) is null)
            {
                if (existing is not null)
                {
                    await ToolWrites.DeleteAsync(write, "field_values", existing, ct);
                    changed.AddRange(Keys(field, hasValue && before is not null, hasComment && existing.Comment is not null));
                }
                continue;
            }
            if (shown.All(s => s.SectionId != field.SectionId))
            {
                order += 10;
                await ToolWrites.InsertAsync(write, "item_sections", new JsonObject
                {
                    ["itemId"] = itemId.ToString(), ["sectionId"] = field.SectionId.ToString(), ["sortOrder"] = order,
                }, batch, ct);
                shown.Add(new ItemSectionEntity { ItemId = itemId, SectionId = field.SectionId, SortOrder = order });
            }
            if (existing is null)
            {
                await ToolWrites.InsertAsync(write, "field_values", new JsonObject
                {
                    ["itemId"] = itemId.ToString(), ["fieldId"] = field.Id.ToString(), ["value"] = value?.DeepClone(), ["comment"] = comment,
                }, batch, ct);
                changed.AddRange(Keys(field, value is not null, comment is not null));
                continue;
            }
            var patch = new Dictionary<string, JsonNode?>(StringComparer.Ordinal);
            if (hasValue)
            {
                patch["value"] = value;
            }
            if (hasComment)
            {
                patch["comment"] = comment;
            }
            var sent = await ToolWrites.PatchAsync(write, "field_values", existing, patch, ct, batch);
            changed.AddRange(Keys(field, sent.Contains("value"), sent.Contains("comment")));
        }
        return changed;

        static IEnumerable<string> Keys(FieldDefinitionEntity field, bool value, bool comment) =>
            [.. value ? [field.Key] : Array.Empty<string>(), .. comment ? [$"comment:{field.Key}"] : Array.Empty<string>()];
    }

    /// <summary>Given values and comments as the set-up takes them (a new item has none yet), with their sections.</summary>
    public static Carried? Given(IReadOnlyList<(FieldDefinitionEntity Field, JsonNode? Value)> values,
        IReadOnlyList<(FieldDefinitionEntity Field, string? Comment)> comments, Carried? carried)
    {
        if (values.Count == 0 && comments.Count == 0)
        {
            return carried;
        }
        var merged = new Dictionary<Guid, JsonNode?>(carried?.Values ?? new Dictionary<Guid, JsonNode?>());
        foreach (var (field, value) in values)
        {
            merged[field.Id] = value;
        }
        var notes = new Dictionary<Guid, string>(carried?.Comments ?? new Dictionary<Guid, string>());
        foreach (var (field, comment) in comments)
        {
            if (comment is null)
            {
                notes.Remove(field.Id);
            }
            else
            {
                notes[field.Id] = comment;
            }
        }
        var sections = values.Where(v => v.Value is not null).Select(v => v.Field.SectionId)
            .Concat(comments.Where(c => c.Comment is not null).Select(c => c.Field.SectionId));
        return new Carried([.. carried?.SectionIds ?? [], .. sections.Distinct()], merged, notes);
    }
}
