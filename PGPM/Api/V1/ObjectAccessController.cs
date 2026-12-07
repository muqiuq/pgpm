using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using PGPM.Api.V1.Contracts;
using PGPM.Audit;
using PGPM.Data;
using PGPM.Items;
using PGPM.Sharing;
using PGPM.Sync;

namespace PGPM.Api.V1;

public sealed record GrantSource(string Source, string Label, ItemAccess Access);
public sealed record AudienceUser(Guid UserId, string Name, string Username, ItemAccess Access, IReadOnlyList<GrantSource> Sources);
public sealed record ShareLevelRequest(ItemAccess? Access);

[Route("api/v1/sharing/{kind}/{id:guid}")]
public sealed class ObjectAccessController(PgpmDbContext db, SyncWriter writer, IHttpContextAccessor accessor) : V1ControllerBase
{
    private static Task RequireManagerAsync(AccessService access, Viewer viewer, string kind, Guid id, CancellationToken ct) => kind switch
    {
        "items" => access.RequireItemAsync(viewer, id, ItemAccess.Manage, ct),
        "maps" => access.RequireMapAsync(viewer, id, ItemAccess.Manage, ct),
        "apps" => access.RequireAppAsync(viewer, id, ItemAccess.Manage, ct),
        _ => throw ApiException.NotFound("Object"),
    };

    [HttpGet("audience")]
    public async Task<Paged<AudienceUser>> Audience(string kind, Guid id, [FromQuery] PageQuery query, CancellationToken ct)
    {
        await using var snapshot = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.RepeatableRead, ct);
        var access = new AccessService(db);
        await RequireManagerAsync(access, await Viewer.OfAsync(HttpContext, ct), kind, id, ct);
        var users = access.Audience(kind, id).Where(u => u.IsActive);
        if (SearchText.Pattern(query.Search) is { } pattern)
        {
            users = users.Where(u => EF.Functions.ILike(u.DisplayName, pattern) || EF.Functions.ILike(u.Username, pattern));
        }
        var page = await Paging.PageAsync(users.OrderBy(u => u.DisplayName).ThenBy(u => u.Id)
            .Select(u => new { u.Id, u.DisplayName, u.Username, u.IsAdmin }), query, ct);
        var ids = page.Items.Select(u => u.Id).ToList();
        var memberships = await db.UserGroups.Where(m => ids.Contains(m.UserId)).Select(m => new { m.GroupId, m.UserId }).ToListAsync(ct);
        var persons = await db.Persons.Where(p => !p.Deleted && p.UserId != null && ids.Contains(p.UserId.Value))
            .Select(p => new { p.Id, p.UserId }).ToListAsync(ct);
        var groups = memberships.Select(m => m.GroupId).Distinct().ToList();
        var people = persons.Select(p => p.Id).ToList();
        var grants = await db.ObjectGrants.Where(g => g.Kind == kind && g.ObjectId == id && (g.Source == "template"
            || (g.UserId != null && ids.Contains(g.UserId.Value)) || (g.GroupId != null && groups.Contains(g.GroupId.Value))
            || (g.PersonId != null && people.Contains(g.PersonId.Value)))).ToListAsync(ct);
        var rows = page.Items.Select(u =>
        {
            var member = memberships.Where(m => m.UserId == u.Id).Select(m => m.GroupId).ToHashSet();
            var person = persons.FirstOrDefault(p => p.UserId == u.Id)?.Id;
            var sources = grants.Where(g => g.UserId == u.Id || g.Source == "template" || (g.GroupId is { } group && member.Contains(group))
                || (person != null && person == g.PersonId)).Select(g => new GrantSource(g.Source, g.Label, g.Access)).Distinct().ToList();
            if (u.IsAdmin)
            {
                sources.Add(new GrantSource("admin", "Administrator", ItemAccess.Manage));
            }
            return new AudienceUser(u.Id, u.DisplayName, u.Username, sources.Select(g => g.Access).DefaultIfEmpty().Max(),
                [.. sources.OrderByDescending(s => s.Access).ThenBy(s => s.Label)]);
        }).ToList();
        await snapshot.CommitAsync(ct);
        return new Paged<AudienceUser>(rows, page.Page, page.PageSize, page.TotalCount);
    }

    [HttpPut("users/{userId:guid}")]
    [Audit(AuditEvents.ItemSharesChanged, AuditEvents.MapSharesChanged)]
    public async Task<IActionResult> SetDirect(string kind, Guid id, Guid userId, ShareLevelRequest request, CancellationToken ct)
    {
        if (kind is not ("items" or "maps"))
        {
            throw ApiException.NotFound("Object");
        }
        var level = request.Access ?? throw ApiException.Invalid("access", "Choose a share level.");
        if (!Enum.IsDefined(level) || (kind == "maps" && level == ItemAccess.Report))
        {
            throw ApiException.Invalid("access", "Choose a level supported by this object.");
        }
        var viewer = await Viewer.OfAsync(HttpContext, ct);
        await using var write = await writer.BeginAsync(viewer, ChangeSource.Ui, HttpContext.TraceIdentifier, ct);
        using var scope = ChangeContext.Use(write.Context());
        await RequireManagerAsync(write.Access, viewer, kind, id, ct);
        var obj = await db.ShareObjects.SingleAsync(o => o.Kind == kind && o.Id == id, ct);
        if (obj.Deleted)
        {
            throw ApiException.Conflict("object_deleted", "Restore the object before sharing it.");
        }
        if (obj.RootId is not null)
        {
            // doc 32 §6.1: an item below another has no shares of its own.
            throw ApiException.Conflict("access_from_root", "Its access comes from the item at the top: share that one.");
        }
        var user = await db.Users.Where(u => u.Id == userId && (u.IsActive || level == ItemAccess.None))
            .Select(u => u.Username).FirstOrDefaultAsync(ct) ?? throw ApiException.Invalid("userId", "Select an active account.");
        var isItem = kind == "items";
        var share = await db.DirectShares.SingleOrDefaultAsync(s => s.UserId == userId && (isItem ? s.ItemId == id : s.MapId == id), ct);
        var before = share?.Access ?? ItemAccess.None;
        if (before == level)
        {
            return NoContent();
        }
        if (level == ItemAccess.None)
        {
            db.DirectShares.Remove(share!);
        }
        else if (share is null)
        {
            db.DirectShares.Add(new DirectShare { UserId = userId, ItemId = isItem ? id : null, MapId = isItem ? null : id, Access = level });
        }
        else
        {
            share.Access = level;
        }
        var target = isItem ? AuditTarget.Item(id, obj.Name) : AuditTarget.Map(id, obj.Name);
        AuditLog.Record(db, isItem ? AuditEvents.ItemSharesChanged : AuditEvents.MapSharesChanged, $"{obj.Name}: {user} {before} → {level}",
            AuditWho.From(accessor), target);
        await db.SaveChangesAsync(ct);
        await write.Access.RestampAsync(kind, id, ct);
        if (level == ItemAccess.None && !await write.Access.Audience(kind, id).AnyAsync(u => u.Id == userId, ct))
        {
            await write.Access.EvictAsync([userId], isItem ? DeleteRootKind.Item : DeleteRootKind.Map, id, ct);
        }
        if (isItem)
        {
            await Requests.FormRequestEndings.CheckItemAsync(db, id, ct);
        }
        await db.SaveChangesAsync(ct);
        await write.CommitAsync(ct);
        return NoContent();
    }
}
