using System.Net;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using PGPM.Ai;
using PGPM.Api.V1.Contracts;
using PGPM.Lib.Helper;

namespace PGPM.Tests.Ai;

/// <summary>
/// The AI foundation (docs/25 P30): the models administrators offer and what a user may pick, both transports streamed and
/// whole, every call in PNMTD's request log with who, tokens and cost, the reasoning details replayed unchanged, the failures
/// as outcomes, the budgets, and the clearance that keeps another user's bodies back.
/// </summary>
[TestClass]
public sealed class AiFoundationTests
{
    private const string Manage = "Ai:Manage";
    private const string Use = "Ai:Use";
    private static readonly FakeOpenRouter Router = new();
    private static TestApp app = null!;

    [ClassInitialize]
    public static void Start(TestContext _) =>
        app = new TestApp(new Dictionary<string, string?>(FakeOpenRouter.Settings)
        {
            ["Ai:UserDailyUsd"] = "0.01",
            ["Ai:Providers:0:Id"] = "local",
            ["Ai:Providers:0:Url"] = "http://gpu:1234/v1",
        }, Router.Install);

    [ClassCleanup]
    public static void Stop() => app.Dispose();

    private static object Input(string label, string api = "chat", string edit = "replace", string[]? efforts = null, string[]? uses = null,
        string[]? defaultFor = null, bool stream = true, string provider = "default") => new
    {
        label, providerId = provider, model = "anthropic/claude-test", family = "anthropic", efforts = efforts ?? new[] { "low", "medium", "high" },
        defaultEffort = "medium", maxTokens = 8000, contextTokens = 200000, temperature = (decimal?)null, stream, tools = true, vision = false,
        cacheControl = true, zdr = false, api, editFormat = edit, strongerModelId = (Guid?)null, uses = uses ?? new[] { AiUses.AppChat },
        defaultFor = defaultFor ?? Array.Empty<string>(), enabled = true, sortOrder = 0,
    };

    private static async Task<AiModelItem> CreateAsync(object input) =>
        await (await app.ClientWithRights(Manage).PostJsonAsync("/api/v1/ai/models", input)).ReadAsync<AiModelItem>();

    private static async Task<AiChoice> ChoiceAsync(Guid id, string? effort = null)
    {
        using var scope = app.Services.CreateScope();
        var models = scope.ServiceProvider.GetRequiredService<AiModels>();
        return await models.ResolveAsync(id, AiUses.AppChat, effort, CancellationToken.None);
    }

    private static AiClient Client => app.Services.GetRequiredService<AiClient>();

    private static AiPrompt Prompt(params AiMessage[] messages) => new()
    {
        System = [new AiSystemPart("You build apps.", Cache: true)],
        Messages = messages,
        Tools = [new AiToolSpec("view_app", "Shows the app's code.", new JsonObject { ["type"] = "object", ["properties"] = new JsonObject() })],
        SessionId = "chat-1",
    };

    private static async Task<AiRequestEntity> LoggedAsync(long? id)
    {
        await using var db = app.NewDb();
        return await db.AiRequests.AsNoTracking().SingleAsync(r => r.Id == id);
    }

    [TestMethod]
    public async Task ModelsAreWrittenWithManageAndChosenWithUse()
    {
        var label = $"Claude {Guid.NewGuid():N}"[..20];
        Assert.AreEqual(HttpStatusCode.Forbidden, (await app.ClientWithRights(Use).PostJsonAsync("/api/v1/ai/models", Input(label))).StatusCode);
        var first = await CreateAsync(Input(label, defaultFor: [AiUses.AppChat]));
        var second = await CreateAsync(Input(label + "b", defaultFor: [AiUses.AppChat]));
        Assert.IsTrue(first.ProviderFound);

        var models = await (await app.ClientWithRights(Manage).GetAsync("/api/v1/ai/models")).ReadAsync<List<AiModelItem>>();
        Assert.IsEmpty(models.Single(m => m.Id == first.Id).DefaultFor, "one default per use: the second took it");
        Assert.AreEqual(AiUses.AppChat, models.Single(m => m.Id == second.Id).DefaultFor.Single());

        Assert.AreEqual(HttpStatusCode.Forbidden, (await app.ClientWithRights("").GetAsync("/api/v1/ai/models/choices?use=app.chat")).StatusCode);
        var choices = await (await app.ClientWithRights(Use).GetAsync("/api/v1/ai/models/choices?use=app.chat")).ReadAsync<List<AiModelChoiceItem>>();
        Assert.AreEqual(second.Id, choices[0].Id, "the default first");
        Assert.AreEqual("medium", choices[0].DefaultEffort);
    }

