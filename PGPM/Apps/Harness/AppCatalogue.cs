using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using PGPM.Config;
using PGPM.Data;
using PGPM.Items;
using PGPM.Mcp.Tools;
using PGPM.Sharing;

namespace PGPM.Apps.Harness;

/// <summary>
/// What the chat learns of this instance (docs/25 §9.3 <c>describe_data</c>, §9.6 the session part): the item types, the statuses
/// with their categories, the fields the user may see with key, label, type and options, the templates, report types and roles —
/// as the user sees them (MCP's <see cref="ToolConfig"/>), names not ids. A field of a section above <c>Ai:MaxClearance</c> is
/// named (the code may use it), and marked: its values never reach the model (docs/25 §9.10).
/// </summary>
public sealed class AppCatalogue(PgpmDbContext db)
{
    public async Task<CatalogueData> LoadAsync(Viewer viewer, CancellationToken ct)
    {
        var config = await ToolConfig.LoadAsync(viewer, db, ct);
        var templates = await db.ProjectTemplates.AsNoTracking().Where(t => !t.Deleted && !t.IsArchived).OrderBy(t => t.Name).Select(t => t.Name).ToListAsync(ct);
        var reportTypes = await db.ReportTypes.AsNoTracking().Where(t => !t.Deleted && !t.IsArchived).OrderBy(t => t.SortOrder).Select(t => t.Name).ToListAsync(ct);
        var roles = await db.AssignmentRoles.AsNoTracking().Where(r => !r.Deleted && !r.IsArchived).OrderBy(r => r.SortOrder).Select(r => r.Name).ToListAsync(ct);
        return new CatalogueData(config, templates, reportTypes, roles);
    }

    /// <summary>The session part of the prompt: types, statuses and every field key, compact (at most about 3,000 characters).</summary>
    public static string Summary(CatalogueData c)
    {
        var b = new StringBuilder();
        b.AppendLine("This instance's catalogue, as the user sees it (describe_data has the details):");
        foreach (var type in c.Config.Statuses.Where(s => !s.IsArchived).GroupBy(s => s.ItemType))
        {
            b.Append("- ").Append(Data.EnumText.Of(type.Key)).Append(" statuses: ")
                .AppendLine(string.Join(", ", type.Select(s => $"{s.Name} ({Data.EnumText.Of(s.Category)})")));
        }
        foreach (var section in c.Config.SectionList.Where(s => !s.IsArchived))
        {
            var keys = c.Config.Fields.Where(f => f.SectionId == section.Id && !f.IsArchived).Select(f => $"{f.Key} ({Data.EnumText.Of(f.Type)})").ToList();
            if (keys.Count > 0)
            {
                b.Append("- fields of ").Append(section.Name).Append(" (").Append(string.Join(", ", section.AppliesTo)).Append("): ").AppendLine(string.Join(", ", keys));
            }
        }
        if (c.Templates.Count > 0)
        {
            b.Append("- project templates: ").AppendLine(string.Join(", ", c.Templates));
        }
        var text = b.ToString();
        return text.Length > 3_500 ? text[..3_500] + "\n… (more: describe_data)" : text;
    }

    /// <summary><c>describe_data</c>: the datasets' row shapes (from the API reference) and this instance's catalogue.</summary>
    public static string Describe(CatalogueData c, IReadOnlyList<string> datasets, string? rowShapes, bool full, int maxClearance)
    {
        var b = new StringBuilder();
        if (rowShapes is { Length: > 0 })
        {
            b.AppendLine(rowShapes.Trim()).AppendLine();
        }
        b.AppendLine("Item types: note, idea, lead, project, initiative.");
        b.AppendLine("Statuses (name, category open | active | closed):");
        foreach (var type in c.Config.Statuses.Where(s => !s.IsArchived).GroupBy(s => s.ItemType))
        {
            b.Append("  ").Append(Data.EnumText.Of(type.Key)).Append(": ").AppendLine(string.Join("; ", type.Select(s => $"{s.Name} ({Data.EnumText.Of(s.Category)})")));
        }
        b.AppendLine("Fields, in items[].fields.<key>, by section (types: text, textarea, number, date, select, multiselect, person, url, rating 0–5, score):");
        foreach (var section in c.Config.SectionList.Where(s => !s.IsArchived))
        {
            var fields = c.Config.Fields.Where(f => f.SectionId == section.Id && !f.IsArchived).ToList();
            if (fields.Count == 0)
            {
                continue;
            }
            var hidden = section.Level > maxClearance ? " — its values are never shown to you (confidential), but the code may use them" : "";
            b.Append("  ").Append(section.Name).Append(" (").Append(string.Join(", ", section.AppliesTo)).Append(hidden).AppendLine("):");
            foreach (var f in fields)
            {
                b.Append("    ").Append(f.Key).Append(" — ").Append(f.Label).Append(", ").Append(Data.EnumText.Of(f.Type)).Append(Detail(f, full)).AppendLine();
            }
        }
        if (c.Templates.Count > 0)
        {
            b.Append("Project templates: ").AppendLine(string.Join(", ", c.Templates));
        }
        if (c.ReportTypes.Count > 0)
        {
            b.Append("Report types: ").AppendLine(string.Join(", ", c.ReportTypes));
        }
        if (c.Roles.Count > 0)
        {
            b.Append("Assignment roles: ").AppendLine(string.Join(", ", c.Roles));
        }
        if (datasets.Count > 0)
        {
            b.Append("The app reads: ").Append(string.Join(", ", datasets)).AppendLine(".");
        }
        return b.ToString();
    }

    private static string Detail(FieldDefinitionEntity f, bool full)
    {
        FieldConfig config;
        try
        {
            using var doc = JsonDocument.Parse(f.Config);
            config = FieldConfig.FromJson(doc.RootElement);
        }
        catch (JsonException)
        {
            return "";
        }
        var parts = new List<string>();
        if (config.Options is { Count: > 0 } options)
        {
            var live = options.Where(o => !o.Archived).Select(o => o.Label ?? o.Id).ToList();
            parts.Add(": " + string.Join(" | ", full ? live : live.Take(8)) + (!full && live.Count > 8 ? $" | … ({live.Count} options)" : ""));
        }
        if (config.Min is not null || config.Max is not null)
        {
            parts.Add($" ({config.Min?.ToString(System.Globalization.CultureInfo.InvariantCulture) ?? "…"}–{config.Max?.ToString(System.Globalization.CultureInfo.InvariantCulture) ?? "…"})");
        }
        if (f.Type == FieldType.Score && config.Op is { } op)
        {
            parts.Add($" = {op} of {string.Join(", ", config.Inputs ?? [])}");
        }
        return string.Concat(parts);
    }

    /// <summary>The field keys the lint knows (docs/25 §9.3.1 step 6).</summary>
    public static IReadOnlySet<string> FieldKeys(CatalogueData c) => c.Config.Fields.Select(f => f.Key).ToHashSet(StringComparer.Ordinal);
}

public sealed record CatalogueData(ToolConfig Config, IReadOnlyList<string> Templates, IReadOnlyList<string> ReportTypes, IReadOnlyList<string> Roles);
