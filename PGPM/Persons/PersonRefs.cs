using System.Text;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.ChangeTracking;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Npgsql;
using PGPM.Data;
using PGPM.Items;
using PGPM.Maps;
using PGPM.Sharing;
using PGPM.Sync;

namespace PGPM.Persons;

/// <summary>
/// Which persons a user's device holds (docs/18 §3.1, §5): those a <c>person_refs</c> row makes visible to the user. The
/// predicates are <see cref="AccessService"/>'s – readable items and maps, visible sections –, so whatever widens or narrows
/// them (levels, roles) applies to persons too. Pull, live feed, reconcile and the directory endpoints all ask this.
/// </summary>
public static class PersonRefs
{
    /// <summary>
    /// <paramref name="persons"/> filtered to those the user may have on the device (tombstones included): a <c>self</c> ref of
    /// the user, a ref of a live item the user may read (a section's only with the section visible), or of a live map the user
    /// may read. Admins by the same rule: they read more items, not the whole directory. Three <c>EXISTS</c>, each an index
    /// probe by person: one with the three reasons OR-ed made PostgreSQL hash every readable item first.
    /// </summary>
    public static IQueryable<PersonEntity> Visible(IQueryable<PersonEntity> persons, Viewer viewer, AccessService access)
    {
        var db = access.Db;
        var me = viewer.UserId;
        var items = access.ReadableItems(viewer).Where(i => !i.Deleted);
        var maps = access.ReadableMaps(viewer).Where(m => !m.Deleted);
        var sections = access.VisibleSections(db.Sections, viewer);
        var clearance = viewer.Clearance;
        return persons.Where(p => db.PersonRefs.Any(r => r.PersonId == p.Id && r.UserId == me)
            || db.PersonRefs.Any(r => r.PersonId == p.Id && r.ItemId != null && r.Level <= clearance && items.Any(i => i.Id == r.ItemId)
                && (r.SectionId == null || sections.Any(s => s.Id == r.SectionId)))
            || db.PersonRefs.Any(r => r.PersonId == p.Id && r.MapId != null && maps.Any(m => m.Id == r.MapId)));
    }

    /// <summary>
    /// No JIT for the rest of the transaction: <see cref="Visible"/> probes are cheap per person, but for a directory of
    /// thousands the planner's estimate passes <c>jit_above_cost</c>, and compiling took ten times the query (docs/18 §8).
    /// </summary>
    public static Task WithoutJitAsync(PgpmDbContext db, CancellationToken ct) =>
        db.Database.CurrentTransaction is null ? Task.CompletedTask : db.Database.ExecuteSqlRawAsync("SET LOCAL jit = off", ct);
}

/// <summary>What one save changed that <c>person_refs</c> follow, collected before it and applied after it (docs/18 §4).</summary>
internal sealed class PersonRefChanges
{
    /// <summary>Items whose assignments (on the item or a milestone) changed: their <c>assigned</c> refs are recomputed.</summary>
    public HashSet<Guid> AssignedItems { get; } = [];

    /// <summary>Items whose field values changed: their <c>field</c> refs are recomputed.</summary>
    public HashSet<Guid> FieldItems { get; } = [];

    /// <summary>Maps whose person cards changed: their <c>map</c> refs are recomputed.</summary>
    public HashSet<Guid> CardMaps { get; } = [];

    public HashSet<Guid> OwnedItems { get; } = [];

    public HashSet<Guid> OwnedMaps { get; } = [];

    /// <summary>
    /// Who changed a row of which item or map (in which section, or of which field: its section), at which level: a comment's or a
    /// status report's own (doc 32 §4.2 #6), 1 for every other row.
    /// </summary>
    public HashSet<(Guid User, Guid? Item, Guid? Map, Guid? Section, Guid? Field, short Level)> Authors { get; } = [];

    /// <summary>A manual person and the user who created it.</summary>
    public HashSet<(Guid Person, Guid User)> Created { get; } = [];

    /// <summary>A person that became a user's.</summary>
    public HashSet<(Guid Person, Guid User)> Linked { get; } = [];

    public bool IsEmpty => AssignedItems.Count + FieldItems.Count + CardMaps.Count + OwnedItems.Count + OwnedMaps.Count + Authors.Count
        + Created.Count + Linked.Count == 0;

