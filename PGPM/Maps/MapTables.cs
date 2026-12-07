using System.Linq.Expressions;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using PGPM.Api;
using PGPM.Api.V1.Contracts;
using PGPM.Auth.Rights;
using PGPM.Config;
using PGPM.Files;
using PGPM.Items;
using PGPM.Lib.Helper;
using PGPM.Sharing;
using PGPM.Sync;

namespace PGPM.Maps;

/// <summary>
/// <c>maps</c> (docs/02 §9): created with <i>Maps: Create</i> (the creator owns it), visible with read access (templates to
/// everybody), changed with edit, deleted (to the Trash) with manage; templates and the default view need more
/// (<i>Configuration: Manage</i>, manage). <c>access</c> is computed per user.
/// </summary>
public sealed class MapsTable() : SyncTable<MapEntity>("maps")
{
    public override DeleteRootKind DeleteRoot => DeleteRootKind.Map;

    public override IReadOnlySet<string> ServerOwned { get; } = new HashSet<string>(StringComparer.Ordinal) { "ownerUserId" };

    /// <summary>Not the kind, the owner (online, <c>POST /api/v1/maps/{id}/owner</c>) or the template it came from.</summary>
    public override IReadOnlySet<string> Patchable { get; } = new HashSet<string>(StringComparer.Ordinal)
    {
        "name", "description", "settings", "settings.*", "matrix", "matrix.*", "defaultView", "defaultView.*", "isTemplate", "preview",
    };

    /// <summary>
    /// The preview is drawn by whoever leaves the map last (docs/03 §13.7): two devices writing one at once is no conflict
    /// to decide, and it isn't History.
    /// </summary>
    public override IReadOnlySet<string> LastWriterWins { get; } = new HashSet<string>(StringComparer.Ordinal) { "preview" };

    public override IReadOnlySet<string> NotInHistory { get; } = new HashSet<string>(StringComparer.Ordinal) { "preview" };

    public const int MaxPreviewBytes = 256 * 1024;

    protected override MapEntity Create() => new();

    public override IQueryable<MapEntity> Visible(IQueryable<MapEntity> rows, Viewer viewer, AccessService access) => access.ReadableMaps(rows, viewer);

    protected override Guid? MapOf(MapEntity row) => row.Id;

    protected override async Task AddComputedAsync(PullScope scope, IReadOnlyList<(MapEntity Row, JsonObject Wire)> rows, CancellationToken ct)
    {
        if (rows.Count == 0)
        {
            return;
        }
        var access = await scope.Access.MapAccessAsync(scope.Viewer, rows.Select(r => r.Row.Id).ToList(), ct);
        foreach (var (row, wire) in rows)
        {
            wire["access"] = access.GetValueOrDefault(row.Id, ItemAccess.None).ToString().ToLowerInvariant();
        }
    }

    private static void RequireTemplateRight(SyncWrite w)
    {
        if (!w.Viewer.Rights.Has(Area.Configuration, Level.Manage))
        {
            throw new SyncRejection(SyncCodes.MissingRight, $"Map templates need {RightsCatalog.Of(Area.Configuration).Label}: Manage.");
        }
    }

    protected override async Task AuthorizeInsertAsync(SyncWrite w, MapEntity row, SyncMutationIn m, CancellationToken ct)
    {
        if (!w.Viewer.Rights.Has(Area.Maps, Level.Create))
        {
            throw new SyncRejection(SyncCodes.MissingRight, $"You need {RightsCatalog.Of(Area.Maps).Label}: Create.");
        }
        if (row.IsTemplate)
        {
            RequireTemplateRight(w);
        }
        if (row.TemplateSourceId is { } source && !await w.Access.ReadableMaps(w.Viewer).AnyAsync(x => x.Id == source, ct))
        {
            row.TemplateSourceId = null;
        }
    }

