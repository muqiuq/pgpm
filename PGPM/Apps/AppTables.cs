using System.Globalization;
using System.Linq.Expressions;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using NpgsqlTypes;
using PGPM.Api;
using PGPM.Api.V1.Contracts;
using PGPM.Auth.Rights;
using PGPM.Items;
using PGPM.Lib.Helper;
using PGPM.Sharing;
using PGPM.Sync;

namespace PGPM.Apps;

/// <summary>
/// <c>apps</c> (docs/25 §7.1): created with <i>Apps: Create</i> (the creator owns it), used with read access ("Use"), changed with
/// edit, its flags set, shared and deleted (to the Trash) with manage. An app that writes is guarded by <i>Apps that write</i>
/// (docs/25 §8.2): switching <see cref="AppEntity.Write"/>, <see cref="AppEntity.SaveNew"/> or <see cref="AppEntity.Delete"/>
/// needs <i>Create</i>, and so does changing the code or the datasets of an app that writes. Every change of the code, the
/// datasets, the mode (docs/30 §4) or a flag is a version (<c>app_versions</c>), written in the same unit, however it came (docs/25 §7.1).
/// </summary>
public sealed partial class AppsTable() : SyncTable<AppEntity>("apps")
{
    public const int MaxCodeChars = 256 * 1024;
    public const int KeptVersions = 200;

    public static readonly IReadOnlyList<string> Icons =
    [
        "chart-bar", "chart-line", "chart-pie", "chart-scatter", "table", "objects-column", "calendar", "clock", "flag", "star", "bolt", "briefcase",
        "lightbulb", "users", "check-square", "list-check", "sitemap", "compass", "gauge", "wallet",
    ];

    public override DeleteRootKind DeleteRoot => DeleteRootKind.App;

    public override IReadOnlySet<string> ServerOwned { get; } = new HashSet<string>(StringComparer.Ordinal)
    {
        "ownerUserId", "version", "codeChangedAt", "codeChangedBy", "codeChangedVia",
    };

    public override IReadOnlySet<string> Patchable { get; } = new HashSet<string>(StringComparer.Ordinal)
    {
        "name", "description", "icon", "code", "datasets", "contexts", "mode", "settings", "settings.*", "write", "saveNew", "delete", "ai",
    };

    /// <summary>The code is in the versions, not the History; a version number and its stamp are no change of their own.</summary>
    public override IReadOnlySet<string> NotInHistory { get; } = new HashSet<string>(StringComparer.Ordinal)
    {
        "code", "version", "codeChangedAt", "codeChangedBy", "codeChangedVia",
    };

    private static readonly IReadOnlySet<string> Flags = new HashSet<string>(StringComparer.Ordinal) { "write", "saveNew", "delete", "ai" };

    private static readonly IReadOnlySet<string> WritingFlags = new HashSet<string>(StringComparer.Ordinal) { "write", "saveNew", "delete" };

    private static readonly IReadOnlySet<string> Versioned = new HashSet<string>(StringComparer.Ordinal) { "code", "datasets", "mode", "write", "saveNew", "delete", "ai" };

    protected override AppEntity Create() => new();

    public override IQueryable<AppEntity> Visible(IQueryable<AppEntity> rows, Viewer viewer, AccessService access) => access.ReadableApps(rows, viewer);

    protected override async Task AddComputedAsync(PullScope scope, IReadOnlyList<(AppEntity Row, JsonObject Wire)> rows, CancellationToken ct)
    {
        if (rows.Count == 0)
        {
            return;
        }
        var access = await scope.Access.AppAccessAsync(scope.Viewer, rows.Select(r => r.Row.Id).ToList(), ct);
        foreach (var (row, wire) in rows)
        {
            wire["access"] = access.GetValueOrDefault(row.Id, ItemAccess.None).ToString().ToLowerInvariant();
        }
    }

    private static void RequireWritingRight(SyncWrite w)
    {
        if (!w.Viewer.Rights.Has(Area.AppWrites, Level.Create))
        {
            throw new SyncRejection(SyncCodes.MissingRight, $"You need {RightsCatalog.Of(Area.AppWrites).Label}: Create.");
        }
    }

