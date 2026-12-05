using System.IO.Compression;
using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json.Nodes;

namespace PGPM.Tests.Hosting;

/// <summary>
/// The sync's answers compressed (docs/35 §3.1), and nothing else (docs/06: no answer with a secret is compressed – BREACH).
/// The test server's client doesn't decompress, so the bytes are the wire's.
/// </summary>
[TestClass]
public sealed class SyncCompressionTests
{
    private static TestApp app = null!;

    [ClassInitialize]
    public static void Start(TestContext _) => app = new TestApp();

    [ClassCleanup]
    public static void Stop() => app.Dispose();

    private static async Task<(HttpResponseMessage Response, byte[] Bytes)> PullAsync(string? encoding)
    {
        var client = app.Client(TestUsers.Admin);
        var body = new JsonObject { ["clientId"] = Guid.NewGuid().ToString(), ["since"] = 0, ["pull"] = true, ["appVersion"] = "test" };
        using var request = new HttpRequestMessage(HttpMethod.Post, "/api/v1/sync")
        {
            Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json"),
        };
        if (encoding is not null)
        {
            request.Headers.AcceptEncoding.Add(new StringWithQualityHeaderValue(encoding));
        }
        var response = await client.SendAsync(request);
        return (response, await response.Content.ReadAsByteArrayAsync());
    }

    /// <summary>A sync answer: its head, cursor and rows by table.</summary>
    private static void AssertSyncAnswer(byte[] json)
    {
        var answer = JsonNode.Parse(json)!.AsObject();
        Assert.IsNotNull(answer["cursor"]);
        Assert.IsNotNull(answer["head"]);
        Assert.IsGreaterThan(0, answer["changes"]!.AsObject().Count, "a first pull carries rows");
    }

    [TestMethod]
    [DataRow("br")]
    [DataRow("gzip")]
    public async Task TheSyncAnswersCompressedWhenAsked(string encoding)
    {
        var (plain, plainBytes) = await PullAsync(null);
        var (compressed, bytes) = await PullAsync(encoding);
        using (plain)
        using (compressed)
        {
            Assert.AreEqual(HttpStatusCode.OK, compressed.StatusCode);
            Assert.AreEqual(0, plain.Content.Headers.ContentEncoding.Count);
            CollectionAssert.AreEqual(new[] { encoding }, compressed.Content.Headers.ContentEncoding.ToArray());
            await using var input = encoding == "br"
                ? (Stream)new BrotliStream(new MemoryStream(bytes), CompressionMode.Decompress)
                : new GZipStream(new MemoryStream(bytes), CompressionMode.Decompress);
            using var output = new MemoryStream();
            await input.CopyToAsync(output);
            // Other tests write meanwhile, so the two pulls' rows needn't be the same: both are whole sync answers.
            AssertSyncAnswer(plainBytes);
            AssertSyncAnswer(output.ToArray());
            Assert.IsLessThan(output.Length / 2, bytes.Length, "compressed to less than half");
        }
    }

    [TestMethod]
    [DataRow("/api/v1/auth/me")]
    [DataRow("/api/v1/info")]
    public async Task OtherAnswersAreNotCompressed(string path)
    {
        var client = app.Client(TestUsers.Admin);
        using var request = new HttpRequestMessage(HttpMethod.Get, path);
        request.Headers.AcceptEncoding.Add(new StringWithQualityHeaderValue("br"));
        request.Headers.AcceptEncoding.Add(new StringWithQualityHeaderValue("gzip"));
        using var response = await client.SendAsync(request);
        Assert.AreEqual(HttpStatusCode.OK, response.StatusCode);
        Assert.AreEqual(0, response.Content.Headers.ContentEncoding.Count, path);
    }
}
