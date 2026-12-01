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

    /// <summary>jsonb <c>{timeLimit, refreshOnChange}</c>.</summary>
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

    public AppChangeVia Source { get; set; }

    public Guid? UserId { get; set; }

    public Guid? ChatMessageId { get; set; }

    /// <summary>One line: the AI's, or "Saved".</summary>
    public string? Summary { get; set; }

    public DateTime CreatedAt { get; set; }
}

/// <summary>The datasets an app may read (docs/25 §5.5): what a device holds; P37 adds the server's.</summary>
public static class AppDatasets
{
    public static readonly IReadOnlyList<string> Device = ["items", "milestones", "reports", "requests", "assignments", "links", "maps", "persons"];

    /// <summary>Online only, each with its right (docs/25 §11).</summary>
    public static readonly IReadOnlyList<string> Server = ["history", "audit", "mcpLog", "aiUsage", "directory", "system"];

    public static readonly IReadOnlyList<string> All = [.. Device, .. Server];
}