    protected override Task PrepareInsertAsync(SyncWrite w, MapEntity row, CancellationToken ct)
    {
        row.OwnerUserId = w.Viewer.UserId;
        return Task.CompletedTask;
    }

    protected override async Task AuthorizePatchAsync(SyncWrite w, MapEntity row, IReadOnlyCollection<string> keys, CancellationToken ct)
    {
        await RequireMapAccessAsync(w, row, row.Id, ItemAccess.Edit, ct);
        if (keys.Contains("isTemplate"))
        {
            RequireTemplateRight(w);
        }
        if (keys.Any(k => k == "defaultView" || k.StartsWith("defaultView.", StringComparison.Ordinal)))
        {
            await RequireMapAccessAsync(w, row, row.Id, ItemAccess.Manage, ct);
        }
    }

    protected override Task AuthorizeDeleteAsync(SyncWrite w, MapEntity row, CancellationToken ct) =>
        RequireMapAccessAsync(w, row, row.Id, ItemAccess.Manage, ct);

    /// <summary>The field keys a matrix places items by (docs/02 §9 <c>maps.matrix</c>): its axes' and its bubble size's.</summary>
    public static IEnumerable<string> MatrixFieldKeys(string? matrix)
    {
        JsonNode? root;
        try
        {
            root = matrix is null ? null : JsonNode.Parse(matrix);
        }
        catch (JsonException)
        {
            yield break;
        }
        foreach (var axis in new[] { "x", "y", "size" })
        {
            if (root is JsonObject o && o[axis] is JsonObject a && a["field"] is JsonValue f && f.GetValueKind() == JsonValueKind.String)
            {
                yield return f.GetValue<string>();
            }
        }
    }

    /// <summary>
    /// A matrix's axes and bubble size are Normal fields (docs/14 §2.4): an item whose value some readers can't see would land
    /// in their <i>Not yet assessed</i>. A key no field has is accepted (a device that doesn't know it ignores it).
    /// </summary>
    protected override async Task ValidateAsync(SyncWrite w, MapEntity row, IReadOnlyCollection<string>? changed, ApiValidator v, CancellationToken ct)
    {
        if (row.Kind != MapKind.Matrix || changed is not null && !changed.Any(k => k == "matrix" || k.StartsWith("matrix.", StringComparison.Ordinal)))
        {
            return;
        }
        var keys = MatrixFieldKeys(row.Matrix).Distinct().ToList();
        if (keys.Count > 0 && await w.Db.FieldDefinitions.AsNoTracking().Where(f => keys.Contains(f.Key) && !f.Deleted)
                .Join(w.Db.Sections, f => f.SectionId, s => s.Id, (f, s) => s.Level).AnyAsync(l => l > Confidentiality.Normal, ct))
        {
            v.Add("matrix", "Matrix axes and bubble size take fields of Normal sections only.");
        }
    }

    protected override void Validate(MapEntity row, ApiValidator v) =>
        v.Check(!string.IsNullOrWhiteSpace(row.Name) && row.Name.Length <= 200, "name", "1 to 200 characters.")
            .Check(row.Description is null || row.Description.Length <= 100_000, "description", "At most 100,000 characters.")
            .Check(SavedViewsTable.IsObject(row.Settings, 100_000), "settings", "A JSON object.")
            .Check(row.Kind == MapKind.Matrix ? SavedViewsTable.IsObject(row.Matrix, 100_000) : row.Matrix is null, "matrix",
                "A matrix map has its matrix (a JSON object); a canvas none.")
            .Check(row.DefaultView is null || SavedViewsTable.IsObject(row.DefaultView, 100_000), "defaultView", "A JSON object, or none.")
            .Check(row.Preview is null || row.Preview.Length <= MaxPreviewBytes, "preview", "At most 256 KB.")
            .Check(!row.IsTemplate || row.TemplateSourceId is null || row.TemplateSourceId != row.Id, "templateSourceId", "Not itself.");
}

