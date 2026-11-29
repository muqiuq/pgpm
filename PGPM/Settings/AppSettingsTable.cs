using PGPM.Config;

namespace PGPM.Settings;

/// <summary><c>app_settings</c> (doc 21 §2.8) [S, ro]: the one row, every user's (no access filter), written by the settings endpoints.</summary>
public sealed class AppSettingsTable() : ConfigTable<AppSettingsEntity>("app_settings")
{
    protected override AppSettingsEntity Create() => new();
}