    protected override Task AuthorizeInsertAsync(SyncWrite w, AppEntity row, SyncMutationIn m, CancellationToken ct)
    {
        if (!w.Viewer.Rights.Has(Area.Apps, Level.Create))
        {
            throw new SyncRejection(SyncCodes.MissingRight, $"You need {RightsCatalog.Of(Area.Apps).Label}: Create.");
        }
        if (row.Write || row.SaveNew || row.Delete)
        {
            RequireWritingRight(w);
        }
        return Task.CompletedTask;
    }

    protected override Task PrepareInsertAsync(SyncWrite w, AppEntity row, CancellationToken ct)
    {
        row.OwnerUserId = w.Viewer.UserId;
        return Task.CompletedTask;
    }

    protected override async Task AuthorizePatchAsync(SyncWrite w, AppEntity row, IReadOnlyCollection<string> keys, CancellationToken ct)
    {
        var flags = keys.Where(Flags.Contains).ToList();
        await RequireAppAccessAsync(w, row, flags.Count > 0 ? ItemAccess.Manage : ItemAccess.Edit, ct);
        if (keys.Any(WritingFlags.Contains))
        {
            RequireWritingRight(w);
        }
        // An app that writes runs with its users' trust: its code is changed only by those who may make one (docs/25 §8.2).
        if (row.Write && keys.Any(k => k is "code" or "datasets"))
        {
            RequireWritingRight(w);
        }
        // The flags are never the AI's (PLM's NEVER_FROM_MODEL, docs/25 §8.1).
        if (flags.Count > 0 && ChangeContext.Current.Source == ChangeSource.Ai)
        {
            throw new SyncRejection(SyncCodes.MissingRight, "The AI never sets an app's flags.");
        }
    }

    protected override Task AuthorizeDeleteAsync(SyncWrite w, AppEntity row, CancellationToken ct) => RequireAppAccessAsync(w, row, ItemAccess.Manage, ct);

    private async Task RequireAppAccessAsync(SyncWrite w, AppEntity row, ItemAccess needed, CancellationToken ct)
    {
        var access = await w.Access.AppAccessAsync(w.Viewer, row.Id, ct);
        if (access < needed)
        {
            throw new SyncRejection(SyncCodes.MissingAccess, $"You need {needed.ToString().ToLowerInvariant()} access to the app.", await CurrentAsync(w, row, ct));
        }
    }

    protected override Task AfterInsertAsync(SyncWrite w, AppEntity row, CancellationToken ct)
    {
        AddVersion(w, row, ["code"]);
        return Task.CompletedTask;
    }

    protected override async Task AfterPatchAsync(SyncWrite w, AppEntity row, IReadOnlyCollection<string> applied, CancellationToken ct)
    {
        if (applied.Any(Versioned.Contains))
        {
            AddVersion(w, row, applied);
            await TrimVersionsAsync(w, row.Id, ct);
        }
    }

    /// <summary>A new version of the app, from the change's source; the code's stamp when the code changed.</summary>
    private static void AddVersion(SyncWrite w, AppEntity row, IReadOnlyCollection<string> applied)
    {
        var who = ChangeContext.Current;
        var via = who.Source switch
        {
            ChangeSource.Ai => AppChangeVia.Ai,
            ChangeSource.Mcp => AppChangeVia.Mcp,
            ChangeSource.Restore => AppChangeVia.Restore,
            ChangeSource.System or ChangeSource.Admin => AppChangeVia.Package,
            _ => AppChangeVia.Ui,
        };
        row.Version += 1;
        if (applied.Contains("code"))
        {
            row.CodeChangedAt = Clock.UtcNow;
            row.CodeChangedBy = who.UserId ?? w.Viewer.UserId;
            row.CodeChangedVia = via;
        }
        w.Db.AppVersions.Add(new AppVersionEntity
        {
            Id = Ids.New(), AppId = row.Id, N = row.Version, Code = row.Code, Datasets = [.. row.Datasets], Mode = row.Mode,
            Flags = new JsonObject { ["write"] = row.Write, ["saveNew"] = row.SaveNew, ["delete"] = row.Delete, ["ai"] = row.Ai }.ToJsonString(),
            Source = via, UserId = who.UserId ?? w.Viewer.UserId, ChatMessageId = AppVersionNote.Current?.ChatMessageId,
            Summary = AppVersionNote.Current?.Summary ?? (row.Version == 1 ? "Created" : applied.Contains("code") ? "Saved" : "Settings changed"),
            CreatedAt = Clock.UtcNow,
        });
    }