/// <summary>
/// <c>map_shares</c> (docs/02 §4): as <c>item_shares</c> – inserted by a client only with a new map of the same batch, later
/// through <c>PUT /api/v1/maps/{id}/shares</c>; kept when the map is deleted.
/// </summary>
public sealed class MapSharesTable() : SyncTable<MapShareEntity>("map_shares")
{
    public override bool History => false;

    public override IReadOnlyList<ParentRef> Parents { get; } =
        [new("maps", "mapId", DeletedWithParent: false), new("groups", "groupId", DeletedWithParent: true)];

    protected override MapShareEntity Create() => new();

    public override IQueryable<MapShareEntity> Visible(IQueryable<MapShareEntity> rows, Viewer viewer, AccessService access)
    {
        var maps = access.ReadableMaps(viewer);
        return rows.Where(s => maps.Any(m => m.Id == s.MapId));
    }

    protected override Guid? MapOf(MapShareEntity row) => row.MapId;

    protected override async Task AuthorizeInsertAsync(SyncWrite w, MapShareEntity row, SyncMutationIn m, CancellationToken ct)
    {
        if (!await w.Db.Maps.AnyAsync(x => x.Id == row.MapId && !x.Deleted, ct))
        {
            throw new SyncRejection(SyncCodes.ParentMissing, "The map doesn't exist.");
        }
        if (!await w.InsertedInBatchAsync(w.CurrentBatch, "maps", row.MapId, ct))
        {
            throw new SyncRejection(SyncCodes.MissingAccess,
                "Shares are created with a new map (same batch); later changes go online through PUT /api/v1/maps/{id}/shares.");
        }
        if (!await w.Db.Groups.AnyAsync(g => g.Id == row.GroupId, ct))
        {
            throw new SyncRejection(SyncCodes.ParentMissing, "The group doesn't exist.");
        }
    }

    protected override Task AfterInsertAsync(SyncWrite w, MapShareEntity row, CancellationToken ct)
    {
        w.Log(SyncTables.Get("maps"), row.MapId, null, ChangeActions.Share, new JsonArray(SharingService.ShareChange(row.GroupId, null, row.Access)), row.MapId);
        return Task.CompletedTask;
    }

    /// <summary>Maps have nothing to report on: no <i>report</i> share (doc 15 decision #9).</summary>
    protected override void Validate(MapShareEntity row, ApiValidator v) =>
        v.Check(row.Access is ItemAccess.Read or ItemAccess.Edit or ItemAccess.Manage, "access", "read, edit or manage.");

    protected override Expression<Func<MapShareEntity, bool>> SamePair(MapShareEntity row) =>
        s => s.MapId == row.MapId && s.GroupId == row.GroupId;
}

/// <summary><c>map_layers</c> (docs/02 §9): changed with edit on the map; a map keeps at least one layer.</summary>
public sealed class MapLayersTable() : SyncTable<MapLayerEntity>("map_layers")
{
    public override IReadOnlyList<ParentRef> Parents { get; } = [new("maps", "mapId", DeletedWithParent: true)];

    public override IReadOnlySet<string> Patchable { get; } = new HashSet<string>(StringComparer.Ordinal) { "name", "sortOrder", "isVisible", "isLocked", "lockedSelectable" };

    protected override MapLayerEntity Create() => new();

    public override IQueryable<MapLayerEntity> Visible(IQueryable<MapLayerEntity> rows, Viewer viewer, AccessService access)
    {
        var maps = access.ReadableMaps(viewer);
        return rows.Where(l => maps.Any(m => m.Id == l.MapId));
    }

    protected override Guid? MapOf(MapLayerEntity row) => row.MapId;

    protected override Task AuthorizeInsertAsync(SyncWrite w, MapLayerEntity row, SyncMutationIn m, CancellationToken ct) =>
        RequireParentMapAsync(w, row.MapId, ItemAccess.Edit, ct);

