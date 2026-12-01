using System.Text;
using System.Text.RegularExpressions;

namespace PGPM.Apps.Harness;

/// <summary>One replacement of <c>edit_code</c> (docs/25 §9.3.1).</summary>
public sealed record StringEdit(string OldString, string NewString, bool ReplaceAll = false);

/// <summary>What an edit did: the new code, which fallback matched (if one did), and the changed region.</summary>
public sealed record EditResult(string Code, IReadOnlyList<string> Fallbacks, int FirstLine, int LastLine);

/// <summary>An edit that doesn't apply, in words the model can act on.</summary>
public sealed class EditException(string message) : Exception(message);

/// <summary>
/// The edits of the chat (docs/25 §9.3.1): string replacement for every model — each <c>old_string</c> exactly once unless
/// <c>replace_all</c>, all edits of a call or none — with Aider's and Gemini CLI's lenient fallbacks in order (line endings,
/// trailing whitespace, indentation, over-escaped text), applied only when exactly one candidate results; and OpenAI's V4A patch
/// for the models given <c>apply_patch</c>.
/// </summary>
public static partial class CodeEdits
{
    public static EditResult Apply(string code, IReadOnlyList<StringEdit> edits)
    {
        if (edits.Count == 0)
        {
            throw new EditException("No edits: give at least one {old_string, new_string}.");
        }
        var text = code.Replace("\r\n", "\n");
        var fallbacks = new List<string>();
        var first = int.MaxValue;
        var last = 0;
        for (var i = 0; i < edits.Count; i++)
        {
            var e = edits[i];
            var label = edits.Count > 1 ? $"Edit {i + 1}: " : "";
            if (e.OldString.Length == 0)
            {
                throw new EditException($"{label}old_string is empty: quote the lines to replace (use write_code for a whole new app).");
            }
            if (e.OldString == e.NewString)
            {
                throw new EditException($"{label}old_string and new_string are the same: nothing would change.");
            }
            var (start, length, how) = Find(text, e, label);
            if (how is not null)
            {
                fallbacks.Add(how);
            }
            var newText = how == "indentation" ? Reindent(e.NewString, e.OldString, text.Substring(start, length)) : Unescaped(e.NewString, how);
            if (e.ReplaceAll && how is null)
            {
                var count = Count(text, e.OldString.Replace("\r\n", "\n"));
                text = text.Replace(e.OldString.Replace("\r\n", "\n"), newText.Replace("\r\n", "\n"), StringComparison.Ordinal);
                first = Math.Min(first, LineOf(text, start));
                last = Math.Max(last, LineOf(text, start) + newText.Count(c => c == '\n'));
                _ = count;
                continue;
            }
            text = string.Concat(text.AsSpan(0, start), newText.Replace("\r\n", "\n"), text.AsSpan(start + length));
            first = Math.Min(first, LineOf(text, start));
            last = Math.Max(last, LineOf(text, start) + newText.Count(c => c == '\n'));
        }
        return new EditResult(text, fallbacks, first == int.MaxValue ? 1 : first, Math.Max(last, first));
    }

    private static (int Start, int Length, string? How) Find(string text, StringEdit e, string label)
    {
        var wanted = e.OldString.Replace("\r\n", "\n");
        var exact = Positions(text, wanted);
        if (exact.Count == 1 || (exact.Count > 1 && e.ReplaceAll))
        {
            return (exact[0], wanted.Length, null);
        }
        if (exact.Count > 1)
        {
            throw new EditException($"{label}Found {exact.Count} matches of old_string, at lines {string.Join(", ", exact.Select(p => LineOf(text, p)))}: "
                + "add surrounding lines to make it unique, or set replace_all.");
        }
        // Fallbacks, in order; one applies only when it finds exactly one place.
        foreach (var (how, candidate) in Candidates(text, wanted))
        {
            if (candidate.Count == 1)
            {
                return (candidate[0].Start, candidate[0].Length, how);
            }
        }
        throw new EditException($"{label}No match for old_string. {Closest(text, wanted)}"
            + "Quote the code exactly as it is now (without the line numbers), or view_app first.");
    }

    private static IEnumerable<(string How, List<(int Start, int Length)> Places)> Candidates(string text, string wanted)
    {
        // Trailing whitespace on the lines.
        var trimmed = Regex.Escape(string.Join("\n", wanted.Split('\n').Select(l => l.TrimEnd()))).Replace("\\n", "[ \\t]*\\n");
        yield return ("trailing whitespace", Matches(text, trimmed + "[ \\t]*"));
        // Indentation: the same lines with any leading whitespace.
        var lines = wanted.Split('\n');
        var indented = string.Join("\\n", lines.Select(l => l.Trim().Length == 0 ? "[ \\t]*" : "[ \\t]*" + Regex.Escape(l.Trim()) + "[ \\t]*"));
        yield return ("indentation", Matches(text, indented));
        // Over-escaped: \" and \n written out (Gemini CLI's unescape).
        var unescaped = Unescape(wanted);
        if (unescaped != wanted)
        {
            yield return ("over-escaped text", Positions(text, unescaped).Select(p => (p, unescaped.Length)).ToList());
        }
    }

