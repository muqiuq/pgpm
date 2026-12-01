namespace PGPM.Ai;

/// <summary>
/// The <c>Ai</c> section (docs/25 §4.1, PNMTD's <c>AiOptions</c>): off until <c>Ai__Enabled=true</c>. PNMTD's keys name the
/// provider <c>default</c> (<c>Ai__BaseUrl</c>, <c>Ai__ApiKey</c>); more come as <c>Ai__Providers__0__Id</c>, <c>__Label</c>,
/// <c>__Url</c>, <c>__Key</c>. Keys live here only (docs/03 §14); the models are in the database (<c>ai_models</c>).
/// </summary>
public sealed class AiOptions
{
    public bool Enabled { get; set; }

    public string BaseUrl { get; set; } = "https://openrouter.ai/api/v1";

    public string? ApiKey { get; set; }

    public List<ProviderOptions> Providers { get; set; } = [];

    /// <summary>A whole answer that is not streamed (PNMTD).</summary>
    public int TimeoutSeconds { get; set; } = 60;

    /// <summary>A streamed answer is given up after this long without a byte (PLM's idle timeout).</summary>
    public int IdleTimeoutSeconds { get; set; } = 120;

    /// <summary>The longest one call may take, streamed or not.</summary>
    public int CallTimeoutMinutes { get; set; } = 10;

    /// <summary>The most characters a message to the apps' chat may have (a person's own words; PNMTD's cap).</summary>
    public int MaxInputChars { get; set; } = 24_000;

    public BudgetOptions Budget { get; set; } = new();

    /// <summary>The request log keeps the newest this many (PNMTD's R13).</summary>
    public int LogEntries { get; set; } = 10_000;

    /// <summary>OpenRouter's provider preference: <c>deny</c> excludes providers that store or train on prompts.</summary>
    public string DataCollection { get; set; } = "deny";

    /// <summary>Per user and local day, in USD; 0: none (docs/25 §4.4).</summary>
    public decimal UserDailyUsd { get; set; } = 2m;

    /// <summary>Chat runs a user may start per hour.</summary>
    public int RunsPerHour { get; set; } = 60;

    /// <summary>Model calls per run.</summary>
    public int MaxRounds { get; set; } = 16;

    /// <summary>The most one run may cost, in USD.</summary>
    public decimal RunUsd { get; set; } = 0.50m;

    /// <summary>Runs one user may have at once.</summary>
    public int RunsPerUser { get; set; } = 2;

    /// <summary>Runs the server works on at once (PLM's lanes).</summary>
    public int Lanes { get; set; } = 4;

    /// <summary>Runs that may wait for a lane.</summary>
    public int QueueCapacity { get; set; } = 32;

    /// <summary>How long a run waits for the browser to answer its tools.</summary>
    public int ClientToolSeconds { get; set; } = 60;

    /// <summary>The highest confidentiality level whose fields reach a model (docs/25 §9.10): 1 = Normal.</summary>
    public int MaxClearance { get; set; } = 1;

    /// <summary>Chats are deleted this many days after their last message.</summary>
    public int ChatDays { get; set; } = 180;

    /// <summary>On, with at least one provider.</summary>
    public bool Usable => Enabled;

    public sealed class ProviderOptions
    {
        public string Id { get; set; } = "";

        public string? Label { get; set; }

        public string Url { get; set; } = "";

        public string? Key { get; set; }
    }

    public sealed class BudgetOptions
    {
        /// <summary>0: no limit.</summary>
        public decimal Usd { get; set; } = 30m;

        /// <summary>month (calendar month in TZ) or day.</summary>
        public string Period { get; set; } = "month";
    }
}
