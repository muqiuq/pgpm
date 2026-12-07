using System.Security.Claims;

namespace PGPM.Auth.Rights;

/// <summary>
/// The feature rights a group can grant. Manage All also grants object management on every object of the selected type.
/// Initiative Triage allows status changes and conversion on editable initiatives. Only admins manage users and groups.
/// <i>Persons: View</i> (doc 22) browses the directory – the Persons page, a person's page –; picking a person searches all of
/// it without a right. <i>Recent changes: View</i> (doc 31) lists, on the Dashboard and through MCP, which readable items and
/// maps others changed lately – who and when, never what.
/// </summary>
public enum Area { Notes, Ideas, Leads, Projects, Initiatives, Tasks, Meetings, Maps, History, RecentChanges, Persons, Configuration, Directory, Mcp, AuditLog, System, Ai, Apps, AppWrites }

/// <summary>
/// The levels, by name. Each area has its own ordered list of them (<see cref="RightsCatalog"/>); a level includes the
/// ones before it in its area's list. <see cref="None"/> only appears in requests: "nothing in this area".
/// </summary>
public enum Level { None, Create, Edit, Use, View, Manage, Triage, ManageAll }

/// <summary>An area, its levels in order, and what each allows (the text of docs/03 §6.2, for the group page and Your access).</summary>
public sealed record AreaInfo(Area Area, string Label, IReadOnlyList<(Level Level, string Allows)> Levels)
{
    /// <summary>1 for the first level, 0 for None or a level the area doesn't have.</summary>
    public int Rank(Level level) => Levels.Select((l, i) => (l.Level, i)).Where(x => x.Level == level).Select(x => x.i + 1).FirstOrDefault();
}

/// <summary>The fixed areas and levels of docs/03 §6.2 (PNMTD's model: one level per area, higher includes lower).</summary>
public static class RightsCatalog
{
    public static readonly IReadOnlyList<AreaInfo> Areas =
    [
        new(Area.Notes, "Notes", [(Level.Create, "Create notes (and become their owner)."), (Level.ManageAll, "Create and manage every note.")]),
        new(Area.Ideas, "Ideas", [(Level.Create, "Create ideas (and become their owner)."), (Level.ManageAll, "Create and manage every idea.")]),
        new(Area.Leads, "Leads", [(Level.Create, "Create leads (and become their owner)."), (Level.ManageAll, "Create and manage every lead.")]),
        new(Area.Projects, "Projects", [(Level.Create, "Create projects (and become their owner); converting an idea or a lead into a project."), (Level.ManageAll, "Create and manage every project.")]),
        new(Area.Initiatives, "Initiatives", [
            (Level.Create, "Submit initiatives with the forms available to one (and become their owner)."),
            (Level.Triage, "Create, plus triage: set the status of the initiatives one may edit, and convert them."),
            (Level.ManageAll, "Create, triage and manage every initiative.")]),
        // doc 32 §7: tasks below items need edit access there; standalone ones this right.
        new(Area.Tasks, "Tasks", [(Level.Create, "Create standalone tasks (and become their owner)."), (Level.ManageAll, "Create and manage every task.")]),
        // doc 32 §9: meeting notes below items need edit access there; standalone ones this right.
        new(Area.Meetings, "Meeting notes", [
            (Level.Create, "Create standalone meeting notes (and become their owner)."), (Level.ManageAll, "Create and manage every meeting note.")]),
        new(Area.Maps, "Maps", [(Level.Create, "Create maps (and become their owner)."), (Level.ManageAll, "Create and manage every map.")]),
        new(Area.History, "History", [(Level.View, "The History of the items one can read: who changed what, when.")]),
        new(Area.RecentChanges, "Recent changes", [
            (Level.View, "The Dashboard's Recent changes and MCP's list_recent_changes: who changed which of the items and maps one can read in the last 14 days, without what they changed.")]),
        new(Area.Persons, "Persons", [
            (Level.View, "The directory: the Persons page with its list and filters, and a person's page. Picking a person searches all persons without it."),
            (Level.Edit, "View, plus creating and editing manual persons, and notes on persons.")]),
        new(Area.Configuration, "Configuration", [
            (Level.Manage, "Statuses, assignment roles, report types, sections, fields, project templates, initiative forms, map templates, shared saved views and configuration packages.")]),
        new(Area.Directory, "Directory", [(Level.Manage, "The Microsoft integration's settings, and running the directory sync now.")]),
        new(Area.Mcp, "MCP", [
            (Level.Use, "Own MCP tokens for AI assistants."),
            (Level.View, "Use, plus the MCP log of all users."),
            (Level.Manage, "View, plus switching off other users' tokens.")]),
        new(Area.AuditLog, "Audit log", [(Level.View, "Administration → Audit log.")]),
        new(Area.System, "System", [(Level.View, "Sync clients, live connections, storage and versions.")]),
        // docs/25 §4.6, §7.1, §8.2: the AI, apps, and apps that write.
        new(Area.Ai, "AI", [
            (Level.Use, "Chatting with the AI on apps one may edit; AI questions inside apps."),
            (Level.View, "Use, plus Administration → AI: the request log with what was sent and answered, the runs, spending, settings and models."),
            (Level.Manage, "View, plus editing the models, testing them, and stopping other users' runs.")]),
        new(Area.Apps, "Apps", [(Level.Create, "Create apps (and become their owner).")]),
        new(Area.AppWrites, "Apps that write", [
            (Level.Use, "Opening and using apps that write: what they propose is applied, after confirming, with one's own access."),
            (Level.Create, "Use, plus switching Write on for apps one manages, and changing the code of apps that write.")]),
    ];

