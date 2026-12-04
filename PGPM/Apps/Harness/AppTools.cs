using System.Text.Json.Nodes;
using PGPM.Ai;

namespace PGPM.Apps.Harness;

/// <summary>
/// The chat's tools (docs/25 §9.3): seven, each with one purpose, serialised once — the list is byte-identical in every request
/// and for every model of a format, so the cache holds (Manus). A model with <c>edit_format = patch</c> gets OpenRouter's
/// <c>apply_patch</c> in place of <c>edit_code</c> (D-N5). Descriptions say what to pass and what comes back; no tool asks for what
/// the harness knows (the app's id, its version: Anthropic's and OpenAI's tool guides).
/// </summary>
public static class AppTools
{
    public const string ViewApp = "view_app";
    public const string DescribeData = "describe_data";
    public const string SampleData = "sample_data";
    public const string EditCode = "edit_code";
    public const string WriteCode = "write_code";
    public const string RunApp = "run_app";
    public const string AskUser = "ask_user";

    /// <summary>The browser's tools: answered by the device that started the run (docs/25 §9.2).</summary>
    public static readonly IReadOnlySet<string> Client = new HashSet<string>(StringComparer.Ordinal) { SampleData, RunApp };

    private static JsonObject Obj(JsonObject properties, params string[] required) => new()
    {
        ["type"] = "object",
        ["properties"] = properties,
        ["required"] = new JsonArray([.. required.Select(r => (JsonNode)r)]),
        ["additionalProperties"] = false,
    };

    private static JsonObject Str(string description) => new() { ["type"] = "string", ["description"] = description };

    private static JsonObject Int(string description) => new() { ["type"] = "integer", ["description"] = description };

    private static JsonObject Strings(string description) => new()
    {
        ["type"] = "array", ["items"] = new JsonObject { ["type"] = "string" }, ["description"] = description,
    };

    private static readonly AiToolSpec View = new(ViewApp,
        "Shows the app's current code with line numbers (the numbers are not part of the code), its version, mode, settings, datasets "
        + "and flags. "
        + "Give from_line and to_line for a part of a long app.",
        Obj(new JsonObject { ["from_line"] = Int("First line to show (1-based)."), ["to_line"] = Int("Last line to show.") }));

    private static readonly AiToolSpec Describe = new(DescribeData,
        "Describes the datasets an app can read (the shape of their rows) and this instance's catalogue as the user sees it: item "
        + "types, statuses with their categories, every field with key, label, type and options, templates, report types, roles; "
        + "and the app's storage: its shared collections and the user's own, with counts and a few entries. "
        + "Use it before relying on a field key, a status name or a collection.",
        Obj(new JsonObject
        {
            ["datasets"] = Strings("The datasets to describe (items, milestones, reports, requests, assignments, links, maps, persons); all when left out."),
            ["detail"] = new JsonObject
            {
                ["type"] = "string", ["enum"] = new JsonArray("summary", "full"),
                ["description"] = "summary (default) lists up to 8 options per field; full lists them all.",
            },
        }));

    private static readonly AiToolSpec Sample = new(SampleData,
        "Shows up to 20 rows of a dataset exactly as the app's code gets them, compact: a header line and one line per row. Long "
        + "texts are cut, confidential fields left out. Use it to see real values: option labels, empty fields, dates.",
        Obj(new JsonObject
        {
            ["dataset"] = Str("items, milestones, reports, requests, assignments, links, maps or persons."),
            ["where"] = new JsonObject
            {
                ["type"] = "object", ["description"] = "Only rows whose paths have these values: {\"type\": \"project\", \"status.category\": \"active\"}.",
            },
            ["columns"] = Strings("The paths to show (key, title, status.name, fields.budget); a useful set when left out."),
            ["limit"] = Int("1 to 20; 10 when left out."),
        }, "dataset"));

    private static readonly JsonObject AppDetails = new()
    {
        ["datasets"] = Strings("The datasets the app reads, all of them: items, milestones, reports, requests, assignments, links, maps, persons."),
        ["name"] = Str("A new name for the app (at most 120 characters)."),
        ["description"] = Str("A new one-paragraph description."),
        ["mode"] = new JsonObject
        {
            ["type"] = "string", ["enum"] = new JsonArray("run", "live"),
            ["description"] = "run (the default): the app runs from top to bottom on every event. live: a session while the app is shown, "
                + "with timers, awaits and state in memory. Left out, the mode stays.",
        },
        ["background"] = new JsonObject
        {
            ["type"] = "boolean",
            ["description"] = "A live app's timers keep running while it isn't shown (only while a PGPM tab is open). Left out, it stays.",
        },
    };

