using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using PGPM.Data;
using PGPM.Lib.Helper;

namespace PGPM.Ai;

/// <summary>
/// The AI budgets (PNMTD's <c>AiBudget</c>, docs/25 §4.4): <c>Ai:Budget:Usd</c> per calendar month (or day) in PGPM's time
/// zone for the whole instance, and <c>Ai:UserDailyUsd</c> per user and local day. Spending is counted per day, purpose, model
/// and user in <c>ai_spending</c>. At 80, 90 and 100 % of the instance's budget a warning is logged and kept once per period in
/// <c>ai_budget_state</c> (PGPM has no system sensors: <i>Administration → AI → Settings</i> and <i>System</i> show it).
/// </summary>
public sealed class AiBudget(IDbContextFactory<PgpmDbContext> dbs, IOptionsMonitor<AiOptions> options, ILogger<AiBudget> logger)
{
    private readonly SemaphoreSlim gate = new(1, 1);

    public decimal Limit => Math.Max(0m, options.CurrentValue.Budget.Usd);

    public decimal UserLimit => Math.Max(0m, options.CurrentValue.UserDailyUsd);

    public bool Daily => string.Equals(options.CurrentValue.Budget.Period, "day", StringComparison.OrdinalIgnoreCase);

    public static DateOnly Today => DateOnly.FromDateTime(Clock.ToLocal(Clock.UtcNow));

    /// <summary>The current period: its key, its first and its next day (local), and when it ends (UTC).</summary>
    public (string Key, DateOnly First, DateOnly Next, DateTime EndsAt) Period()
    {
        var today = Today;
        var first = Daily ? today : new DateOnly(today.Year, today.Month, 1);
        var next = Daily ? first.AddDays(1) : first.AddMonths(1);
        return (Daily ? first.ToString("yyyy-MM-dd") : first.ToString("yyyy-MM"), first, next, Clock.ToUtc(next.ToDateTime(TimeOnly.MinValue)));
    }

    /// <summary>When today ends (UTC): the user's limit starts again.</summary>
    public static DateTime TodayEndsAt => Clock.ToUtc(Today.AddDays(1).ToDateTime(TimeOnly.MinValue));

    public async Task<decimal> SpentAsync(CancellationToken ct)
    {
        var (_, first, next, _) = Period();
        await using var db = await dbs.CreateDbContextAsync(ct);
        return await db.AiSpending.Where(s => s.Day >= first && s.Day < next).SumAsync(s => (decimal?)s.Cost, ct) ?? 0m;
    }

    public async Task<decimal> SpentTodayAsync(Guid userId, CancellationToken ct)
    {
        var today = Today;
        await using var db = await dbs.CreateDbContextAsync(ct);
        return await db.AiSpending.Where(s => s.Day == today && s.UserId == userId).SumAsync(s => (decimal?)s.Cost, ct) ?? 0m;
    }

    /// <summary>Throws <see cref="AiBudgetExceededException"/> when the instance's budget, or the user's day, is spent.</summary>
    public async Task EnsureAvailableAsync(Guid? userId, CancellationToken ct)
    {
        if (Limit > 0 && await SpentAsync(ct) >= Limit)
        {
            throw new AiBudgetExceededException(Period().EndsAt, user: false);
        }
        if (userId is { } id && UserLimit > 0 && await SpentTodayAsync(id, ct) >= UserLimit)
        {
            throw new AiBudgetExceededException(TodayEndsAt, user: true);
        }
    }

    /// <summary>Adds a request's cost to today's row, and notes a threshold when it is crossed.</summary>
    public async Task RecordAsync(string purpose, string model, Guid? userId, decimal cost, CancellationToken ct)
    {
        var day = Today;
        var user = userId ?? Guid.Empty;
        await using (var db = await dbs.CreateDbContextAsync(ct))
        {
            await db.Database.ExecuteSqlAsync($"""
                INSERT INTO ai_spending (day, purpose, model, user_id, requests, cost) VALUES ({day}, {purpose}, {model}, {user}, 1, {cost})
                ON CONFLICT (day, purpose, model, user_id) DO UPDATE SET requests = ai_spending.requests + 1, cost = ai_spending.cost + EXCLUDED.cost
                """, ct);
        }
        await CheckAsync(ct);
    }

    /// <summary>The thresholds of the current period, each noted once (PNMTD's 425/426/427 as log warnings and state).</summary>
    public async Task CheckAsync(CancellationToken ct)
    {
        if (Limit <= 0 || !options.CurrentValue.Enabled)
        {
            return;
        }
        await gate.WaitAsync(ct);
        try
        {
            var (key, _, _, endsAt) = Period();
            var spent = await SpentAsync(ct);
            var share = spent / Limit;
            await using var db = await dbs.CreateDbContextAsync(ct);
            var state = await db.AiBudgetState.SingleOrDefaultAsync(s => s.Period == key, ct);
            if (state is null)
            {
                state = new AiBudgetStateEntity { Period = key };
                db.AiBudgetState.Add(state);
                await db.SaveChangesAsync(ct);
            }
            var unit = Daily ? "today" : "this month";
            if (share >= 1m && !state.Notified100)
            {
                state.Notified100 = state.Notified90 = state.Notified80 = true;
                await db.SaveChangesAsync(ct);
                logger.LogWarning("The AI budget of {Limit} USD is spent {Unit}: AI waits until {EndsAt:yyyy-MM-dd HH:mm} UTC", Limit, unit, endsAt);
            }
            else if (share >= 0.9m && !state.Notified90)
            {
                state.Notified90 = state.Notified80 = true;
                await db.SaveChangesAsync(ct);
                logger.LogWarning("AI spending at 90 % of the budget: {Spent:0.00} of {Limit:0.00} USD {Unit}", spent, Limit, unit);
            }
            else if (share >= 0.8m && !state.Notified80)
            {
                state.Notified80 = true;
                await db.SaveChangesAsync(ct);
                logger.LogWarning("AI spending at 80 % of the budget: {Spent:0.00} of {Limit:0.00} USD {Unit}", spent, Limit, unit);
            }
        }
        finally
        {
            gate.Release();
        }
    }
}
