namespace PGPM.Apps;

/// <summary>Apps (docs/25 §7): their online service; the synced tables are in <c>SyncTables</c>.</summary>
public static class AppsSetup
{
    public static IServiceCollection AddPgpmApps(this IServiceCollection services)
    {
        services.AddScoped<AppService>();
        services.AddScoped<AppServerData>();
        // The chat that writes apps (docs/25 §9) and AI inside apps (P36).
        services.AddScoped<Harness.AppCatalogue>();
        services.AddScoped<Harness.AppChats>();
        services.AddScoped<Harness.AppAi>();
        services.AddScoped<Ai.Runs.IAiRunner, Harness.AppHarness>();
        return services;
    }
}
