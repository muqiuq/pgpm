using System.Security.Cryptography;
using Microsoft.EntityFrameworkCore;
using PGPM.Api;
using PGPM.Api.V1.Contracts;
using PGPM.Audit;
using PGPM.Config;
using PGPM.Data;
using PGPM.Files;
using PGPM.Sharing;
using PGPM.Sync;

namespace PGPM.Settings;

/// <summary>
/// <i>Administration → Settings</i> (doc 21 §2.7, §3.2, <i>Configuration: Manage</i>): the Dashboard's welcome box and initiative
/// box, the drawer's own logo and second line. One row (<see cref="AppSettingsEntity.TheId"/>), made by the first save; every
/// write goes through a <see cref="SyncWrite"/> (source <c>admin</c>), so every device receives it live and keeps it offline.
/// </summary>
public sealed class AppSettingsService(PgpmDbContext db, SyncWriter writer, IHttpContextAccessor accessor)
{
    public const int MaxWelcomeTitle = 120;
    public const int MaxWelcomeBody = 20_000;
    public const int MaxInitiativeTitle = 80;
    public const int MaxInitiativeText = 300;
    public const int MaxLogoText = 40;
    public const int MaxLogoBytes = 64 * 1024;
    public const int MaxLogoWidth = 464;
    public const int MaxLogoHeight = 96;

    /// <summary>The types a logo may be: what the browser prepares (no GIF, no SVG).</summary>
    private static readonly string[] LogoTypes = ["image/png", "image/jpeg", "image/webp"];

    /// <summary>The settings, the defaults while nobody saved any.</summary>
    public async Task<AppSettingsItem> GetAsync(CancellationToken ct) =>
        ToItem(await db.AppSettings.AsNoTracking().FirstOrDefaultAsync(s => s.Id == AppSettingsEntity.TheId && !s.Deleted, ct));

    /// <summary>What the anonymous <c>/api/v1/info</c> says of the branding.</summary>
    public async Task<BrandingInfo> BrandingAsync(CancellationToken ct)
    {
        var row = await db.AppSettings.AsNoTracking().Where(s => s.Id == AppSettingsEntity.TheId && !s.Deleted)
            .Select(s => new { s.LogoText, s.LogoSha256 }).FirstOrDefaultAsync(ct);
        return new BrandingInfo(row?.LogoText, row?.LogoSha256);
    }

    /// <summary>The own logo when its hash is <paramref name="sha256"/> (an old address answers nothing).</summary>
    public async Task<(byte[] Bytes, string ContentType)?> LogoAsync(string sha256, CancellationToken ct)
    {
        var row = await db.AppSettings.AsNoTracking().Where(s => s.Id == AppSettingsEntity.TheId && !s.Deleted && s.LogoSha256 == sha256)
            .Select(s => new { s.Logo, s.LogoContentType }).FirstOrDefaultAsync(ct);
        return row?.Logo is { } bytes ? (bytes, row.LogoContentType ?? "image/png") : null;
    }

    public async Task<AppSettingsItem> UpdateAsync(Viewer viewer, AppSettingsRequest r, CancellationToken ct)
    {
        var v = new ApiValidator();
        var welcomeTitle = Line(r.WelcomeTitle, MaxWelcomeTitle, "welcomeTitle", v);
        var welcomeBody = Text(r.WelcomeBody);
        v.Check(welcomeBody is null || welcomeBody.Length <= MaxWelcomeBody, "welcomeBody", $"At most {MaxWelcomeBody:N0} characters.");
        var initiativeTitle = Line(r.InitiativeTitle, MaxInitiativeTitle, "initiativeTitle", v);
        var initiativeText = Text(r.InitiativeText);
        v.Check(initiativeText is null || (initiativeText.Length <= MaxInitiativeText && !initiativeText.Any(c => char.IsControl(c) && c is not ('\n' or '\r'))),
            "initiativeText", $"At most {MaxInitiativeText} characters of plain text.");
        var logoText = Line(r.LogoText, MaxLogoText, "logoText", v);
        var healthTypes = r.HealthTypes?.Distinct().ToList();
        v.Check(healthTypes is null || healthTypes.All(HealthTypeNames.Contains), "healthTypes",
            $"Types that may have a traffic light: {string.Join(", ", HealthTypeNames)}.");
        v.ThrowIfInvalid();
        return await WriteAsync(viewer, "updated", row =>
        {
            row.WelcomeShown = r.WelcomeShown;
            row.WelcomeTitle = welcomeTitle;
            row.WelcomeBody = welcomeBody;
            row.InitiativeTitle = initiativeTitle;
            row.InitiativeText = initiativeText;
            row.LogoText = logoText;
            // doc 32 §5.1: every type with one is the default, stored as none.
            row.HealthTypes = healthTypes is null || healthTypes.Count == HealthTypeNames.Count && HealthTypeNames.All(healthTypes.Contains)
                ? null : [.. HealthTypeNames.Where(healthTypes.Contains)];
        }, ct);
    }

