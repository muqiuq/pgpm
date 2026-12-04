using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using PGPM.Api;
using PGPM.Api.V1.Contracts;
using PGPM.Audit;
using PGPM.Data;
using PGPM.Items;
using PGPM.Lib.Helper;
using PGPM.Sharing;
using PGPM.Sync;

namespace PGPM.Apps;

/// <summary>One share of <c>PUT /api/v1/apps/{id}/shares</c>: a group or a user (docs/25 §7.1, D-N3).</summary>
public sealed class AppShareRequest
{
    public Guid? GroupId { get; set; }

    public Guid? UserId { get; set; }

    /// <summary>read ("Use"), edit or manage.</summary>
    public ItemAccess? Access { get; set; }
}

public sealed record AppShareItem(Guid Id, Guid? GroupId, Guid? UserId, string Name, ItemAccess Access);

/// <summary>A version as the <i>Versions</i> drawer lists it (docs/25 §7.5), with the mode it had (docs/30 §4).</summary>
public sealed record AppVersionItem(int N, AppChangeVia Source, Guid? UserId, string? UserName, string? Summary, Guid? ChatMessageId, DateTime CreatedAt,
    int Lines, string Mode);

public sealed record AppVersionDetail(AppVersionItem Version, string Code, IReadOnlyList<string> Datasets, JsonObject Flags, string Mode);

/// <summary>
/// A change of an app's code made on the server (docs/25 §9.3: the chat's tools; a restore): what it was based on, and the result. The
/// mode and <c>settings.background</c> (docs/30 §8.2) go in the same unit as the code; <c>timeLimit</c> stays the user's.
/// </summary>
public sealed record AppCodeChange(string? Code = null, IReadOnlyList<string>? Datasets = null, string? Name = null, string? Description = null,
    IReadOnlyList<string>? Contexts = null, string? Mode = null, bool? Background = null);

public sealed record AppCodeResult(AppEntity App, int Version);

/// <summary>
/// Apps online (docs/25 §7): sharing with groups and single users and the owner (as <see cref="MapSharingService"/> does them for
/// maps: the app's subtree re-stamped, evictions for users who lost access, the audit log), the versions with their restore, and
/// the code changes the chat makes — one <see cref="SyncWriter"/> unit as the user, so that they are validated, versioned and reach
/// every device live.
/// </summary>
public sealed class AppService(PgpmDbContext db, SyncWriter writer, IHttpContextAccessor accessor)
{
    public async Task<ShareReachItem> ReachAsync(Viewer viewer, Guid appId, CancellationToken ct)
    {
        var access = new AccessService(db);
        await access.RequireAppAsync(viewer, appId, ItemAccess.Manage, ct);
        return new ShareReachItem(await access.AppReachAsync(appId, ct));
    }

    public async Task<IReadOnlyList<AppShareItem>> SharesAsync(Viewer viewer, Guid appId, CancellationToken ct)
    {
        await new AccessService(db).RequireAppAsync(viewer, appId, ItemAccess.Read, ct);
        return await SharesAsync(appId, ct);
    }

