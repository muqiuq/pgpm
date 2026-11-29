using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using PGPM.Audit;
using PGPM.Auth.Rights;
using PGPM.Data;
using PGPM.Initiatives;
using PGPM.Items;
using PGPM.Lib.Helper;
using static PGPM.Mcp.Tools.ToolArgs;

namespace PGPM.Mcp.Tools;

/// <summary>
/// <c>create_initiative</c> and <c>list_config</c>'s <c>initiativeForms</c> (doc 20 §6.10): an initiative is submitted with a form
/// available to the user, as the submission page does it – the form's fields only (required ones given, presets set by the
/// form), its sections and the initiatives' default sections; the server forces the form's status and shares
/// (<see cref="InitiativeRules"/>). No <i>Submitter</i> assignment: it grants report access, which MCP never assigns (doc 15 §4).
/// </summary>
public static class InitiativeTools
{
    public static ToolSpec Create => new("create_initiative", "Submit an initiative",
        "Submits an initiative with an initiative form available to you (list_config include=initiativeForms has them, with their " +
        "fields): its title and description (under the form's labels) and the form's fields by key – required ones must be given, " +
        "presets are the form's own. You become its owner; it goes to the form's groups (its shares are the form's, exactly) with the " +
        "form's default status, which only Initiatives: Manage changes. At most a few initiatives per day.",
        ToolArgs.Schema([
            Text("form", "The form: its id or name (list_config include=initiativeForms); may be left out when only one is available to you"),
            ItemKinds.Title.Schema with { Required = true },
            ItemKinds.Description.Schema,
            Map("fields", "The form's fields by key (or label): a select's option (label or id), a number, a date yyyy-MM-dd, a text, " +
                "true/false, a rating 0…max; the form says which are required. Presets are not given: the form sets them."),
        ]),
        Area.Initiatives, Level.Create, ToolKind.Write, CreateAsync)
    {
        AuditEvents = [Audit.AuditEvents.McpItemCreated],
    };

    /// <summary>A form available to the user by id or name (not case-sensitive); the only one when none is given.</summary>
    private static async Task<InitiativeFormEntity> FormAsync(string? value, ToolContext ctx, PgpmDbContext db, CancellationToken ct)
    {
        var forms = await InitiativeRules.AvailableForms(db, ctx.Viewer).OrderBy(f => f.SortOrder).ThenBy(f => f.Name).ToListAsync(ct);
        if (value is not { Length: > 0 } name)
        {
            return forms.Count == 1 ? forms[0]
                : throw ToolException.Invalid(forms.Count == 0 ? "No initiative form is available to you."
                    : $"form: one of {string.Join(", ", forms.Select(f => f.Name))}.");
        }
        return forms.FirstOrDefault(f => Guid.TryParse(name, out var id) && f.Id == id)
            ?? forms.FirstOrDefault(f => string.Equals(f.Name.Trim(), name.Trim(), StringComparison.OrdinalIgnoreCase))
            ?? throw ToolException.NotFound($"initiative form {name} (list_config include=initiativeForms has those available to you)");
    }

