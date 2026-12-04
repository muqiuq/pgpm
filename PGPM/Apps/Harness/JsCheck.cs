using Acornima;
using Acornima.Ast;

namespace PGPM.Apps.Harness;

/// <summary>A syntax error of an app's code: its 1-based line and column, the parser's words, and a numbered frame around it.</summary>
public sealed record JsSyntaxError(int Line, int Column, string Message, string Frame);

/// <summary>A lint warning (docs/25 §9.3.1 step 6): not an error; the model reads it with the change's result.</summary>
public sealed record JsWarning(int Line, string Message);

/// <summary>
/// The server's check of an app's code (docs/25 §9.3.1 steps 5–6, §9.4 layers 1–2): parsed with Acornima at the level QuickJS-NG
/// 0.17 takes (ES2023, as a script: no top-level <c>await</c>, <c>return</c> or <c>import</c>), then linted from the tree — globals
/// the sandbox doesn't have, <c>pgpm.*</c> names the API doesn't have, datasets the app doesn't name, field keys the catalogue
/// doesn't have, nothing drawn. SWE-agent's linter-guarded edit: an edit that breaks the syntax is refused. The lint knows the
/// app's mode (docs/30 §8.3): timers, the members of the other mode, intervals under a second and a stream not iterated.
/// </summary>
public static class JsCheck
{
    /// <summary>What the sandbox doesn't have (docs/25 §5.1): with the reason, for the warning.</summary>
    private static readonly Dictionary<string, string> Missing = new(StringComparer.Ordinal)
    {
        ["fetch"] = "an app has no network",
        ["XMLHttpRequest"] = "an app has no network",
        ["WebSocket"] = "an app has no network",
        ["window"] = "an app has no DOM",
        ["document"] = "an app has no DOM",
        ["localStorage"] = "an app has no browser storage: use pgpm.mine('…') (the user's own) or pgpm.shared('…') (every user's)",
        ["sessionStorage"] = "an app has no browser storage: use pgpm.keep for screen state",
        ["indexedDB"] = "an app has no browser storage: use pgpm.mine('…') or pgpm.shared('…')",
        ["require"] = "an app has no modules",
        ["Intl"] = "QuickJS has no Intl: use the elements' format setting or pgpm.format",
    };

    /// <summary>The engine's own timers: neither mode has them (docs/30 §6.7), each says what to use instead.</summary>
    private static readonly IReadOnlySet<string> Timers = new HashSet<string>(StringComparer.Ordinal) { "setTimeout", "setInterval", "requestAnimationFrame" };

    /// <summary>The press's abilities: in a live app they are <c>ev</c>'s only (docs/30 §6.4).</summary>
    private static readonly IReadOnlySet<string> Abilities = new HashSet<string>(StringComparer.Ordinal)
    {
        "create", "update", "delete", "link", "unlink", "download", "ai",
    };

    /// <summary>What a run app reads of its press from <c>pgpm</c>, a live app from <c>ev</c> (<c>pressed</c> is <c>ev.button</c>).</summary>
    private static readonly IReadOnlySet<string> PressReads = new HashSet<string>(StringComparer.Ordinal) { "pressed", "point", "row", "selection" };

    /// <summary>A live app's timers: at least 1,000 ms (docs/30 §6.7).</summary>
    private static readonly IReadOnlySet<string> Waits = new HashSet<string>(StringComparer.Ordinal) { "every", "after", "sleep" };

    public static Acornima.Ast.Program? Parse(string code, out JsSyntaxError? error)
    {
        try
        {
            var parser = new Parser(new ParserOptions { EcmaVersion = EcmaVersion.ES2023 });
            error = null;
            return parser.ParseScript(code);
        }
        catch (ParseErrorException e)
        {
            var line = Math.Max(1, e.LineNumber);
            error = new JsSyntaxError(line, e.Column + 1, e.Description, Frame(code, line, e.Column + 1));
            return null;
        }
    }

