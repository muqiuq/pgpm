namespace PGPM.Api.V1.Contracts;

/// <summary>
/// <c>PUT /api/v1/config/settings</c> (doc 21 §2.7, §3.2): the Dashboard's welcome box and initiative box and the drawer's second
/// line, all at once. Blank texts are none (the defaults).
/// </summary>
public sealed class AppSettingsRequest
{
    public bool WelcomeShown { get; set; }

    /// <summary>One line, at most 120 characters.</summary>
    public string? WelcomeTitle { get; set; }

    /// <summary>Markdown, at most 20,000 characters.</summary>
    public string? WelcomeBody { get; set; }

    /// <summary>At most 80 characters, one line; none: <i>Have an idea?</i></summary>
    public string? InitiativeTitle { get; set; }

    /// <summary>At most 300 characters; none: the default.</summary>
    public string? InitiativeText { get; set; }

    /// <summary>The drawer's second line: one line, at most 40 characters.</summary>
    public string? LogoText { get; set; }

    /// <summary>The item types with a traffic light (doc 32 §5.1); null: every type that may have one.</summary>
    public List<string>? HealthTypes { get; set; }
}

/// <summary><c>PUT /api/v1/config/settings/logo</c>: the own logo as the browser prepared it, base64.</summary>
public sealed class AppLogoRequest
{
    /// <summary>PNG, JPEG or WebP, at most 64 KB and 464 × 96 pixels.</summary>
    public string? Data { get; set; }
}

/// <summary>The settings as the administration shows them; the logo by its hash and size (its bytes come with the sync).</summary>
public sealed record AppSettingsItem(bool WelcomeShown, string? WelcomeTitle, string? WelcomeBody, string? InitiativeTitle,
    string? InitiativeText, string? LogoText, string? LogoSha256, int? LogoWidth, int? LogoHeight, int Rev, IReadOnlyList<string> HealthTypes);