    private static async Task<object> CreateAsync(JsonElement args, ToolContext ctx, PgpmDbContext db, CancellationToken ct)
    {
        var config = await ctx.ConfigAsync(db, ct);
        var form = await FormAsync(OptionalText(args, "form", 200), ctx, db, ct);
        var formFields = await db.InitiativeFormFields.AsNoTracking().Where(f => f.FormId == form.Id && !f.Deleted).OrderBy(f => f.SortOrder)
            .ToListAsync(ct);
        var title = ItemKinds.Title.Parse(args, "title");
        var description = Has(args, "description") ? ItemKinds.Description.Parse(args, "description") : null;
        if (form.DescriptionRequired && description is null)
        {
            throw ToolException.Invalid($"description: the form {form.Name} requires it ({form.DescriptionLabel ?? "Description"}).");
        }
        var given = await ItemSetup.FieldsArgAsync(args, ctx, db, ItemType.Initiative, ct);
        var values = new Dictionary<Guid, JsonNode?>();
        foreach (var (field, value) in given)
        {
            var use = formFields.FirstOrDefault(f => f.FieldId == field.Id);
            if (use is null || use.Mode == InitiativeFieldMode.Preset)
            {
                throw ToolException.Invalid(use is null ? $"{field.Key} is not a field of the form {form.Name}." : $"{field.Key} is preset by the form.");
            }
            values[field.Id] = value;
        }
        var missing = formFields.Where(f => f.Mode == InitiativeFieldMode.Require && !(values.GetValueOrDefault(f.FieldId) is { } v
                && !(v is JsonValue s && s.GetValueKind() == JsonValueKind.String && s.GetValue<string>().Trim().Length == 0) && v is not JsonArray { Count: 0 }))
            .Select(f => config.FieldById.TryGetValue(f.FieldId, out var x) ? x.Key : f.FieldId.ToString()).ToList();
        if (missing.Count > 0)
        {
            throw ToolException.Invalid($"The form {form.Name} requires {string.Join(", ", missing)}.");
        }
        foreach (var preset in formFields.Where(f => f.Mode == InitiativeFieldMode.Preset && f.PresetValue is not null))
        {
            values[preset.FieldId] = JsonNode.Parse(preset.PresetValue!);
        }
        var sectionIds = formFields.Select(f => config.FieldById.GetValueOrDefault(f.FieldId)?.SectionId).OfType<Guid>().Distinct().ToList();
        var row = new JsonObject
        {
            ["type"] = ToolConfig.EnumText(ItemType.Initiative),
            ["title"] = title,
            ["description"] = description,
            ["initiativeFormId"] = form.Id.ToString(),
            ["tags"] = new JsonArray(),
        };
        var id = Ids.New();
        var batch = Ids.New();
        await ctx.WriteAsync(db, async write =>
        {
            await ToolWrites.InsertAsync(write, "items", row, batch, ct, id);
            return await ItemSetup.SetUpAsync(write, config, id, ItemType.Initiative, null, null, new Carried(sectionIds, values), batch, ct);
        }, ct);
        var item = await db.Items.AsNoTracking().SingleAsync(i => i.Id == id, ct);
        var summary = $"{ItemViews.KeyOf(item)} {item.Title}, with the form {form.Name}";
        ctx.Summary = $"submitted {summary}";
        ctx.Target("item", item.Id, item.Title);
        AuditLog.Target(AuditTarget.Item(item.Id, item.Title));
        AuditLog.Summary(summary);
        return await ItemViews.DetailAsync(item, ctx, db, ct);
    }

    /// <summary>
    /// <c>list_config include=initiativeForms</c>: the forms available to the user, in their order, with their labels, where they go,
    /// their default status and their fields (asked, required, or preset with the value).
    /// </summary>
    public static readonly ConfigPart Forms = new("initiativeForms", async (ctx, db, ct) =>
    {
        var config = await ctx.ConfigAsync(db, ct);
        var forms = await InitiativeRules.AvailableForms(db, ctx.Viewer).OrderBy(f => f.SortOrder).ThenBy(f => f.Name).ToListAsync(ct);
        var ids = forms.Select(f => f.Id).ToList();
        var fields = (await db.InitiativeFormFields.AsNoTracking().Where(f => ids.Contains(f.FormId) && !f.Deleted).OrderBy(f => f.SortOrder).ToListAsync(ct))
            .ToLookup(f => f.FormId);
        var shares = (await db.InitiativeFormShares.AsNoTracking().Where(s => ids.Contains(s.FormId) && !s.Deleted)
                .Join(db.Groups, s => s.GroupId, g => g.Id, (s, g) => new { s.FormId, g.Name, s.Access }).ToListAsync(ct))
            .ToLookup(s => s.FormId);
        return new JsonArray([.. forms.Select(f => (JsonNode)new JsonObject
        {
            ["id"] = f.Id.ToString(),
            ["name"] = f.Name,
            ["intro"] = f.Intro,
            ["titleLabel"] = f.TitleLabel ?? "Title",
            ["descriptionLabel"] = f.DescriptionLabel ?? "Description",
            ["descriptionRequired"] = f.DescriptionRequired,
            ["allowFiles"] = f.AllowFiles,
            ["defaultStatus"] = config.Status(f.DefaultStatusId)?.Name,
            ["goesTo"] = new JsonArray([.. shares[f.Id].OrderBy(s => s.Name).Select(s => (JsonNode)new JsonObject
            {
                ["group"] = s.Name, ["access"] = ToolConfig.EnumText(s.Access),
            })]),
            ["fields"] = new JsonArray([.. fields[f.Id].Where(x => config.FieldById.ContainsKey(x.FieldId)).Select(x =>
            {
                var field = config.FieldById[x.FieldId];
                var json = new JsonObject
                {
                    ["key"] = field.Key, ["label"] = field.Label, ["type"] = ToolConfig.EnumText(field.Type), ["mode"] = ToolConfig.EnumText(x.Mode),
                    ["section"] = config.Sections.GetValueOrDefault(field.SectionId)?.Name,
                };
                if (x.PresetValue is { } preset)
                {
                    json["presetValue"] = JsonNode.Parse(preset);
                }
                return (JsonNode)json;
            })]),
        })]);
    });
}
