using System.Linq.Expressions;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;

namespace PGPM.Sync.History;

/// <summary>The History's filters (docs/11 §2.4), <c>?what=</c>: each row of <c>change_log</c> belongs to one of them, or to none.</summary>
public static class HistoryWhat
{
    public const string Content = "content";
    public const string Status = "status";
    public const string Fields = "fields";
    public const string Persons = "persons";
    public const string Milestones = "milestones";
    public const string Files = "files";
    public const string Links = "links";
    public const string Sharing = "sharing";
    public const string Conflicts = "conflicts";

    /// <summary>Form requests (doc 17 §2.4): asked, entered (the values a request's person entered for it), submitted, cancelled.</summary>
    public const string Requests = "requests";

    /// <summary>Status reports (doc 16 §2.6): written, changed, deleted.</summary>
    public const string Reports = "reports";

    /// <summary>Comments (doc 32 §4.1): written, edited, re-levelled, deleted.</summary>
    public const string Comments = "comments";

    public static readonly IReadOnlyList<string> All = [Content, Status, Fields, Persons, Milestones, Files, Links, Sharing, Conflicts, Requests, Reports, Comments];
}

/// <summary>
/// How a key's values are shown (the client's <c>historyText</c>, the MCP text): the raw values stay in the entry, the type
/// says how to read them. <see cref="Field"/> is a field value's: the field's own type and configuration come with the change.
/// </summary>
public static class HistoryTypes
{
    public const string Text = "text";
    /// <summary>Several lines (a note, a gate's decision note): shown when short, else <i>changed</i> with <i>Show changes</i>.</summary>
    public const string LongText = "longtext";
    /// <summary>Always <i>changed</i>, with <i>Show changes</i> (the diff).</summary>
    public const string Markdown = "markdown";
    public const string Date = "date";
    public const string Number = "number";
    public const string Percent = "percent";
    public const string Bool = "bool";
    public const string Tags = "tags";
    public const string Color = "color";
    /// <summary>Only that it changed (a cover image): <i>added</i>, <i>changed</i>, <i>removed</i>.</summary>
    public const string Changed = "changed";
    public const string Access = "access";
    public const string MilestoneStatus = "milestone_status";
    public const string GateDecision = "gate_decision";
    public const string DodState = "dod_state";
    /// <summary>A form request's state (doc 17): open, submitted, cancelled; and why it ended.</summary>
    public const string RequestState = "request_state";
    public const string RequestEnding = "request_ending";
    /// <summary>A status report's review (doc 21 §4): to review, reviewed.</summary>
    public const string ReviewState = "review_state";
    /// <summary>A field value: <see cref="HistoryRefKinds"/> persons, the options from the change's <c>config</c>.</summary>
    public const string Field = "field";

    /// <summary>A confidentiality level (docs/14): 1 Normal, 2 Confidential, 3 Strictly confidential.</summary>
    public const string Level = "level";

    /// <summary>References: the value is an id, named by the operation's <c>refs</c>.</summary>
    public const string Status = HistoryRefKinds.Status;
    public const string User = HistoryRefKinds.User;
    public const string Template = HistoryRefKinds.Template;
    public const string Item = HistoryRefKinds.Item;
    public const string ReportType = HistoryRefKinds.ReportType;

    /// <summary>A key the catalog doesn't know: its value as text, or <see cref="Changed"/> when it holds an id.</summary>
    public const string Raw = "raw";
}

/// <summary>The kinds of <c>refs</c>: what an id in a value or a subject names.</summary>
public static class HistoryRefKinds
{
    public const string Status = "status";
    public const string User = "user";
    public const string Person = "person";
    public const string Template = "template";
    public const string Item = "item";
    public const string Group = "group";
    public const string File = "file";
    public const string Milestone = "milestone";
    public const string ReportType = "report_type";
}

/// <summary>A key in the History: its label, how its values are shown, and its filter when not its table's.</summary>
public sealed record HistoryField(string Label, string Type, string? What = null);

/// <summary>
/// What the History knows of each table (docs/11 §2.2): the filter its rows belong to and the label and type of each wire
/// key. The keys a table never shows are its <see cref="SyncTable.HistoryHidden"/>; a key that is neither is shown with
/// its name as the label (<see cref="Humanize"/>), never an id. Extending it: a new column is a line here (or in its
/// table's <c>HistoryHidden</c>); a new table a line in <see cref="Tables"/>, its keys here, and its subject in
/// <see cref="HistoryPresenter"/> (without one it is named after the table).
/// </summary>
public static class HistoryCatalog
{
    /// <summary>The filter of a table's rows (a key's <see cref="HistoryField.What"/> overrides it for updates).</summary>
    public static readonly IReadOnlyDictionary<string, string> Tables = new Dictionary<string, string>(StringComparer.Ordinal)
    {
        ["items"] = HistoryWhat.Content,
        ["field_values"] = HistoryWhat.Fields,
        ["item_sections"] = HistoryWhat.Fields,
        ["assignments"] = HistoryWhat.Persons,
        ["milestones"] = HistoryWhat.Milestones,
        ["dod_items"] = HistoryWhat.Milestones,
        ["files"] = HistoryWhat.Files,
        ["item_links"] = HistoryWhat.Links,
        ["form_requests"] = HistoryWhat.Requests,
        ["status_reports"] = HistoryWhat.Reports,
        ["comments"] = HistoryWhat.Comments,
    };

