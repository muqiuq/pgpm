using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using PGPM.Auth.Rights;
using PGPM.Data;
using PGPM.Items;
using static PGPM.Mcp.Tools.ToolArgs;

namespace PGPM.Mcp.Tools;

/// <summary>
/// <c>evaluate_health</c> (doc 32 §5.3): the traffic light a project's milestones suggest, with its reason – what the browser's
/// <i>Evaluate from milestones</i> shows. It writes nothing; <c>update_item health</c> sets it.
/// </summary>
public static class HealthTools
{
    public static IReadOnlyList<ToolSpec> All =>
    [
        new("evaluate_health", "Evaluate a project's traffic light",
            "Suggests a project's traffic light from its milestones and gates, with the reason: red when the latest gate decision is a " +
            "no-go, two or more milestones are overdue, or one is more than 14 days overdue; yellow when one is overdue, or a gate is due " +
            "within 7 days with less than half its Definition of Done met; green otherwise. Writes nothing: update_item health sets it.",
            ToolArgs.Schema(Text("item", "The project: id or key (P-3)", required: true)),
            null, Level.None, ToolKind.Read, EvaluateAsync),
    ];

    private static async Task<object> EvaluateAsync(JsonElement args, ToolContext ctx, PgpmDbContext db, CancellationToken ct)
    {
        var item = await ItemViews.FindAsync(TextOf(args, "item", 1, 64), ctx, db, ct);
        if (!ItemTypeCatalog.Of(item.Type).HasMilestones)
        {
            throw ToolException.Invalid("Only projects have milestones to evaluate.");
        }
        var milestones = await db.Milestones.AsNoTracking().Where(m => m.ItemId == item.Id && !m.Deleted)
            .Select(m => new
            {
                m.Title, m.Kind, m.Status, m.DueDate, m.Decision, m.DecidedAt,
                Done = db.DodItems.Count(d => d.MilestoneId == m.Id && !d.Deleted && d.State == DodState.Done),
                Counted = db.DodItems.Count(d => d.MilestoneId == m.Id && !d.Deleted && d.State != DodState.Na),
            }).ToListAsync(ct);
        var (health, reason) = HealthRule.Evaluate(
            [.. milestones.Select(m => new HealthMilestone(m.Title, m.Kind, m.Status, m.DueDate, m.Decision ?? GateDecision.Pending, m.DecidedAt, m.Done, m.Counted))],
            ItemTools.Today());
        ctx.Summary = $"{ItemViews.KeyOf(item)}: {(health is { } h ? EnumText.Of(h) : "nothing to evaluate")}";
        ctx.Target("item", item.Id, item.Title);
        return new { item = ItemViews.KeyOf(item), health = health is { } x ? EnumText.Of(x) : null, reason, current = item.Health is { } c ? EnumText.Of(c) : null };
    }
}
