using Microsoft.EntityFrameworkCore;
using System.Text.Json.Nodes;
using PGPM.Auth;
using PGPM.Config;
using PGPM.Files;
using PGPM.Items;
using PGPM.Maps;
using PGPM.Persons;
using PGPM.Reports;
using PGPM.Settings;
using PGPM.Sharing;

namespace PGPM.Sync;

/// <summary>
/// <c>groups</c> (docs/02 §3) [S, ro]: names, descriptions and the preselect flag and inherited shares for the share picker, written by the admin
/// endpoints only; never the normalized name, the Entra app role or the clearance (docs/14 §3), only whether an app role
/// manages the members (<c>managedByEntra</c>, the picker's <i>Microsoft</i> tag, docs/12 §3.1). Deleted groups stay as
/// tombstones.
/// </summary>
public sealed class GroupsTable() : SyncTable<GroupEntity>("groups")
{
    public override bool ReadOnly => true;

    public override bool History => false;

    public override IReadOnlySet<string> Hidden { get; } = new HashSet<string>(StringComparer.Ordinal) { "normalizedName", "entraAppRole", "clearance" };

    protected override GroupEntity Create() => new() { Name = "", NormalizedName = "" };

    public override IQueryable<GroupEntity> Visible(IQueryable<GroupEntity> rows, Viewer viewer, AccessService access) => rows;

    protected override async Task AddComputedAsync(PullScope scope, IReadOnlyList<(GroupEntity Row, JsonObject Wire)> rows, CancellationToken ct)
    {
        var ids = rows.Select(r => r.Row.Id).ToList();
        var rules = (await scope.Db.DefaultShares.Where(s => ids.Contains(s.GroupId)).ToListAsync(ct)).ToLookup(s => s.GroupId);
        foreach (var (row, wire) in rows)
        {
            wire["defaultShares"] = new JsonObject(rules[row.Id].Select(s =>
                KeyValuePair.Create<string, JsonNode?>(s.Area.ToString(), JsonValue.Create(Data.EnumText.Of(s.Access)))));
            wire["managedByEntra"] = row.EntraAppRole is not null;
        }
    }
}

/// <summary>
/// Every synced table, in dependency order: parents before children (a restore un-deletes in this order, a purge deletes
/// in the reverse). The pull reads them all, and a test asserts that every <see cref="ISyncedEntity"/> is here (PLM
/// pitfall: a table missing from the cursor). The wire lists the tables of a page in this order.
/// </summary>
public static class SyncTables
{
    public static readonly IReadOnlyList<SyncTable> All =
    [
        new GroupsTable(),
        new PersonsTable(),
        // Configuration (docs/02 §7) [S, ro], saved views [S].
        new StatusesTable(),
        new SectionsTable(),
        new FieldDefinitionsTable(),
        new ProjectTemplatesTable(),
        new TemplateStatusesTable(),
        new TemplateSectionsTable(),
        new TemplateFieldDefaultsTable(),
        new TemplateMilestonesTable(),
        new AssignmentRolesTable(),
        new ReportTypesTable(),
        // The instance's settings (doc 21 §2.8): the Dashboard's boxes, the logo.
        new AppSettingsTable(),
        // Initiative forms (doc 20 §6.9): before the items that name them.
        new Initiatives.InitiativeFormsTable(),
        new Initiatives.InitiativeFormFieldsTable(),
        new Initiatives.InitiativeFormSharesTable(),
        new Initiatives.InitiativeFormGroupsTable(),
        new SavedViewsTable(),
        // Items and what hangs below them (docs/02 §6–§8).
        new ItemsTable(),
        new ItemSharesTable(),
        new MapsTable(),
        new MapSharesTable(),
        // Apps (docs/25 §7.1).
        new Apps.AppsTable(),
        new Apps.AppSharesTable(),
        // An app's storage (docs/29 §4.1): below its app.
        new Apps.AppRecordsTable(),
        // Status reports (doc 16) before files: a report's files hang below it.
        new StatusReportsTable(),
        // Comments (doc 32 §4): below an item, with a level of their own.
        new Comments.CommentsTable(),
        new FilesTable(),
        new ItemSectionsTable(),
        new FieldValuesTable(),
        // Form requests (doc 17): below an item, naming a section and a person.
        new Requests.FormRequestsTable(),
        new MilestonesTable(),
        new DodItemsTable(),
        new AssignmentsTable(),
        new ItemLinksTable(),
        // Maps (docs/02 §9).
        new MapLayersTable(),
        new MapElementsTable(),
        new UserSettingsTable(),
    ];

    private static readonly Dictionary<string, SyncTable> ByName = All.ToDictionary(t => t.Name, StringComparer.Ordinal);

    private static readonly Dictionary<Type, SyncTable> ByEntity = All.ToDictionary(t => t.EntityType);

    public static SyncTable? Find(string name) => ByName.GetValueOrDefault(name);

    public static SyncTable Get(string name) => ByName[name];

    public static SyncTable? ByType(Type type) => ByEntity.GetValueOrDefault(type);

    /// <summary>The tables with a parent link to <paramref name="table"/>, and the link.</summary>
    public static IEnumerable<(SyncTable Child, ParentRef Parent)> ChildrenOf(string table) =>
        All.SelectMany(t => t.Parents.Where(p => p.Table == table).Select(p => (t, p)));
}