    private static readonly AiToolSpec Edit = new(EditCode,
        "Changes the app's code in place. Each edit replaces old_string, which must occur in the code exactly once (unless "
        + "replace_all), with new_string; all edits of a call apply, or none. Quote the code exactly as it is now, without line "
        + "numbers. The result shows the changed lines, and the checks: parse, types, the app run in the user's browser with its "
        + "screen as text, warnings.",
        Obj(new JsonObject
        {
            ["edits"] = new JsonObject
            {
                ["type"] = "array",
                ["items"] = Obj(new JsonObject
                {
                    ["old_string"] = Str("The exact code to replace, with enough lines around it to be unique."),
                    ["new_string"] = Str("The code to put in its place."),
                    ["replace_all"] = new JsonObject { ["type"] = "boolean", ["description"] = "Replace every occurrence (renaming)." },
                }, "old_string", "new_string"),
            },
            ["summary"] = Str("One line for the user: what this change does (\"Added a KPI of late milestones\")."),
            ["datasets"] = AppDetails["datasets"]!.DeepClone(),
            ["name"] = AppDetails["name"]!.DeepClone(),
            ["description"] = AppDetails["description"]!.DeepClone(),
            ["mode"] = AppDetails["mode"]!.DeepClone(),
            ["background"] = AppDetails["background"]!.DeepClone(),
        }, "edits", "summary"));

    private static readonly AiToolSpec Write = new(WriteCode,
        "Replaces the app's whole code: for a new app, or when most of it changes. Give the datasets it reads. The result shows the "
        + "checks: parse, types, the app run in the user's browser with its screen as text, warnings.",
        Obj(new JsonObject
        {
            ["code"] = Str("The whole JavaScript code of the app."),
            ["datasets"] = AppDetails["datasets"]!.DeepClone(),
            ["summary"] = Str("One line for the user: what this version does."),
            ["name"] = AppDetails["name"]!.DeepClone(),
            ["description"] = AppDetails["description"]!.DeepClone(),
            ["mode"] = AppDetails["mode"]!.DeepClone(),
            ["background"] = AppDetails["background"]!.DeepClone(),
        }, "code", "datasets", "summary"));

    private static readonly AiToolSpec Run = new(RunApp,
        "Runs the app in the user's browser and describes its screen as text, with errors and warnings. With probe, it then sets "
        + "inputs and presses buttons, step by step, and tells what changed on the screen and what the buttons would write: writes are "
        + "shown, never applied. With screenshot, a picture of the screen comes too (only for models that see images; at most twice per run).",
        Obj(new JsonObject
        {
            ["probe"] = new JsonObject
            {
                ["type"] = "array",
                ["description"] = "Steps: {\"set\": {\"phase\": \"PoC\"}} sets inputs, {\"press\": \"review\"} presses a button, "
                    + "{\"row\": {\"table\": \"name\", \"index\": 0}} clicks a table row. Live apps also: {\"wait\": 30000} advances the "
                    + "app's virtual clock (timers fire, nothing waits for real), {\"data\": \"changed\"} a data change, {\"hide\": true} "
                    + "and {\"show\": true} the app hidden and shown again, {\"confirm\": false} the answer to the next ev.confirm (true when "
                    + "left out).",
                ["items"] = new JsonObject { ["type"] = "object" },
            },
            ["screenshot"] = new JsonObject { ["type"] = "boolean", ["description"] = "Also a picture of the screen." },
        }));

    private static readonly AiToolSpec Ask = new(AskUser,
        "Asks the user a question and ends your turn; their answer starts the next one. Only when the request can be read in ways "
        + "that lead to different apps and the data can't tell which.",
        Obj(new JsonObject
        {
            ["question"] = Str("The question, short."),
            ["choices"] = Strings("Up to 4 answers to choose from; the user may also write their own."),
        }, "question"));

    /// <summary>For models with <c>edit_code</c>.</summary>
    public static readonly IReadOnlyList<AiToolSpec> Replace = [View, Describe, Sample, Edit, Write, Run, Ask];

    /// <summary>For models with <c>apply_patch</c> (its tool comes from the transport): <c>edit_code</c> left out.</summary>
    public static readonly IReadOnlyList<AiToolSpec> Patch = [View, Describe, Sample, Write, Run, Ask];
}