    private static readonly Dictionary<Area, AreaInfo> ByArea = Areas.ToDictionary(a => a.Area);

    public static AreaInfo Of(Area area) => ByArea[area];

    /// <summary>"Projects:Create" → (Projects, Create), if the area has the level.</summary>
    public static bool TryParse(string? value, out Area area, out Level level)
    {
        area = default;
        level = Level.None;
        var parts = value?.Split(':');
        return parts is [var a, var l] && Enum.TryParse(a, out area) && Enum.IsDefined(area) && Enum.TryParse(l, out level)
            && Of(area).Rank(level) > 0;
    }

    public static string Name(Area area, Level level) => $"{area}:{level}";
}

/// <summary>
/// What a signed-in user may do: the admin flag, or the highest level their groups give per area. Read per request from
/// the session's claims (<see cref="SessionClaims.Admin"/>, <see cref="SessionClaims.Right"/>), never from the cookie.
/// </summary>
public sealed record UserRights(bool IsAdmin, IReadOnlyDictionary<Area, Level> Levels)
{
    public static readonly UserRights None = new(false, new Dictionary<Area, Level>());

    public bool Has(Area area, Level level)
    {
        if (IsAdmin)
        {
            return true;
        }
        var info = RightsCatalog.Of(area);
        return Levels.TryGetValue(area, out var held) && info.Rank(level) > 0 && info.Rank(held) >= info.Rank(level);
    }

    /// <summary>Several groups' levels together: the highest per area.</summary>
    public static IReadOnlyDictionary<Area, Level> Combine(IEnumerable<(Area Area, Level Level)> levels)
    {
        var result = new Dictionary<Area, Level>();
        foreach (var (area, level) in levels)
        {
            var info = RightsCatalog.Of(area);
            if (info.Rank(level) > 0 && (!result.TryGetValue(area, out var held) || info.Rank(level) > info.Rank(held)))
            {
                result[area] = level;
            }
        }
        return result;
    }

    public static UserRights Of(ClaimsPrincipal principal)
    {
        if (principal.Identity?.IsAuthenticated != true)
        {
            return None;
        }
        var levels = Combine(principal.FindAll(SessionClaims.Right)
            .Select(c => RightsCatalog.TryParse(c.Value, out var a, out var l) ? (a, l) : (Area.Notes, Level.None)));
        return new UserRights(principal.HasClaim(SessionClaims.Admin, "true"), levels);
    }

    /// <summary>The claims a request carries for these rights.</summary>
    public IEnumerable<Claim> Claims() =>
        (IsAdmin ? [new Claim(SessionClaims.Admin, "true")] : Array.Empty<Claim>())
        .Concat(Levels.Select(kv => new Claim(SessionClaims.Right, RightsCatalog.Name(kv.Key, kv.Value))));
}

public static class RightsExtensions
{
    public static UserRights Rights(this ClaimsPrincipal principal) => UserRights.Of(principal);

    /// <summary>A check the attributes can't express (docs/03 §6.1): <c>if (!User.Has(Area.Projects, Level.Create)) throw ApiException.MissingRight(…)</c>.</summary>
    public static bool Has(this ClaimsPrincipal principal, Area area, Level level) => UserRights.Of(principal).Has(area, level);

    public static bool IsAdmin(this ClaimsPrincipal principal) => principal.HasClaim(SessionClaims.Admin, "true");
}