    protected override Task AuthorizePatchAsync(SyncWrite w, MapLayerEntity row, IReadOnlyCollection<string> keys, CancellationToken ct) =>
        RequireMapAccessAsync(w, row, row.MapId, ItemAccess.Edit, ct);

    protected override async Task AuthorizeDeleteAsync(SyncWrite w, MapLayerEntity row, CancellationToken ct)
    {
        await RequireMapAccessAsync(w, row, row.MapId, ItemAccess.Edit, ct);
        if (!await w.Db.MapLayers.AnyAsync(l => l.MapId == row.MapId && l.Id != row.Id && !l.Deleted, ct))
        {
            throw Invalid("id", "A map keeps at least one layer.", await CurrentAsync(w, row, ct));
        }
    }

    protected override void Validate(MapLayerEntity row, ApiValidator v) =>
        v.Check(!string.IsNullOrWhiteSpace(row.Name) && row.Name.Length <= 100, "name", "1 to 100 characters.")
            .Check(FractionalKey.IsValid(row.SortOrder), "sortOrder", "A fractional index key (docs/02 §10).");
}

/// <summary>
/// <c>map_elements</c> (docs/02 §9): changed with edit on the map. Coordinates finite within ±1,000,000 (x, y rounded to two
/// decimals), sizes above 0; the references fit the kind – an item card names an item the user can read (not on matrix
/// maps, whose cards are computed), a milestone or timeline one of a readable project, a person card a live person (any
/// number of cards; deleting a manual person removes them), an image a file of this map, a video either its upload (a
/// <c>map_video</c> of this map) or a link from a site of <c>Maps:VideoSites</c> (docs/13 §3), its poster a map image of
/// this map; connector ends elements of this map.
/// </summary>
public sealed class MapElementsTable() : SyncTable<MapElementEntity>("map_elements")
{
    public override IReadOnlyList<ParentRef> Parents { get; } =
    [
        new("maps", "mapId", DeletedWithParent: true), new("map_layers", "layerId", DeletedWithParent: true),
        new("items", "itemId", DeletedWithParent: true), new("milestones", "milestoneId", DeletedWithParent: true),
        new("items", "projectId", DeletedWithParent: true), new("files", "fileId", DeletedWithParent: true),
        new("persons", "personId", DeletedWithParent: true),
    ];

    /// <summary>docs/03 §11.5: not the map, the kind or what a card shows.</summary>
    public override IReadOnlySet<string> Patchable { get; } = new HashSet<string>(StringComparer.Ordinal)
    {
        "layerId", "z", "x", "y", "width", "height", "text", "points", "startElementId", "endElementId", "style", "style.*", "config", "config.*",
    };

    public const double Limit = 1_000_000;

    protected override MapElementEntity Create() => new();

    public override IQueryable<MapElementEntity> Visible(IQueryable<MapElementEntity> rows, Viewer viewer, AccessService access)
    {
        var maps = access.ReadableMaps(viewer);
        return rows.Where(e => maps.Any(m => m.Id == e.MapId));
    }

    protected override Guid? MapOf(MapElementEntity row) => row.MapId;

    protected override async Task AuthorizeInsertAsync(SyncWrite w, MapElementEntity row, SyncMutationIn m, CancellationToken ct)
    {
        var map = await RequireParentMapAsync(w, row.MapId, ItemAccess.Edit, ct);
        if (map.Kind == MapKind.Matrix && row.Kind == ElementKind.Item)
        {
            throw Invalid("kind", "Item cards of a matrix map are computed from its matrix.");
        }
        if (row.ItemId is { } item)
        {
            await RequireReadableItemAsync(w, item, "itemId", null, ct);
        }
    }