    [TestMethod]
    public async Task PatchNeedsTheResponsesApiAndProvidersMustExist()
    {
        using var patch = await app.ClientWithRights(Manage).PostJsonAsync("/api/v1/ai/models", Input("Patch on chat", edit: "patch"));
        Assert.AreEqual(HttpStatusCode.BadRequest, patch.StatusCode);
        StringAssert.Contains(await patch.Content.ReadAsStringAsync(), "editFormat");
        using var provider = await app.ClientWithRights(Manage).PostJsonAsync("/api/v1/ai/models", Input("Nowhere", provider: "nowhere"));
        StringAssert.Contains(await provider.Content.ReadAsStringAsync(), "providerId");
        var local = await CreateAsync(Input($"Local {Guid.NewGuid():N}"[..14], provider: "local"));
        Assert.IsTrue(local.ProviderFound);
    }

    [TestMethod]
    public async Task AStreamedCallFoldsTextReasoningToolCallsAndIsLoggedWithWhoAndCost()
    {
        var model = await CreateAsync(Input($"Stream {Guid.NewGuid():N}"[..15]));
        var choice = await ChoiceAsync(model.Id, "high");
        Router.Enqueue(new FakeAnswer
        {
            Text = "Let me look.", Reasoning = "The user wants a KPI.", ToolCalls = [("view_app", """{"from_line":1}""")], CacheRead = 100, Cost = 0.0021m,
        });
        var shown = new List<ModelDelta>();
        var user = TestUsers.Ids[TestUsers.Member];
        var run = Ids.New();

        var result = await Client.CallAsync(choice, Prompt(AiMessage.User("Make a KPI.")),
            new AiCallContext(AiPurposes.AppChat, user, RunId: run, SubjectType: "app", SubjectId: Ids.New(), Clearance: 2),
            d => { shown.Add(d); return ValueTask.CompletedTask; }, CancellationToken.None);

        Assert.AreEqual(AiOutcome.Ok, result.Outcome, result.Error);
        Assert.AreEqual("Let me look.", result.Text);
        Assert.AreEqual("The user wants a KPI.", result.Reasoning);
        Assert.AreEqual("""{"from_line":1}""", result.ToolCalls.Single().Arguments, "assembled across chunks");
        Assert.IsTrue(shown.OfType<ModelDelta.Text>().Count() >= 2, "text streamed in pieces");
        Assert.IsTrue(shown.OfType<ModelDelta.ToolStarted>().Any(t => t.Name == "view_app"));

        var body = Router.LastBody;
        Assert.AreEqual(true, body["stream"]!.GetValue<bool>());
        Assert.AreEqual("high", body["reasoning"]!["effort"]!.GetValue<string>());
        Assert.AreEqual(true, body["provider"]!["require_parameters"]!.GetValue<bool>());
        Assert.AreEqual("deny", body["provider"]!["data_collection"]!.GetValue<string>());
        Assert.IsNull(body["temperature"], "no temperature for a reasoning model without one");
        Assert.AreEqual("ephemeral", body["messages"]![0]!["content"]![0]!["cache_control"]!["type"]!.GetValue<string>(), "the cached prefix");
        Assert.AreEqual("chat-1", Router.Requests.Last().Session);

        var logged = await LoggedAsync(result.RequestId);
        Assert.AreEqual(AiPurposes.AppChat, logged.Purpose);
        Assert.AreEqual(user, logged.UserId);
        Assert.AreEqual(run, logged.RunId);
        Assert.AreEqual((short)2, logged.Clearance);
        Assert.AreEqual(0.0021m, logged.Cost);
        Assert.AreEqual(100, logged.CachedTokens);
        Assert.AreEqual("FakeProvider", logged.Provider);
        var sent = AiRequestLog.Gunzip(logged.Request)!;
        Assert.DoesNotContain("sk-or-test-key", sent, "the key is a header, never logged");
        StringAssert.Contains(AiRequestLog.Gunzip(logged.Response)!, "The user wants a KPI.", "the answer it added up to, reasoning included");

        await using var db = app.NewDb();
        Assert.IsTrue(await db.AiSpending.AnyAsync(s => s.UserId == user && s.Purpose == AiPurposes.AppChat && s.Cost > 0));
    }