    /// <summary>The labelled keys of each table, by wire key.</summary>
    public static readonly IReadOnlyDictionary<string, IReadOnlyDictionary<string, HistoryField>> Fields =
        new Dictionary<string, IReadOnlyDictionary<string, HistoryField>>(StringComparer.Ordinal)
        {
            ["items"] = Keys(
                ("title", new("Title", HistoryTypes.Text)),
                ("description", new("Description", HistoryTypes.Markdown)),
                // P1 (docs/10): a project's status line.
                ("statusLine", new("Status line", HistoryTypes.Text)),
                ("statusId", new("Status", HistoryTypes.Status, HistoryWhat.Status)),
                ("color", new("Colour", HistoryTypes.Color)),
                ("imageFileId", new("Cover image", HistoryTypes.Changed)),
                ("tags", new("Tags", HistoryTypes.Tags)),
                ("pinned", new("Pinned", HistoryTypes.Bool)),
                // doc 32 §5: the traffic light.
                ("health", new("Traffic light", HistoryTypes.Text)),
                ("healthOff", new("Traffic light off", HistoryTypes.Bool)),
                // doc 32 §6, §7: below which item; tasks switched on, the board's columns; a task's tick, column and due date.
                ("parentItemId", new("Below", HistoryTypes.Item, HistoryWhat.Links)),
                ("tasksEnabled", new("Tasks", HistoryTypes.Bool)),
                ("taskColumns", new("Task board's columns", HistoryTypes.Changed)),
                ("taskDone", new("Done", HistoryTypes.Bool, HistoryWhat.Status)),
                ("taskColumn", new("Column", HistoryTypes.Text, HistoryWhat.Status)),
                ("taskDue", new("Due", HistoryTypes.Date)),
                // doc 32 §9: a meeting's when and where.
                ("meetingStart", new("Began", HistoryTypes.Text)),
                ("meetingEnd", new("Ended", HistoryTypes.Text)),
                ("meetingPlace", new("Place", HistoryTypes.Text)),
                ("ownerUserId", new("Owner", HistoryTypes.User, HistoryWhat.Sharing)),
                ("originItemId", new("Converted from", HistoryTypes.Item, HistoryWhat.Links)),
                ("convertedToItemId", new("Converted to", HistoryTypes.Item, HistoryWhat.Links)),
                ("leadOrganisation", new("Organisation", HistoryTypes.Text)),
                ("leadValue", new("Estimated value", HistoryTypes.Number)),
                ("leadCurrency", new("Currency", HistoryTypes.Text)),
                ("leadProbability", new("Probability", HistoryTypes.Percent)),
                ("leadDecisionDate", new("Expected decision date", HistoryTypes.Date)),
                ("leadNextAction", new("Next action", HistoryTypes.Text)),
                ("leadNextActionDue", new("Next action due", HistoryTypes.Date)),
                ("leadSource", new("Source", HistoryTypes.Text)),
                ("projectTemplateId", new("Template", HistoryTypes.Template)),
                ("projectStartDate", new("Start date", HistoryTypes.Date)),
                ("projectEndDate", new("End date", HistoryTypes.Date)),
                // The rows the sharing writes (action share): one change per group, labelled with the group's name.
                ("share", new("Sharing", HistoryTypes.Access, HistoryWhat.Sharing))),
            ["field_values"] = Keys(
                ("value", new("Value", HistoryTypes.Field)),
                // docs/08: a field's one-line comment.
                ("comment", new("Comment", HistoryTypes.Text))),
            ["item_sections"] = Keys(),
            ["assignments"] = Keys(
                ("role", new("Role", HistoryTypes.Text)),
                // doc 15: the configured role, shown as the access it grants (the presenter reads it; none: not shown).
                ("roleId", new("Access", HistoryTypes.Access, HistoryWhat.Sharing))),
            ["milestones"] = Keys(
                ("title", new("Title", HistoryTypes.Text)),
                ("description", new("Description", HistoryTypes.Markdown)),
                ("dueDate", new("Due", HistoryTypes.Date)),
                ("status", new("Status", HistoryTypes.MilestoneStatus)),
                ("decision", new("Decision", HistoryTypes.GateDecision)),
                ("decisionNote", new("Decision note", HistoryTypes.LongText)),
                ("onGoStatusId", new("Status on go", HistoryTypes.Status)),
                ("onNoGoStatusId", new("Status on no-go", HistoryTypes.Status)),
                ("color", new("Colour", HistoryTypes.Color))),
            ["dod_items"] = Keys(
                ("text", new("Criterion", HistoryTypes.Text)),
                ("state", new("State", HistoryTypes.DodState)),
                ("note", new("Note", HistoryTypes.LongText))),
            ["files"] = Keys(("fileName", new("File name", HistoryTypes.Text))),
            ["item_links"] = Keys(),
            // doc 17: the request's own keys; its section and person are the subject, who submitted when the entry's.
            ["form_requests"] = Keys(
                ("message", new("Message", HistoryTypes.LongText)),
                ("dueOn", new("Due", HistoryTypes.Date)),
                ("state", new("State", HistoryTypes.RequestState)),
                ("revision", new("Revision", HistoryTypes.Number)),
                ("endedWhy", new("Ended", HistoryTypes.RequestEnding))),
            // doc 16: a status report; its type and title are the subject.
            ["status_reports"] = Keys(
                ("typeId", new("Type", HistoryTypes.ReportType)),
                ("title", new("Title", HistoryTypes.Text)),
                ("summary", new("Short description", HistoryTypes.LongText)),
                ("body", new("Long description", HistoryTypes.Markdown)),
                ("occurredOn", new("Occurred on", HistoryTypes.Date)),
                ("level", new("Confidentiality", HistoryTypes.Level)),
                ("statusLine", new("Status line", HistoryTypes.Text)),
                ("setsHealth", new("Traffic light", HistoryTypes.Text)),
                // doc 21 §4: its review.
                ("reviewState", new("Review", HistoryTypes.ReviewState)),
                ("reviewNote", new("Review note", HistoryTypes.LongText))),
            // doc 32 §4: a comment; its author is the entry's user.
            ["comments"] = Keys(
                ("body", new("Comment", HistoryTypes.Markdown)),
                ("level", new("Confidentiality", HistoryTypes.Level))),
        };