    /// <summary>The lines around <paramref name="line"/>, numbered, with a caret under the column.</summary>
    public static string Frame(string code, int line, int column, int around = 3)
    {
        var lines = code.Split('\n');
        var from = Math.Max(1, line - around);
        var to = Math.Min(lines.Length, line + around);
        var width = to.ToString().Length;
        var frame = new System.Text.StringBuilder();
        for (var n = from; n <= to; n++)
        {
            frame.Append(n == line ? "> " : "  ").Append(n.ToString().PadLeft(width)).Append(" | ").Append(lines[n - 1].TrimEnd('\r')).Append('\n');
            if (n == line && column > 0)
            {
                frame.Append("  ").Append(new string(' ', width)).Append(" | ").Append(new string(' ', column - 1)).Append("^\n");
            }
        }
        return frame.ToString().TrimEnd('\n');
    }

    /// <summary>
    /// The lint warnings of a parsed program (at most 20), for an app of <paramref name="mode"/>. <paramref name="modes"/> names the
    /// members that exist in one mode only (<c>app-api.json</c>'s <c>modes</c>); the others exist in both.
    /// </summary>
    public static IReadOnlyList<JsWarning> Lint(Acornima.Ast.Program program, IReadOnlySet<string> apiNames, IReadOnlyCollection<string> datasets,
        IReadOnlySet<string>? fieldKeys, string mode = AppModes.Run, IReadOnlyDictionary<string, string>? modes = null)
    {
        modes ??= new Dictionary<string, string>();
        var live = mode == AppModes.Live;
        var known = new HashSet<string>(apiNames, StringComparer.Ordinal);
        known.UnionWith(modes.Keys);
        var warnings = new List<JsWarning>();
        var declared = new HashSet<string>(StringComparer.Ordinal);
        var draws = false;
        foreach (var (node, _) in Walk(program))
        {
            switch (node)
            {
                case VariableDeclarator { Id: Identifier id }:
                    declared.Add(id.Name);
                    break;
                case FunctionDeclaration { Id: { } fn }:
                    declared.Add(fn.Name);
                    break;
            }
        }
        foreach (var (node, parent) in Walk(program))
        {
            var line = node.Location.Start.Line;
            switch (node)
            {
                case ImportExpression:
                    warnings.Add(new JsWarning(line, "import(): an app has no modules."));
                    break;
                case MemberExpression { Object: Identifier { Name: "pgpm" }, Property: Identifier p, Computed: false }:
                    if (p.Name == "ui" || (live && p.Name == "render"))
                    {
                        draws = true;
                    }
                    if (modes.TryGetValue(p.Name, out var only) && only != mode)
                    {
                        warnings.Add(new JsWarning(line, OtherMode(p.Name, only)));
                    }
                    else if (known.Count > 0 && !known.Contains(p.Name))
                    {
                        warnings.Add(new JsWarning(line, $"pgpm.{p.Name} is not in the API{Nearest(p.Name, known)}."));
                    }
                    break;
                case MemberExpression { Object: MemberExpression { Object: Identifier { Name: "pgpm" }, Property: Identifier { Name: "data" } }, Property: Identifier d, Computed: false }
                    when !datasets.Contains(d.Name):
                    warnings.Add(new JsWarning(line,
                        $"pgpm.data.{d.Name} is not one of the app's datasets ({string.Join(", ", datasets)}): add it, or it is undefined."));
                    break;
                case MemberExpression { Object: MemberExpression { Property: Identifier { Name: "fields" } }, Property: Identifier key, Computed: false }
                    when fieldKeys is not null && !fieldKeys.Contains(key.Name):
                    warnings.Add(new JsWarning(line, $"fields.{key.Name} is not a field key{Nearest(key.Name, fieldKeys)}."));
                    break;
                case CallExpression { Callee: MemberExpression { Object: Identifier { Name: "pgpm" }, Property: Identifier wait, Computed: false } } call
                    when live && Waits.Contains(wait.Name) && call.Arguments.FirstOrDefault() is NumericLiteral { Value: var ms } && ms < 1000:
                    warnings.Add(new JsWarning(line, FormattableString.Invariant($"pgpm.{wait.Name}({ms:0.###}): at least 1,000 ms; a shorter interval is raised to 1,000.")));
                    break;
                case CallExpression { Callee: MemberExpression { Object: MemberExpression { Property: Identifier { Name: "ai" }, Computed: false }, Property: Identifier { Name: "stream" }, Computed: false } } stream
                    when live && !(parent is ForOfStatement { Await: true } loop && ReferenceEquals(loop.Right, stream)):
                    warnings.Add(new JsWarning(line, "ev.ai.stream(…) gives its parts as they come: iterate it: for await (const part of ev.ai.stream(…))."));
                    break;
                case Identifier { Name: var name } when Timers.Contains(name) && !declared.Contains(name):
                    warnings.Add(new JsWarning(line, live
                        ? $"{name}: use pgpm.every / pgpm.after / pgpm.sleep."
                        : $"{name}: a run app has no timers: make it a live app (mode: live) and use pgpm.every / pgpm.after."));
                    break;
                case Identifier { Name: var name } when Missing.TryGetValue(name, out var why) && !declared.Contains(name):
                    warnings.Add(new JsWarning(line, $"{name}: {why}."));
                    break;
            }
        }
        if (!draws)
        {
            warnings.Add(live
                ? new JsWarning(1, "The code never calls pgpm.render or pgpm.ui: the app shows nothing; a live app draws with pgpm.render(() => […]).")
                : new JsWarning(1, "The code never calls pgpm.ui([...]): the app shows nothing."));
        }
        return warnings.DistinctBy(w => (w.Line, w.Message)).Take(20).ToList();
    }