    public PersonRefChanges TakeAll()
    {
        var copy = new PersonRefChanges();
        copy.AssignedItems.UnionWith(AssignedItems);
        copy.FieldItems.UnionWith(FieldItems);
        copy.CardMaps.UnionWith(CardMaps);
        copy.OwnedItems.UnionWith(OwnedItems);
        copy.OwnedMaps.UnionWith(OwnedMaps);
        copy.Authors.UnionWith(Authors);
        copy.Created.UnionWith(Created);
        copy.Linked.UnionWith(Linked);
        Clear();
        return copy;
    }

    public void Clear()
    {
        AssignedItems.Clear();
        FieldItems.Clear();
        CardMaps.Clear();
        OwnedItems.Clear();
        OwnedMaps.Clear();
        Authors.Clear();
        Created.Clear();
        Linked.Clear();
    }
}

/// <summary>
/// Keeps <c>person_refs</c> up to date on every write of synced rows (docs/18 §4), whatever wrote them – the sync push, the
/// sharing and owner endpoints, restore, MCP, the directory job, a sign-in –: before a <c>SaveChanges</c> it notes what the
/// added, modified and removed rows touch, after it (in the save's transaction) it recomputes the refs of those items and maps
/// from their rows, in one batch of statements.
/// <list type="bullet">
/// <item><c>assigned</c>, <c>field</c>, <c>map</c>, <c>owner</c>: recomputed per item or map, so a ref goes with its last
///   source (an assignment removed, a value cleared, a card deleted, the owner changed).</item>
/// <item><c>author</c>: the changing user's person, once per item or map (and section); never removed.</item>
/// <item><c>self</c>: a person that becomes a user's, and a manual person for the user who created it. A person that becomes a
///   user's also takes over the owner refs of the user's items and maps, and the author refs of the user's earlier persons.</item>
/// </list>
/// Bulk statements (re-stamp, purge) change no source: a purge's cascade removes the refs of what it deletes.
/// </summary>
public sealed class PersonRefsInterceptor : SaveChangesInterceptor
{
    public static readonly PersonRefsInterceptor Instance = new();

    private PersonRefsInterceptor()
    {
    }

    public override InterceptionResult<int> SavingChanges(DbContextEventData eventData, InterceptionResult<int> result)
    {
        Collect(eventData.Context);
        return result;
    }

    public override ValueTask<InterceptionResult<int>> SavingChangesAsync(DbContextEventData eventData, InterceptionResult<int> result,
        CancellationToken cancellationToken = default)
    {
        Collect(eventData.Context);
        return ValueTask.FromResult(result);
    }

    public override int SavedChanges(SaveChangesCompletedEventData eventData, int result)
    {
        if (eventData.Context is PgpmDbContext db && Batch(db) is { } batch)
        {
            db.Database.ExecuteSqlRaw(batch.Sql, batch.Parameters);
        }
        return result;
    }

    public override async ValueTask<int> SavedChangesAsync(SaveChangesCompletedEventData eventData, int result, CancellationToken cancellationToken = default)
    {
        if (eventData.Context is PgpmDbContext db && Batch(db) is { } batch)
        {
            await db.Database.ExecuteSqlRawAsync(batch.Sql, batch.Parameters, cancellationToken);
        }
        return result;
    }

    public override void SaveChangesFailed(DbContextErrorEventData eventData) => (eventData.Context as PgpmDbContext)?.PersonRefChanges.Clear();

    public override Task SaveChangesFailedAsync(DbContextErrorEventData eventData, CancellationToken cancellationToken = default)
    {
        (eventData.Context as PgpmDbContext)?.PersonRefChanges.Clear();
        return Task.CompletedTask;
    }