    private static Dictionary<string, HistoryField> Keys(params (string Key, HistoryField Field)[] keys) =>
        keys.ToDictionary(k => k.Key, k => k.Field, StringComparer.Ordinal);

    /// <summary>The key's label and type; an unknown key of any table is labelled by its name and shown raw.</summary>
    public static HistoryField FieldOf(string table, string key) =>
        Fields.TryGetValue(table, out var keys) && keys.TryGetValue(key, out var field) ? field : new HistoryField(Humanize(key), HistoryTypes.Raw);

    /// <summary>The filter a key's change belongs to: its own, else its table's; null for a table the catalog doesn't know.</summary>
    public static string? WhatOf(string table, string? key) =>
        key is not null && Fields.TryGetValue(table, out var keys) && keys.TryGetValue(key, out var field) && field.What is { } what ? what
        : Tables.GetValueOrDefault(table);

    /// <summary>"leadNextAction" → "Lead next action", "field_comments" → "Field comments".</summary>
    public static string Humanize(string name)
    {
        var words = System.Text.RegularExpressions.Regex.Replace(name.Replace('_', ' ').Replace('.', ' '), "([a-z0-9])([A-Z])", "$1 $2").Trim().ToLowerInvariant();
        return words.Length == 0 ? name : char.ToUpperInvariant(words[0]) + words[1..];
    }

    // --- the filters in SQL ---------------------------------------------------------------------------------------------

    /// <summary>
    /// The rows of one filter, as a predicate the database evaluates (paging stays correct): a table's rows belong to its
    /// filter; an update (or a share) to every filter one of its keys belongs to – a create, delete or restore to the table's.
    /// Conflicts and their resolutions are <see cref="HistoryWhat.Conflicts"/> only.
    /// </summary>
    public static Expression<Func<ChangeLogEntity, bool>> Filter(string what)
    {
        if (what == HistoryWhat.Conflicts)
        {
            return c => c.Action == ChangeActions.Conflict || c.Action == ChangeActions.ConflictResolved;
        }
        Expression<Func<ChangeLogEntity, bool>>? any = null;
        foreach (var (table, tableWhat) in Tables)
        {
            var keys = Fields.GetValueOrDefault(table) ?? new Dictionary<string, HistoryField>();
            var keysIn = keys.Where(k => (k.Value.What ?? tableWhat) == what).Select(k => k.Key).ToList();
            var keysOut = keys.Where(k => (k.Value.What ?? tableWhat) != what).Select(k => k.Key).ToList();
            Expression<Func<ChangeLogEntity, bool>>? rows = null;
            if (tableWhat == what && keysOut.Count == 0)
            {
                rows = c => c.Entity == table;
            }
            else if (tableWhat == what)
            {
                Expression<Func<ChangeLogEntity, bool>> notAChange = c => c.Entity == table && c.Action != ChangeActions.Update && c.Action != ChangeActions.Share;
                rows = keysIn.Count == 0 ? notAChange : Or(notAChange, And(c => c.Entity == table, Changes(keysIn)));
            }
            else if (keysIn.Count > 0)
            {
                rows = And(c => c.Entity == table && (c.Action == ChangeActions.Update || c.Action == ChangeActions.Share), Changes(keysIn));
            }
            if (rows is not null)
            {
                any = any is null ? rows : Or(any, rows);
            }
        }
        return And(c => c.Action != ChangeActions.Conflict && c.Action != ChangeActions.ConflictResolved, any ?? (c => false));
    }