    private static List<(int Start, int Length)> Matches(string text, string pattern)
    {
        try
        {
            return Regex.Matches(text, pattern, RegexOptions.None, TimeSpan.FromMilliseconds(500)).Select(m => (m.Index, m.Length)).ToList();
        }
        catch (RegexMatchTimeoutException)
        {
            return [];
        }
    }

    private static string Unescaped(string text, string? how) => how == "over-escaped text" ? Unescape(text) : text;

    private static string Unescape(string text) => text.Replace("\\n", "\n").Replace("\\t", "\t").Replace("\\\"", "\"").Replace("\\'", "'");

    /// <summary>The replacement indented as the code found is, where the model's old_string was indented differently.</summary>
    private static string Reindent(string newString, string oldString, string found)
    {
        static string Indent(string s) => s.Split('\n').FirstOrDefault(l => l.Trim().Length > 0) is { } l ? l[..(l.Length - l.TrimStart().Length)] : "";
        var from = Indent(oldString);
        var to = Indent(found);
        return string.Join("\n", newString.Split('\n').Select(l => l.StartsWith(from, StringComparison.Ordinal) ? to + l[from.Length..] : l));
    }

    private static List<int> Positions(string text, string wanted)
    {
        var list = new List<int>();
        for (var at = text.IndexOf(wanted, StringComparison.Ordinal); at >= 0; at = text.IndexOf(wanted, at + 1, StringComparison.Ordinal))
        {
            list.Add(at);
        }
        return list;
    }

    private static int Count(string text, string wanted) => Positions(text, wanted).Count;

    public static int LineOf(string text, int index) => text.AsSpan(0, Math.Min(index, text.Length)).Count('\n') + 1;

    /// <summary>"The closest is at lines 31–34: …" — the lines most like the first line of old_string, numbered.</summary>
    private static string Closest(string text, string wanted)
    {
        var first = wanted.Split('\n').FirstOrDefault(l => l.Trim().Length > 0)?.Trim();
        if (first is null)
        {
            return "";
        }
        var lines = text.Split('\n');
        var best = lines.Select((l, i) => (i, score: Similar(l.Trim(), first))).Where(x => x.score > 0.5).OrderByDescending(x => x.score).FirstOrDefault();
        if (best.score == 0)
        {
            return "";
        }
        var count = wanted.Split('\n').Length;
        var to = Math.Min(lines.Length, best.i + count);
        var frame = new StringBuilder();
        for (var n = best.i; n < to; n++)
        {
            frame.Append(n + 1).Append('\t').Append(lines[n]).Append('\n');
        }
        return $"The closest is at line{(to - best.i > 1 ? $"s {best.i + 1}–{to}" : $" {best.i + 1}")}:\n{frame}";
    }

    private static double Similar(string a, string b)
    {
        if (a.Length == 0 || b.Length == 0)
        {
            return 0;
        }
        var shared = a.Intersect(b).Count();
        var longest = 0;
        for (var i = 0; i < Math.Min(a.Length, b.Length) && a[i] == b[i]; i++)
        {
            longest = i + 1;
        }
        return (double)longest / Math.Max(a.Length, b.Length) * 0.6 + (double)shared / Math.Max(a.Distinct().Count(), b.Distinct().Count()) * 0.4;
    }

    // --- V4A patches (OpenAI's apply_patch, docs/25 §9.3.1, D-N5) ---------------------------------------------------------