    private static void Collect(DbContext? context)
    {
        if (context is not PgpmDbContext db)
        {
            return;
        }
        db.ChangeTracker.DetectChanges();
        var changes = db.PersonRefChanges;
        var who = ChangeContext.Current.UserId;
        foreach (var entry in db.ChangeTracker.Entries<ISyncedEntity>())
        {
            if (entry.State is not (EntityState.Added or EntityState.Modified or EntityState.Deleted)
                || SyncTables.ByType(entry.Entity.GetType()) is not { } table)
            {
                continue;
            }
            var added = entry.State == EntityState.Added;
            var itemId = table.ItemIdOf(db, entry.Entity);
            var mapId = table.MapIdOf(db, entry.Entity);
            switch (entry.Entity)
            {
                case AssignmentEntity when itemId is { } item:
                    changes.AssignedItems.Add(item);
                    break;
                case FieldValueEntity value when added || entry.State == EntityState.Deleted || Changed(entry, nameof(FieldValueEntity.Value))
                    || Changed(entry, nameof(ISyncedEntity.Deleted)):
                    changes.FieldItems.Add(value.ItemId);
                    break;
                case MapElementEntity element when element.PersonId is not null || Original(entry, nameof(MapElementEntity.PersonId)) is not null:
                    changes.CardMaps.Add(element.MapId);
                    break;
                case ItemEntity item when added || Changed(entry, nameof(ItemEntity.OwnerUserId)):
                    changes.OwnedItems.Add(item.Id);
                    break;
                case MapEntity map when added || Changed(entry, nameof(MapEntity.OwnerUserId)):
                    changes.OwnedMaps.Add(map.Id);
                    break;
                case PersonEntity { UserId: { } user } person when added || Changed(entry, nameof(PersonEntity.UserId)):
                    changes.Linked.Add((person.Id, user));
                    break;
                case PersonEntity { UserId: null, Source: PersonSource.Manual } person when added && who is { } creator:
                    changes.Created.Add((person.Id, creator));
                    break;
            }
            var level = LevelOf(entry.Entity);
            if (who is { } author && entry.State != EntityState.Deleted && (itemId is not null || mapId is not null))
            {
                // A form request (doc 17) is seen with its section, as the section's values.
                changes.Authors.Add((author, itemId, mapId, (entry.Entity as ItemSectionEntity)?.SectionId ?? (entry.Entity as Requests.FormRequestEntity)?.SectionId,
                    (entry.Entity as FieldValueEntity)?.FieldId, level));
            }
            // doc 32 §4.2 #6: a level lowered by someone else (a manager's report) makes its author visible at the new level too.
            if (entry.Entity is Comments.CommentEntity or Reports.StatusReportEntity && entry.State == EntityState.Modified
                && entry.Entity.CreatedBy is { } rowAuthor && itemId is not null && Changed(entry, "Level"))
            {
                changes.Authors.Add((rowAuthor, itemId, null, null, null, level));
            }
        }
    }

    /// <summary>The level of a row that has one of its own (doc 32 §4.2 #6): seen only by those cleared for it; 1 otherwise.</summary>
    private static short LevelOf(ISyncedEntity entity) => entity switch
    {
        Comments.CommentEntity c => c.Level,
        Reports.StatusReportEntity r => r.Level,
        _ => Confidentiality.Normal,
    };

    private static bool Changed(EntityEntry<ISyncedEntity> entry, string property) =>
        entry.State == EntityState.Modified && entry.Property(property) is { IsModified: true } p && !Equals(p.OriginalValue, p.CurrentValue);

    private static object? Original(EntityEntry<ISyncedEntity> entry, string property) =>
        entry.State == EntityState.Added ? null : entry.Property(property).OriginalValue;

    private sealed record SqlBatch(string Sql, NpgsqlParameter[] Parameters);

