using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using PGPM.Audit;
using PGPM.Auth.Rights;
using PGPM.Config;
using PGPM.Data;
using PGPM.Files;
using PGPM.Items;
using PGPM.Lib.Helper;
using static PGPM.Mcp.Tools.ToolArgs;

namespace PGPM.Mcp.Tools;

/// <summary>
/// <c>convert_item</c> and its alias <c>convert_to_project</c> (docs/03 §7.3, docs/01 §8–9, doc 20 §6.7): what the browser's
/// conversion does (PGPM.WebUI/src/local/items.ts <c>convertItem</c>), in one write unit – an idea or a lead becomes a project, an
/// initiative an idea, a project or a note. The new item takes the source's title, description and colour, its shares (at most
/// edit), its cover and attachments as new <c>files</c> rows sharing the stored bytes, the assignments and outgoing links, a
/// <i>related</i> link back and <c>originItemId</c> (the server marks the source converted). An idea or a project gets the sections
/// and values (with their comments) that apply to it (not those of sections the user may not edit) – a project the template's
/// sections, defaults and milestones too –; a note the submitted values as a list below the description, as there are no
/// sections. The source moves to its type's status <i>Set on conversion</i> where there is one. Needs edit on the source, the
/// target's <i>Create</i> right and, for an initiative, <i>Initiatives: Triage</i>; an item is converted once.
/// </summary>
public static class ConvertTools
{
    private static readonly string[] Targets = ["idea", "project", "note"];

    public static IReadOnlyList<ToolSpec> All =>
    [
        new("convert_item", "Convert an item",
            "Turns an item you may edit into another, as the browser does: an idea or a lead into a project, an initiative into an idea, a " +
            "project or a note. The new item takes the title, text, colour, shares, cover and attachments, the persons and links; an idea or a " +
            "project also the field values (and their comments) that apply to it, a project with template the template's sections, defaults, " +
            "milestones and gates (due startDate + offsets); a note the initiative's submitted values as a list below its text. The source " +
            "moves to its status set on conversion (Selected, Won, Accepted) and links to the new item. Converting an initiative needs " +
            "Initiatives: Triage; an item is converted once.",
            ToolArgs.Schema(
                Text("item", "The idea, lead or initiative: id or key (I-12, L-3, IN-7)", required: true),
                Choice("to", "What it becomes: a project (ideas, leads, initiatives), an idea or a note (initiatives)", Targets, required: true),
                Text("title", "The new item's title; the source's when left out"),
                Text("template", "Projects: a project template's id or name (list_config)"),
                Text("status", "The new item's status (id or name); the template's or the type's default when left out (notes have none)"),
                Text("startDate", "Projects: yyyy-MM-dd, the start its milestones count from (default today with a template)")),
            null, Level.None, ToolKind.Action, (args, ctx, db, ct) => ConvertAsync(args, "item", null, ctx, db, ct))
        {
            RequiresOneOf = [(Area.Ideas, Level.Create), (Area.Projects, Level.Create), (Area.Notes, Level.Create)],
            AuditEvents = [AuditEvents.McpItemConverted],
        },
        new("convert_to_project", "Convert to a project",
            "Turns an idea, a lead or an initiative you may edit into a project, as the browser does (convert_item with to=project): the " +
            "project takes the title, text, colour, shares, cover and attachments, the persons and links, and the field values (and their " +
            "comments) that apply to projects; with template also the template's sections, defaults, milestones and gates (due startDate + " +
            "offsets). The idea moves to Selected, the lead to Won, the initiative to Accepted (their statuses set on conversion) and links to " +
            "the project.",
            ToolArgs.Schema(
                Text("id", "The idea, lead or initiative: id or key (I-12, L-3, IN-7)", required: true),
                Text("title", "The project's title; the source's when left out"),
                Text("template", "A project template's id or name (list_config)"),
                Text("status", "The project's status (id or name); the template's or the default when left out"),
                Text("startDate", "yyyy-MM-dd: the start its milestones count from (default today with a template)")),
            null, Level.None, ToolKind.Action, (args, ctx, db, ct) => ConvertAsync(args, "id", ItemType.Project, ctx, db, ct))
        {
            Requires = [(Area.Projects, Level.Create)],
            AuditEvents = [AuditEvents.McpItemConverted],
        },
    ];