    [TestMethod]
    public async Task ReasoningDetailsAreMergedAndReplayedUnchanged()
    {
        var model = await CreateAsync(Input($"Details {Guid.NewGuid():N}"[..16]));
        var choice = await ChoiceAsync(model.Id);
        var details = new JsonArray(new JsonObject
        {
            ["type"] = "reasoning.text", ["index"] = 0, ["text"] = "First I read the code.", ["signature"] = "sig-abc", ["format"] = "anthropic-claude-v1",
        });
        Router.Enqueue(new FakeAnswer { ReasoningDetails = details, ToolCalls = [("view_app", "{}")] });
        var first = await Client.CallAsync(choice, Prompt(AiMessage.User("Go.")), new AiCallContext(AiPurposes.AppChat), null, CancellationToken.None);
        var native = first.Native!.AsObject();
        var merged = native["reasoning_details"]!.AsArray().Single()!;
        Assert.AreEqual("First I read the code.", merged["text"]!.GetValue<string>(), "the streamed pieces joined");
        Assert.AreEqual("sig-abc", merged["signature"]!.GetValue<string>());

        Router.Enqueue(FakeAnswer.Say("Done."));
        var call = first.ToolCalls.Single();
        await Client.CallAsync(choice, Prompt(AiMessage.User("Go."), AiMessage.Assistant(first.Text, first.ToolCalls, first.Native, first.Api),
            AiMessage.ToolResult(call, "1: pgpm.ui([])")), new AiCallContext(AiPurposes.AppChat), null, CancellationToken.None);
        var replayed = Router.LastBody["messages"]!.AsArray()[2]!;
        Assert.AreEqual(merged.ToJsonString(), replayed["reasoning_details"]![0]!.ToJsonString(), "replayed as received");
        Assert.AreEqual("tool", Router.LastBody["messages"]![3]!["role"]!.GetValue<string>());
    }

    [TestMethod]
    public async Task TheResponsesApiCarriesApplyPatchAndPicturesInToolResults()
    {
        var model = await CreateAsync(Input($"Resp {Guid.NewGuid():N}"[..13], api: "responses", edit: "patch"));
        var choice = await ChoiceAsync(model.Id);
        var operation = new JsonObject { ["type"] = "update_file", ["path"] = "app.js", ["diff"] = "@@\n-a\n+b\n" };
        Router.Enqueue(new FakeAnswer { Reasoning = "A small change.", Patches = [operation] });
        var prompt = new AiPrompt
        {
            System = [new AiSystemPart("You build apps.")], Messages = [AiMessage.User("Change a to b.")], PatchTool = true,
            Tools = [new AiToolSpec("run_app", "Runs it.", new JsonObject { ["type"] = "object" })],
        };

        var result = await Client.CallAsync(choice, prompt, new AiCallContext(AiPurposes.AppChat), null, CancellationToken.None);

        Assert.AreEqual(AiOutcome.Ok, result.Outcome, result.Error);
        Assert.EndsWith("/responses", Router.Requests.Last().Url);
        Assert.AreEqual("openrouter:apply_patch", Router.LastBody["tools"]!.AsArray().Last()!["type"]!.GetValue<string>());
        var patch = result.ToolCalls.Single();
        Assert.AreEqual(AiToolCall.ApplyPatch, patch.Kind);
        Assert.AreEqual("update_file", JsonNode.Parse(patch.Arguments)!["type"]!.GetValue<string>());

        Router.Enqueue(FakeAnswer.Say("Changed."));
        var picture = new AiImage("image/png", Convert.ToBase64String([137, 80, 78, 71]));
        var followUp = new AiPrompt
        {
            System = prompt.System, PatchTool = true, Tools = prompt.Tools,
            Messages =
            [
                AiMessage.User("Change a to b."), AiMessage.Assistant(result.Text, result.ToolCalls, result.Native, result.Api),
                AiMessage.ToolResult(patch, "Applied: v3.", status: "completed"),
                AiMessage.ToolResult(new AiToolCall("call_x", "run_app", "{}"), "screen · 3 elements", [picture]),
            ],
        };
        await Client.CallAsync(choice, followUp, new AiCallContext(AiPurposes.AppChat), null, CancellationToken.None);
        var input = Router.LastBody["input"]!.AsArray();
        Assert.IsTrue(input.Any(i => i!["type"]!.GetValue<string>() == "reasoning"), "reasoning items replayed (stateless)");
        Assert.AreEqual("completed", input.Single(i => i!["type"]!.GetValue<string>() == "apply_patch_call_output")!["status"]!.GetValue<string>());
        var output = input.Single(i => i!["type"]!.GetValue<string>() == "function_call_output")!["output"]!.AsArray();
        Assert.AreEqual("input_image", output[1]!["type"]!.GetValue<string>(), "a picture inside the tool result");
    }