    /// <summary>The statements for what the save changed (each only when needed); null when nothing.</summary>
    private static SqlBatch? Batch(PgpmDbContext db)
    {
        if (db.PersonRefChanges.IsEmpty)
        {
            return null;
        }
        var c = db.PersonRefChanges.TakeAll();
        var sql = new StringBuilder();
        var parameters = new List<NpgsqlParameter>();
        void Add(string statement, params (string Name, object Value)[] values)
        {
            sql.Append(statement).Append(";\n");
            parameters.AddRange(values.Select(v => new NpgsqlParameter(v.Name, v.Value)));
        }
        // A person that became a user's is that user's own (self), and the person of their items' and maps' owner refs.
        var linkedUsers = c.Linked.Select(l => l.User).Distinct().ToArray();
        var selves = c.Linked.Concat(c.Created).ToList();
        if (selves.Count > 0)
        {
            Add(SelfSql, ("s_persons", selves.Select(s => s.Person).ToArray()), ("s_users", selves.Select(s => s.User).ToArray()));
        }
        if (c.Linked.Count > 0)
        {
            Add(LinkedAuthorsSql, ("l_persons", c.Linked.Select(l => l.Person).ToArray()), ("l_users", c.Linked.Select(l => l.User).ToArray()));
        }
        if (c.AssignedItems.Count > 0)
        {
            Add(AssignedSql, ("a_items", c.AssignedItems.ToArray()));
        }
        if (c.FieldItems.Count > 0)
        {
            Add(FieldSql, ("f_items", c.FieldItems.ToArray()));
        }
        if (c.CardMaps.Count > 0)
        {
            Add(MapSql, ("m_maps", c.CardMaps.ToArray()));
        }
        if (c.OwnedItems.Count > 0 || linkedUsers.Length > 0)
        {
            Add(ItemOwnerSql, ("oi_items", c.OwnedItems.ToArray()), ("oi_users", linkedUsers));
        }
        if (c.OwnedMaps.Count > 0 || linkedUsers.Length > 0)
        {
            Add(MapOwnerSql, ("om_maps", c.OwnedMaps.ToArray()), ("om_users", linkedUsers));
        }
        if (c.Authors.Count > 0)
        {
            var authors = c.Authors.ToList();
            Add(AuthorSql, ("w_users", authors.Select(a => a.User).ToArray()), ("w_items", authors.Select(a => a.Item).ToArray()),
                ("w_maps", authors.Select(a => a.Map).ToArray()), ("w_sections", authors.Select(a => a.Section).ToArray()),
                ("w_fields", authors.Select(a => a.Field).ToArray()), ("w_levels", authors.Select(a => a.Level).ToArray()));
        }
        return new SqlBatch(sql.ToString(), [.. parameters]);
    }

    // The statements: each recomputes one kind for the items or maps it is given – the refs without a source go, the missing
    // ones come (ON CONFLICT: the unique row per reason). The migration's backfill computes the same for every row.

    private const string SelfSql = """
        INSERT INTO person_refs (id, person_id, kind, user_id)
        SELECT uuidv7(), s.person_id, 'self', s.user_id FROM unnest(@s_persons, @s_users) AS s(person_id, user_id)
        WHERE EXISTS (SELECT 1 FROM persons p WHERE p.id = s.person_id) AND EXISTS (SELECT 1 FROM users u WHERE u.id = s.user_id)
        ON CONFLICT DO NOTHING
        """;

    /// <summary>The user's earlier persons (their <c>self</c> refs for the user) hand their author refs on to the new one.</summary>
    private const string LinkedAuthorsSql = """
        INSERT INTO person_refs (id, person_id, kind, item_id, map_id, section_id, level)
        SELECT uuidv7(), l.person_id, 'author', r.item_id, r.map_id, r.section_id, r.level
        FROM unnest(@l_persons, @l_users) AS l(person_id, user_id)
        JOIN person_refs s ON s.kind = 'self' AND s.user_id = l.user_id AND s.person_id <> l.person_id
        JOIN person_refs r ON r.kind = 'author' AND r.person_id = s.person_id
        WHERE EXISTS (SELECT 1 FROM persons p WHERE p.id = l.person_id)
        ON CONFLICT DO NOTHING
        """;

    private const string AssignedSql = """
        WITH src AS (
            SELECT DISTINCT a.person_id, COALESCE(a.item_id, m.item_id) AS item_id
            FROM assignments a LEFT JOIN milestones m ON m.id = a.milestone_id
            WHERE NOT a.deleted AND (a.item_id = ANY(@a_items) OR (m.item_id = ANY(@a_items) AND NOT m.deleted))
        ), gone AS (
            DELETE FROM person_refs r WHERE r.kind = 'assigned' AND r.item_id = ANY(@a_items)
            AND NOT EXISTS (SELECT 1 FROM src WHERE src.person_id = r.person_id AND src.item_id = r.item_id)
        )
        INSERT INTO person_refs (id, person_id, kind, item_id)
        SELECT uuidv7(), person_id, 'assigned', item_id FROM src
        ON CONFLICT DO NOTHING
        """;