    public async Task<IReadOnlyList<AppShareItem>> SetSharesAsync(Viewer viewer, Guid appId, IReadOnlyList<AppShareRequest>? request, CancellationToken ct)
    {
        var wanted = request ?? [];
        new ApiValidator()
            .Check(wanted.All(s => (s.GroupId is { } g && g != Guid.Empty) != (s.UserId is { } u && u != Guid.Empty)), "groupId", "A group or a user for every share.")
            .Check(wanted.All(s => s.Access is ItemAccess.Read or ItemAccess.Edit or ItemAccess.Manage), "access", "Read (Use), Edit or Manage.")
            .Check(wanted.Select(s => (s.GroupId, s.UserId)).Distinct().Count() == wanted.Count, "groupId", "Each group and user once.")
            .ThrowIfInvalid();
        await using var write = await writer.BeginAsync(viewer, ChangeSource.Ui, accessor.HttpContext?.TraceIdentifier, ct);
        using var _ = ChangeContext.Use(write.Context());
        var app = await ManagedAsync(write, viewer, appId, ct);
        var groupIds = wanted.Where(s => s.GroupId is not null).Select(s => s.GroupId!.Value).ToList();
        var userIds = wanted.Where(s => s.UserId is not null).Select(s => s.UserId!.Value).ToList();
        new ApiValidator()
            .Check(await db.Groups.CountAsync(g => groupIds.Contains(g.Id), ct) == groupIds.Count, "groupId", "Unknown group.")
            .Check(await db.Users.CountAsync(u => userIds.Contains(u.Id) && u.IsActive, ct) == userIds.Count, "userId", "Unknown or inactive user.")
            .ThrowIfInvalid();

        var before = await write.Access.UsersWithAppAccessAsync(appId, ct);
        var current = await db.AppShares.Where(s => s.AppId == appId && !s.Deleted).ToListAsync(ct);
        var changed = 0;
        DeleteBatchEntity? batch = null;
        foreach (var share in current)
        {
            var target = wanted.FirstOrDefault(w => w.GroupId == share.GroupId && w.UserId == share.UserId);
            if (target is null)
            {
                batch ??= write.NewBatch(DeleteRootKind.Other, "apps", appId);
                share.Deleted = true;
                share.DeleteBatchId = batch.Id;
                changed++;
            }
            else if (target.Access != share.Access)
            {
                share.Access = target.Access!.Value;
                changed++;
            }
        }
        foreach (var share in wanted.Where(w => current.All(c => c.GroupId != w.GroupId || c.UserId != w.UserId)))
        {
            db.AppShares.Add(new AppShareEntity { Id = Ids.New(), AppId = appId, GroupId = share.GroupId, UserId = share.UserId, Access = share.Access!.Value });
            changed++;
        }
        if (changed > 0)
        {
            await db.SaveChangesAsync(ct);
            await AfterAccessChangeAsync(write, appId, before, ct);
            AuditLog.Record(db, AuditEvents.AppSharesChanged, $"App {app.Name}: {changed} share(s) changed", AuditWho.From(accessor), AuditTarget.App(app.Id, app.Name));
            await db.SaveChangesAsync(ct);
        }
        await write.CommitAsync(ct);
        return await SharesAsync(appId, ct);
    }

    public async Task TransferOwnerAsync(Viewer viewer, Guid appId, Guid? userId, CancellationToken ct)
    {
        await using var write = await writer.BeginAsync(viewer, ChangeSource.Ui, accessor.HttpContext?.TraceIdentifier, ct);
        using var _ = ChangeContext.Use(write.Context());
        var app = await ManagedAsync(write, viewer, appId, ct);
        var owner = userId is { } id ? await db.Users.AsNoTracking().Where(u => u.Id == id && u.IsActive).Select(u => new { u.Id, u.Username })
            .FirstOrDefaultAsync(ct) : null;
        new ApiValidator().Check(owner is not null, "userId", "An active user.").ThrowIfInvalid();
        if (app.OwnerUserId == owner!.Id)
        {
            return;
        }
        var before = await write.Access.UsersWithAppAccessAsync(appId, ct);
        app.OwnerUserId = owner.Id;
        await db.SaveChangesAsync(ct);
        await AfterAccessChangeAsync(write, appId, before, ct);
        AuditLog.Record(db, AuditEvents.AppOwnerChanged, $"App {app.Name}: owner → {owner.Username}", AuditWho.From(accessor), AuditTarget.App(app.Id, app.Name));
        await db.SaveChangesAsync(ct);
        await write.CommitAsync(ct);
    }

    public async Task<IReadOnlyList<AppVersionItem>> VersionsAsync(Viewer viewer, Guid appId, CancellationToken ct)
    {
        await new AccessService(db).RequireAppAsync(viewer, appId, ItemAccess.Read, ct);
        var rows = await db.AppVersions.AsNoTracking().Where(v => v.AppId == appId).OrderByDescending(v => v.N)
            .Select(v => new { v.N, v.Source, v.UserId, v.Summary, v.ChatMessageId, v.CreatedAt, v.Code, v.Mode }).ToListAsync(ct);
        var names = await NamesAsync(rows.Select(r => r.UserId), ct);
        return [.. rows.Select(v => new AppVersionItem(v.N, v.Source, v.UserId, v.UserId is { } u ? names.GetValueOrDefault(u) : null, v.Summary,
            v.ChatMessageId, v.CreatedAt, Lines(v.Code), v.Mode))];
    }

