using PGPM.Audit;
using PGPM.Sync;

namespace PGPM.Settings;

/// <summary>
/// The instance's settings (doc 21 §2.8, <c>app_settings</c>) [S, ro]: one row, every signed-in user's, written by
/// <c>/api/v1/config/settings</c> with <i>Configuration: Manage</i>. The Dashboard's welcome box and initiative box (P14), the
/// drawer's own logo and its second line (P15). No row: the defaults (no welcome box, the PGPM mark).
/// </summary>
[Audited]
public sealed class AppSettingsEntity : SyncedEntity
{
    /// <summary>The one row's id.</summary>
    public static readonly Guid TheId = Guid.Parse("019ac000-0000-7000-8000-000000000001");

    public bool WelcomeShown { get; set; }

    /// <summary>One line, at most 120 characters.</summary>
    public string? WelcomeTitle { get; set; }

    /// <summary>Markdown, at most 20,000 characters.</summary>
    [AuditText]
    public string? WelcomeBody { get; set; }

    /// <summary>The initiative box's heading, at most 80 characters; null: <i>Have an idea?</i></summary>
    public string? InitiativeTitle { get; set; }

    /// <summary>The initiative box's text, at most 300 characters; null: the default.</summary>
    public string? InitiativeText { get; set; }

    /// <summary>The own logo (P15): PNG, JPEG or WebP as the browser prepared it, at most 64 KB and 464 × 96 px; null: the PGPM mark.</summary>
    public byte[]? Logo { get; set; }

    /// <summary>Lower-case hex of <see cref="Logo"/>: its public address's version.</summary>
    public string? LogoSha256 { get; set; }

    public string? LogoContentType { get; set; }

    public int? LogoWidth { get; set; }

    public int? LogoHeight { get; set; }

    /// <summary>The drawer's second line (P15), one line, at most 40 characters.</summary>
    public string? LogoText { get; set; }

    /// <summary>
    /// The item types whose items have a traffic light (doc 32 §5.1), by wire name; null: every type that may have one
    /// (<see cref="Items.ItemTypeCatalog.WithHealth"/>).
    /// </summary>
    public List<string>? HealthTypes { get; set; }
}
