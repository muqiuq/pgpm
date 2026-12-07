using System.Text.RegularExpressions;
using PGPM.Auth.Rights;
using PGPM.Config;
using PGPM.Data;
using PGPM.Items;
using PGPM.Mcp;
using PGPM.Mcp.Tools;
using PGPM.Packages;
using PGPM.Reports;

namespace PGPM.Tests.Content;

/// <summary>The one list of item types (doc 32 §3.1): complete, and every other list derived from it.</summary>
[TestClass]
public sealed class ItemTypeCatalogTests
{
    [TestMethod]
    public void EveryItemTypeHasExactlyOneEntry()
    {
        CollectionAssert.AreEquivalent(Enum.GetValues<ItemType>(), ItemTypeCatalog.All.Select(i => i.Type).ToList());
        Assert.AreEqual(ItemTypeCatalog.All.Count, ItemTypeCatalog.All.Select(i => i.Prefix).Distinct().Count(), "prefixes are unique");
        Assert.AreEqual(ItemTypeCatalog.All.Count, ItemTypeCatalog.All.Select(i => i.Area).Distinct().Count(), "one area per type");
        foreach (var info in ItemTypeCatalog.All)
        {
            Assert.IsTrue(Regex.IsMatch(info.Prefix, "^[A-Z]{1,2}$"), info.Prefix);
            Assert.IsTrue(RightsCatalog.Of(info.Area).Rank(info.McpCap) > 0, $"{info.Area} has {info.McpCap}");
            Assert.IsNotNull(ItemKinds.Of(info.Type), $"MCP knows {info.Type}");
            Assert.IsTrue(PackageChecker.Columns.ContainsKey(EnumText.Of(info.Type)), $"saved views of {info.Type} have columns");
        }
    }

    [TestMethod]
    public void TheDerivedListsFollowIt()
    {
        CollectionAssert.AreEqual(new[] { "N", "I", "L", "P", "IN", "T", "M" }, Enum.GetValues<ItemType>().Select(ItemEntity.Prefix).ToList());
        CollectionAssert.AreEquivalent(new[] { ItemType.Idea, ItemType.Project, ItemType.Initiative }, SectionTypes.All.ToList());
        CollectionAssert.AreEqual(new[] { "idea", "lead", "project" }, ReportTypeService.ItemTypes.ToList());
        CollectionAssert.AreEquivalent(new[] { ItemType.Idea, ItemType.Lead, ItemType.Project, ItemType.Initiative }, ItemTypeCatalog.WithStatuses.ToList());
        Assert.AreEqual(Level.Triage, McpRights.Ceiling[Area.Initiatives]);
        Assert.AreEqual(Level.Create, McpRights.Ceiling[Area.Projects]);
        Assert.IsTrue(ItemsTable.Converts(ItemType.Initiative, ItemType.Note));
        Assert.IsFalse(ItemsTable.Converts(ItemType.Project, ItemType.Idea));
        CollectionAssert.AreEquivalent(Enum.GetValues<ItemType>(), ItemsTable.Creatable.ToList());
    }

    /// <summary>tools/check-packages.py keeps its own lists (python, no access to the C#): they must say the same.</summary>
    [TestMethod]
    public void ThePythonCheckerHasTheSameTypes()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null && !File.Exists(Path.Combine(dir.FullName, "tools", "check-packages.py")))
        {
            dir = dir.Parent;
        }
        Assert.IsNotNull(dir, "the repository");
        var script = File.ReadAllText(Path.Combine(dir.FullName, "tools", "check-packages.py"));
        static List<string> Tuple(string script, string name) =>
            [.. Regex.Matches(Regex.Match(script, $@"^{name} = \(([^)]*)\)", RegexOptions.Multiline).Groups[1].Value, "\"([a-z]+)\"")
                .Select(m => m.Groups[1].Value)];
        CollectionAssert.AreEqual(ItemTypeCatalog.WithStatuses.Select(EnumText.Of).ToList(), Tuple(script, "STATUS_TYPES"));
        CollectionAssert.AreEqual(ItemTypeCatalog.WithSections.Select(EnumText.Of).ToList(), Tuple(script, "SECTION_TYPES"));
        var columns = Regex.Match(script, @"^COLUMNS = \{(.*?)^\}", RegexOptions.Multiline | RegexOptions.Singleline).Groups[1].Value;
        CollectionAssert.AreEquivalent(PackageChecker.Columns.Keys.ToList(),
            Regex.Matches(columns, "^    \"([a-z]+)\":", RegexOptions.Multiline).Select(m => m.Groups[1].Value).ToList());
    }
}