    private static async Task TrimVersionsAsync(SyncWrite w, Guid appId, CancellationToken ct) =>
        await w.Db.Database.ExecuteSqlAsync($"""
            DELETE FROM app_versions WHERE app_id = {appId} AND n <= (SELECT n FROM app_versions WHERE app_id = {appId} ORDER BY n DESC OFFSET {KeptVersions} LIMIT 1)
            """, ct);

    protected override void Validate(AppEntity row, ApiValidator v) =>
        v.Check(!string.IsNullOrWhiteSpace(row.Name) && row.Name.Length <= 120, "name", "1 to 120 characters.")
            .Check(row.Description is null || row.Description.Length <= 2000, "description", "At most 2,000 characters.")
            .Check(row.Icon is null || Icons.Contains(row.Icon), "icon", $"One of {string.Join(", ", Icons)}, or none.")
            .Check(row.Code.Length <= MaxCodeChars, "code", "At most 256 KB.")
            .Check(row.Datasets.All(AppDatasets.All.Contains) && row.Datasets.Distinct().Count() == row.Datasets.Count, "datasets",
                $"From {string.Join(", ", AppDatasets.All)}, each once.")
            .Check(row.Contexts.All(c => c is "note" or "idea" or "lead" or "project" or "initiative") && row.Contexts.Distinct().Count() == row.Contexts.Count,
                "contexts", "Item types (note, idea, lead, project, initiative), each once.")
            .Check(AppModes.All.Contains(row.Mode), "mode", "run or live.")
            .Check(SettingsValid(row.Settings), "settings", "A JSON object; timeLimit 3 to 60 seconds, background true or false.")
            .Check(row.Write || (!row.SaveNew && !row.Delete), "write", "Saving new objects and deleting need Write.");

    private static bool SettingsValid(string settings)
    {
        if (!Config.SavedViewsTable.IsObject(settings, 10_000))
        {
            return false;
        }
        var node = JsonNode.Parse(settings) as JsonObject;
        return (node?["timeLimit"] is not { } limit || limit.GetValueKind() == JsonValueKind.Number && limit.GetValue<double>() is >= 3 and <= 60)
            && (node?["background"] is not { } background || background.GetValueKind() is JsonValueKind.True or JsonValueKind.False);
    }
}

/// <summary>
/// What a change of an app's code is (docs/25 §9.3): the chat message that made it and its one-line summary, for the version the
/// change writes. Set around a change by the harness; absent, a version says "Saved".
/// </summary>
public sealed record AppVersionNote(Guid? ChatMessageId, string? Summary)
{
    private static readonly AsyncLocal<AppVersionNote?> current = new();

    public static AppVersionNote? Current => current.Value;

    public static IDisposable Use(AppVersionNote note)
    {
        var before = current.Value;
        current.Value = note;
        return new Restore(before);
    }

    private sealed class Restore(AppVersionNote? before) : IDisposable
    {
        public void Dispose() => current.Value = before;
    }
}

/// <summary>
/// <c>app_shares</c> (docs/25 §7.1): as <c>map_shares</c>, with a group or a single user – inserted by a client only with a new app
/// of the same batch, later through <c>PUT /api/v1/apps/{id}/shares</c>; kept when the app is deleted.
/// </summary>
public sealed class AppSharesTable() : SyncTable<AppShareEntity>("app_shares")
{
    public override bool History => false;

    public override IReadOnlyList<ParentRef> Parents { get; } = [new("apps", "appId", DeletedWithParent: false)];

    protected override AppShareEntity Create() => new();

    public override IQueryable<AppShareEntity> Visible(IQueryable<AppShareEntity> rows, Viewer viewer, AccessService access)
    {
        var apps = access.ReadableApps(viewer);
        return rows.Where(s => apps.Any(a => a.Id == s.AppId));
    }

