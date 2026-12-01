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
/// doesn't have, no <c>pgpm.ui</c>. SWE-agent's linter-guarded edit: an edit that breaks the syntax is refused.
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
        ["localStorage"] = "an app has no storage (use pgpm.keep)",
        ["sessionStorage"] = "an app has no storage (use pgpm.keep)",
        ["indexedDB"] = "an app has no storage",
        ["setTimeout"] = "an app has no timers",
        ["setInterval"] = "an app has no timers",
        ["requestAnimationFrame"] = "an app has no timers",
        ["require"] = "an app has no modules",
        ["Intl"] = "QuickJS has no Intl: use the elements' format setting or pgpm.format",
    };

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

    /// <summary>The lint warnings of a parsed program (at most 20).</summary>
    public static IReadOnlyList<JsWarning> Lint(Acornima.Ast.Program program, IReadOnlySet<string> apiNames, IReadOnlyCollection<string> datasets,
        IReadOnlySet<string>? fieldKeys)
    {
        var warnings = new List<JsWarning>();
        var declared = new HashSet<string>(StringComparer.Ordinal);
        var callsUi = false;
        foreach (var node in Walk(program))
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
        foreach (var node in Walk(program))
        {
            switch (node)
            {
                case ImportExpression:
                    warnings.Add(new JsWarning(node.Location.Start.Line, "import(): an app has no modules."));
                    break;
                case MemberExpression { Object: Identifier { Name: "pgpm" }, Property: Identifier p, Computed: false }:
                    if (p.Name == "ui")
                    {
                        callsUi = true;
                    }
                    if (apiNames.Count > 0 && !apiNames.Contains(p.Name))
                    {
                        warnings.Add(new JsWarning(node.Location.Start.Line, $"pgpm.{p.Name} is not in the API{Nearest(p.Name, apiNames)}."));
                    }
                    break;
                case MemberExpression { Object: MemberExpression { Object: Identifier { Name: "pgpm" }, Property: Identifier { Name: "data" } }, Property: Identifier d, Computed: false }
                    when !datasets.Contains(d.Name):
                    warnings.Add(new JsWarning(node.Location.Start.Line,
                        $"pgpm.data.{d.Name} is not one of the app's datasets ({string.Join(", ", datasets)}): add it, or it is undefined."));
                    break;
                case MemberExpression { Object: MemberExpression { Property: Identifier { Name: "fields" } }, Property: Identifier key, Computed: false }
                    when fieldKeys is not null && !fieldKeys.Contains(key.Name):
                    warnings.Add(new JsWarning(node.Location.Start.Line, $"fields.{key.Name} is not a field key{Nearest(key.Name, fieldKeys)}."));
                    break;
                case Identifier { Name: var name } when Missing.TryGetValue(name, out var why) && !declared.Contains(name):
                    warnings.Add(new JsWarning(node.Location.Start.Line, $"{name}: {why}."));
                    break;
            }
        }
        if (!callsUi)
        {
            warnings.Add(new JsWarning(1, "The code never calls pgpm.ui([...]): the app shows nothing."));
        }
        return warnings.DistinctBy(w => (w.Line, w.Message)).Take(20).ToList();
    }

    private static IEnumerable<Node> Walk(Node node)
    {
        var stack = new Stack<Node>();
        stack.Push(node);
        while (stack.Count > 0)
        {
            var current = stack.Pop();
            yield return current;
            foreach (var child in current.ChildNodes)
            {
                if (child is not null)
                {
                    stack.Push(child);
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
