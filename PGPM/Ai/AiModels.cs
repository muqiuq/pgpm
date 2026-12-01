using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using PGPM.Api;
using PGPM.Data;
using PGPM.Lib.Helper;

namespace PGPM.Ai;

/// <summary>A model as an administrator writes it (docs/25 §4.1): everything but the id and the times.</summary>
public sealed record AiModelInput(string Label, string ProviderId, string Model, string Family, IReadOnlyList<string> Efforts, string? DefaultEffort,
    int MaxTokens, int? ContextTokens, decimal? Temperature, bool Stream, bool Tools, bool Vision, bool CacheControl, bool Zdr, AiApi Api,
    AiEditFormat EditFormat, Guid? StrongerModelId, IReadOnlyList<string> Uses, IReadOnlyList<string> DefaultFor, bool Enabled, int SortOrder);

/// <summary>
/// The models (docs/25 §4.1, <c>ai_models</c>): written by administrators, and every choice a user makes checked here, as PLM's
/// <c>AiProviders.Resolve</c> does — a model that is unknown, off, not for the use or whose provider is gone is refused
/// (<c>ai_model_unknown</c>); a thinking level the model doesn't offer becomes its default.
/// </summary>
public sealed class AiModels(PgpmDbContext db, AiProviderList providers, IOptionsMonitor<AiOptions> options)
{
    public const string ModelUnknown = "ai_model_unknown";
    public const string AiOff = "ai_off";

    public static readonly IReadOnlyList<string> Families = ["anthropic", "openai", "google", "deepseek", "qwen", "other"];

    public Task<List<AiModelEntity>> AllAsync(CancellationToken ct) =>
        db.AiModels.AsNoTracking().OrderBy(m => m.SortOrder).ThenBy(m => m.Label).ToListAsync(ct);

    /// <summary>The models a user may pick for <paramref name="use"/>: on, for the use, with a provider; its default first.</summary>
    public async Task<List<AiModelEntity>> ForUseAsync(string use, CancellationToken ct)
    {
        var all = await db.AiModels.AsNoTracking().Where(m => m.Enabled && m.Uses.Contains(use)).ToListAsync(ct);
        return all.Where(m => providers.Find(m.ProviderId) is not null)
            .OrderByDescending(m => m.DefaultFor.Contains(use)).ThenBy(m => m.SortOrder).ThenBy(m => m.Label).ToList();
    }

    /// <summary>The model for a use (the default when none is named) with an allowed thinking level.</summary>
    public async Task<AiChoice> ResolveAsync(Guid? modelId, string use, string? effort, CancellationToken ct)
    {
        if (!options.CurrentValue.Usable)
        {
            throw ApiException.Conflict(AiOff, "AI is off on this server (Ai__Enabled).");
        }
        var offered = await ForUseAsync(use, ct);
        var model = modelId is { } id ? offered.FirstOrDefault(m => m.Id == id) : offered.FirstOrDefault();
        if (model is null)
        {
            throw new ApiException(StatusCodes.Status400BadRequest, ModelUnknown,
                modelId is null ? "No model is offered for this yet: an administrator adds one under Administration → AI → Models."
                    : "That model is not offered (any more).");
        }
        return new AiChoice(model, providers.Find(model.ProviderId)!, EffortFor(model, effort));
    }

    /// <summary>A level the model offers, or its default (null when it has none).</summary>
    public static string? EffortFor(AiModelEntity model, string? effort) =>
        model.Efforts.Count == 0 ? null
        : effort is not null && model.Efforts.Contains(effort) ? effort
        : model.DefaultEffort is { } d && model.Efforts.Contains(d) ? d
        : model.Efforts.Contains("medium") ? "medium" : model.Efforts[0];

    public async Task<AiModelEntity> CreateAsync(AiModelInput input, CancellationToken ct)
    {
        await ValidateAsync(input, null, ct);
        var now = Clock.UtcNow;
        var model = new AiModelEntity { Id = Ids.New(), CreatedAt = now };
        Apply(model, input, now);
        await ClearDefaultsAsync(input.DefaultFor, null, ct);
        db.AiModels.Add(model);
        await db.SaveChangesAsync(ct);
        return model;
    }

    public async Task<AiModelEntity> UpdateAsync(Guid id, AiModelInput input, CancellationToken ct)
    {
        var model = await db.AiModels.SingleOrDefaultAsync(m => m.Id == id, ct) ?? throw ApiException.NotFound("Model");
        await ValidateAsync(input, id, ct);
        Apply(model, input, Clock.UtcNow);
        await ClearDefaultsAsync(input.DefaultFor, id, ct);
        await db.SaveChangesAsync(ct);
        return model;
    }