    public async Task<AppVersionDetail> VersionAsync(Viewer viewer, Guid appId, int n, CancellationToken ct)
    {
        await new AccessService(db).RequireAppAsync(viewer, appId, ItemAccess.Read, ct);
        var v = await db.AppVersions.AsNoTracking().SingleOrDefaultAsync(x => x.AppId == appId && x.N == n, ct) ?? throw ApiException.NotFound("Version");
        var names = await NamesAsync([v.UserId], ct);
        return new AppVersionDetail(new AppVersionItem(v.N, v.Source, v.UserId, v.UserId is { } u ? names.GetValueOrDefault(u) : null, v.Summary,
            v.ChatMessageId, v.CreatedAt, Lines(v.Code), v.Mode), v.Code, v.Datasets, JsonNode.Parse(v.Flags)!.AsObject(), v.Mode);
    }

    /// <summary>
    /// A version's code, datasets and mode back, as a new version (<c>restore</c>, docs/25 §7.5, docs/30 §4); the flags and settings
    /// stay as they are.
    /// </summary>
    public async Task<AppCodeResult> RestoreAsync(Viewer viewer, Guid appId, int n, CancellationToken ct)
    {
        await new AccessService(db).RequireAppAsync(viewer, appId, ItemAccess.Edit, ct);
        var v = await db.AppVersions.AsNoTracking().SingleOrDefaultAsync(x => x.AppId == appId && x.N == n, ct) ?? throw ApiException.NotFound("Version");
        using var note = AppVersionNote.Use(new AppVersionNote(null, $"Restored v{n}"));
        return await ChangeAsync(viewer, appId, null, new AppCodeChange(v.Code, v.Datasets, Mode: v.Mode), ChangeSource.Restore, ct);
    }

    /// <summary>
    /// Changes an app as the user, through the sync's write unit (docs/25 §9.3.1 step 7): <paramref name="expectedVersion"/> is the
    /// version the change was made on — another one is <c>changed_meanwhile</c> (Claude Code's "modified since read").
    /// </summary>
    public async Task<AppCodeResult> ChangeAsync(Viewer viewer, Guid appId, int? expectedVersion, AppCodeChange change, ChangeSource source, CancellationToken ct)
    {
        await using var write = await writer.BeginAsync(viewer, source, accessor.HttpContext?.TraceIdentifier, ct);
        using var _ = ChangeContext.Use(write.Context());
        var app = await db.Apps.AsNoTracking().FirstOrDefaultAsync(a => a.Id == appId, ct) ?? throw ApiException.NotFound("App");
        if (app.Deleted)
        {
            throw ApiException.Conflict("app_deleted", "The app is in the trash: restore it first.");
        }
        if (expectedVersion is { } expected && expected != app.Version)
        {
            throw ApiException.Conflict("changed_meanwhile", $"The app is now v{app.Version} (the change was made on v{expected}).");
        }
        var changes = new Dictionary<string, JsonObject>(StringComparer.Ordinal);
        void Set(string key, JsonNode? old, JsonNode? value) => changes[key] = new JsonObject { ["old"] = old, ["new"] = value };
        if (change.Code is { } code && code != app.Code)
        {
            Set("code", app.Code, code);
        }
        if (change.Datasets is { } datasets && !datasets.SequenceEqual(app.Datasets))
        {
            Set("datasets", new JsonArray([.. app.Datasets.Select(d => (JsonNode)d)]), new JsonArray([.. datasets.Select(d => (JsonNode)d)]));
        }
        if (change.Contexts is { } contexts && !contexts.SequenceEqual(app.Contexts))
        {
            Set("contexts", new JsonArray([.. app.Contexts.Select(d => (JsonNode)d)]), new JsonArray([.. contexts.Select(d => (JsonNode)d)]));
        }
        if (change.Name is { } name && name != app.Name)
        {
            Set("name", app.Name, name);
        }
        if (change.Description is { } description && description != app.Description)
        {
            Set("description", app.Description, description);
        }
        if (change.Mode is { } mode && mode != app.Mode)
        {
            Set("mode", app.Mode, mode);
        }
        if (change.Background is { } background && Background(app.Settings) is var was && was != background)
        {
            Set("settings.background", was, background);
        }
        if (changes.Count == 0)
        {
            return new AppCodeResult(app, app.Version);
        }
        var result = await write.ApplyAsync(new SyncMutationIn
        {
            MutationId = Ids.New(), Table = "apps", Id = appId, Op = SyncOp.Patch, BaseRev = app.Rev, Changes = changes, ClientChangedAt = Clock.UtcNow,
        }, null, ct);
        if (result.Status is not (SyncStatus.Accepted or SyncStatus.Partial))
        {
            throw result.Status == SyncStatus.Conflict
                ? ApiException.Conflict("changed_meanwhile", "Someone changed the app meanwhile: read it again.")
                : new ApiException(result.Code == SyncCodes.MissingRight || result.Code == SyncCodes.MissingAccess ? StatusCodes.Status403Forbidden
                    : StatusCodes.Status400BadRequest, result.Code ?? "rejected",
                    result.Errors is { Count: > 0 } errors ? $"{result.Message} {string.Join(" ", errors.Select(e => $"{e.Key}: {string.Join(" ", e.Value)}"))}"
                        : result.Message ?? "Refused.");
        }
        await write.CommitAsync(ct);
        var saved = await db.Apps.AsNoTracking().SingleAsync(a => a.Id == appId, ct);
        return new AppCodeResult(saved, saved.Version);
    }