    [TestMethod]
    public async Task FailuresBecomeOutcomesInTheProvidersWords()
    {
        var model = await CreateAsync(Input($"Fail {Guid.NewGuid():N}"[..13]));
        var choice = await ChoiceAsync(model.Id);
        async Task<AiCallResult> CallAsync() =>
            await Client.CallAsync(choice, Prompt(AiMessage.User("Go.")), new AiCallContext(AiPurposes.AppChat), null, CancellationToken.None);

        Router.Failures.Enqueue(400);
        var refused = await CallAsync();
        Assert.AreEqual(AiOutcome.HttpError, refused.Outcome);
        Assert.AreEqual(400, refused.HttpStatus);
        StringAssert.Contains(refused.Error, "scripted 400");

        Router.Enqueue(new FakeAnswer { Text = "Half an answ", BreakMidStream = true });
        var broke = await CallAsync();
        Assert.AreEqual(AiOutcome.HttpError, broke.Outcome);
        StringAssert.Contains(broke.Error, "Provider disconnected");

        Router.Enqueue(new FakeAnswer { Reasoning = "Thinking and thinking", Finish = "length" });
        var length = await CallAsync();
        Assert.AreEqual(AiOutcome.Length, length.Outcome);
        StringAssert.Contains(length.Error, "max tokens");

        Router.Enqueue(new FakeAnswer { Text = "Cut", CutOff = true });
        Assert.AreEqual(AiOutcome.ConnectError, (await CallAsync()).Outcome);

        Router.Failures.Enqueue(0);
        Assert.AreEqual(AiOutcome.ConnectError, (await CallAsync()).Outcome);

        Assert.AreEqual(AiOutcome.Length, (await LoggedAsync(length.RequestId)).Outcome, "every outcome is in the log");
    }

    [TestMethod]
    public async Task AStoppedCallIsLoggedAsStopped()
    {
        var model = await CreateAsync(Input($"Stop {Guid.NewGuid():N}"[..13]));
        var choice = await ChoiceAsync(model.Id);
        Router.Enqueue(new FakeAnswer { Text = "slow", Delay = TimeSpan.FromSeconds(5) });
        using var stop = new CancellationTokenSource(TimeSpan.FromMilliseconds(200));
        var run = Ids.New();
        await Assert.ThrowsAsync<OperationCanceledException>(() =>
            Client.CallAsync(choice, Prompt(AiMessage.User("Go.")), new AiCallContext(AiPurposes.AppChat, RunId: run), null, stop.Token));
        await using var db = app.NewDb();
        Assert.AreEqual(AiOutcome.Stopped, (await db.AiRequests.SingleAsync(r => r.RunId == run)).Outcome);
    }

    [TestMethod]
    public async Task TheTestTellsWhetherTheModelCallsTools()
    {
        var model = await CreateAsync(Input($"Test {Guid.NewGuid():N}"[..13]));
        Router.Enqueue(new FakeAnswer { Reasoning = "ok", ToolCalls = [("ping", """{"word":"ok"}""")] });
        var result = await (await app.ClientWithRights(Manage).PostJsonAsync($"/api/v1/ai/models/{model.Id}/test", new { })).ReadAsync<AiModelTestResult>();
        Assert.IsTrue(result.Ok, result.Detail);
        Assert.IsTrue(result.ToolCall);
        Assert.IsTrue(result.Reasoning);

        Router.Enqueue(FakeAnswer.Say("pong"));
        var noTool = await (await app.ClientWithRights(Manage).PostJsonAsync($"/api/v1/ai/models/{model.Id}/test", new { })).ReadAsync<AiModelTestResult>();
        Assert.IsFalse(noTool.Ok);
        StringAssert.Contains(noTool.Detail, "didn't call the tool");
    }

