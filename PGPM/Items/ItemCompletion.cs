using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using PGPM.Config;
using PGPM.Files;
using PGPM.Lib.Helper;
using PGPM.Sync;

namespace PGPM.Items;

/// <summary>
/// What a device can't do for a new idea or project (docs/14 §2.6, gap 1): it applies the template, the default sections and
/// a conversion's values with the sections it knows, so the sections its user can't see – by their groups or their
/// confidentiality level – would never come. After the item's insert the server adds them, as the system (one operation of
/// the History, source <c>system</c>), as the device would: the template's sections (or the type's default sections), the
/// source's sections and the values of every field that applies (same field = same value), then the template's defaults,
/// then the fields' own; a conversion's embedded images of those values copied to the project (sharing the stored bytes)
/// and the texts pointed at the copies. Nothing the creator sees: their device writes that itself, in the same batch.
/// </summary>
public static partial class ItemCompletion
{
    public static async Task CompleteAsync(SyncWrite w, ItemEntity item, CancellationToken ct)
    {
        if (item.Type is not (ItemType.Idea or ItemType.Project) || w.Viewer.IsAdmin)
        {
            return;
        }
        var db = w.Db;
        var type = item.Type == ItemType.Idea ? "idea" : "project";
        var visible = (await w.Access.VisibleSections(db.Sections.AsNoTracking(), w.Viewer).Select(s => s.Id).ToListAsync(ct)).ToHashSet();
        var sections = (await db.Sections.AsNoTracking().Where(s => !s.Deleted && !s.IsArchived).ToListAsync(ct))
            .Where(s => s.AppliesTo.Contains(type)).ToDictionary(s => s.Id);
        if (sections.Keys.All(visible.Contains))
        {
            return;
        }

        // The sections as a device that saw everything would add them, in its order.
        var wanted = new List<Guid>();
        if (item.Type == ItemType.Project && item.ProjectTemplateId is { } templateId)
        {
            wanted.AddRange(await db.TemplateSections.AsNoTracking().Where(t => t.TemplateId == templateId && !t.Deleted).OrderBy(t => t.SortOrder)
                .Select(t => t.SectionId).ToListAsync(ct));
        }
        else
        {
            wanted.AddRange(sections.Values.Where(s => s.DefaultFor.Contains(type)).OrderBy(s => s.SortOrder).ThenBy(s => s.Name).Select(s => s.Id));
        }
        var carried = new Dictionary<Guid, FieldValueEntity>();
        if (item.OriginItemId is { } originId)
        {
            wanted.AddRange(await db.ItemSections.AsNoTracking().Where(s => s.ItemId == originId && !s.Deleted).OrderBy(s => s.SortOrder)
                .Select(s => s.SectionId).ToListAsync(ct));
            foreach (var value in await db.FieldValues.AsNoTracking().Where(v => v.ItemId == originId && !v.Deleted).ToListAsync(ct))
            {
                carried[value.FieldId] = value;
            }
        }
        wanted = [.. wanted.Where(sections.ContainsKey).Distinct()];
        var fields = (await db.FieldDefinitions.AsNoTracking().Where(f => !f.Deleted && !f.IsArchived && f.Type != FieldType.Score).ToListAsync(ct))
            .Where(f => sections.ContainsKey(f.SectionId) && !visible.Contains(f.SectionId)).ToList();
        // A carried value's section comes along (the device does the same with the ones it sees).
        foreach (var field in fields.Where(f => carried.ContainsKey(f.Id) && !wanted.Contains(f.SectionId)))
        {
            wanted.Add(field.SectionId);
        }
        var hidden = wanted.Where(id => !visible.Contains(id)).ToList();
        if (hidden.Count == 0)
        {
            return;
        }

        // The item and what the push did so far are the user's: saved before the system's rows.
        await db.SaveChangesAsync(ct);
        using var system = ChangeContext.Use(new ChangeContext(null, ChangeSource.System, ChangeContext.Current.CorrelationId, null, Ids.New()));
        var present = (await db.ItemSections.AsNoTracking().Where(s => s.ItemId == item.Id && !s.Deleted).Select(s => s.SectionId).ToListAsync(ct))
            .ToHashSet();
        // Where the device numbers the ones it sees 10, 20, …: a hidden one goes between its neighbours.
        var seen = 0;
        var between = 0;
        foreach (var id in wanted)
        {
            if (visible.Contains(id))
            {
                seen++;
                between = 0;
                continue;
            }
            between++;
            if (present.Add(id))
            {
                db.ItemSections.Add(new ItemSectionEntity { Id = Ids.New(), ItemId = item.Id, SectionId = id, SortOrder = seen * 10 + between });
            }
        }

        var defaults = item.Type == ItemType.Project && item.ProjectTemplateId is { } template
            ? await db.TemplateFieldDefaults.AsNoTracking().Where(d => d.TemplateId == template && !d.Deleted).ToDictionaryAsync(d => d.FieldId, d => d.Value, ct)
            : [];
        var existing = (await db.FieldValues.AsNoTracking().Where(v => v.ItemId == item.Id && !v.Deleted).Select(v => v.FieldId).ToListAsync(ct)).ToHashSet();
        var images = item.OriginItemId is { } origin
            ? await db.Files.AsNoTracking().Where(f => f.ItemId == origin && !f.Deleted && f.Purpose == FilePurpose.Embedded
                && f.Status == FileStatus.Available && f.StoragePath != null).ToDictionaryAsync(f => f.Id, ct)
            : [];
        var copies = new Dictionary<Guid, Guid>();
        foreach (var field in fields.Where(f => hidden.Contains(f.SectionId) && !existing.Contains(f.Id)).OrderBy(f => f.SortOrder))
        {
            var config = JsonNode.Parse(field.Config) as JsonObject;
            var given = carried.TryGetValue(field.Id, out var from) ? JsonNode.Parse(from.Value)
                : defaults.TryGetValue(field.Id, out var d) ? JsonNode.Parse(d)
                : field.DefaultValue is { } own ? JsonNode.Parse(own) : null;
            var value = IsEmpty(given) || FieldValueRules.Check(field.Type, config, given, out _) is not null ? null : given;
            var comment = FieldValueRules.AllowsComment(config) ? from?.Comment : null;
            if (value is null && comment is null)
            {
                continue;
            }
            if (field.Type == FieldType.Markdown && from is not null && value is JsonValue text && text.GetValueKind() == JsonValueKind.String)
            {
                value = CopyImages(db, item.Id, field.SectionId, text.GetValue<string>(), images, copies);
            }
            db.FieldValues.Add(new FieldValueEntity
            {
                Id = Ids.New(), ItemId = item.Id, FieldId = field.Id, Value = value?.ToJsonString(WireJson.Options) ?? "null", Comment = comment,
            });
            existing.Add(field.Id);
        }
        await db.SaveChangesAsync(ct);
    }