    protected override async Task AuthorizeInsertAsync(SyncWrite w, AppShareEntity row, SyncMutationIn m, CancellationToken ct)
    {
        if (!await w.Db.Apps.AnyAsync(a => a.Id == row.AppId && !a.Deleted, ct))
        {
            throw new SyncRejection(SyncCodes.ParentMissing, "The app doesn't exist.");
        }
        if (!await w.InsertedInBatchAsync(w.CurrentBatch, "apps", row.AppId, ct))
        {
            throw new SyncRejection(SyncCodes.MissingAccess,
                "Shares are created with a new app (same batch); later changes go online through PUT /api/v1/apps/{id}/shares.");
        }
        if (row.GroupId is { } group && !await w.Db.Groups.AnyAsync(g => g.Id == group, ct))
        {
            throw new SyncRejection(SyncCodes.ParentMissing, "The group doesn't exist.");
        }
        if (row.UserId is { } user && !await w.Db.Users.AnyAsync(u => u.Id == user && u.IsActive, ct))
        {
            throw new SyncRejection(SyncCodes.ParentMissing, "The user doesn't exist.");
        }
    }

    protected override void Validate(AppShareEntity row, ApiValidator v) =>
        v.Check(row.Access is ItemAccess.Read or ItemAccess.Edit or ItemAccess.Manage, "access", "read, edit or manage.")
            .Check(row.GroupId is null != row.UserId is null, "groupId", "A group or a user, not both.");

    protected override Expression<Func<AppShareEntity, bool>> SamePair(AppShareEntity row) =>
        s => s.AppId == row.AppId && s.GroupId == row.GroupId && s.UserId == row.UserId;
}

/// <summary>
/// <c>app_records</c> (docs/29 §4.1, §5, §6): an app's storage, an entry per collection and key, shared by the app's users (no user)
/// or one user's own. A user sees the shared entries of the apps they may use and their own entries there – never another user's,
/// admins included. Writing needs <i>Use</i> of the app (not deleted); an entry is shared or the writer's own, never another user's.
/// Shared entries are guarded (§6): an app that reads PGPM data beyond <c>catalogue</c> and <c>me</c> writes them only with its
/// <i>Write</i> flag and the user's <i>Apps that write: Use</i>, so what a user may see never reaches everybody by the code alone;
/// <i>Manage</i> of the app deletes them anyway (the storage drawer's <i>Clear</i>). Own entries are their user's to delete. The AI and
/// MCP never write storage (§5). Own entries are the later write's (<see cref="DuplicateMerge.PatchOverwrite"/>, last-writer-wins on
/// <c>value</c>), shared ones compare-and-set (<see cref="DuplicateMerge.PatchFromNull"/>, a conflict per key, §4.5). The limits of
/// <see cref="AppStorageLimits"/> are checked on every insert and growing patch (<c>storage_full</c>); the sync counter's lock,
/// which every write unit takes before it reads (<see cref="SyncWriter"/>), keeps two batches from both passing.
/// </summary>
public sealed partial class AppRecordsTable() : SyncTable<AppRecordEntity>(TableName)
{
    public const string TableName = "app_records";

    public override bool History => false;

    public override IReadOnlyList<ParentRef> Parents { get; } = [new("apps", "appId", DeletedWithParent: true)];

    public override IReadOnlySet<string> ServerOwned { get; } = new HashSet<string>(StringComparer.Ordinal) { "appVersion" };

    public override IReadOnlySet<string> Hidden { get; } = new HashSet<string>(StringComparer.Ordinal) { "valueSize" };

    public override IReadOnlySet<string> Patchable { get; } = new HashSet<string>(StringComparer.Ordinal) { "value" };

    protected override IReadOnlyList<string> MergeKeys { get; } = ["value"];

    [GeneratedRegex("^[a-z0-9_-]{1,64}$")]
    private static partial Regex CollectionPattern();

    protected override AppRecordEntity Create() => new();

    public override IQueryable<AppRecordEntity> Visible(IQueryable<AppRecordEntity> rows, Viewer viewer, AccessService access)
    {
        var apps = access.ReadableApps(viewer);
        var me = viewer.UserId;
        return rows.Where(r => (r.UserId == null || r.UserId == me) && apps.Any(a => a.Id == r.AppId));
    }

    protected override Expression<Func<AppRecordEntity, bool>> SamePair(AppRecordEntity row) =>
        r => r.AppId == row.AppId && r.UserId == row.UserId && r.Collection == row.Collection && r.Key == row.Key;