    /// <summary>A conversion: the source named by <paramref name="idArg"/>, into <paramref name="fixedTarget"/> or the <c>to</c> argument's type.</summary>
    private static async Task<object> ConvertAsync(JsonElement args, string idArg, ItemType? fixedTarget, ToolContext ctx, PgpmDbContext db,
        CancellationToken ct)
    {
        var target = fixedTarget ?? EnumText.Parse<ItemType>(OptionalChoice(args, "to", Targets) ?? throw ToolException.Invalid("to is idea, project or note."));
        var source = await ItemViews.FindAsync(TextOf(args, idArg, 1, 64), ctx, db, ct);
        var label = ToolConfig.EnumText(target);
        if (!ItemsTable.Converts(source.Type, target))
        {
            throw ToolException.Invalid(source.Type is ItemType.Idea or ItemType.Lead or ItemType.Initiative
                ? $"{ItemViews.KeyOf(source)} can't become a {label}: ideas and leads become projects, initiatives ideas, projects or notes."
                : "Only ideas, leads and initiatives are converted.");
        }
        var area = ItemsTable.AreaOf(target);
        if (!ctx.Rights.Has(area, Level.Create))
        {
            throw new ToolException("missing_right", $"Converting into a {label} needs {RightsCatalog.Of(area).Label}: Create.");
        }
        if (source.Type == ItemType.Initiative && !ctx.Rights.Has(Area.Initiatives, Level.Triage))
        {
            throw new ToolException("missing_right", $"Converting an initiative needs {RightsCatalog.Of(Area.Initiatives).Label}: Triage.");
        }
        // convert_to_project's answer names the project, as before.
        var refKey = fixedTarget is null ? "item" : "project";
        if (await ConvertedAsync(db, source, ct) is { } done)
        {
            throw new ToolException("already_converted",
                $"{ItemViews.KeyOf(source)} was converted already ({ToolConfig.EnumText(done.Type)}: see {refKey}).",
                new Dictionary<string, object?> { [refKey] = await ItemDetails.RefAsync(done.Id, ctx, db, ct) });
        }
        var config = await ctx.ConfigAsync(db, ct);
        var templateArg = OptionalText(args, "template", 200) is { Length: > 0 } t ? t : null;
        var statusArg = OptionalText(args, "status", 200) is { Length: > 0 } s ? s : null;
        var startArg = OptionalDate(args, "startDate");
        if (target != ItemType.Project && (templateArg is not null || startArg is not null))
        {
            throw ToolException.Invalid("template and startDate are for projects.");
        }
        if (target == ItemType.Note && statusArg is not null)
        {
            throw ToolException.Invalid("Notes have no status.");
        }
        var template = templateArg is not null ? await ItemSetup.TemplateAsync(db, config, templateArg, ct) : null;
        var statusId = target switch
        {
            ItemType.Note => null,
            _ when statusArg is not null => config.ResolveStatus(target, statusArg).Id,
            ItemType.Project => ItemSetup.ProjectStatus(config, template),
            _ => (config.StatusesOf(target).FirstOrDefault(x => x.IsDefault) ?? config.StatusesOf(target).FirstOrDefault())?.Id,
        };
        if (target != ItemType.Note && statusId is null)
        {
            throw ToolException.Invalid($"There is no {label} status yet (Administration → Statuses).");
        }
        var start = startArg ?? (template is null ? null : ItemTools.Today());
        var title = OptionalText(args, "title", 300) is { Length: > 0 } given ? given : source.Title;
        var itemId = Ids.New();
        var batch = Ids.New();
        var copied = await ctx.WriteAsync(db, async write =>
        {
            var item = await ItemTools.RequireEditableAsync(write, source.Id, ct);
            var shares = await write.Db.ItemShares.AsNoTracking().Where(x => x.ItemId == item.Id && !x.Deleted).ToListAsync(ct);
            var row = new JsonObject
            {
                ["type"] = label,
                ["title"] = title,
                ["description"] = target == ItemType.Note ? await NoteTextAsync(write.Db, config, item, ct) : item.Description,
                ["color"] = item.Color,
                ["statusId"] = statusId?.ToString(),
                ["tags"] = new JsonArray(),
                ["originItemId"] = item.Id.ToString(),
            };
            if (target == ItemType.Project)
            {
                row["projectTemplateId"] = template?.Template.Id.ToString();
                row["projectStartDate"] = start?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
            }
            await ToolWrites.InsertAsync(write, "items", row, batch, ct, itemId);
            // The source's shares, at most edit: a token grants no more than it has (docs/03 §15 #71).
            await ItemTools.InsertSharesAsync(write, itemId,
                shares.Select(x => (x.GroupId, x.Access >= ItemAccess.Edit ? "edit" : ToolConfig.EnumText(x.Access))), batch, ct);

            // The cover and the attachments: new rows with the same bytes, which the server shares (nothing to upload).
            var files = (await write.Db.Files.AsNoTracking().Where(f => f.ItemId == item.Id && !f.Deleted && f.Status == FileStatus.Available
                    && (f.Purpose == FilePurpose.Attachment || f.Id == item.ImageFileId)).ToListAsync(ct))
                .OrderBy(f => f.CreatedAt).ThenBy(f => f.Id).ToList();
            Guid? cover = null;
            foreach (var file in files)
            {
                var copy = await ToolWrites.InsertAsync(write, "files", new JsonObject
                {
                    ["itemId"] = itemId.ToString(),
                    ["purpose"] = ToolConfig.EnumText(file.Purpose),
                    ["fileName"] = file.FileName,
                    ["contentType"] = file.ContentType,
                    ["sizeBytes"] = file.SizeBytes,
                    ["sha256"] = file.Sha256,
                    ["width"] = file.Width,
                    ["height"] = file.Height,
                    ["thumbnail"] = file.Thumbnail is { } thumb ? Convert.ToBase64String(thumb) : null,
                }, batch, ct);
                if (file.Id == item.ImageFileId)
                {
                    cover = copy;
                }
            }
            if (cover is { } coverId)
            {
                var created = await write.Db.Items.AsNoTracking().SingleAsync(i => i.Id == itemId, ct);
                await ToolWrites.PatchAsync(write, "items", created, new Dictionary<string, JsonNode?> { ["imageFileId"] = coverId.ToString() }, ct, batch);
            }

            // The sections and values that apply to the new item (ideas and initiatives have them; leads and notes none), as the user
            // sees them.
            var setup = new SetupResult(0, 0, 0);
            if (ItemKinds.HasSections(target))
            {
                bool Applies(Guid sectionId) => config.Sections.GetValueOrDefault(sectionId) is { } section && ToolConfig.AppliesTo(section, target);
                var sectionIds = (await write.Db.ItemSections.AsNoTracking().Where(x => x.ItemId == item.Id && !x.Deleted).OrderBy(x => x.SortOrder)
                    .Select(x => x.SectionId).ToListAsync(ct)).Where(Applies).ToList();
                var values = new Dictionary<Guid, JsonNode?>();
                var comments = new Dictionary<Guid, string>();
                var fieldIds = config.Fields.Where(f => f.Type != FieldType.Score && Applies(f.SectionId)).Select(f => f.Id).ToList();
                foreach (var value in await write.Db.FieldValues.AsNoTracking().Where(v => v.ItemId == item.Id && !v.Deleted && fieldIds.Contains(v.FieldId))
                    .ToListAsync(ct))
                {
                    values[value.FieldId] = JsonNode.Parse(value.Value);
                    if (value.Comment is { } comment)
                    {
                        comments[value.FieldId] = comment;
                    }
                }
                setup = await ItemSetup.SetUpAsync(write, config, itemId, target, template, start, new Carried(sectionIds, values, comments), batch, ct);
            }

            var assignments = (await write.Db.Assignments.AsNoTracking().Where(a => a.ItemId == item.Id && !a.Deleted).ToListAsync(ct))
                .OrderBy(a => a.SortOrder, StringComparer.Ordinal).ThenBy(a => a.Id).ToList();
            // A role that grants access comes as its name only: a token never gives access (doc 15 §4).
            var granting = (await write.Access.GrantingRoles().Select(r => r.Id).ToListAsync(ct)).ToHashSet();
            string? last = null;
            foreach (var a in assignments)
            {
                last = FractionalKey.After(last);
                await ToolWrites.InsertAsync(write, "assignments", new JsonObject
                {
                    ["itemId"] = itemId.ToString(), ["personId"] = a.PersonId.ToString(), ["role"] = a.Role,
                    ["roleId"] = a.RoleId is { } roleId && !granting.Contains(roleId) ? roleId.ToString() : null, ["sortOrder"] = last,
                }, batch, ct);
            }

            // Outgoing links to items the user still reads (one they can't is left behind, as the device's would be refused).
            var links = 0;
            foreach (var link in await write.Db.ItemLinks.AsNoTracking().Where(l => l.FromItemId == item.Id && !l.Deleted).ToListAsync(ct))
            {
                if (await ToolWrites.TryInsertAsync(write, "item_links", new JsonObject
                    {
                        ["fromItemId"] = itemId.ToString(), ["toItemId"] = link.ToItemId.ToString(), ["relation"] = ToolConfig.EnumText(link.Relation),
                    }, batch, ct) is not null)
                {
                    links++;
                }
            }
            await ToolWrites.InsertAsync(write, "item_links", new JsonObject
            {
                ["fromItemId"] = itemId.ToString(), ["toItemId"] = item.Id.ToString(), ["relation"] = "related",
            }, batch, ct);

            var next = ConvertedStatus(config, item.Type);
            if (next is not null && next.Id != item.StatusId)
            {
                var current = await write.Db.Items.AsNoTracking().SingleAsync(i => i.Id == item.Id, ct);
                await ToolWrites.PatchAsync(write, "items", current, new Dictionary<string, JsonNode?> { ["statusId"] = next.Id.ToString() }, ct, batch);
            }
            return new
            {
                shares = shares.Count, assignments = assignments.Count, links, files = files.Count, sections = setup.Sections, values = setup.Values,
                milestones = setup.Milestones, sourceStatus = next?.Name,
            };
        }, ct);
        var result = await db.Items.AsNoTracking().SingleAsync(i => i.Id == itemId, ct);
        var summary = $"{ItemViews.KeyOf(source)} {source.Title} → {ItemViews.KeyOf(result)} {result.Title}";
        ctx.Summary = $"converted {summary}";
        ctx.Target("item", source.Id, source.Title);
        ctx.Target("item", result.Id, result.Title);
        AuditLog.Target(AuditTarget.Item(result.Id, result.Title));
        AuditLog.Summary(summary);
        var detail = await ItemViews.DetailAsync(result, ctx, db, ct);
        detail["copied"] = JsonSerializer.SerializeToNode(copied, ToolResults.Json);
        return detail;
    }

