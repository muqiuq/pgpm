using System.Buffers.Binary;
using System.Text;

namespace PGPM.Files;

/// <summary>
/// Map videos by their first bytes (docs/13 §3), as <see cref="ImageCheck"/> does for images: the type comes from the bytes,
/// never from the name or the type sent. Nothing is decoded – a browser plays what it can – but only the two containers
/// browsers play are stored:
/// <list type="bullet">
/// <item><b>MP4</b>: an ISO base media file whose first box is <c>ftyp</c> with a video brand (<c>isom</c>, <c>mp41</c>,
///   <c>mp42</c>, <c>avc1</c>, …); the image formats of the same family (HEIC, AVIF) are refused.</item>
/// <item><b>WebM</b>: an EBML header whose document type is <c>webm</c> (not other Matroska files).</item>
/// </list>
/// </summary>
public static class VideoCheck
{
    /// <summary>How many bytes the check reads at most.</summary>
    public const int HeaderBytes = 256;

    private static readonly HashSet<string> VideoBrands = new(StringComparer.Ordinal)
    {
        "isom", "iso2", "iso3", "iso4", "iso5", "iso6", "iso8", "iso9", "mp41", "mp42", "avc1", "av01", "M4V ", "M4VH", "M4VP", "dash", "mmp4", "MSNV",
    };

    private static readonly HashSet<string> ImageBrands = new(StringComparer.Ordinal)
    {
        "avif", "avis", "heic", "heix", "heim", "heis", "hevc", "hevx", "mif1", "msf1",
    };

    /// <summary>The content type the bytes are (<c>video/mp4</c>, <c>video/webm</c>), or null: not a video PGPM stores.</summary>
    public static string? ContentTypeOf(ReadOnlySpan<byte> head)
    {
        if (IsMp4(head))
        {
            return "video/mp4";
        }
        return IsWebM(head) ? "video/webm" : null;
    }

    /// <summary>The content type of a stored upload's first bytes (<see cref="ContentTypeOf(ReadOnlySpan{byte})"/>).</summary>
    public static async Task<string?> ContentTypeOfAsync(string path, CancellationToken ct)
    {
        var head = new byte[HeaderBytes];
        await using var stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read, HeaderBytes, FileOptions.Asynchronous);
        var read = await stream.ReadAtLeastAsync(head, HeaderBytes, throwOnEndOfStream: false, ct);
        return ContentTypeOf(head.AsSpan(0, read));
    }

    /// <summary>The extension of a type <see cref="ContentTypeOf(ReadOnlySpan{byte})"/> detects, or null.</summary>
    public static string? ExtensionOf(string? contentType) => contentType switch
    {
        "video/mp4" => "mp4",
        "video/webm" => "webm",
        _ => null,
    };

    /// <summary><c>[size][ftyp][major brand][minor version][compatible brands…]</c>, a video brand among them and no image's.</summary>
    private static bool IsMp4(ReadOnlySpan<byte> head)
    {
        if (head.Length < 16 || !head[4..8].SequenceEqual("ftyp"u8))
        {
            return false;
        }
        var size = BinaryPrimitives.ReadUInt32BigEndian(head);
        if (size < 16)
        {
            return false;
        }
        var end = (int)Math.Min(size, (uint)head.Length);
        var major = Encoding.ASCII.GetString(head[8..12]);
        if (ImageBrands.Contains(major))
        {
            return false;
        }
        if (VideoBrands.Contains(major))
        {
            return true;
        }
        for (var at = 16; at + 4 <= end; at += 4)
        {
            if (VideoBrands.Contains(Encoding.ASCII.GetString(head[at..(at + 4)])))
            {
                return true;
            }
        }
        return false;
    }

    /// <summary>The EBML magic, then the header's DocType element (<c>42 82</c>) saying <c>webm</c>.</summary>
    private static bool IsWebM(ReadOnlySpan<byte> head)
    {
        if (head.Length < 8 || !head[..4].SequenceEqual((ReadOnlySpan<byte>)[0x1A, 0x45, 0xDF, 0xA3]))
        {
            return false;
        }
        var docType = head.IndexOf((ReadOnlySpan<byte>)[0x42, 0x82]);
        if (docType < 0 || docType + 3 > head.Length)
        {
            return false;
        }
        // The size is an EBML variable-length integer; a DocType's is one byte (0x80 | length).
        var length = head[docType + 2] & 0x7F;
        var start = docType + 3;
        return (head[docType + 2] & 0x80) != 0 && start + length <= head.Length && head.Slice(start, length).SequenceEqual("webm"u8);
    }
}
