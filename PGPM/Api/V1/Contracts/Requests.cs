namespace PGPM.Api.V1.Contracts;

/// <summary>
/// <c>GET /api/v1/items/{id}/sections/{sectionId}/requestable</c> (doc 17 §2.1, the request dialog online): a person on the
/// item, and why they can't be asked to fill out the section – <c>no_account</c>, <c>no_access</c> (less than report),
/// <c>hidden</c> (they can't see it); null when they can.
/// </summary>
public sealed record RequestablePerson(Guid PersonId, string? Reason);