    [TestMethod]
    public async Task TheUsersDayLimitStopsFurtherCalls()
    {
        var user = Ids.New();
        var budget = app.Services.GetRequiredService<AiBudget>();
        await budget.EnsureAvailableAsync(user, CancellationToken.None);
        await budget.RecordAsync(AiPurposes.AppChat, "m", user, 0.02m, CancellationToken.None);
        var e = await Assert.ThrowsAsync<AiBudgetExceededException>(() => budget.EnsureAvailableAsync(user, CancellationToken.None));
        Assert.IsTrue(e.User);
    }

    [TestMethod]
    public async Task AnotherUsersBodiesAreWithheldAboveTheViewersClearance()
    {
        long id;
        await using (var db = app.NewDb())
        {
            var entry = new AiRequestEntity
            {
                At = Clock.UtcNow, Purpose = AiPurposes.AppChat, ModelAsked = "m", Request = AiRequestLog.Gzip("{\"secret\":1}").Bytes!,
                Outcome = AiOutcome.Ok, UserId = TestUsers.Ids[TestUsers.Admin], Clearance = 3,
            };
            db.AiRequests.Add(entry);
            await db.SaveChangesAsync();
            id = entry.Id;
        }
        var detail = await (await app.ClientWithRights("Ai:View").GetAsync($"/api/v1/ai/requests/{id}")).ReadAsync<AiRequestDetail>();
        Assert.IsTrue(detail.Withheld);
        Assert.IsNull(detail.Request);
        var admin = await (await app.Client(TestUsers.Admin).GetAsync($"/api/v1/ai/requests/{id}")).ReadAsync<AiRequestDetail>();
        Assert.IsFalse(admin.Withheld);
        StringAssert.Contains(admin.Request, "secret");

        var page = await (await app.ClientWithRights("Ai:View").GetAsync($"/api/v1/ai/requests?userId={TestUsers.Ids[TestUsers.Admin]}"))
            .ReadAsync<Paged<AiRequestItem>>();
        Assert.IsTrue(page.Items.Any(i => i.Id == id));
        Assert.AreEqual(HttpStatusCode.Forbidden, (await app.ClientWithRights(Use).GetAsync("/api/v1/ai/requests")).StatusCode);
    }

    [TestMethod]
    public async Task TheStatusShowsProvidersWithoutKeysAndTheSpending()
    {
        var status = await (await app.ClientWithRights("Ai:View").GetAsync("/api/v1/ai/status")).ReadAsync<AiStatus>();
        Assert.IsTrue(status.Enabled);
        Assert.IsTrue(status.Providers.Single(p => p.Id == "default").KeySet);
        Assert.IsTrue(status.Providers.Single(p => p.Id == "default").IsOpenRouter);
        Assert.IsFalse(status.Providers.Single(p => p.Id == "local").KeySet);
        Assert.DoesNotContain("sk-or-test", System.Text.Json.JsonSerializer.Serialize(status));
    }

    [TestMethod]
    public void BadProvidersStopTheStart()
    {
        Assert.Throws<InvalidOperationException>(() => AiProviderList.Parse(new AiOptions { BaseUrl = "not a url" }));
        Assert.Throws<InvalidOperationException>(() => AiProviderList.Parse(new AiOptions { BaseUrl = "http://api.example.com/v1", ApiKey = "sk-123456789" }));
        Assert.Throws<InvalidOperationException>(() => AiProviderList.Parse(new AiOptions
        {
            Providers = [new() { Id = "x", Url = "https://a.example/v1" }, new() { Id = "x", Url = "https://b.example/v1" }],
        }));
        var ok = AiProviderList.Parse(new AiOptions { BaseUrl = "http://10.0.0.5:1234/v1", ApiKey = "sk-123456789" });
        Assert.AreEqual("10.0.0.5", ok.Single().Label);
        Assert.AreEqual("high", AiEfforts.Above("medium", ["low", "medium", "high"]));
        Assert.IsNull(AiEfforts.Above("high", ["low", "medium", "high"]));
    }
}