    /// <summary>
    /// The source's embedded images a carried text shows, as files of the project and the field's section (the stored bytes
    /// shared, nothing to upload), and the text with its links pointed at them – the project doesn't depend on the source's
    /// files (docs/03 §12.8).
    /// </summary>
    private static JsonNode CopyImages(Data.PgpmDbContext db, Guid itemId, Guid sectionId, string text, IReadOnlyDictionary<Guid, FileEntity> images,
        Dictionary<Guid, Guid> copies)
    {
        foreach (var id in FileCleanup.ReferencedFiles([text]).Where(images.ContainsKey))
        {
            if (copies.ContainsKey(id))
            {
                continue;
            }
            var file = images[id];
            var copy = new FileEntity
            {
                Id = Ids.New(), ItemId = itemId, SectionId = sectionId, Purpose = FilePurpose.Embedded, FileName = file.FileName, ContentType = file.ContentType,
                SizeBytes = file.SizeBytes, Sha256 = file.Sha256, Width = file.Width, Height = file.Height, Thumbnail = file.Thumbnail,
                Status = FileStatus.Available, StoragePath = file.StoragePath,
            };
            db.Files.Add(copy);
            copies[id] = copy.Id;
        }
        return JsonValue.Create(FileLink().Replace(text, m => Guid.TryParse(m.Groups[1].Value, out var id) && copies.TryGetValue(id, out var to)
            ? $"{FileNames.UrlPrefix}{to}" : m.Value))!;
    }

    [GeneratedRegex(@"/api/v1/files/([0-9a-fA-F-]{36})")]
    private static partial Regex FileLink();

    private static bool IsEmpty(JsonNode? value) =>
        value is null || value.GetValueKind() == JsonValueKind.Null
        || value is JsonValue s && s.GetValueKind() == JsonValueKind.String && s.GetValue<string>().Trim().Length == 0
        || value is JsonArray { Count: 0 };
}