    private async Task<AppEntity> ManagedAsync(SyncWrite write, Viewer viewer, Guid appId, CancellationToken ct)
    {
        await write.Access.RequireAppAsync(viewer, appId, ItemAccess.Manage, ct);
        var app = await db.Apps.FirstAsync(a => a.Id == appId, ct);
        if (app.Deleted)
        {
            throw ApiException.Conflict("app_deleted", "The app is in the trash: restore it first.");
        }
        return app;
    }

    private static async Task AfterAccessChangeAsync(SyncWrite write, Guid appId, HashSet<Guid> before, CancellationToken ct)
    {
        await write.Access.RestampAsync("apps", appId, ct);
        var after = await write.Access.UsersWithAppAccessAsync(appId, ct);
        await write.Access.EvictAsync([.. before.Except(after)], DeleteRootKind.App, appId, ct);
    }

    private async Task<IReadOnlyList<AppShareItem>> SharesAsync(Guid appId, CancellationToken ct)
    {
        var shares = await db.AppShares.AsNoTracking().Where(s => s.AppId == appId && !s.Deleted).ToListAsync(ct);
        var groupIds = shares.Where(s => s.GroupId is not null).Select(s => s.GroupId!.Value).ToList();
        var groups = await db.Groups.AsNoTracking().Where(g => groupIds.Contains(g.Id)).ToDictionaryAsync(g => g.Id, g => g.Name, ct);
        var users = await NamesAsync(shares.Select(s => s.UserId), ct);
        return [.. shares.Select(s => new AppShareItem(s.Id, s.GroupId, s.UserId,
                s.GroupId is { } g ? groups.GetValueOrDefault(g, "(deleted group)") : users.GetValueOrDefault(s.UserId!.Value, "(deleted user)"), s.Access))
            .OrderBy(s => s.UserId is null ? 0 : 1).ThenBy(s => s.Name, StringComparer.CurrentCultureIgnoreCase)];
    }

    private async Task<Dictionary<Guid, string>> NamesAsync(IEnumerable<Guid?> ids, CancellationToken ct)
    {
        var list = ids.Where(i => i is not null).Select(i => i!.Value).Distinct().ToList();
        return list.Count == 0 ? [] : await db.Users.AsNoTracking().Where(u => list.Contains(u.Id)).ToDictionaryAsync(u => u.Id, u => u.DisplayName, ct);
    }

    /// <summary><c>settings.background</c> as it is (docs/30 §6.10), null when not set.</summary>
    internal static bool? Background(string settings) =>
        JsonNode.Parse(settings)?["background"] is { } node && node.GetValueKind() is System.Text.Json.JsonValueKind.True or System.Text.Json.JsonValueKind.False
            ? node.GetValue<bool>()
            : null;

    private static int Lines(string code) => code.Length == 0 ? 0 : code.Count(c => c == '\n') + 1;
}
