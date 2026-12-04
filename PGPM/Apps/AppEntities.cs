using System.Text.Json.Serialization;
using PGPM.Audit;
using PGPM.Items;
using PGPM.Sync;

namespace PGPM.Apps;

/// <summary>How an app's code last changed (docs/25 §7.1, <c>apps.code_changed_via</c>), and a version's source.</summary>
public enum AppChangeVia
{
    [JsonStringEnumMemberName("ui")] Ui,
    [JsonStringEnumMemberName("ai")] Ai,
    [JsonStringEnumMemberName("restore")] Restore,
    [JsonStringEnumMemberName("package")] Package,
    /// <summary>A user's own assistant, through the MCP tools <c>edit_app_code</c> and <c>write_app_code</c>.</summary>
    [JsonStringEnumMemberName("mcp")] Mcp,
}

/// <summary>
/// An app (docs/25 §7.1, <c>apps</c>) [S]: a small program in JavaScript that runs in the viewer's browser, on the viewer's data,
/// in the sandbox (P31), and draws a screen. Personal by default, shared with groups or single users (<see cref="AppShareEntity"/>);
/// <c>access</c> is computed per user (<i>Use</i> = read, edit, manage). The flags are PLM's switches (docs/25 §8.1): only a human
/// with the right sets <see cref="Write"/>, <see cref="SaveNew"/> and <see cref="Delete"/>; the AI never.
/// </summary>
public sealed class AppEntity : SyncedEntity
{
    public string Name { get; set; } = "";

    public string? Description { get; set; }

    public string? Icon { get; set; }

    /// <summary>At most 256 KB.</summary>
    public string Code { get; set; } = "";

    /// <summary>What it reads (docs/25 §5.5): <c>items, milestones, …</c>.</summary>
    public List<string> Datasets { get; set; } = [];

    /// <summary>The item types it opens with (docs/25 §6.5).</summary>
    public List<string> Contexts { get; set; } = [];

    /// <summary>
    /// <c>run</c> (one run per event) or <c>live</c> (a session while the app is shown) (docs/30 §4, <see cref="AppModes"/>):
    /// versioned like the datasets, set with edit access, by the AI too.
    /// </summary>
    public string Mode { get; set; } = AppModes.Run;

    /// <summary>jsonb <c>{timeLimit, background}</c> (docs/30 §4).</summary>
    public string Settings { get; set; } = "{}";

    /// <summary>Proposes changes, applied after confirming (needs <i>Apps that write</i>).</summary>
    public bool Write { get; set; }

    /// <summary>Saves new objects at the end of a press without asking (needs <see cref="Write"/>).</summary>
    public bool SaveNew { get; set; }

    /// <summary>Proposes deletions and unlinks (needs <see cref="Write"/>).</summary>
    public bool Delete { get; set; }

    /// <summary><c>pgpm.ai()</c> in a press, for viewers with <i>AI: Use</i> (docs/25 P36).</summary>
    public bool Ai { get; set; }

    /// <summary>No foreign key: an app outlives its owner's account.</summary>
    public Guid OwnerUserId { get; set; }

    /// <summary>The current version's number (<see cref="AppVersionEntity.N"/>): 1 for a new app.</summary>
    public int Version { get; set; }

    public DateTime? CodeChangedAt { get; set; }

    public Guid? CodeChangedBy { get; set; }

    public AppChangeVia? CodeChangedVia { get; set; }
}

/// <summary>
/// An app shared with a group or with a single user (docs/25 §7.1, D-N3, <c>app_shares</c>) [S, ro after creation]: exactly one of
/// <see cref="GroupId"/> and <see cref="UserId"/>. A share with one user exists for apps only.
/// </summary>
[Audited]
public sealed class AppShareEntity : SyncedEntity
{
    public Guid AppId { get; set; }

    public Guid? GroupId { get; set; }

    public Guid? UserId { get; set; }

    public ItemAccess Access { get; set; } = ItemAccess.Read;
}

