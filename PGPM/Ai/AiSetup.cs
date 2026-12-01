namespace PGPM.Ai;

/// <summary>
/// The AI (docs/25 §4): the <c>Ai</c> section, its providers checked at the start (a bad one stops it, with one line), the
/// HTTP client that follows no redirect, the request log, the budgets, the models and the client.
/// </summary>
public static class AiSetup
{
    public const string Section = "Ai";

    public static IServiceCollection AddPgpmAi(this IServiceCollection services, IConfiguration configuration)
    {
        services.AddOptions<AiOptions>().Bind(configuration.GetSection(Section))
            .Validate(o =>
            {
                AiProviderList.Parse(o);
                return true;
            })
            .ValidateOnStart();
        services.AddSingleton<AiProviderList>();
        // The calls have limits of their own (idle, total); the key never follows a redirect.
        services.AddHttpClient(AiClient.HttpClientName, c => c.Timeout = Timeout.InfiniteTimeSpan)
            .ConfigurePrimaryHttpMessageHandler(() => new SocketsHttpHandler { AllowAutoRedirect = false });
        services.AddSingleton<AiBudget>();
        services.AddSingleton<AiRequestLog>();
        services.AddSingleton<AiClient>();
        services.AddScoped<AiModels>();
        services.AddScoped<AiAdmin>();
        // The runs (docs/25 §9.2): in memory, worked on by the lanes, in the tests too (no background task).
        services.AddSingleton<Runs.AiRuns>();
        services.AddHostedService<Runs.AiRunWorker>();
        return services;
    }
}