    /// <summary>What a member of the other mode says (docs/30 §8.3).</summary>
    private static string OtherMode(string name, string only) => only == AppModes.Live
        ? $"pgpm.{name} needs mode: live."
        : Abilities.Contains(name)
            ? $"pgpm.{name}: in a live app, use ev.{name} inside a press handler: pgpm.on('name', async (ev) => …)."
            : PressReads.Contains(name)
                ? $"pgpm.{name}: in a live app, read ev.{(name == "pressed" ? "button" : name)} in the press handler."
                : $"pgpm.{name} exists in run apps only.";

    /// <summary>Every node of the tree with its parent (null for the root).</summary>
    private static IEnumerable<(Node Node, Node? Parent)> Walk(Node node)
    {
        var stack = new Stack<(Node, Node?)>();
        stack.Push((node, null));
        while (stack.Count > 0)
        {
            var (current, parent) = stack.Pop();
            yield return (current, parent);
            foreach (var child in current.ChildNodes)
            {
                if (child is not null)
                {
                    stack.Push((child, current));
                }
            }
        }
    }

    /// <summary>": did you mean x?" for the closest name within two edits, or nothing.</summary>
    internal static string Nearest(string name, IEnumerable<string> names)
    {
        var best = names.Select(n => (n, d: Distance(name.ToLowerInvariant(), n.ToLowerInvariant()))).Where(x => x.d <= Math.Max(2, name.Length / 4))
            .OrderBy(x => x.d).FirstOrDefault();
        return best.n is null ? "" : $": did you mean {best.n}?";
    }

    private static int Distance(string a, string b)
    {
        var row = Enumerable.Range(0, b.Length + 1).ToArray();
        for (var i = 1; i <= a.Length; i++)
        {
            var previous = row[0];
            row[0] = i;
            for (var j = 1; j <= b.Length; j++)
            {
                var keep = row[j];
                row[j] = Math.Min(Math.Min(row[j] + 1, row[j - 1] + 1), previous + (a[i - 1] == b[j - 1] ? 0 : 1));
                previous = keep;
            }
        }
        return row[b.Length];
    }
}
