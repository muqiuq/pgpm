using System.Text.Json.Serialization;

namespace PGPM.Persons;

/// <summary>Why a person is on a user's device (docs/18 §3.1, §4).</summary>
public enum PersonRefKind
{
    /// <summary>Assigned to an item, or to one of its milestones.</summary>
    [JsonStringEnumMemberName("assigned")] Assigned,

    /// <summary>The value of a person field: visible with its section.</summary>
    [JsonStringEnumMemberName("field")] Field,

    /// <summary>A person card on a map (docs/13).</summary>
    [JsonStringEnumMemberName("map")] Map,

    /// <summary>The owner of an item or a map.</summary>
    [JsonStringEnumMemberName("owner")] Owner,

    /// <summary>Changed an item or a map, or a row of it (in a section: visible with the section). Never removed.</summary>
    [JsonStringEnumMemberName("author")] Author,

    /// <summary>The user's own person, and the manual persons the user created.</summary>
    [JsonStringEnumMemberName("self")] Self,
}

/// <summary>
/// Why a person is visible (docs/18 §4 <c>person_refs</c>), server only, never synced: one row per reason, kept up to date on
/// every write by <see cref="PersonRefsInterceptor"/>, so that <see cref="PersonRefs.Visible"/> is one indexed <c>EXISTS</c>.
/// An item ref is visible to the item's readers (with <see cref="SectionId"/>: to those who also see the section), a map ref
/// to the map's, a <c>self</c> ref to <see cref="UserId"/>.
/// </summary>
public sealed class PersonRefEntity
{
    public Guid Id { get; set; }

    public Guid PersonId { get; set; }

    public PersonRefKind Kind { get; set; }

    /// <summary><c>assigned</c>, <c>field</c>, <c>owner</c>, <c>author</c>.</summary>
    public Guid? ItemId { get; set; }

    /// <summary><c>map</c>, <c>owner</c>, <c>author</c>.</summary>
    public Guid? MapId { get; set; }

    /// <summary>A <c>field</c> ref, or an <c>author</c> ref from a section's rows: visible only with the section.</summary>
    public Guid? SectionId { get; set; }

    /// <summary><c>self</c>: the user who has the person on the device.</summary>
    public Guid? UserId { get; set; }

    /// <summary>
    /// An <c>author</c> ref from a row with a level of its own (a comment, a status report; doc 32 §4.2 #6): visible only to the
    /// item's readers cleared for it. 1 for every other ref.
    /// </summary>
    public short Level { get; set; } = Sharing.Confidentiality.Normal;
}