    private static async Task RequireReadableItemAsync(SyncWrite w, Guid itemId, string key, ItemType? type, CancellationToken ct)
    {
        var item = await w.Db.Items.AsNoTracking().Where(i => i.Id == itemId && !i.Deleted).Select(i => (ItemType?)i.Type).FirstOrDefaultAsync(ct);
        if (item is null || await w.Access.ItemAccessAsync(w.Viewer, itemId, ct) < ItemAccess.Read)
        {
            throw new SyncRejection(SyncCodes.ParentMissing, "The item doesn't exist (or you may not see it).");
        }
        if (type is { } t && item != t)
        {
            throw Invalid(key, $"A {t.ToString().ToLowerInvariant()}.");
        }
    }

    protected override Task PrepareInsertAsync(SyncWrite w, MapElementEntity row, CancellationToken ct)
    {
        Round(row);
        return Task.CompletedTask;
    }

    private static void Round(MapElementEntity row)
    {
        row.X = double.IsFinite(row.X) ? Math.Round(row.X, 2, MidpointRounding.AwayFromZero) : row.X;
        row.Y = double.IsFinite(row.Y) ? Math.Round(row.Y, 2, MidpointRounding.AwayFromZero) : row.Y;
    }

    protected override Task AuthorizePatchAsync(SyncWrite w, MapElementEntity row, IReadOnlyCollection<string> keys, CancellationToken ct) =>
        RequireMapAccessAsync(w, row, row.MapId, ItemAccess.Edit, ct);

    protected override Task AfterPatchAsync(SyncWrite w, MapElementEntity row, IReadOnlyCollection<string> applied, CancellationToken ct)
    {
        Round(row);
        return Task.CompletedTask;
    }

    protected override Task AuthorizeDeleteAsync(SyncWrite w, MapElementEntity row, CancellationToken ct) =>
        RequireMapAccessAsync(w, row, row.MapId, ItemAccess.Edit, ct);

    protected override void Validate(MapElementEntity row, ApiValidator v)
    {
        v.Check(double.IsFinite(row.X) && Math.Abs(row.X) <= Limit && double.IsFinite(row.Y) && Math.Abs(row.Y) <= Limit, "x",
                "Finite, within ±1,000,000.")
            .Check(double.IsFinite(row.Width) && row.Width is > 0 and <= Limit && double.IsFinite(row.Height) && row.Height is > 0 and <= Limit, "width",
                "Above 0, at most 1,000,000.")
            .Check(FractionalKey.IsValid(row.Z), "z", "A fractional index key (docs/02 §10).")
            .Check((row.Kind == ElementKind.Item) == (row.ItemId is not null), "itemId", "Item cards (only) name an item.")
            .Check((row.Kind == ElementKind.Milestone) == (row.MilestoneId is not null), "milestoneId", "Milestone elements (only) name a milestone.")
            .Check((row.Kind == ElementKind.Timeline) == (row.ProjectId is not null), "projectId", "Timelines (only) name a project.")
            .Check((row.Kind == ElementKind.Person) == (row.PersonId is not null), "personId", "Person cards (only) name a person.")
            .Check(row.Kind is ElementKind.Image or ElementKind.File ? row.FileId is not null : row.Kind == ElementKind.Video || row.FileId is null,
                "fileId", "Images and files name a file, videos an upload or a link, other elements no file.")
            .Check(row.Text is null || row.Text.Length <= 10_000, "text", "At most 10,000 characters.")
            .Check(row.Kind == ElementKind.Line ? Points(row.Points) : row.Points is null, "points", "Lines (only): [[x, y], [x, y], …], at least two, finite.")
            .Check(SavedViewsTable.IsObject(row.Style, 10_000), "style", "A JSON object.")
            .Check(row.Config is null || SavedViewsTable.IsObject(row.Config, 10_000), "config", "A JSON object, or none.")
            .Check((row.StartElementId is null && row.EndElementId is null) || row.Kind == ElementKind.Line, "startElementId", "Only lines connect.")
            .Check(row.StartElementId != row.Id && row.EndElementId != row.Id, "startElementId", "Not to itself.");
        if (row.Kind == ElementKind.Video)
        {
            ValidateVideo(row, v);
        }
        if (row.Kind == ElementKind.Icon)
        {
            ValidateIcon(row, v);
        }
        if (row.Kind == ElementKind.File)
        {
            ValidateFile(row, v);
        }
        if (row.Kind == ElementKind.Flag)
        {
            ValidateFlag(row, v);
        }
    }