    protected override DuplicateMerge MergeFor(AppRecordEntity row) => row.UserId is null ? DuplicateMerge.PatchFromNull : DuplicateMerge.PatchOverwrite;

    protected override IReadOnlySet<string> LastWriterWinsFor(AppRecordEntity row) => row.UserId is null ? None : Patchable;

    protected override async Task AuthorizeInsertAsync(SyncWrite w, AppRecordEntity row, SyncMutationIn m, CancellationToken ct)
    {
        RefuseAssistants();
        if (row.UserId is { } user && user != w.Viewer.UserId)
        {
            throw new SyncRejection(SyncCodes.MissingAccess, "An entry is shared (no user) or your own.");
        }
        var app = await AppAsync(w, row.AppId, ct)
            ?? throw new SyncRejection(SyncCodes.ParentMissing, "The app doesn't exist (or you may not use it).");
        if (row.UserId is null)
        {
            Guard(w, app);
        }
    }

    protected override async Task AuthorizePatchAsync(SyncWrite w, AppRecordEntity row, IReadOnlyCollection<string> keys, CancellationToken ct)
    {
        RefuseAssistants();
        // Visible has only the shared entries and the user's own; the check stands for a row found otherwise.
        if (row.UserId is { } user && user != w.Viewer.UserId)
        {
            throw new SyncRejection(SyncCodes.MissingAccess, "Only its user changes an own entry.");
        }
        var app = await AppAsync(w, row.AppId, ct)
            ?? throw new SyncRejection(SyncCodes.MissingAccess, "You may not use the app.", await CurrentAsync(w, row, ct));
        if (row.UserId is null)
        {
            Guard(w, app);
        }
    }

    /// <summary>Own entries: their user. Shared ones: <i>Manage</i> of the app (the drawer's Clear), or <i>Use</i> within the guard (the code).</summary>
    protected override async Task AuthorizeDeleteAsync(SyncWrite w, AppRecordEntity row, CancellationToken ct)
    {
        RefuseAssistants();
        if (row.UserId is { } user)
        {
            if (user != w.Viewer.UserId)
            {
                throw new SyncRejection(SyncCodes.MissingAccess, "Only its user deletes an own entry.");
            }
            return;
        }
        var app = await w.Db.Apps.AsNoTracking().FirstOrDefaultAsync(a => a.Id == row.AppId && !a.Deleted, ct);
        var access = app is null ? ItemAccess.None : await w.Access.AppAccessAsync(w.Viewer, app.Id, ct);
        if (access == ItemAccess.None)
        {
            throw new SyncRejection(SyncCodes.MissingAccess, "You may not use the app.");
        }
        if (access < ItemAccess.Manage)
        {
            Guard(w, app!);
        }
    }

    protected override void Validate(AppRecordEntity row, ApiValidator v) =>
        v.Check(CollectionPattern().IsMatch(row.Collection), "collection", "1 to 64 characters: a–z, 0–9, _ and -.")
            .Check(row.Key.Length is >= 1 and <= AppStorageLimits.KeyChars, "key", "1 to 200 characters.")
            .Check(row.Value.Length <= AppStorageLimits.ValueChars, "value", "At most 64 KB of JSON.");