    /// <summary>
    /// The rows worth an entry: an update of hidden keys only (a re-order, an upload's state) is none, nor a conflict on a
    /// hidden key. For every table with a History; their keys from the model.
    /// </summary>
    public static Expression<Func<ChangeLogEntity, bool>> Shown(Data.PgpmDbContext db)
    {
        Expression<Func<ChangeLogEntity, bool>> all = c => true;
        foreach (var table in SyncTables.All.Where(t => t.History && t.HistoryHidden.Count > 0))
        {
            var name = table.Name;
            var shown = ShownKeys(db, table);
            Expression<Func<ChangeLogEntity, bool>> other = c => c.Entity != name || c.Action != ChangeActions.Update;
            all = And(all, shown.Count == 0 ? other : Or(other, Changes(shown)));
            Expression<Func<ChangeLogEntity, bool>> noConflict = c => c.Entity != name
                || (c.Action != ChangeActions.Conflict && c.Action != ChangeActions.ConflictResolved);
            all = And(all, Or(noConflict, Not(Conflicts(table.HistoryHidden))));
        }
        return all;
    }

    /// <summary>The keys of a table the History shows: every recorded one but its <see cref="SyncTable.HistoryHidden"/>.</summary>
    public static IReadOnlyList<string> ShownKeys(Data.PgpmDbContext db, SyncTable table) =>
        [.. table.Columns(db).Select(c => c.Key).Where(k => k != "id" && !SyncedEntity.WireColumns.Contains(k) && !table.Hidden.Contains(k)
            && !table.NotInHistory.Contains(k) && !table.HistoryHidden.Contains(k))];

    /// <summary>The row's changes name one of the keys: <c>changes @&gt; '[{"field": "title"}]' OR …</c>.</summary>
    private static Expression<Func<ChangeLogEntity, bool>> Changes(IEnumerable<string> keys) =>
        keys.Select(k => Contains(new JsonArray(new JsonObject { ["field"] = k }).ToJsonString())).Aggregate(Or);

    /// <summary>A conflict's (or resolution's) object names one of the keys.</summary>
    private static Expression<Func<ChangeLogEntity, bool>> Conflicts(IEnumerable<string> keys) =>
        keys.Select(k => Contains(new JsonObject { ["field"] = k }.ToJsonString())).Aggregate(Or);

    private static Expression<Func<ChangeLogEntity, bool>> Contains(string json) => c => EF.Functions.JsonContains(c.Changes, json);

    private static Expression<Func<ChangeLogEntity, bool>> And(Expression<Func<ChangeLogEntity, bool>> a, Expression<Func<ChangeLogEntity, bool>> b) =>
        Combine(a, b, Expression.AndAlso);

    private static Expression<Func<ChangeLogEntity, bool>> Or(Expression<Func<ChangeLogEntity, bool>> a, Expression<Func<ChangeLogEntity, bool>> b) =>
        Combine(a, b, Expression.OrElse);

    private static Expression<Func<ChangeLogEntity, bool>> Not(Expression<Func<ChangeLogEntity, bool>> a) =>
        Expression.Lambda<Func<ChangeLogEntity, bool>>(Expression.Not(a.Body), a.Parameters);

    private static Expression<Func<ChangeLogEntity, bool>> Combine(Expression<Func<ChangeLogEntity, bool>> a, Expression<Func<ChangeLogEntity, bool>> b,
        Func<Expression, Expression, BinaryExpression> join)
    {
        var body = new Rebind(b.Parameters[0], a.Parameters[0]).Visit(b.Body);
        return Expression.Lambda<Func<ChangeLogEntity, bool>>(join(a.Body, body), a.Parameters);
    }

    /// <summary>One lambda's parameter replaced by another's, so that two predicates combine into one.</summary>
    private sealed class Rebind(ParameterExpression from, ParameterExpression to) : ExpressionVisitor
    {
        protected override Expression VisitParameter(ParameterExpression node) => node == from ? to : base.VisitParameter(node);
    }
}