/// <summary>
/// One entry of an app's storage (docs/29 §4.1, <c>app_records</c>) [S]: a collection, a key and a JSON value, shared by every user of
/// the app (<see cref="UserId"/> null) or one user's own. No History; deleted, restored and evicted with the app. Not versioned: a
/// restored version of the code leaves it alone, a duplicate of the app starts empty.
/// </summary>
public sealed class AppRecordEntity : SyncedEntity
{
    public Guid AppId { get; set; }

    /// <summary>Null: shared by the app's users; else the entry is this user's, and only theirs.</summary>
    public Guid? UserId { get; set; }

    /// <summary><c>[a-z0-9_-]</c>, 1 to 64 characters.</summary>
    public string Collection { get; set; } = "";

    /// <summary>1 to 200 characters.</summary>
    public string Key { get; set; } = "";

    /// <summary>jsonb: any JSON value, at most 64 KiB as text (<see cref="AppStorageLimits.ValueChars"/>).</summary>
    public string Value { get; set; } = "null";

    /// <summary>Server-owned: the app's version (<see cref="AppEntity.Version"/>) that last wrote the entry.</summary>
    public int AppVersion { get; set; }

    /// <summary>Hidden: the value's length as compact JSON, summed for the storage's size limit (docs/29 §4.4).</summary>
    public int ValueSize { get; set; }
}

/// <summary>
/// The limits of an app's storage (docs/29 §4.4, S5: fixed), the same numbers as the page's (<c>sandbox/app.ts</c>). Sizes are
/// characters of compact JSON (<c>JSON.stringify(value).length</c>).
/// </summary>
public static class AppStorageLimits
{
    public const int CollectionChars = 64;
    public const int KeyChars = 200;

    /// <summary>A value: 64 KiB as JSON, as a <c>user_settings</c> value.</summary>
    public const int ValueChars = 64 * 1024;

    public const int SharedEntries = 10_000;
    public const long SharedChars = 8L * 1024 * 1024;

    /// <summary>Per user and app.</summary>
    public const int OwnEntries = 2_000;

    /// <summary>Per user and app.</summary>
    public const long OwnChars = 2L * 1024 * 1024;

    /// <summary>Per app and scope (shared, or one user's own).</summary>
    public const int Collections = 50;
}

/// <summary>
/// One version of an app's code (docs/25 §7.1, <c>app_versions</c>, server-only): written by the server whenever the code, the
/// datasets or a flag change, however they change, in the same unit. The newest 200 per app are kept.
/// </summary>
public sealed class AppVersionEntity
{
    public Guid Id { get; set; }

    public Guid AppId { get; set; }

    public int N { get; set; }

    public string Code { get; set; } = "";

    public List<string> Datasets { get; set; } = [];

    /// <summary>jsonb <c>{write, saveNew, delete, ai}</c>.</summary>
    public string Flags { get; set; } = "{}";

    /// <summary>The app's mode as it was (docs/30 §4): a restore brings it back with the code.</summary>
    public string Mode { get; set; } = AppModes.Run;

    public AppChangeVia Source { get; set; }

    public Guid? UserId { get; set; }

    public Guid? ChatMessageId { get; set; }

    /// <summary>One line: the AI's, or "Saved".</summary>
    public string? Summary { get; set; }

    public DateTime CreatedAt { get; set; }
}

/// <summary>An app's modes (docs/30 §4, <c>apps.mode</c>): a run app runs from top to bottom on every event, a live app is a session.</summary>
public static class AppModes
{
    public const string Run = "run";
    public const string Live = "live";

    public static readonly IReadOnlyList<string> All = [Run, Live];
}

/// <summary>The datasets an app may read (docs/25 §5.5): what a device holds; P37 adds the server's.</summary>
public static class AppDatasets
{
    public static readonly IReadOnlyList<string> Device = ["items", "milestones", "reports", "requests", "assignments", "links", "maps", "persons"];

    /// <summary>Online only, each with its right (docs/25 §11).</summary>
    public static readonly IReadOnlyList<string> Server = ["history", "audit", "mcpLog", "aiUsage", "directory", "system"];

    public static readonly IReadOnlyList<string> All = [.. Device, .. Server];
}