    /// <summary>
    /// A country flag (doc 32 §10.3): a code of <see cref="FlagCodes"/> in <c>config.flag</c> – the server takes codes, never markup –,
    /// a caption of at most 60 characters, and <c>style.shape</c> <c>rect</c>, <c>rounded</c> or <c>circle</c> if given.
    /// </summary>
    private static void ValidateFlag(MapElementEntity row, ApiValidator v)
    {
        string? flag = null;
        string? shape = null;
        try
        {
            flag = row.Config is { } json && System.Text.Json.Nodes.JsonNode.Parse(json)?["flag"] is System.Text.Json.Nodes.JsonValue value
                && value.TryGetValue<string>(out var text) ? text : null;
            shape = System.Text.Json.Nodes.JsonNode.Parse(row.Style)?["shape"] is System.Text.Json.Nodes.JsonValue s && s.TryGetValue<string>(out var t)
                ? t : null;
        }
        catch (System.Text.Json.JsonException)
        {
            // Not an object: the general check says so.
        }
        v.Check(flag is not null && FlagCodes.All.Contains(flag), "config.flag", "A country's ISO 3166-1 alpha-2 code in lower case, eu or un.")
            .Check(row.Text is null || row.Text.Length <= 60, "text", "A caption of at most 60 characters.")
            .Check(shape is null or "rect" or "rounded" or "circle", "style.shape", "rect, rounded or circle.");
    }

    /// <summary>
    /// A file element's <c>config</c> (doc 21 §5.6): <c>title</c> (at most 300 characters), <c>previewFileId</c> (a map image, or
    /// none), <c>page</c> (the page shown, 1 to <c>pageCount</c>), <c>pageCount</c> (at most 100,000) – all optional.
    /// </summary>
    private static void ValidateFile(MapElementEntity row, ApiValidator v)
    {
        var config = FileConfig.Of(row.Config);
        v.Check(config is { Valid: true }, "config",
            "A file's settings: {title (≤ 300 characters), previewFileId (an id or null), page and pageCount (whole numbers, page within them)}.");
    }

    /// <summary>The members of a file element's <c>config</c> the server checks.</summary>
    private sealed record FileConfig(Guid? PreviewFileId, bool Valid)
    {
        public static FileConfig? Of(string? json)
        {
            if (json is null)
            {
                return new FileConfig(null, true);
            }
            try
            {
                if (System.Text.Json.Nodes.JsonNode.Parse(json) is not System.Text.Json.Nodes.JsonObject o)
                {
                    return null;
                }
                static int? Whole(System.Text.Json.Nodes.JsonNode? n) => n is System.Text.Json.Nodes.JsonValue value && value.TryGetValue<double>(out var d)
                    && d == Math.Floor(d) && d is >= 1 and <= 100_000 ? (int)d : null;
                var preview = o["previewFileId"];
                Guid? previewId = preview is System.Text.Json.Nodes.JsonValue pv && pv.TryGetValue<string>(out var s) && Guid.TryParse(s, out var g) ? g : null;
                var title = o["title"];
                var page = o["page"];
                var count = o["pageCount"];
                var valid = (preview is null || previewId is not null)
                    && (title is null || (title is System.Text.Json.Nodes.JsonValue tv && tv.TryGetValue<string>(out var t) && t.Length <= 300))
                    && (page is null || Whole(page) is not null) && (count is null || Whole(count) is not null)
                    && (page is null || count is null || Whole(page) <= Whole(count));
                return new FileConfig(previewId, valid);
            }
            catch (System.Text.Json.JsonException)
            {
                return null;
            }
        }
    }