    /// <summary>
    /// The own logo (doc 21 §3.2): PNG, JPEG or WebP by its bytes (<see cref="ImageCheck"/>: metadata removed, no markup), at most
    /// 64 KB and 464 × 96 pixels – the browser prepares it so. 415 <c>not_an_image</c>, 413 <c>too_large</c> otherwise.
    /// </summary>
    public async Task<AppSettingsItem> SetLogoAsync(Viewer viewer, AppLogoRequest r, CancellationToken ct)
    {
        byte[] data;
        try
        {
            data = Convert.FromBase64String(r.Data ?? "");
        }
        catch (FormatException)
        {
            throw ApiException.Invalid("data", "The image's bytes, base64.");
        }
        if (data.Length == 0)
        {
            throw ApiException.Invalid("data", "The image's bytes, base64.");
        }
        if (data.Length > MaxLogoBytes)
        {
            throw new ApiException(StatusCodes.Status413PayloadTooLarge, FileErrors.TooLarge, $"A logo is at most {MaxLogoBytes / 1024} KB.");
        }
        var (image, info, refusal) = ImageCheck.Check(data);
        if (refusal is not null || image is null || info is null)
        {
            throw refusal?.TooLarge == true
                ? new ApiException(StatusCodes.Status413PayloadTooLarge, FileErrors.TooLarge, refusal.Message)
                : new ApiException(StatusCodes.Status415UnsupportedMediaType, FileErrors.NotAnImage, refusal?.Message ?? "Not an image.");
        }
        if (!LogoTypes.Contains(info.ContentType))
        {
            throw new ApiException(StatusCodes.Status415UnsupportedMediaType, FileErrors.NotAnImage, "A logo is a PNG, JPEG or WebP image.");
        }
        if (info.Width > MaxLogoWidth || info.Height > MaxLogoHeight)
        {
            throw new ApiException(StatusCodes.Status413PayloadTooLarge, FileErrors.TooLarge,
                $"The logo has {info.Width} × {info.Height} pixels: at most {MaxLogoWidth} × {MaxLogoHeight}.");
        }
        return await WriteAsync(viewer, "logo replaced", row =>
        {
            row.Logo = image;
            row.LogoSha256 = Convert.ToHexStringLower(SHA256.HashData(image));
            row.LogoContentType = info.ContentType;
            row.LogoWidth = info.Width;
            row.LogoHeight = info.Height;
        }, ct);
    }

    /// <summary>Back to the PGPM mark.</summary>
    public Task<AppSettingsItem> ClearLogoAsync(Viewer viewer, CancellationToken ct) =>
        WriteAsync(viewer, "logo removed", row =>
        {
            row.Logo = null;
            row.LogoSha256 = null;
            row.LogoContentType = null;
            row.LogoWidth = null;
            row.LogoHeight = null;
        }, ct);

    private async Task<AppSettingsItem> WriteAsync(Viewer viewer, string summary, Action<AppSettingsEntity> change, CancellationToken ct)
    {
        await using var write = await writer.BeginAsync(viewer, ChangeSource.Admin, accessor.HttpContext?.TraceIdentifier, ct);
        using var _ = ChangeContext.Use(write.Context());
        var row = await db.AppSettings.FirstOrDefaultAsync(s => s.Id == AppSettingsEntity.TheId, ct);
        if (row is null)
        {
            row = new AppSettingsEntity { Id = AppSettingsEntity.TheId };
            db.AppSettings.Add(row);
        }
        row.Deleted = false;
        change(row);
        AuditLog.Target(new AuditTarget(ConfigService.AuditSubject, row.Id, "Settings"));
        AuditLog.Summary($"Settings: {summary}");
        await db.SaveChangesAsync(ct);
        await write.CommitAsync(ct);
        return ToItem(row);
    }

    private static string? Text(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();

    /// <summary>One line of at most <paramref name="max"/> characters, or none.</summary>
    private static string? Line(string? value, int max, string field, ApiValidator v)
    {
        var text = Text(value);
        v.Check(text is null || (text.Length <= max && !text.Any(c => char.IsControl(c) || c is '\u2028' or '\u2029')), field,
            $"One line, at most {max} characters.");
        return text;
    }

    /// <summary>The wire names of the types that may have a traffic light (doc 32 §5.1).</summary>
    public static readonly IReadOnlyList<string> HealthTypeNames = [.. Items.ItemTypeCatalog.WithHealth.Select(EnumText.Of)];

    /// <summary>Whether items of a type show a traffic light: one that may have one, in the settings' list (none: all).</summary>
    public static async Task<bool> HealthOnAsync(PgpmDbContext db, Items.ItemType type, CancellationToken ct)
    {
        if (!Items.ItemTypeCatalog.Of(type).HasHealth)
        {
            return false;
        }
        var types = await db.AppSettings.AsNoTracking().Where(s => s.Id == AppSettingsEntity.TheId).Select(s => s.HealthTypes).FirstOrDefaultAsync(ct);
        return types is null || types.Contains(EnumText.Of(type));
    }

    private static AppSettingsItem ToItem(AppSettingsEntity? s) => s is null
        ? new AppSettingsItem(false, null, null, null, null, null, null, null, null, 0, HealthTypeNames)
        : new AppSettingsItem(s.WelcomeShown, s.WelcomeTitle, s.WelcomeBody, s.InitiativeTitle, s.InitiativeText, s.LogoText, s.LogoSha256,
            s.LogoWidth, s.LogoHeight, s.Rev, s.HealthTypes ?? HealthTypeNames);
}
