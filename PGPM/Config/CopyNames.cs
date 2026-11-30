namespace PGPM.Config;

/// <summary>The name of a copy (doc 23 §3): <i>Copy of …</i>, cut to the name's limit, as the client's <c>copyName</c>.</summary>
public static class CopyNames
{
    public static string Of(string name, int max)
    {
        var copy = $"Copy of {name.Trim()}";
        return copy.Length <= max ? copy : copy[..max].TrimEnd();
    }
}