    /// <summary>The icons a map takes (doc 21 §7.1): <c>PGPM.WebUI/src/maps/icons.ts</c> draws them.</summary>
    public static readonly IReadOnlySet<string> IconKeys = new HashSet<string>(StringComparer.Ordinal)
    {
        "good", "bad", "to_review", "accepted", "declined", "check", "pending", "happy", "funny", "heart", "laughter",
    };

    /// <summary>An icon (doc 21 §7.4): one of <see cref="IconKeys"/> in <c>config.icon</c>, a caption of at most 60 characters.</summary>
    private static void ValidateIcon(MapElementEntity row, ApiValidator v)
    {
        string? icon = null;
        try
        {
            icon = row.Config is { } json && System.Text.Json.Nodes.JsonNode.Parse(json)?["icon"] is System.Text.Json.Nodes.JsonValue value
                && value.TryGetValue<string>(out var text) ? text : null;
        }
        catch (System.Text.Json.JsonException)
        {
            // Not an object: the general check says so.
        }
        v.Check(icon is not null && IconKeys.Contains(icon), "config.icon", $"One of {string.Join(", ", IconKeys)}.")
            .Check(row.Text is null || row.Text.Length <= 60, "text", "A caption of at most 60 characters.");
    }

    /// <summary>
    /// A video's <c>config</c> (docs/13 §3): <c>source</c> <c>file</c> (with the element's file) or <c>link</c> (with a
    /// <c>url</c>, never both), <c>posterFileId</c> (a map image, or none), <c>durationS</c>, <c>title</c>.
    /// </summary>
    private static void ValidateVideo(MapElementEntity row, ApiValidator v)
    {
        var config = VideoConfig.Of(row.Config);
        if (config is null)
        {
            v.Add("config", "A video's settings: {source, url, posterFileId, durationS, title}.");
            return;
        }
        v.Check(config.Source == (row.FileId is null ? "link" : "file"), "config.source", "file (an upload) or link (a url), as the element is.")
            .Check((row.FileId is null) == (config.Url is not null), "config.url", "An upload or a link, not both.")
            .Check(config.Valid, "config", "posterFileId an id or null, durationS a number of seconds, title at most 300 characters.");
    }

    /// <summary>The members of a video's <c>config</c> the server checks.</summary>
    private sealed record VideoConfig(string? Source, string? Url, Guid? PosterFileId, bool Valid)
    {
        public static VideoConfig? Of(string? json)
        {
            try
            {
                if (json is null || JsonNode.Parse(json) is not JsonObject config)
                {
                    return null;
                }
                static string? Text(JsonNode? node) => node is JsonValue v && v.GetValueKind() == JsonValueKind.String ? v.GetValue<string>() : null;
                var poster = config["posterFileId"];
                var posterId = Guid.TryParse(Text(poster), out var id) ? id : (Guid?)null;
                var duration = config["durationS"];
                var title = config["title"];
                var valid = (poster is null || posterId is not null)
                    && (duration is null || (duration.GetValueKind() == JsonValueKind.Number && duration.GetValue<double>() is >= 0 and <= 1_000_000))
                    && (title is null || Text(title) is { Length: <= 300 });
                return new VideoConfig(Text(config["source"]), Text(config["url"]), posterId, valid);
            }
            catch (Exception e) when (e is JsonException or FormatException or InvalidOperationException)
            {
                return null;
            }
        }
    }

    private static bool Points(string? json)
    {
        try
        {
            return json is { Length: <= 100_000 } && JsonNode.Parse(json) is JsonArray { Count: >= 2 and <= 1000 } points
                && points.All(p => p is JsonArray { Count: 2 } xy && xy.All(c => c?.GetValueKind() == JsonValueKind.Number
                    && double.IsFinite(c.GetValue<double>()) && Math.Abs(c.GetValue<double>()) <= 2 * Limit));
        }
        catch (JsonException)
        {
            return false;
        }
    }