    /// <summary>
    /// What the item was converted into, if it lives (one conversion per item, doc 20 decision #13): its <c>convertedToItemId</c>, or
    /// an item of a type it converts into naming it as origin.
    /// </summary>
    private static async Task<ItemEntity?> ConvertedAsync(PgpmDbContext db, ItemEntity source, CancellationToken ct)
    {
        var types = ItemsTable.ConvertsTo.GetValueOrDefault(source.Type)?.ToList() ?? [];
        return await db.Items.AsNoTracking().Where(i => !i.Deleted && types.Contains(i.Type) && (i.Id == source.ConvertedToItemId || i.OriginItemId == source.Id))
            .OrderBy(i => i.CreatedAt).FirstOrDefaultAsync(ct);
    }

    /// <summary>The status an item of the type moves to when converted: the one <i>set on conversion</i> (doc 20 §6.7), if not archived.</summary>
    public static StatusEntity? ConvertedStatus(ToolConfig config, ItemType type) => config.StatusesOf(type).FirstOrDefault(s => s.OnConvert);

    /// <summary>
    /// A note's text from an initiative (doc 20 §6.7, the browser's <c>noteContent</c>): its description, then a heading
    /// <i>From initiative IN-12</i> and the values of its form's fields as a list – <i>Label: value</i>, as the pages show them. Only
    /// the form's fields: they are of sections at <i>Normal</i> that no group restricts, so the note, shared as the initiative,
    /// shows nothing its readers couldn't see there.
    /// </summary>
    private static async Task<string> NoteTextAsync(PgpmDbContext db, ToolConfig config, ItemEntity initiative, CancellationToken ct)
    {
        var fieldIds = initiative.InitiativeFormId is { } formId
            ? await db.InitiativeFormFields.AsNoTracking().Where(f => f.FormId == formId && !f.Deleted).OrderBy(f => f.SortOrder).ThenBy(f => f.Id)
                .Select(f => f.FieldId).ToListAsync(ct)
            : [];
        var values = await db.FieldValues.AsNoTracking().Where(v => v.ItemId == initiative.Id && !v.Deleted && fieldIds.Contains(v.FieldId))
            .OrderBy(v => v.CreatedAt).ThenBy(v => v.Id).ToListAsync(ct);
        var byField = values.GroupBy(v => v.FieldId).ToDictionary(g => g.Key, g => JsonNode.Parse(g.First().Value));
        var personIds = byField.Where(v => config.FieldById.GetValueOrDefault(v.Key)?.Type == FieldType.Person).SelectMany(v => PersonIds(v.Value))
            .Distinct().ToList();
        var persons = await db.Persons.AsNoTracking().Where(p => personIds.Contains(p.Id)).ToDictionaryAsync(p => p.Id, p => p.DisplayName, ct);
        var text = new StringBuilder();
        if (!string.IsNullOrWhiteSpace(initiative.Description))
        {
            text.Append(initiative.Description.TrimEnd()).Append("\n\n");
        }
        text.Append("## From initiative ").Append(ItemViews.KeyOf(initiative)).Append('\n');
        var lines = new List<string>();
        foreach (var fieldId in fieldIds.Distinct())
        {
            if (config.FieldById.GetValueOrDefault(fieldId) is not { Type: not FieldType.Score } field || !byField.TryGetValue(fieldId, out var value)
                || ValueText(field, value, persons) is not { Length: > 0 } shown)
            {
                continue;
            }
            lines.Add($"- {field.Label.Trim()}: {shown.Replace("\r\n", "\n").Replace("\n", "\n  ")}");
        }
        if (lines.Count > 0)
        {
            text.Append('\n').Append(string.Join('\n', lines)).Append('\n');
        }
        return text.ToString();
    }

