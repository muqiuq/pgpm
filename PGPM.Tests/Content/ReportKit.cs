using System.Text.Json.Nodes;
using PGPM.Lib.Helper;
using PGPM.Reports;

namespace PGPM.Tests.Content;

/// <summary>Status reports (doc 16) for the tests: report types of their own, straight into the database, and a report's row.</summary>
internal static class ReportKit
{
    /// <summary>A live type applying to these item types.</summary>
    public static Task<Guid> ReportTypeAsync(TestApp app, params string[] appliesTo) => TypeAsync(app, appliesTo);

    public static async Task<Guid> TypeAsync(TestApp app, string[] appliesTo, bool needsAttention = false, bool archived = false, string? name = null)
    {
        await using var db = app.NewDb();
        var type = new ReportTypeEntity
        {
            Id = Ids.New(), Name = name ?? $"Type {ContentKit.Tag()}", AppliesTo = [.. appliesTo], NeedsAttention = needsAttention, IsArchived = archived,
            Color = "#d97706",
        };
        db.ReportTypes.Add(type);
        await db.SaveChangesAsync();
        return type.Id;
    }

    /// <summary>A report's row as the client inserts it (Normal, today unless given).</summary>
    public static JsonObject Report(Guid item, Guid type, string title, JsonObject? more = null)
    {
        var row = new JsonObject
        {
            ["itemId"] = item.ToString(), ["typeId"] = type.ToString(), ["title"] = title, ["summary"] = "What happened, in short.",
            ["body"] = null, ["occurredOn"] = "2026-11-27", ["level"] = 1, ["statusLine"] = null,
        };
        foreach (var (key, value) in more ?? [])
        {
            row[key] = value?.DeepClone();
        }
        return row;
    }
}
