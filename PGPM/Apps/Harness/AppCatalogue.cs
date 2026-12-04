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
/// named (the code may use it), and marked: its values never reach the model (docs/25 §9.10). And the app's storage (docs/29 §7.3).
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

    /// <summary>Collections shown with samples, per scope; the rest by name and count.</summary>
    public const int SampledCollections = 10;

    /// <summary>Characters of a sample's key and value.</summary>
    public const int SampleChars = 300;

    /// <summary>
    /// <c>describe_data</c>'s part on the app's storage (docs/29 §7.3): its shared collections and the user's own, each with its
    /// count and up to 3 entries (newest first, values cut at <see cref="SampleChars"/>). The entries are what users typed or the
    /// code kept: the caller marks them untrusted. An app that reads PGPM data may have kept confidential values, so its entries
    /// are shown only when <c>Ai:MaxClearance</c> lets every level reach the model (docs/25 §9.10). Null when the storage is empty.
    /// </summary>
    public async Task<string?> StorageAsync(Viewer viewer, AppEntity app, int maxClearance, CancellationToken ct)
    {
        var me = viewer.UserId;
        var rows = db.AppRecords.AsNoTracking().Where(r => r.AppId == app.Id && !r.Deleted && (r.UserId == null || r.UserId == me));
        var collections = await rows.GroupBy(r => new { Shared = r.UserId == null, r.Collection })
            .Select(g => new { g.Key.Shared, g.Key.Collection, Count = g.Count() }).ToListAsync(ct);
        if (collections.Count == 0)
        {
            return null;
        }
        var samples = app.Datasets.All(d => d is "catalogue" or "me") || maxClearance >= Confidentiality.StrictlyConfidential;
        var b = new StringBuilder();
        foreach (var shared in new[] { true, false })
        {
            var scope = collections.Where(c => c.Shared == shared).OrderBy(c => c.Collection, StringComparer.Ordinal).ToList();
            if (scope.Count == 0)
            {
                continue;
            }
            b.AppendLine(shared ? "pgpm.shared (every user of the app):" : "pgpm.mine (this user's own):");
            for (var i = 0; i < scope.Count; i++)
            {
                var c = scope[i];
                b.Append("  ").Append(c.Collection).Append(": ").Append(c.Count).AppendLine(c.Count == 1 ? " entry" : " entries");
                if (!samples || i >= SampledCollections)
                {
                    continue;
                }
                var entries = await rows.Where(r => (r.UserId == null) == shared && r.Collection == c.Collection).OrderByDescending(r => r.UpdatedAt)
                    .Take(3).Select(r => new { r.Key, r.Value }).ToListAsync(ct);
                foreach (var e in entries)
                {
                    b.Append("    ").Append(Cut(e.Key)).Append(" = ").AppendLine(Cut(Compact(e.Value)));
                }
            }
        }
        if (!samples)
        {
            b.AppendLine("(Entries not shown: the app reads PGPM data, so they may hold confidential values.)");
        }
        return b.ToString();
    }

    private static string Cut(string text) => text.Length <= SampleChars ? text : text[..SampleChars] + "…";

    /// <summary>jsonb as PostgreSQL gives it back (<c>{"a": 1}</c>), compact.</summary>
    private static string Compact(string json)
    {
        try
        {
            return System.Text.Json.Nodes.JsonNode.Parse(json)?.ToJsonString(Sync.WireJson.Options) ?? "null";
        }
        catch (JsonException)
        {
            return json;
        }
    }

    /// <summary>The field keys the lint knows (docs/25 §9.3.1 step 6).</summary>
    public static IReadOnlySet<string> FieldKeys(CatalogueData c) => c.Config.Fields.Select(f => f.Key).ToHashSet(StringComparer.Ordinal);
}

public sealed record CatalogueData(ToolConfig Config, IReadOnlyList<string> Templates, IReadOnlyList<string> ReportTypes, IReadOnlyList<string> Roles);