    private static IEnumerable<Guid> PersonIds(JsonNode? value) =>
        (value as JsonArray ?? [value]).Select(v => v is JsonValue s && s.GetValueKind() == JsonValueKind.String && Guid.TryParse(s.GetValue<string>(), out var id)
            ? id : Guid.Empty).Where(id => id != Guid.Empty);

    /// <summary>A value as the pages show it: an option's label, Yes or No, a person's name, a date as 12 Nov 2026; null when empty.</summary>
    private static string? ValueText(FieldDefinitionEntity field, JsonNode? value, IReadOnlyDictionary<Guid, string> persons)
    {
        static string? Str(JsonNode? node) => node is JsonValue v && v.GetValueKind() == JsonValueKind.String ? v.GetValue<string>() : null;
        if (value is null || value.GetValueKind() == JsonValueKind.Null || Str(value) is { } blank && blank.Trim().Length == 0 || value is JsonArray { Count: 0 })
        {
            return null;
        }
        var config = JsonNode.Parse(field.Config) as JsonObject;
        string Option(JsonNode? id) => (config?["options"] as JsonArray)?.OfType<JsonObject>().FirstOrDefault(o => Str(o["id"]) == Str(id)) is { } option
            ? Str(option["label"]) ?? Str(id) ?? "" : "(removed option)";
        switch (field.Type)
        {
            case FieldType.Bool:
                return value.GetValueKind() == JsonValueKind.True ? "Yes" : "No";
            case FieldType.Select:
                return Option(value);
            case FieldType.Multiselect:
                return string.Join(", ", (value as JsonArray ?? [value]).Select(Option));
            case FieldType.Person:
                return string.Join(", ", PersonIds(value).Select(id => persons.GetValueOrDefault(id, "Unknown person")));
            case FieldType.Date:
                return Str(value) is { } day && DateOnly.TryParseExact(day, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var date)
                    ? date.ToString("d MMM yyyy", CultureInfo.InvariantCulture) : Str(value);
            case FieldType.Datetime:
                return Str(value) is { } at && DateTime.TryParse(at, CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal,
                    out var time) ? Clock.ToLocal(time).ToString("d MMM yyyy, HH:mm", CultureInfo.InvariantCulture) : Str(value);
            case FieldType.Number:
            {
                var number = value.GetValueKind() == JsonValueKind.Number ? value.GetValue<decimal>().ToString("#,0.##########", CultureInfo.InvariantCulture)
                    : value.ToJsonString();
                return Str(config?["unit"]) is { Length: > 0 } unit ? $"{number} {unit}" : number;
            }
            case FieldType.Rating:
            {
                if (Str(value) == "na")
                {
                    return "n/a";
                }
                var max = config?["max"] is JsonValue m && m.GetValueKind() == JsonValueKind.Number ? m.ToJsonString() : "5";
                var shown = value.ToJsonString().Trim('"');
                return Str(config?["labels"]?[shown]) is { Length: > 0 } label ? $"{shown} / {max} ({label})" : $"{shown} / {max}";
            }
            default:
                return Str(value) ?? value.ToJsonString();
        }
    }
}
