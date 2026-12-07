using System.Globalization;
using PGPM.Config;

namespace PGPM.Items;

/// <summary>A milestone as the evaluation reads it (doc 32 §5.1): its DoD as done of counted (the n/a ones left out).</summary>
public sealed record HealthMilestone(string Title, MilestoneKind Kind, MilestoneStatus Status, DateOnly? DueDate, GateDecision Decision,
    DateTime? DecidedAt, int DodDone, int DodCounted);

/// <summary>
/// The traffic light suggested by a project's milestones (doc 32 §5.1), with its reason – the client's <c>domain/health.ts</c>
/// to the letter; both pass <c>spec/health-vectors.json</c>. Red: the latest gate decision a no-go, two or more milestones
/// overdue, or one more than 14 days; yellow: one overdue, or a gate due within 7 days with less than half its Definition of
/// Done; green otherwise. Cancelled ones don't count; none left: nothing to evaluate.
/// </summary>
public static class HealthRule
{
    public const int RedAfterDays = 14;
    public const int GateSoonDays = 7;

    public static (ItemHealth? Health, string Reason) Evaluate(IReadOnlyList<HealthMilestone> milestones, DateOnly today)
    {
        var live = milestones.Where(m => m.Status != MilestoneStatus.Cancelled).ToList();
        if (live.Count == 0)
        {
            return (null, "No milestones to evaluate");
        }
        if (live.Where(m => m.Kind == MilestoneKind.Gate && m.Decision != GateDecision.Pending && m.DecidedAt is not null)
                .OrderByDescending(m => m.DecidedAt).FirstOrDefault() is { Decision: GateDecision.NoGo } noGo)
        {
            return (ItemHealth.Red, $"Gate \"{noGo.Title}\" was decided no-go");
        }
        var overdue = live.Where(m => m.Status != MilestoneStatus.Done && m.DueDate is { } due && due < today)
            .Select(m => (m.Title, Days: today.DayNumber - m.DueDate!.Value.DayNumber))
            .OrderByDescending(o => o.Days).ThenBy(o => o.Title, StringComparer.Ordinal).ToList();
        if (overdue.Count >= 2)
        {
            return (ItemHealth.Red, $"{overdue.Count} milestones overdue: " + string.Join(", ", overdue.Select(o => $"\"{o.Title}\" ({DaysText(o.Days)})")));
        }
        if (overdue.Count == 1)
        {
            var (title, days) = overdue[0];
            return (days > RedAfterDays ? ItemHealth.Red : ItemHealth.Yellow, $"\"{title}\" is {DaysText(days)} overdue");
        }
        var soon = live.Where(m => m.Kind == MilestoneKind.Gate && m.Status != MilestoneStatus.Done && m.DueDate is { } due
                && due >= today && due.DayNumber - today.DayNumber <= GateSoonDays && Ratio(m) < 0.5)
            .OrderBy(m => m.DueDate).ThenBy(m => m.Title, StringComparer.Ordinal).FirstOrDefault();
        if (soon is not null)
        {
            var days = soon.DueDate!.Value.DayNumber - today.DayNumber;
            var when = days == 0 ? "today" : $"in {DaysText(days)}";
            var percent = Math.Round(Ratio(soon) * 100, MidpointRounding.AwayFromZero).ToString(CultureInfo.InvariantCulture);
            return (ItemHealth.Yellow, $"Gate \"{soon.Title}\" is due {when} with its Definition of Done at {percent} %");
        }
        return (ItemHealth.Green, "No milestone is overdue");
    }

    private static double Ratio(HealthMilestone m) => m.DodCounted > 0 ? (double)m.DodDone / m.DodCounted : 1;

    private static string DaysText(int days) => days == 1 ? "1 day" : $"{days} days";
}