    /// <summary>
    /// After an insert or a patch of <c>value</c>: the app's version and the value's size stamped, then the limits (docs/29 §4.4) – an
    /// insert of a new key counts an entry (and maybe a collection), a value that grows counts its growth. The value as written is
    /// compact JSON (<see cref="WireJson.FromNode"/>), so its length is the page's <c>JSON.stringify</c>'s.
    /// </summary>
    protected override async Task ValidateAsync(SyncWrite w, AppRecordEntity row, IReadOnlyCollection<string>? changed, ApiValidator v, CancellationToken ct)
    {
        var version = await w.Db.Apps.AsNoTracking().Where(a => a.Id == row.AppId).Select(a => a.Version).FirstOrDefaultAsync(ct);
        row.AppVersion = version;
        row.ValueSize = row.Value.Length;
        var shared = row.UserId is null;
        var scope = shared ? "user_id IS NULL" : "user_id = @user";
        // The other live entries of the scope, and the size of this entry as stored (this row, or the one a duplicate insert merges into).
        var sql = $"""
            SELECT count(*) FILTER (WHERE NOT same) AS entries, coalesce(sum(value_size) FILTER (WHERE NOT same), 0) AS size,
                count(DISTINCT collection) FILTER (WHERE NOT same) AS collections,
                coalesce(bool_or(collection = @collection) FILTER (WHERE NOT same), false) AS has_collection,
                max(value_size) FILTER (WHERE same) AS stored_size
            FROM (SELECT collection, value_size, (id = @id OR (collection = @collection AND key = @key)) AS same
                  FROM app_records WHERE app_id = @app AND {scope} AND NOT deleted) AS r
            """;
        var usage = await w.Db.Database.SqlQueryRaw<Usage>(sql,
                new NpgsqlParameter("app", row.AppId), new NpgsqlParameter("user", NpgsqlDbType.Uuid) { Value = (object?)row.UserId ?? DBNull.Value },
                new NpgsqlParameter("id", row.Id), new NpgsqlParameter("collection", row.Collection), new NpgsqlParameter("key", row.Key))
            .SingleAsync(ct);
        var isNew = usage.StoredSize is null;
        var (maxEntries, maxSize) = shared ? (AppStorageLimits.SharedEntries, AppStorageLimits.SharedChars) : (AppStorageLimits.OwnEntries, AppStorageLimits.OwnChars);
        var where = shared ? "The app's shared storage is full" : "Your storage in this app is full";
        if (isNew && usage.Entries + 1 > maxEntries)
        {
            throw new SyncRejection(SyncCodes.StorageFull, $"{where} ({maxEntries.ToString("N0", CultureInfo.InvariantCulture)} entries): delete entries first.");
        }
        if (row.ValueSize > (usage.StoredSize ?? 0) && usage.Size + row.ValueSize > maxSize)
        {
            throw new SyncRejection(SyncCodes.StorageFull, $"{where} ({maxSize / (1024 * 1024)} MB): delete entries first.");
        }
        if (isNew && !usage.HasCollection && usage.Collections + 1 > AppStorageLimits.Collections)
        {
            throw new SyncRejection(SyncCodes.StorageFull,
                $"At most {AppStorageLimits.Collections} collections {(shared ? "in the app's shared storage" : "in your storage in this app")}: delete one first.");
        }
    }

    /// <summary>The scope's usage (snake_case columns, as the model names them).</summary>
    private sealed class Usage
    {
        public long Entries { get; init; }
        public long Size { get; init; }
        public long Collections { get; init; }
        public bool HasCollection { get; init; }
        public int? StoredSize { get; init; }
    }

    /// <summary>The app, if it exists, isn't deleted and the user may use it.</summary>
    private static async Task<AppEntity?> AppAsync(SyncWrite w, Guid appId, CancellationToken ct)
    {
        var app = await w.Db.Apps.AsNoTracking().FirstOrDefaultAsync(a => a.Id == appId && !a.Deleted, ct);
        return app is not null && await w.Access.AppAccessAsync(w.Viewer, appId, ct) >= ItemAccess.Read ? app : null;
    }

    /// <summary>
    /// docs/29 §6: shared entries of an app that reads PGPM data (any dataset; <c>catalogue</c> and <c>me</c> come with every app)
    /// need the app's <i>Write</i> flag and the user's <i>Apps that write: Use</i> – checked against the app as it is now.
    /// </summary>
    private static void Guard(SyncWrite w, AppEntity app)
    {
        if (app.Datasets.All(d => d is "catalogue" or "me") || (app.Write && w.Viewer.Rights.Has(Area.AppWrites, Level.Use)))
        {
            return;
        }
        throw new SyncRejection(SyncCodes.MissingRight,
            $"Saving to this app's shared storage needs {RightsCatalog.Of(Area.AppWrites).Label}: Use: the app reads PGPM data.");
    }

    /// <summary>The AI never writes storage (docs/29 §5); an assistant through MCP doesn't reach it in v1.</summary>
    private static void RefuseAssistants()
    {
        switch (ChangeContext.Current.Source)
        {
            case ChangeSource.Ai:
                throw new SyncRejection(SyncCodes.MissingRight, "The AI never writes an app's storage.");
            case ChangeSource.Mcp:
                throw new SyncRejection(SyncCodes.NotSupported, "An app's storage isn't written through MCP.");
        }
    }
}