    /// <summary>A person field's value is a list of person ids (docs/02 §7.5); the ref is visible with the field's section.</summary>
    private const string FieldSql = """
        WITH src AS (
            SELECT DISTINCT p.id AS person_id, v.item_id, d.section_id
            FROM field_values v
            JOIN field_definitions d ON d.id = v.field_id AND d.type = 'person'
            CROSS JOIN LATERAL jsonb_array_elements_text(CASE WHEN jsonb_typeof(v.value) = 'array' THEN v.value ELSE '[]'::jsonb END) AS e(value)
            JOIN persons p ON p.id = CASE WHEN pg_input_is_valid(e.value, 'uuid') THEN e.value::uuid END
            WHERE NOT v.deleted AND v.item_id = ANY(@f_items)
        ), gone AS (
            DELETE FROM person_refs r WHERE r.kind = 'field' AND r.item_id = ANY(@f_items)
            AND NOT EXISTS (SELECT 1 FROM src WHERE src.person_id = r.person_id AND src.item_id = r.item_id AND src.section_id = r.section_id)
        )
        INSERT INTO person_refs (id, person_id, kind, item_id, section_id)
        SELECT uuidv7(), person_id, 'field', item_id, section_id FROM src
        ON CONFLICT DO NOTHING
        """;

    private const string MapSql = """
        WITH src AS (
            SELECT DISTINCT e.person_id, e.map_id FROM map_elements e
            WHERE NOT e.deleted AND e.person_id IS NOT NULL AND e.map_id = ANY(@m_maps)
        ), gone AS (
            DELETE FROM person_refs r WHERE r.kind = 'map' AND r.map_id = ANY(@m_maps)
            AND NOT EXISTS (SELECT 1 FROM src WHERE src.person_id = r.person_id AND src.map_id = r.map_id)
        )
        INSERT INTO person_refs (id, person_id, kind, map_id)
        SELECT uuidv7(), person_id, 'map', map_id FROM src
        ON CONFLICT DO NOTHING
        """;

    /// <summary>The owner's person (the user's), for the given items and every item of the given users.</summary>
    private const string ItemOwnerSql = """
        WITH scope AS (
            SELECT id, owner_user_id FROM items WHERE id = ANY(@oi_items) OR owner_user_id = ANY(@oi_users)
        ), src AS (
            SELECT p.id AS person_id, s.id AS item_id FROM scope s JOIN persons p ON p.user_id = s.owner_user_id
        ), gone AS (
            DELETE FROM person_refs r WHERE r.kind = 'owner' AND r.item_id IN (SELECT id FROM scope)
            AND NOT EXISTS (SELECT 1 FROM src WHERE src.person_id = r.person_id AND src.item_id = r.item_id)
        )
        INSERT INTO person_refs (id, person_id, kind, item_id)
        SELECT uuidv7(), person_id, 'owner', item_id FROM src
        ON CONFLICT DO NOTHING
        """;

    private const string MapOwnerSql = """
        WITH scope AS (
            SELECT id, owner_user_id FROM maps WHERE id = ANY(@om_maps) OR owner_user_id = ANY(@om_users)
        ), src AS (
            SELECT p.id AS person_id, s.id AS map_id FROM scope s JOIN persons p ON p.user_id = s.owner_user_id
        ), gone AS (
            DELETE FROM person_refs r WHERE r.kind = 'owner' AND r.map_id IN (SELECT id FROM scope)
            AND NOT EXISTS (SELECT 1 FROM src WHERE src.person_id = r.person_id AND src.map_id = r.map_id)
        )
        INSERT INTO person_refs (id, person_id, kind, map_id)
        SELECT uuidv7(), person_id, 'owner', map_id FROM src
        ON CONFLICT DO NOTHING
        """;

    /// <summary>The changing user's person; a field value's ref is its field's section's.</summary>
    private const string AuthorSql = """
        INSERT INTO person_refs (id, person_id, kind, item_id, map_id, section_id, level)
        SELECT uuidv7(), p.id, 'author', a.item_id, a.map_id, COALESCE(a.section_id, d.section_id), a.level
        FROM unnest(@w_users, @w_items, @w_maps, @w_sections, @w_fields, @w_levels) AS a(user_id, item_id, map_id, section_id, field_id, level)
        JOIN persons p ON p.user_id = a.user_id
        LEFT JOIN field_definitions d ON d.id = a.field_id
        WHERE (a.item_id IS NULL OR EXISTS (SELECT 1 FROM items i WHERE i.id = a.item_id))
            AND (a.map_id IS NULL OR EXISTS (SELECT 1 FROM maps m WHERE m.id = a.map_id))
        ON CONFLICT DO NOTHING
        """;
}
