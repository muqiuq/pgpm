using System.IO.Compression;
using System.Text;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using PGPM.Data;
using PGPM.Lib.Helper;

namespace PGPM.Ai;

/// <summary>
/// Every request to a model (PNMTD's <c>AiRequestLog</c>, docs/25 §4.3): the raw request body (never the Authorization header)
/// and the answer it added up to, gzip-compressed and cut at 1 MiB each, the duration, the tokens and the cost. The newest
/// <c>Ai:LogEntries</c> (10,000) are kept, trimmed every 25 writes and by the daily log pruner; the spending is counted
/// separately (<see cref="AiBudget"/>). Written in a context of its own, so that a failed save elsewhere can't take an entry
/// with it.
/// </summary>
public sealed class AiRequestLog(IDbContextFactory<PgpmDbContext> dbs, IOptionsMonitor<AiOptions> options, AiBudget budget, ILogger<AiRequestLog> logger)
{
    public const int MaxBodyBytes = 1024 * 1024;
    private int sinceTrim;

    public async Task<long?> WriteAsync(AiRequestEntity entry, string request, string? response)
    {
        var (requestBytes, cutRequest) = Gzip(request);
        var (responseBytes, cutResponse) = response is null ? (null, false) : Gzip(response);
        entry.Request = requestBytes!;
        entry.Response = responseBytes;
        entry.Truncated = cutRequest || cutResponse;
        entry.At = entry.At == default ? Clock.UtcNow : entry.At;
        entry.Error = entry.Error is { Length: > 1000 } e ? e[..1000] : entry.Error;
        try
        {
            await using var db = await dbs.CreateDbContextAsync(CancellationToken.None);
            db.AiRequests.Add(entry);
            await db.SaveChangesAsync(CancellationToken.None);
            if (Interlocked.Increment(ref sinceTrim) >= 25)
            {
                Interlocked.Exchange(ref sinceTrim, 0);
                await TrimAsync(db, options.CurrentValue.LogEntries, CancellationToken.None);
            }
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "The AI request log entry for {Purpose} could not be written", entry.Purpose);
        }
        try
        {
            await budget.RecordAsync(entry.Purpose, entry.ModelServed ?? entry.ModelAsked, entry.UserId, entry.Cost ?? 0m, CancellationToken.None);
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "The AI spending of {Purpose} could not be counted", entry.Purpose);
        }
        return entry.Id == 0 ? null : entry.Id;
    }

    /// <summary>Keeps the newest <paramref name="keep"/> (at least 1).</summary>
    public static async Task<int> TrimAsync(PgpmDbContext db, int keep, CancellationToken ct)
    {
        var offset = Math.Max(1, keep) - 1;
        return await db.Database.ExecuteSqlAsync($"""
            DELETE FROM ai_requests WHERE id < (SELECT id FROM ai_requests ORDER BY id DESC OFFSET {offset} LIMIT 1)
            """, ct);
    }

    public static (byte[]? Bytes, bool Truncated) Gzip(string text)
    {
        var bytes = Encoding.UTF8.GetBytes(text);
        var truncated = bytes.Length > MaxBodyBytes;
        using var buffer = new MemoryStream();
        using (var gzip = new GZipStream(buffer, CompressionLevel.Fastest, leaveOpen: true))
        {
            gzip.Write(bytes, 0, truncated ? MaxBodyBytes : bytes.Length);
        }
        return (buffer.ToArray(), truncated);
    }

    public static string? Gunzip(byte[]? bytes)
    {
        if (bytes is null)
        {
            return null;
        }
        using var gzip = new GZipStream(new MemoryStream(bytes), CompressionMode.Decompress);
        using var reader = new StreamReader(gzip, Encoding.UTF8);
        return reader.ReadToEnd();
    }
}