    /// <summary>
    /// Applies an <c>update_file</c> operation's V4A diff to the code: hunks of context (space), removed (-) and added (+) lines,
    /// each after an optional <c>@@</c> anchor; each hunk's old lines must occur once (from the anchor on).
    /// </summary>
    public static EditResult ApplyPatch(string code, string diff)
    {
        var text = code.Replace("\r\n", "\n");
        var lines = text.Split('\n').ToList();
        var hunks = ParseHunks(diff.Replace("\r\n", "\n"));
        if (hunks.Count == 0)
        {
            throw new EditException("The patch has no hunk: lines starting with ' ', '-' or '+'.");
        }
        var first = int.MaxValue;
        var last = 0;
        var from = 0;
        foreach (var hunk in hunks)
        {
            if (hunk.Anchor is { Length: > 0 } anchor)
            {
                var at = lines.FindIndex(from, l => l.Contains(anchor.Trim(), StringComparison.Ordinal));
                if (at < 0)
                {
                    throw new EditException($"The anchor \"@@ {anchor.Trim()}\" isn't in the code.");
                }
                from = at;
            }
            var old = hunk.Lines.Where(l => l.Kind != '+').Select(l => l.Text).ToList();
            var replacement = hunk.Lines.Where(l => l.Kind != '-').Select(l => l.Text).ToList();
            var place = FindLines(lines, old, from);
            if (place < 0)
            {
                place = FindLines(lines, old.Select(l => l.TrimEnd()).ToList(), from, trim: true);
            }
            if (place < 0)
            {
                throw new EditException($"A hunk's lines aren't in the code{(old.Count > 0 ? $" (it begins \"{old[0].Trim()}\")" : "")}: view_app and patch the code as it is now.");
            }
            lines.RemoveRange(place, old.Count);
            lines.InsertRange(place, replacement);
            first = Math.Min(first, place + 1);
            last = Math.Max(last, place + replacement.Count);
            from = place + replacement.Count;
        }
        return new EditResult(string.Join("\n", lines), [], first, Math.Max(first, last));
    }

    private static int FindLines(List<string> lines, List<string> wanted, int from, bool trim = false)
    {
        if (wanted.Count == 0)
        {
            return from;
        }
        for (var i = Math.Max(0, from); i + wanted.Count <= lines.Count; i++)
        {
            var all = true;
            for (var j = 0; j < wanted.Count && all; j++)
            {
                all = trim ? lines[i + j].TrimEnd() == wanted[j] : lines[i + j] == wanted[j];
            }
            if (all)
            {
                return i;
            }
        }
        return -1;
    }

    private sealed record PatchLine(char Kind, string Text);

    private sealed record Hunk(string? Anchor, List<PatchLine> Lines);

    private static List<Hunk> ParseHunks(string diff)
    {
        var hunks = new List<Hunk>();
        Hunk? current = null;
        foreach (var raw in diff.Split('\n'))
        {
            if (raw.StartsWith("*** ", StringComparison.Ordinal))
            {
                continue;
            }
            if (raw.StartsWith("@@", StringComparison.Ordinal))
            {
                current = new Hunk(raw[2..].Trim(), []);
                hunks.Add(current);
                continue;
            }
            if (raw.Length > 0 && raw[0] is ' ' or '-' or '+')
            {
                if (current is null)
                {
                    current = new Hunk(null, []);
                    hunks.Add(current);
                }
                current.Lines.Add(new PatchLine(raw[0], raw[1..]));
            }
            else if (raw.Length == 0 && current is not null)
            {
                current.Lines.Add(new PatchLine(' ', ""));
            }
        }
        foreach (var h in hunks)
        {
            while (h.Lines.Count > 0 && h.Lines[^1] is { Kind: ' ', Text: "" })
            {
                h.Lines.RemoveAt(h.Lines.Count - 1);
            }
        }
        return hunks.Where(h => h.Lines.Count > 0).ToList();
    }

    /// <summary>The lines added and removed between two codes (for the chat's "+31 −4").</summary>
    public static (int Added, int Removed) Diffstat(string before, string after)
    {
        var a = before.Replace("\r\n", "\n").Split('\n');
        var b = after.Replace("\r\n", "\n").Split('\n');
        var lcs = new int[a.Length + 1, b.Length + 1];
        if ((long)a.Length * b.Length > 4_000_000)
        {
            var common = a.Intersect(b).Count();
            return (b.Length - common, a.Length - common);
        }
        for (var i = a.Length - 1; i >= 0; i--)
        {
            for (var j = b.Length - 1; j >= 0; j--)
            {
                lcs[i, j] = a[i] == b[j] ? lcs[i + 1, j + 1] + 1 : Math.Max(lcs[i + 1, j], lcs[i, j + 1]);
            }
        }
        var same = lcs[0, 0];
        return (b.Length - same, a.Length - same);
    }

    /// <summary>The code with line numbers (<c>12→code</c>), Anthropic's view; a range of it.</summary>
    public static string Numbered(string code, int from = 1, int? to = null)
    {
        var lines = code.Replace("\r\n", "\n").Split('\n');
        var end = Math.Min(lines.Length, to ?? lines.Length);
        var start = Math.Clamp(from, 1, Math.Max(1, end));
        var builder = new StringBuilder();
        for (var n = start; n <= end; n++)
        {
            builder.Append(n).Append('\t').Append(lines[n - 1]).Append('\n');
        }
        return builder.ToString().TrimEnd('\n');
    }
}