    public async Task DeleteAsync(Guid id, CancellationToken ct)
    {
        var model = await db.AiModels.SingleOrDefaultAsync(m => m.Id == id, ct) ?? throw ApiException.NotFound("Model");
        await db.AiModels.Where(m => m.StrongerModelId == id).ExecuteUpdateAsync(u => u.SetProperty(m => m.StrongerModelId, (Guid?)null), ct);
        db.AiModels.Remove(model);
        await db.SaveChangesAsync(ct);
    }

    public Task<AiModelEntity?> FindAsync(Guid id, CancellationToken ct) => db.AiModels.AsNoTracking().SingleOrDefaultAsync(m => m.Id == id, ct);

    /// <summary>One default per use: another model's claim on the same use goes.</summary>
    private async Task ClearDefaultsAsync(IReadOnlyList<string> uses, Guid? except, CancellationToken ct)
    {
        if (uses.Count == 0)
        {
            return;
        }
        var others = await db.AiModels.Where(m => m.Id != except && m.DefaultFor.Any(u => uses.Contains(u))).ToListAsync(ct);
        foreach (var other in others)
        {
            other.DefaultFor = other.DefaultFor.Where(u => !uses.Contains(u)).ToList();
        }
    }

    private static void Apply(AiModelEntity m, AiModelInput i, DateTime now)
    {
        m.Label = i.Label.Trim();
        m.ProviderId = i.ProviderId.Trim();
        m.Model = i.Model.Trim();
        m.Family = i.Family;
        m.Efforts = AiEfforts.All.Where(i.Efforts.Contains).ToList();
        m.DefaultEffort = i.DefaultEffort is { } d && m.Efforts.Contains(d) ? d : null;
        m.MaxTokens = i.MaxTokens;
        m.ContextTokens = i.ContextTokens;
        m.Temperature = i.Temperature;
        m.Stream = i.Stream;
        m.Tools = i.Tools;
        m.Vision = i.Vision;
        m.CacheControl = i.CacheControl;
        m.Zdr = i.Zdr;
        m.Api = i.Api;
        m.EditFormat = i.EditFormat;
        m.StrongerModelId = i.StrongerModelId;
        m.Uses = AiUses.All.Where(i.Uses.Contains).ToList();
        m.DefaultFor = m.Uses.Where(i.DefaultFor.Contains).ToList();
        m.Enabled = i.Enabled;
        m.SortOrder = i.SortOrder;
        m.UpdatedAt = now;
    }

    private async Task ValidateAsync(AiModelInput i, Guid? id, CancellationToken ct)
    {
        var v = new ApiValidator();
        v.Check(!string.IsNullOrWhiteSpace(i.Label) && i.Label.Trim().Length <= 100, "label", "1 to 100 characters.")
            .Check(providers.Find(i.ProviderId?.Trim() ?? "") is not null, "providerId",
                $"One of the providers of .env: {string.Join(", ", providers.All.Select(p => p.Id))}.")
            .Check(!string.IsNullOrWhiteSpace(i.Model) && i.Model.Trim().Length <= 200, "model", "The provider's name of the model, at most 200 characters.")
            .Check(Families.Contains(i.Family), "family", $"One of {string.Join(", ", Families)}.")
            .Check(i.Efforts.All(AiEfforts.All.Contains), "efforts", $"Levels from {string.Join(", ", AiEfforts.All)}.")
            .Check(i.DefaultEffort is null || i.Efforts.Contains(i.DefaultEffort), "defaultEffort", "One of the levels offered.")
            .Check(i.MaxTokens is >= 256 and <= 1_000_000, "maxTokens", "256 to 1,000,000.")
            .Check(i.ContextTokens is null or >= 1_000 and <= 10_000_000, "contextTokens", "1,000 to 10,000,000, or empty.")
            .Check(i.Temperature is null or >= 0 and <= 2, "temperature", "0 to 2, or empty (not sent).")
            .Check(i.EditFormat != AiEditFormat.Patch || i.Api == AiApi.Responses, "editFormat",
                "apply_patch needs OpenRouter's Responses API (api: responses).")
            .Check(i.Uses.All(AiUses.All.Contains), "uses", $"From {string.Join(", ", AiUses.All)}.")
            .Check(i.DefaultFor.All(i.Uses.Contains), "defaultFor", "Only uses it is for.")
            .Check(i.StrongerModelId is null || i.StrongerModelId != id, "strongerModelId", "Another model.");
        if (i.StrongerModelId is { } stronger && !await db.AiModels.AnyAsync(m => m.Id == stronger, ct))
        {
            v.Add("strongerModelId", "No such model.");
        }
        if (!string.IsNullOrWhiteSpace(i.Label) && await db.AiModels.AnyAsync(m => m.Id != id && m.Label == i.Label.Trim(), ct))
        {
            v.Add("label", "Another model has this name.");
        }
        v.ThrowIfInvalid();
    }
}