    protected override async Task ValidateAsync(SyncWrite w, MapElementEntity row, IReadOnlyCollection<string>? changed, ApiValidator v, CancellationToken ct)
    {
        bool Changed(string key) => changed is null || changed.Contains(key);
        if (Changed("layerId") && !await w.Db.MapLayers.AnyAsync(l => l.Id == row.LayerId && l.MapId == row.MapId && !l.Deleted, ct))
        {
            v.Add("layerId", "A layer of this map.");
        }
        if (changed is null && row.MilestoneId is { } milestone)
        {
            var project = await w.Db.Milestones.AsNoTracking().Where(m => m.Id == milestone && !m.Deleted).Select(m => (Guid?)m.ItemId).FirstOrDefaultAsync(ct);
            if (project is null || await w.Access.ItemAccessAsync(w.Viewer, project.Value, ct) < ItemAccess.Read)
            {
                v.Add("milestoneId", "A milestone of a project you can read.");
            }
        }
        if (changed is null && row.ProjectId is { } projectId)
        {
            await RequireReadableItemAsync(w, projectId, "projectId", ItemType.Project, ct);
        }
        if (changed is null && row.PersonId is { } personId && !await w.Db.Persons.AnyAsync(p => p.Id == personId && !p.Deleted, ct))
        {
            v.Add("personId", "A person of the directory.");
        }
        var purpose = row.Kind switch
        {
            ElementKind.Video => FilePurpose.MapVideo,
            ElementKind.File => FilePurpose.MapFile,
            _ => FilePurpose.MapImage,
        };
        if (changed is null && row.FileId is { } fileId
            && !await w.Db.Files.AnyAsync(f => f.Id == fileId && f.MapId == row.MapId && !f.Deleted && f.Purpose == purpose, ct))
        {
            v.Add("fileId", purpose switch
            {
                FilePurpose.MapVideo => "A map video of this map.",
                FilePurpose.MapFile => "A map file of this map.",
                _ => "A map image of this map.",
            });
        }
        // doc 21 §5.6: a file's page preview, a map image of the map.
        if (row.Kind == ElementKind.File && (changed is null || changed.Any(k => k == "config" || k.StartsWith("config.", StringComparison.Ordinal)))
            && FileConfig.Of(row.Config) is { PreviewFileId: { } previewId }
            && !await w.Db.Files.AnyAsync(f => f.Id == previewId && f.MapId == row.MapId && !f.Deleted && f.Purpose == FilePurpose.MapImage, ct))
        {
            v.Add("config.previewFileId", "A map image of this map.");
        }
        if (row.Kind == ElementKind.Video && (changed is null || changed.Any(k => k == "config" || k.StartsWith("config.", StringComparison.Ordinal)))
            && VideoConfig.Of(row.Config) is { } video)
        {
            if (video.Url is { } url && !w.Services.GetRequiredService<VideoSiteList>().Allows(url))
            {
                v.Add("config.url", "An https link of a video site PGPM plays (Maps:VideoSites), at most 2,000 characters.");
            }
            if (video.PosterFileId is { } poster
                && !await w.Db.Files.AnyAsync(f => f.Id == poster && f.MapId == row.MapId && !f.Deleted && f.Purpose == FilePurpose.MapImage, ct))
            {
                v.Add("config.posterFileId", "A map image of this map.");
            }
        }
        foreach (var (key, end) in new[] { ("startElementId", row.StartElementId), ("endElementId", row.EndElementId) })
        {
            if (end is { } id && Changed(key) && !await w.Db.MapElements.AnyAsync(e => e.Id == id && e.MapId == row.MapId && !e.Deleted, ct))
            {
                v.Add(key, "An element of this map.");
            }
        }
    }
}
