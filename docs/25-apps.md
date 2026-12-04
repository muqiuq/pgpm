# PGPM – Apps: small apps built by AI in a chat, and the AI underneath (plan)

> Status: built (2026-11-30), packages **P30–P37** and the MCP part of **P38**, with the *Deviations* at the end (§18);
> apps in configuration packages (P38b) not built; every decision taken (§14) · wishes W34–W45 (§1)
> Sources: PNMTD's AI (`PNMTD/Ai/`, *Admin → AI* at `/pnmt-admin/admin/ai`, `docs/ai-operations-plan.md`), PLM's scripts
> (`docs/23-scripts.md`, `docs/33-business-apps.md`, `docs/34-script-files-and-unasked-saves.md`, `public/js/script/`,
> `public/js/sandbox/`), PLM's chat (`docs/21-ai-chat.md`, `src/Plm.Core/Chat/`), and the research on agent harnesses in
> §15
> Builds on: the data on the device (docs/03 §11, §12.5), rights (docs/03 §6), sharing (docs/02 §4), MCP (docs/03 §7:
> "with the user's access, never granting access"), Monaco (docs/03 §18), the *Dashboard* (doc 21 §2), the Trash
> Changes when built: [01](01-functional-overview.md) (new chapters *Apps*, *Administration → AI*) ·
> [02](02-data-model.md) (§3 `ai_*`, new § *Apps*) · [03](03-implementation-reference.md) §1, §6.2, §9, §14, §15, new §§
> *AI*, *Sandbox and apps* · [06](06-security-review.md) · `HostingSetup.cs` (CSP) · admin guide · user guide

> **Live apps** (doc [30](30-live-apps.md), 2026-12-04) add a second way an app runs: a session with timers, streamed
> answers and confirmations (`apps.mode = 'live'`). What follows is the run model, still every app's default.

## 1. The wishes

As written on 2026-11-30, numbered on from doc 24. W34–W40 are from the first version of this plan; W41–W45 came with
its review the same day.

| # | Wish | Package |
|---|---|---|
| W34 | AI is logged and run **exactly as in PNMTD**: every tab of `/pnmt-admin/admin/ai`. | **P30** |
| W35 | A page with a **chat in the right column**, which can be **collapsed**. The left is **the app or its code**. | **P33**, **P35** |
| W36 | The app is **defined in code**, and **AI generates the code**. | P33, **P35** |
| W37 | The code **runs in a sandbox**, as PLM's scripts do. | **P31** |
| W38 | It can **access everything**. | P31 (the device), **P37** (the server) |
| W39 | The AI changes the app, and **I see the change right away on the left**. The code can be shown in VS Code's editor with **syntax highlighting**. | P33, P35 |
| W40 | **Several models** can be configured, with **thinking levels** and the like. | **P30** |
| W41 | They are called **Apps**. | all |
| W42 | **Everything PLM's scripts have** for their screen, and **more diagrams and the like**. | **P31** (PLM's), **P32** (more) |
| W43 | Apps are **personal, but can be shared with other users**. | **P33** |
| W44 | An app can have a **Write flag**. **Some users can't use such an app.** Writing from apps is possible, but **the right to make apps that write is a right of its own**. | **P34** |
| W45 | The harness is **smart and state of the art**. | **P35** (§9, research §15) |

"This is the first AI feature" (the wish's own words). So P30 is general: the next AI features reuse its models, log,
budget, runs and chat panel without changing them.

| Package | Size | Depends on |
|---|---|---|
| P30 The AI foundation (PNMTD's, plus models, streaming, tools) | L | – |
| P31 The sandbox and PLM's screen | L | – (alongside P30) |
| P32 Beyond PLM: layout, charts, tables that act, more inputs | L | P31 |
| P33 Apps: objects, sharing, page, code view, versions | L | P31 |
| P34 Apps that write | M | P33 |
| P35 The agent harness and the chat | L | P30, P33 |
| P36 AI inside apps (`pgpm.ai`) | S | P30, P33 |
| P37 Server data in apps (History, audit log, logs, directory) | M | P33 |
| P38 Apps in configuration packages, MCP tools for apps | S | P35 |

---

## 2. Today

### 2.1 PGPM

- **No AI at all**, apart from the MCP server for the users' own assistants (docs/03 §7). Its pieces fit:
  - a `ToolContext` built from a `Viewer` (the user, groups, rights, clearance, access capped);
  - writes through one `SyncWriter` unit with a `ChangeSource` (`Ui, Mcp, Admin, Directory, Restore, System`);
  - `ToolConfig.LoadAsync` (the configuration as one user sees it);
  - the MCP log (newest 10,000, trimmed every 25 writes, arguments withheld above the viewer's clearance).
- **Everything a user may see is on their device** (IndexedDB, `local/tables.ts`), filtered by sharing, roles and
  clearance (doc 14, doc 18), live (`useLive`). Writes go through the outbox.
  - A sync mutation already carries `BaseRev`, so a change made on a row changed since is a conflict, and a `Batch`.
- **Sharing**: items and maps are shared with **groups** only (`item_shares`, `map_shares`: read / edit / manage), plus
  owner and admin. There is no share with a single user.
- **Monaco 0.57** for Markdown (`components/markdown/monacoSetup.ts`). JavaScript is registered for highlighting; there
  are no language services. `CodeEditor.vue`, `MonacoDiff.vue`, `lineDiff.ts` and a theme from PGPM's tokens exist.
- **CSP** (`Hosting/HostingSetup.cs`): `script-src 'self'` (no `'wasm-unsafe-eval'`), `worker-src 'self'`,
  `frame-ancestors 'none'`.
- **The PWA precaches** `**/*.{js,mjs,css,html,woff2}` up to 10 MB per file; no `.wasm`.
- **Rights** (`Auth/Rights/Rights.cs`): one ordered list of levels per area, from `Create, Edit, Use, View, Manage`.
  There is no *AI*, *Apps* or *Apps that write* area.

### 2.2 PNMTD's AI: what W34 copies

*Admin → AI* (`/admin/ai/:tab(requests|queue|settings)`, right *AI: Manage*):

| Tab | Shows | Calls |
|---|---|---|
| **Requests** (default) | Paged at 50, refreshed every 5 s. Filters for role (*Main / Verification / Guard*) and outcome (`Ok, HttpError, Timeout, ConnectError, InvalidOutput, BlockedByGuard`). Columns *When, Purpose, Model* (role · served ?? asked), *Outcome*, *Time*, *Tokens* in/out, *Cost*. A drawer shows purpose and prompt version, model asked and answered, provider, HTTP status and error, tokens in/out/reasoning/cached, cost, work and attempt, *truncated*, then **Sent** and **Answered** as pretty JSON. | `GET /api/v1/ai/requests`, `…/requests/{id}` |
| **Queue** | `ai_work`: purpose, state, failed attempts, next attempt, last error, *Retry now*, *Cancel*. | `GET /api/v1/ai/work`, `POST …/retry`, `…/cancel` |
| **Settings** | Read only ("a change to .env"). Warnings, configuration, budget with progress bar, today and 30 days, queue counts, spending by purpose and by model. | `GET /api/v1/ai/status` |

Behind them (`PNMTD/Ai/`):

- **`AiOptions`** from `.env` (`Ai__*`), with three fixed model roles: Main, Verify, Guard.
- **`ChatClient`**: OpenAI Chat Completions, not streamed, temperature 0, strict `json_schema`, OpenRouter's
  `provider: {require_parameters, data_collection: "deny"}`. It sends no tools and no reasoning parameter; Cookie's
  `CookieModel` has both.
- **`ai_requests`**: one row per call. Gzipped request and response bodies cut at 1 MiB, model asked and served,
  provider, generation id, prompt version, outcome, HTTP status, error, duration, tokens in/out/reasoning/cached, cost.
  The newest 10,000 are kept and the key is never stored. No user is recorded.
- **`ai_spending`** (per local day, purpose and model). **`AiBudget`** enforces a limit per month or day, with 80, 90
  and 100 % marks.
- **`AiErrors`**: HTTP 400 is permanent, everything else retried.
- **`Untrusted.cs`**: `InputSanitizer` and `InjectionScanner`.
- **`AiWork`**: the persistent queue.
- **`FakeOpenRouter`** in the tests.

### 2.3 PLM's scripts: what W37 and W42 copy

A script runs in **QuickJS-NG 0.17 (WASM, WASI) in a new module Web Worker per run**, terminated at its end. It has no
DOM, no network and no storage. It reads data handed in on stdin and returns a **declarative screen** (JSON), which the
page checks against a registry and draws with its own elements. PLM's second sandbox, an opaque-origin iframe for web
pages, **never gets data**; PLM never combines data with a free DOM.

**The screen, as built**:

- **23 elements**: `heading, text, markdown, divider, value, table, list, pieChart, barChart, lineChart, canvas, keep,
  textInput, textarea, number, checkbox, select, radio, date, month, object, file, button`.
- **The canvas**: a recorded subset of Canvas 2D (`plm.drawing(w, h)`) with named theme colours, click regions with
  keyboard focus, and *Download PNG*.
- **The API**: `plm.ui, on, inputs, pressed, point, permissions, online, types, objects, get, links, create, update,
  delete, link, unlink, publish, download, ai`.

**How it runs**:

- It runs **only on a press**: *Run*, a button, or a canvas click. Opening shows the last run's stored screen. Typing
  runs nothing.
- Writes are **proposals**: grouped, field by field, removals unticked. *Apply* asks for confirmation, refuses what
  changed since the run, and snapshots versions.
- *Save new objects without asking* saves creates at the end of a good run, with one **Undo**.
- Switches (`read, write, auto_create, delete, ai, publish`, time limit) are set only by the user. The chat never sets
  them, and a received script arrives with them off.
- The **Output** panel shows `console`, notes, and errors with line and column that jump into the editor.
- **Files** come in through `plm.file` and go out through `plm.download`. `plm.ai()` has its own switch and allows 10
  questions per run.

**What is missing**: PLM's own gap list (its doc 33 §"In the scripts") names inputs that react, tables that act (sort,
row actions, paging), links to objects, more inputs (multi-select, toggle, slider, time), `today` and formatting, entry
points (pinned, "Run on this"), forms on records, and history in reports. P32 builds all of them.

### 2.4 PLM's chat

- **Providers and models**: one line of JSON with per-model thinking levels sent as OpenRouter's `reasoning.effort`;
  the server checks the choice.
- **Runs** in an in-memory registry with a numbered event log, over **SSE with replay** from `after`. `message` is the
  truth; deltas only show progress.
- **Stop** cancels upstream.
- **Tools**: server tools run in the run, client tools end it.
- **Script changes from the chat** are proposals with a line diff, and *Apply* snapshots the version.
- **Usage** per user and day, with a day's budget and a rate per hour.

### 2.5 What comes from where

| Piece | From | How |
|---|---|---|
| `AiOptions`, `ai_requests`, `ai_spending`, `ai_budget_state`, `AiRequestLog`, `AiBudget`, `AiErrors`, `AiJson`, `Untrusted.cs`, *Requests* and *Settings* tabs, `FakeOpenRouter` | PNMTD | **copy**, plus the columns of §4.3 |
| Providers and models with thinking levels | PLM `AiProviders` + PNMTD Cookie's models in the database | adapted (§4.1) |
| Streaming client with tools and reasoning | PLM `ChatModelClient`, `ModelChunks`, `ChatPayload` + Cookie's `reasoning_details` | ported, transport rules of §9.7 |
| Runs, SSE, replay, Stop | PLM `ChatRuns`, `ChatRun`, `ChatRunWorker`, `chatrun.js` | ported; chats stored on the server (§9.9) |
| Sandbox: engine, WASI host, prologue, worker protocol, limits | PLM `public/js/sandbox/` | ported to TypeScript, same files and pins |
| Screen: element registry, checks, Output, proposals, unasked saves, canvas, files | PLM `public/js/script/` | ported (P31, P34), extended (P32) |
| Charts | PNMTD `components/charts/` (`StatTile`, `MeterList`, `RankedBars`, `CostColumns`, `chartScale`) | copy + new kinds (P32) |
| Code view, diff, theme | PGPM (`monacoSetup.ts`, `MonacoDiff.vue`) | + Monaco's TypeScript service (§7.5) |
| Data with the user's access | PGPM local tables; MCP `ToolContext`, `ToolConfig` | reused |
| Edit tool, verification layers, context layout, loop control, evals | Anthropic, OpenAI, Google, v0, Replit, Aider, SWE-agent (§15) | NEW (§9) |

---

## 3. The design on one page

```
 Browser                                                              Server
┌──────────────────────────────────────────────────────┬───────────┐
│ Apps › Weekly portfolio        [App | Code]  Share ⋯ │ ✦ AI   ⇥  │  POST /api/v1/ai/runs ─► run registry
│ ┌──────────────────────────────────────────────────┐ │ model ▾   │      SSE events ◂────   rounds: streamed model
│ │ the app: PGPM's components drawing the screen    │ │ thinking ▾│                          call (ai_requests,
│ │ the code returned · or Monaco with the code      │ │           │  tool results ──►        ai_spending)
│ └──────────────────────────────────────────────────┘ │ messages  │                          server tools: view,
│        ▲ screen (JSON)          proposals ─► Apply ─►│ steps     │                          edit (parse-checked),
│ ┌──────┴────────────────┐       outbox (Via: app)    │ +12 −3 v15│                          describe data
│ │ Worker → QuickJS-WASM │ ◂── datasets from IndexedDB│ Undo Diff │  client tools ◂────      browser: sample,
│ │ no DOM, no network    │     (what the viewer sees) │ [ask …  ] │                          run and probe the app
│ └───────────────────────┘                            │           │
└──────────────────────────────────────────────────────┴───────────┘
  apps [S] synced like maps; shares with groups and users; versions, chats online
```

- **The code is JavaScript.** It reads `pgpm.data` and calls `pgpm.ui([...])`: rows, cards, KPIs, tables, charts,
  inputs, buttons.
- **It runs in the viewer's browser, on the viewer's data.** A shared app shows each user their own data, never the
  author's. It works offline.
- **The AI writes and changes the code from the chat.** Each change is a version, and **the left side shows it at
  once**. After each change the AI checks it: the code is parsed, then run in the user's browser, and the screen is
  described back to it with warnings.
- **An app with the Write flag** proposes changes that the user applies after confirming. Only users with *Apps that
  write: Use* can use such an app, and only users with *Apps that write: Create* can make one.

---

## 4. P30 – The AI foundation (W34, W40)

### 4.1 Providers and models

**Providers are in `.env`** (docs/03 §14: secrets only there).

- PNMTD's keys, unchanged: `Ai__Enabled`, `Ai__BaseUrl`, `Ai__ApiKey`, `Ai__TimeoutSeconds`, `Ai__DataCollection`,
  `Ai__MaxInputChars`, `Ai__LogEntries`, `Ai__Budget__Usd`, `Ai__Budget__Period`. Together they are the provider
  `default`.
- More providers as a list: `Ai__Providers__0__Id=local`, `__Label`, `__Url`, `__Key`. Each is any OpenAI-compatible
  server.
- PLM's checks (`AiProviders.Parse`): a bad URL, a duplicate id, or a key over plain http outside a private network
  stops the start with one line.

**Models are in the database**, edited in *Administration → AI → Models*. `ai_models` is server-only and audited:

| Column | Type | Notes |
|---|---|---|
| `id`, `label` | uuid, text | label unique: "Claude (OpenRouter)" |
| `provider_id`, `model` | text | an id from `.env`; the provider's model name. A missing provider makes the model *unavailable*, not an error. |
| `family` | text | `anthropic, openai, google, deepseek, qwen, other`: the profile of §9.8 (prompt additions, temperature, where images go) |
| `efforts` | text[] | the thinking levels offered, from `none, minimal, low, medium, high, xhigh`; empty: none (no `reasoning` sent) |
| `default_effort` | text | one of `efforts`; `medium` where offered (§9.8) |
| `max_tokens` | int | per answer, thinking included; generous: a reasoning model that spends it all on thinking returns nothing (§9.7) |
| `context_tokens` | int null | for the context budget (§9.6) |
| `temperature` | numeric null | null: not sent (reasoning models); Gemini 3: 1.0 (§9.8) |
| `stream`, `tools`, `vision`, `cache_control`, `zdr` | bool | opt-in per model, as PLM: strict servers answer 400 to parameters they don't know |
| `api` | text | `chat` (Chat Completions, every OpenAI-compatible server) \| `responses` (OpenRouter's Responses API, D-N5): images inside tool results, and `apply_patch` for the models trained on it |
| `edit_format` | text | `replace` (`edit_code`, §9.3.1) \| `patch` (`apply_patch`, only with `api = responses`; a CHECK) |
| `stronger_model_id` | uuid null | where *Try a stronger model* goes after the ladder (§9.5) |
| `uses` | text[] | what it may be picked for: `app.chat`, `app.ai` (P36); the next AI features add theirs |
| `is_default` | bool | one per use |
| `enabled`, `sort_order` | | |

- **The server checks every choice**, as `AiProviders.Resolve` does. A model that is unknown, disabled or not for the
  use is refused 400 `ai_model_unknown`. A thinking level the model doesn't offer becomes the model's default.
- **Users see** the models of a use (`GET /api/v1/ai/models?use=app.chat`): id, label, levels, whether it sees images.
  They never see the provider's URL or key.
- **PNMTD's Main / Verify / Guard roles** aren't needed. `AiRole` stays (`Main` for every chat call), so that the
  *Requests* tab stays PNMTD's.

### 4.2 The model client

`Ai/ChatClient.cs`: PNMTD's name, PLM's insides, and the transport rules of §9.7. It streams when the model allows it
and takes the whole answer otherwise. It reads text, reasoning and `reasoning_details`, assembles tool calls by index,
reads usage and cost, and handles errors that arrive mid-stream.

Timeouts are idle 120 s and the whole call 10 min. Headers are `Authorization: Bearer` and `X-Title: PGPM`. No
redirects are followed.

### 4.3 The request log: `ai_requests`

PNMTD's table, column for column, and `AiRequestLog` with it: gzipped bodies, 1 MiB, the newest `Ai:LogEntries`,
trimmed every 25 writes and by the `LogPruner`. **Every model call is a row**, each round of a chat included. PGPM adds:

| Column | Type | Why |
|---|---|---|
| `user_id` | uuid null → users | Chat calls have a user; a filter on *Requests*. |
| `chat_id`, `run_id` | uuid null | *Same run: 4 other requests*, as PNMTD's *Same work*. |
| `subject_type`, `subject_id` | text, uuid null | `app` and its id. |
| `clearance` | smallint 1–3 | As `mcp_log.clearance` (doc 14): **Sent** and **Answered** are withheld from viewers below it. |
| `cache_read_tokens`, `cache_write_tokens` | int null | Caching is the cost lever of §9.6; *Settings* shows the hit rate. |

- **A streamed answer** is stored as the completion it adds up to (message, tool calls, reasoning, `finish_reason`,
  usage), not as raw chunks (D15).
- **Purposes**: `app.chat` (a round), `app.title` (a chat's title), `app.ai` (P36), `ai.test`.
- The table is `[NotAudited]`, as in PNMTD. The *Audit log* records the changes of models and settings.

### 4.4 Spending and budgets

- **PNMTD's `ai_spending` and `AiBudget`**: a global limit per month or day, checked before every round. The 80, 90 and
  100 % marks are warnings on *Administration → System* (`key_values`; PGPM has no system sensors). When the budget is
  spent, a run is refused with 429 `ai_budget_exhausted` and *Until*.
- **Per user (D16)**: `Ai__UserDailyUsd` (default 2, 0 = none) and `Ai__RunsPerHour` (default 60). `ai_spending` gains
  `user_id` in its key.
- **Per run**: `Ai__MaxRounds` (default 16) and `Ai__RunUsd` (default 0.50). Reaching either gets a closing summary,
  not a cut-off (§9.5).
- **Account → *AI usage***: one's own last 31 days and today's limit (PLM's *Settings → Chat*).

### 4.5 Errors

PNMTD's `AiErrors`, plus:

- `AiModelUnknown` (400);
- `AiRunLimit` (429);
- the outcomes `Stopped` (the user's *Stop*; the tokens are still counted) and `Length` (the answer budget was used up,
  §9.7). Both are enum values added after `BlockedByGuard`.

An error's text is the provider's own words, up to 400 characters, with the key removed (PLM's `Unkeyed`).

### 4.6 Rights (D9)

A new area **AI**:

| Level | Allows |
|---|---|
| `Use` | Chatting with the AI on apps one may edit; `pgpm.ai()` in apps (P36). |
| `View` | Use, plus *Administration → AI*: the request log with what was sent and answered (withheld above one's clearance), the runs, spending, settings, models. |
| `Manage` | View, plus editing models, *Test*, and stopping other users' runs. |

Nobody gets it automatically.

### 4.7 *Administration → AI*

Route `/admin/ai?tab=…`, as `McpView.vue`, right *AI: View*, icon `pi pi-sparkles`, below *MCP*.

| Tab | As in PNMTD | PGPM adds |
|---|---|---|
| **Requests** | Everything in §2.2 | Filter and column *User*; filter *Purpose*; *Run* with its other requests and a link to the app; *withheld* above the viewer's clearance; cache read and write tokens |
| **Runs** (in place of *Queue*, D4) | Paged, refreshed every 5 s, state tags, actions | The runs of 24 h: user, app, model and level (and escalations), state (`queued, running, waiting_client, waiting_user, done, failed, stopped`), rounds, tokens, cache hit rate, cost, duration, the verification outcome (§9.4), error; *Stop* (*AI: Manage*) |
| **Settings** | Read only, warnings, configuration, budget, today and 30 days, spending by purpose and by model | Providers from `.env` (key set or not); per-user and per-run limits; `Ai__MaxClearance`; **spending by user**; **cache hit rate**, **share of runs ending with a clean check**, **edit failures**, 30 days (§9.10's metrics, live) |
| **Models** | (Cookie's *Models*) | §4.1's table; **Test** sends one short question with one tool and shows OK or the error, the model served, ms, cost, and whether tool calls and reasoning came back (`ai.test`, audited) |

Endpoints (`Api/V1/AiController.cs`):

| Endpoint | Right |
|---|---|
| `GET /api/v1/ai/status`, `GET /api/v1/ai/requests`, `…/requests/{id}`, `GET /api/v1/ai/runs` | AI: View |
| `POST /api/v1/ai/runs/{id}/stop` (another's) | AI: Manage |
| `GET/POST/PUT /api/v1/ai/models`, `POST …/models/{id}/test` | AI: Manage (`GET ?use=`: AI: Use) |
| `GET /api/v1/ai/usage` (own) | AI: Use |

All of them go into `EndpointAuditTests`.

### 4.8 Tests

- **`FakeOpenRouter`** copied and extended: streamed chunks, tool calls split across chunks, `reasoning_details`, usage
  with cost and cache tokens, an error event mid-stream (`finish_reason: "error"`), `finish_reason: "length"` with
  empty content, a stream cut without `[DONE]`.
- **PNMTD's `AiFoundationTests`** that still apply.
- **New tests**: a level the model doesn't offer is replaced; an unknown model is refused; per-user limits; clearance
  withholds bodies; `reasoning_details` are replayed unchanged.

---

## 5. P31 – The sandbox and PLM's screen (W37, W42)

### 5.1 The sandbox: PLM's, file for file (D1)

`PGPM.WebUI/src/apps/sandbox/`: PLM's `public/js/sandbox/` in TypeScript.

- **The engine**: `qjs-wasi.wasm`, QuickJS-NG 0.17.0, the same file with the same SHA-256, checked by
  `tools/quickjs.sh`. It is imported with `?url`, so Vite hashes it.
- **`run.ts`**: one module worker per run, terminated at its end, with a pausable clock. It never rejects.
  - **New**: the page compiles the engine once and posts the `WebAssembly.Module` to each worker, with a fresh instance
    per run.
- **The rest, unchanged in substance**:
  - `worker.ts` and `wasi.ts`: the 23 imports, no preopens, no sockets.
  - `prologue.js`: deletes `std`/`os`/`bjson`, freezes `Error.prepareStackTrace`, snapshots the built-ins. It stays
    JavaScript, because it is the engine's source.
  - The random stdout mark, and the answer re-checked on the page.
- **`drivers/app.js`**: PLM's `drivers/script.js` with `pgpm` in place of `plm` (§5.3).
- **CSP**: `script-src 'self' 'wasm-unsafe-eval'` for the whole UI, as PLM did (its doc 22, decision 8). This allows
  compiling WebAssembly, never `eval`.
- **PWA**: `globPatterns` adds `wasm`, so apps run offline.
- **PLM's checks**, in PGPM's browser tests:
  - no network, `indexedDB`, `postMessage` or `importScripts`;
  - an endless loop ends at the limit;
  - the memory and stack limits hold;
  - the stack thief is caught;
  - tampering with built-ins only lies to its own run;
  - `import('qjs:std')` reaches nothing.

### 5.2 The run model: PLM's presses, plus runs of their own

PLM runs only on a press. An app also runs **by itself**, because it shows live data. What a run may do depends on why
it runs (D-N1):

| Trigger (`pgpm.trigger`) | When | May write, download, ask the AI? |
|---|---|---|
| `open` | The app opens; the code is saved; *Run* in the code view | no |
| `input` | An input changed (§5.4); `pgpm.changed` names it | no |
| `data` | The data changed (sync, live), 2 s after the last change, while the app is visible; *Updated 14:32* | no |
| `press` | *Run* (PLM's ▶), a button, a canvas or chart click, a table row action; `pgpm.pressed`, `pgpm.point`, `pgpm.row`, `pgpm.selection` | **yes** (with the flags of P34, P36) |

- **Writes outside a press are refused at their line**: "pgpm.update() only works when a button is pressed: this run
  was started by opening the app." So opening an app can never change anything, and a viewer always knows which press
  proposed what.
- **The last screen appears at once on opening**, then the `open` run replaces it (no blank page).
  - The last screen is kept **per device** in IndexedDB (`app_screens`, not synced): it shows the viewer's data, so it
    never leaves their device. PLM keeps `last_run.ui` on the script itself, but a PLM script has one user.
- **Input values and `keep` values are per user**: `user_settings` `app:<id>` (PLM's `ui_values` on the object; an app
  has many users). They follow the user to their other devices.
- **PLM's running state**: the pressed button becomes **■ Stop**, inputs are disabled, the old screen is dimmed after
  300 ms, the striped bar runs, and the status line reads "Running… 1.4 s of 10 s" (at least 250 ms). Screen readers
  hear `aria-busy` and a live region.
  - Runs started by the app itself don't dim; they only show the bar.
  - A `BroadcastChannel` shows running dots in the *Apps* list of other tabs.
- **The time limit** (`timeLimit`, 3–60 s, default 10, PLM's) applies to every run. A run started by the app itself
  that times out three times in a row stops re-running on data changes until the next opening.
- **Loading states** (the review's "consider a loading spinner"): opening an app without a last screen shows a skeleton
  of cards and *Preparing data…* while the datasets are built, then *Running…*; any run past 300 ms shows the bar and,
  past 1 s, a spinner with the seconds in the status line. A dataset build past 1 s says which dataset it is building.
- **A failed run keeps the last good screen**, with a red strip: the error with its line, *Show in code*, and *Fix with
  AI* (§9.11). The Output panel opens (PLM's `outputOpens`).

### 5.3 The `pgpm` global: PLM's API

Every member of `plm` has its `pgpm` counterpart, with PLM's checks and messages:

| PLM | App | Notes |
|---|---|---|
| `ui(list)` | `pgpm.ui(list)` | last call wins; 32 levels deep |
| `on(name, fn)` | `pgpm.on(name, fn)` | handlers for buttons, canvas and chart clicks, row actions, and inputs with `onChange` |
| `inputs`, `pressed`, `point` | same | plus `trigger`, `changed`, `row`, `selection` (§5.2, P32) |
| `permissions` | `pgpm.permissions` | `{write, saveNew, delete, ai}` (P34, P36) |
| `online` | `pgpm.online` | |
| `types` | `pgpm.catalogue` | the `config` dataset: types, statuses, sections, fields, templates, report types, roles |
| `objects(type)`, `get(id)`, `links(id)` | `pgpm.data.<dataset>`, `pgpm.get(id)`, `pgpm.links(id)` | §5.5 |
| `create, update, delete, link, unlink` | same | proposals (P34) |
| `publish` | – | PLM's PSST pages; PGPM has none |
| `download(name, content, {mime})` | same | PLM's limits: 10 files, 16 MiB |
| `ai(prompt, options)` | same | P36 |
| `drawing(w, h)`, `canvas(name, g, options)` | same | §5.6 |
| 23 element helpers | same, plus P32's | §5.4 |
| – | `pgpm.today`, `pgpm.now`, `pgpm.timeZone`, `pgpm.language`, `pgpm.me` | PLM's gap: QuickJS has no `Intl`, and its clock is UTC |
| – | `pgpm.format.date/number/money/percent/duration(v, options)` | computed in the engine from rules handed in, so that text built in code matches the elements |
| – | helpers `groupBy, countBy, sum, avg, min, max, unique, sortBy, daysBetween, addDays, startOfWeek, startOfMonth, get(obj, 'a.b')` | pure JavaScript in the driver, frozen |

PLM's async rules stay: a top-level promise and a handler's promise are awaited, a promise nothing settles fails the
run, and an unhandled rejection fails it. `console.*` goes to the Output (500 lines × 1,000 characters).

### 5.4 PLM's 23 elements

All of them, with PLM's parameters, checks and messages. A bad element is left out with an error at its line, and an
unknown settings key throws at its line. Drawn with PGPM's components:

| Element | PLM | In an app |
|---|---|---|
| `heading`, `text`, `markdown`, `divider`, `value`, `list` | as PLM | `markdown` through PGPM's `MarkdownView` (sanitised; links to PGPM paths open in place) |
| `table(rows, columns)` | display only | display only by default; P32 adds sorting, paging, links, row actions and more |
| `pieChart`, `barChart`, `lineChart` | hand-made SVG, colours `c0`–`c9`, aria summary | PNMTD's chart components; P32 adds settings and many kinds |
| `canvas`, `keep` | §5.6; `keep` up to 16 KiB | `keep` per user (§5.2) |
| `textInput`, `textarea`, `number`, `checkbox`, `select`, `radio`, `date` (`today`, `yesterday`), `month` (`current`, `previous`) | named, `required`, defaults | PrimeVue controls; each change runs the app (`input`) unless it says `{runs: false}` (D-N1) |
| `object(name, label, type)` | a select of every object of a type | a searchable picker of the items of a type (and milestones, reports, persons) on the device |
| `file(name, label, {accept, multiple, as, encoding})` | text or base64, 16 MiB, memory only | the same |
| `button(name, label, {style})` | `primary`, `danger`; trailing buttons beside ▶ Run | the same |

**PLM's page parts come with them**:

- *Last run* with its time and duration.
- The **Output** panel (levels, *Clear*, error lines that open the code at their line and column).
- **Files from this run** (*Download*, *Share*, *Dismiss*).
- The **leave guard** (proposals not applied, files not downloaded).
- The header line, with its flags and datasets.

Since doc 29 the API also has an app's own **storage**: `pgpm.shared(name)` and `pgpm.mine(name)` (collections of JSON
entries, shared by the app's users or the user's own) and `pgpm.conflicts` – handed in as a snapshot beside the datasets
and written after a good run ([doc 29](29-app-storage.md) §4.2–§4.3).

### 5.5 Datasets: what *everything* is

An app names the datasets it reads (`apps.datasets`). They are shown as chips in the code view and set by the AI too.
The page builds only those, from IndexedDB, and hands them in on stdin. This is PLM's "only the types that were
ticked". **It is everything the viewer's device holds, so it is already within their access and clearance, and the app
works offline.**

| Dataset | One row | From |
|---|---|---|
| `items` | `id, key ("P-12"), type, title, url, status {id, name, category}, statusLine, owner {id, name}, template {id, name}, access, createdAt, updatedAt, closedAt, origin {id, key}, fields {<key>: value}` – values as typed, option labels, person names, scores computed; fields of hidden sections absent | `items`, `field_values`, `item_sections`, `statuses`, catalogue |
| `milestones` | `id, item {id, key, title}, title, due, done, doneAt, isGate, decision, dod {done, total}, url` | `milestones`, `dod_items` |
| `reports` | `id, item {…}, type {id, name}, title, short, date, needsAttention, reviewed, reviewedAt, author, url` | `status_reports`, `report_types` |
| `requests` | `id, item {…}, section, from, to, state, createdAt, doneAt` | `form_requests` |
| `assignments` | `item {…}, person {id, name}, role {id, name}` | `assignments`, `assignment_roles` |
| `links` | `from {…}, to {…}, kind` | `item_links` |
| `maps` | `id, name, kind, isTemplate, elements, items: [ids], url` | `maps`, `map_elements` |
| `persons` | `id, name, email, department, isExternal` – only those on the device (doc 18) | `persons` |
| `catalogue` (always) | types, statuses, sections, fields (key, label, type, options), templates, report types, roles | configuration tables |
| `me` (always) | `userId, personId, name, groups, rights, clearance` | session |

- **Built once per change, not per run** (`local/appData.ts`). Each dataset is kept as a JSON string, keyed by its
  tables' change counter.
- **Long texts are cut** to 2,000 characters, and attachments are names only. The stdin limit is PLM's 32 MiB.
- **`pgpm.get(id)`** finds any row by id in the datasets handed in. **`pgpm.links(id)`** returns
  `[{to, kind, label}]`, worded from that end (PLM's `describeLink`).
- **P37** adds the server's datasets, online only, each with its right.

### 5.6 The canvas

PLM's `drawing.js`, as built:

- **The recorded methods**: rect, path, arc, ellipse, curves, text, transforms, `setLineDash`, `save`/`restore`, clip.
- **Properties**: fill, stroke, line, alpha, font, text alignment.
- **Refused, at the line**: images, gradients, patterns, pixel access, `measureText`.
- **Limits**: 4,000 units each way; 20,000 commands, 200 regions, 20 drawings per run; 256 KiB together.
- **Colours**: theme colours by name (`text, muted, accent, danger, border, background, surface, c0–c9`), redrawn on a
  theme change.
- **Clicks**: regions with labels, keyboard focus, and a click as a press with `point`.
- **Download PNG** under each canvas.

---

## 6. P32 – Beyond PLM (W42)

Everything here is a registry entry or a setting, with no change to the sandbox. **Colours are names, never values**:
tones `neutral, info, success, warn, danger`, and series `c0`…`c9` from PNMTD's chart tokens. Every app stays in
PGPM's design and readable in dark mode (D2).

### 6.1 Layout and content

| Element | Does |
|---|---|
| `row(children, {gap})` | Children side by side, wrapping; each takes `span` 1–12 (default: equal). Below 960 px everything stacks. |
| `card(title, children, {span, subtitle, actions, fullscreen})` | PGPM's panel; ⋯ with *Full screen*, *Show as table* (for a chart), *Download* (PNG, SVG, CSV) |
| `tabs([{label, children}])`, `accordion([{label, children, open}])`, `section(title, children)` | the selected tab is kept per user, like an input |
| `stat({label, value, format, delta, deltaFormat, tone, trend, hint, link})` | PNMTD's `StatTile` with a delta arrow and a sparkline |
| `progress`, `progressRing`, `meters` | PNMTD's `MeterList` |
| `callout(text, {tone, title})`, `badge(text, tone)`, `tags(list)` | |
| `link(label, to)` | A PGPM path opens in place; an `https:` URL shows its host and opens in a new tab. |
| `itemCard(id)`, `itemCards(ids)`, `person(id)`, `avatars(ids)` | PGPM's own item card (as on maps) and person chip |
| `image(fileId, {height})` | an item's cover or an attachment's thumbnail, from the device's files |
| `activity(entries)` | a feed: time, who, what, link |
| `empty(text)`, `spacer()` | |

### 6.2 Charts

PNMTD's hand-made SVG (`chartScale.ts`, its accessibility and tokens), with no library (D2). **Every chart has**:

- a title and subtitle, axis formats, a legend when it has series, and a tooltip on hover and on focus;
- **Show as table**, **Download PNG / SVG / CSV**, and PLM's aria summary;
- `marks` (target lines and bands: `[{y: 50, label: 'Target'}]`);
- `onClick` (a press with `pgpm.point = {chart, series, label, value, id}`) or `link` (a row's `url`);
- an empty state;
- at most 2,000 points for a scatter and 500 for every other kind.

| Kind | For |
|---|---|
| `barChart` / `columnChart` – grouped, stacked, 100 % stacked, negative | comparing categories |
| `lineChart`, `areaChart` – several series, stacked area, markers, time or category axis | change over time |
| `comboChart` – columns and a line, two axes | volume and rate |
| `pieChart` (PLM), `donut` | parts of a whole, ≤ 6 parts |
| `scatter` / `bubble` – labels, quadrants (like the matrix map), trend line | two scores, e.g. impact × ease |
| `sparkline` – alone or in a table cell | a trend in little space |
| `histogram`, `boxPlot` | distributions (scores, durations) |
| `heatmap`, `calendarHeatmap` | two categories × value; activity per day |
| `gantt` – items, milestones and gates, today's rule, dependencies from `links` | plans |
| `timeline` – events on a line | what happened when |
| `funnel` | ideas → assessed → projects → in operation |
| `gauge`, `bullet` | one value against a target |
| `waterfall` | how a total is made up |
| `radar` | the feasibility ratings of one or a few items |
| `treemap` | value by portfolio and project |
| `sankey` | flows: conversions, status changes |
| `network` – force layout (PNMTD's `d3-force`) | items and their links |
| `rankedBars` (PNMTD) | top 10 |

### 6.3 Tables that act (PLM's gap "Tables that act")

`table(rows, columns, settings)`:

- **Columns**: `{key, label, format, width, align, link, cell}`.
  - `cell` is one of `text, badge, progress, sparkline, person, date-relative, item`.
  - Tones come from `tone: {key: 'risk', map: {high: 'danger'}}` or a precomputed column. No functions cross the
    sandbox.
- **Settings**:
  - `sort` (and the user's click on a header);
  - `pageSize` (paged on the page; 5,000 rows);
  - `search` (a filter box);
  - `group` (rows under group headers with counts);
  - `totals` (`sum`, `avg`, `count` per column);
  - `stickyHeader`, `frozenColumns`;
  - `select: 'many'` (checkboxes; `pgpm.selection` in the next press);
  - `onRow: 'name'` (a click is a press with `pgpm.row`) or `link: 'url'`;
  - `actions: [{name, label}]` (buttons per row);
  - *Download CSV*.
- PGPM's `ListTable` draws it.

### 6.4 More inputs (PLM's gap "More inputs")

| Input | Value |
|---|---|
| `multiSelect`, `segmented`, `toggle` | list, option, boolean |
| `slider` (`{min, max, step, range}`) | number or `[a, b]` |
| `dateRange` (`{presets: ['7d', '30d', 'quarter', 'year']}`) | `{from, to}` |
| `time`, `datetime` | `HH:MM`, ISO |
| `search` (debounced 300 ms) | text |
| `rating` (0–5 and *n/a*, PGPM's rating) | number or `null` |
| `person` (persons on the device; the directory when online) | person id |
| `item` (`{types, statuses}`, search) | item id(s) |
| `tags` | list of text |

Each runs the app on change (`input`) unless it says `{runs: false}`. `onChange: 'name'` makes a change a press (PLM's
gap "Inputs that react"), for an input that should be able to write.

### 6.5 Entry points (PLM's gap "An entry point")

- **The *Dashboard*** (doc 21): ⋯ → *Show on my Dashboard* pins an app (`user_settings` `apps:pinned`). The *Dashboard*
  then has tabs: *Overview* (today's blocks) and one per pinned app.
- **"Open with"**: an app that declares `contexts: ['project']` appears in a project's ⋯ → *Apps*. It opens with
  `pgpm.context = {type, id}`, the item's key in the URL (`/apps/:id?item=P-12`).

---

## 7. P33 – Apps (W35, W39, W41, W43)

### 7.1 Data model

**`apps` [S]**: synced, so that apps open, run and are edited offline.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | v7, from the client |
| `name`, `description`, `icon` | text, text null, text null | name 1–120; icon from a fixed list |
| `code` | text | at most 256 KB |
| `datasets` | text[] | from §5.5, checked |
| `contexts` | text[] | item types it opens with (§6.5) |
| `settings` | jsonb | `{"timeLimit": 10, "refreshOnChange": true}` |
| `write`, `save_new`, `delete`, `ai` | bool | the flags (P34, P36); `save_new` and `delete` need `write` (CHECK) |
| `owner_user_id` | uuid → users | |
| `code_changed_at`, `code_changed_by`, `code_changed_via` | server-owned | `ui, ai, restore, package` |
| + synced-row columns; *`access`* computed | | `read` (shown as *Use*) \| `edit` \| `manage` |

**`app_shares` [S, ro after creation]**: `app_id`, **`group_id` or `user_id`** (exactly one; CHECK), `access`.

- **Personal by default** (W43): a new app has no shares; only its owner sees it.
- **Shared with users or groups** (D-N3). The share dialog searches groups, as today (doc 12), and **persons with a user
  account** (the persons search everyone has, doc 22). A share with a user is new to PGPM and only exists for apps.
- Losing access evicts the app from the device, as maps.

**Access**:

| Access | Allows |
|---|---|
| *Use* (`read`) | Open and run it, and see its code. |
| *Edit* | Use, plus change its code, name and datasets, and chat with the AI on it (with *AI: Use*). |
| *Manage* | Edit, plus share it, set its flags (P34), and delete it. The owner and admins have it. |

**`app_versions`** (server-only): `id, app_id, n, code, datasets, flags, source (ui, ai, restore, package), user_id,
chat_message_id, summary, created_at`.

- Written **by the server whenever `code`, `datasets` or a flag changes**, however it changes, in the same unit
  (`SyncWriter`).
- The newest 200 per app are kept.
- **The History** shows "Code changed by the AI (v14)", with a link to the version. The code itself isn't in it.

**Rights**: a new area **Apps** with `Create` ("Create apps (and become their owner)"). Using and editing come from
sharing. Writing has its own area (P34).

### 7.2 Pages

- **Work → *Apps*** (`/apps`, icon `pi pi-objects-column`: unused so far; `pi-th-large` is the matrix map's). It is shown with *Apps: Create* or when an app is on the device
  (doc 20 §5.1).
  - The list has name, description, owner, *Writes* badge, shared with, *Code changed* (when, by whom, via AI), running
    dots, and *Mine / Shared with me*.
  - An app the user can't use (P34) is listed with a lock.
- **New app** asks for a name and *What should it do?*. With a text and *AI: Use*, it opens with the chat already
  working on it.
- **`/apps/:id`**:
  - **Header**: name, owner, *Writes* badge, *Share*, ⋯ (*Duplicate*, *Versions*, *Show on my Dashboard*, *Delete*),
    and **App | Code**. *Split* shows both and is offered from 1,400 px. The choice is remembered per user and app.
  - **Left**: the app, or the code view (§7.3).
  - **Right**: the **chat** (§9.1). It is collapsible to a 40 px strip with ✦ and resizable from 320 to 720 px; its
    state is remembered per user. It is shown with *AI: Use* and *Edit* access.
  - **What the AI changes shows at once on the left** (W39, D5). Each change is a version that reaches the device live,
    and the app runs again; in *Code*, Monaco takes the new text and highlights the changed lines for 3 s.

### 7.3 The code view

- **Monaco**, **JavaScript**, PGPM's theme, JetBrains Mono, minimap. It is read-only without *Edit* (and for apps that
  write, without *Apps that write: Create*, P34).
- **IntelliSense** (D11): Monaco's TypeScript service with `checkJs`, the generated `app-api.d.ts`, and **a second lib
  generated per user** with this instance's field keys and types (`p.fields.` suggests `business_value_chf: number`).
  Errors are underlined as one types.
  - The same service gives the AI its **type check** (§9.4).
- **Run errors** are markers at their line. The **Output** panel sits below.
- ***Save*** (Ctrl/⌘S) writes through the outbox, offline too, and becomes a version on the server. ***Run***
  (Ctrl/⌘Enter) runs the editor's text unsaved. Unsaved text is a crash-safe draft (docs/03 §11.11).
- **Datasets** are chips above the editor. `pgpm.data.reports is undefined` comes with *Add reports*.
- **While the AI works on the app**, the editor is read-only for its user ("The AI is changing the code…"). Another
  editor's save is a normal stale version for the AI's next edit (§9.3).

### 7.4 One source for the API

The element registry (`apps/elements/`) and the `pgpm` API (`apps/sandbox/api.js`) are the source; `apps/reference.ts`
turns them into text:

- **`PGPM.WebUI/src/apps/generated/app-api.md`**: the reference the AI reads (PLM's `apiReference()`): how an app runs,
  every API member, every element with its parameters, settings and what it gives, the formats and colours (from the
  same lists the elements check against), and the datasets' rows;
- **`generated/app-api.json`**: the names the server's lint knows, and the datasets' row shapes for `describe_data`;
- **`src/apps/examples.md`**, by hand: the three example apps of the prompt (§9.5). `examples.test.ts` runs each on the
  eval's fixtures and presses its buttons, so an example the model copies is never wrong.

`PGPM.csproj` embeds the three files (`PGPM.Apps.app-api.md`, `…json`, `PGPM.Apps.app-examples.md`); the Dockerfile copies
them into the build. `reference.gen.test.ts` keeps the generated ones current as `check:api` does for `openapi.json`: a
stale file is written anew and the test fails once, so the change shows in the working tree. Monaco's types come from the
same registry at run time (`apps/code/appTypes.ts`), not from a file.

### 7.5 Versions

⋯ → *Versions* (online): number, when, who, source (*You*, *AI*, *Restored*), summary. A version opens in
`MonacoDiff` against the current code. **Restore** writes it back as a new version.

### 7.6 Tests

- **Unit**:
  - dataset builders (hidden sections absent, scores, cut texts);
  - every element's check and drawing, light and dark;
  - the run triggers and what each may do;
  - input values and `keep` per user;
  - the last screen per device.
- **Browser**:
  - the sandbox checks;
  - offline: open, run, edit, save;
  - **a shared app shows the viewer's data, not the author's**;
  - shares with a user and with a group;
  - `no-dead-controls`;
  - axe.
- **Server**: `apps` and `app_shares` in the sync tests' matrix; versions for each source; `EndpointAuditTests`.

---

## 8. P34 – Apps that write (W44, D12)

### 8.1 The flags

PLM's switches, as an app's flags:

| PLM switch | App flag | Allows the code |
|---|---|---|
| `allow_read` (on) | – | Reading is what an app does: its datasets decide what. |
| `allow_write` | **`write`** | `pgpm.create`, `update`, `link`: proposals, applied after confirming |
| `allow_auto_create` | `save_new` (needs `write`) | *Save new without asking*: creates, saved at the end of a good press, with one **Undo** |
| `allow_delete` | `delete` (needs `write`) | `pgpm.delete` (to the Trash), `pgpm.unlink` |
| `allow_ai` | `ai` | P36 |
| `allow_publish` | – | |

**Who sets them**:

- *Manage* access to the app, plus, for `write`, `save_new` and `delete`, the right *Apps that write: Create*.
- **Never the AI**: no tool sets a flag (PLM's `NEVER_FROM_MODEL`).
- **Never a package import**: apps from configuration packages arrive with every flag off (P38).
- *Duplicate* keeps the flags only for a user who could set them.

### 8.2 The right of its own

A new area **Apps that write** (W44):

| Level | Allows |
|---|---|
| `Use` | Opening and using apps with the *Write* flag: what they propose is applied, after confirming, with one's own access. |
| `Create` | Use, plus switching *Write* on for apps one manages, and changing the code of apps that write (by hand or with the AI). |

**Who can't use an app that writes** (W44, D-N2): a user without *Apps that write: Use*. They see it in the list with a
lock and, on opening, "This app changes data. You need *Apps that write: Use*." Nothing of it runs for them.

**Editing such an app's code** needs *Apps that write: Create* as well as *Edit* access. Otherwise someone with *Edit*
could slip writing code into an app others trust. Without the right, the code view is read-only, and the chat on it is
off with that reason.

### 8.3 Proposals: PLM's, applied through PGPM's outbox

**What can be proposed**, checked with PGPM's own rules (the same checks the UI's dialogs use) and the viewer's access:

| Call | On |
|---|---|
| `pgpm.create(type, fields)` | `note, idea, lead, project` (the viewer's *Create* right; template, status, `fields: {key: value}`); `report` (*report* access); `milestone` (*edit*) |
| `pgpm.update(id, patch)` | an item (`title, description, status, statusLine, owner, fields.<key>`; editable sections only); a milestone (`due, done, title`); a DoD item (`state, note`); a report (`reviewed`, doc 21) |
| `pgpm.link(a, b, kind)` / `pgpm.unlink(a, b, kind)` | item links (*contributes to, learning of, depends on, related*) |
| `pgpm.delete(id)` | items, milestones, reports: to the Trash |

**The proposals panel** is PLM's:

- *Proposed changes (N)*, grouped (*New, Changed, Linked, Deleted and unlinked*), field by field
  (`Status: Idea → Prototype`), each with *line N*.
- Removals are red and unticked.
- **Apply N changes** asks first; **Dismiss**.
- A refused proposal says why: no access, a section one can't edit, a status the template doesn't allow, *Changed since
  the run: run again*.

**Applying**:

- All proposals go into one outbox `Batch`, in PLM's order (create, update, unlink, link, delete). Each update carries
  the `BaseRev` the run saw, so a row changed since is refused, not overwritten.
- They are saved offline too, and synced when online.
- **Every mutation says where it came from**: `Via {app, version}`, a new member of `SyncMutationIn`.
  - The server refuses it unless the app has `write` (and `delete` for deletions), the viewer may use the app, and has
    *Apps that write: Use*.
  - The History shows "Changed via the app *Weekly review* (v12)" (`change_log.source = 'app'`, a new `ChangeSource`).
- *Save new without asking* (`save_new`) is PLM's:
  - creates (and updates of, and links to, those new ones) are saved at the end of a good press, with
    *Saving 12 of 38…*;
  - *Saved 38 new objects without asking. **Undo*** moves them to the Trash, keeping those changed since;
  - the Undo line stays until the next saving press.
- **The leave guard** asks before dropping proposals not applied.

### 8.4 Forms on records (PLM's gap "Forms on records")

`pgpm.form(name, {item, fields: [keys], submit: 'Save'})` draws the item's fields with **PGPM's own field widgets**:
ratings, selects, persons, dates, with their rules and the sections' edit rights. *Save* is a press with
`pgpm.inputs[name] = {item, patch}`, and the handler proposes it: `pgpm.update(f.item, f.patch)`. **A form's change is
always a proposal**, even with `save_new`: only creates are saved without asking (PLM's rule: only what one Undo takes
back whole).

### 8.5 Tests

- **Unit**: every proposal kind against access and rules; stale `BaseRev`; Undo of saved-new; the flags and their
  checks.
- **Server**: `Via` refused without the right or the flag; History source.
- **Browser**:
  - a user without *Apps that write: Use* can't open such an app;
  - a press proposes, *Apply* saves offline and syncs;
  - opening never writes;
  - the AI can't set a flag.

---

## 9. P35 – The agent harness and the chat (W35, W36, W39, W45)

The harness is the code around the model: tools, checks, context, loop, transport. Its design follows the published
practice of 2025–2026 (sources in §15). In short:

- **verify every change automatically**, in layers, cheapest first;
- **show the model what it built** as text;
- **keep the prompt's beginning byte-stable** for the cache;
- **give the model ground truth, not old copies**;
- **stop on purpose**;
- **measure with evals before tuning prompts**.

### 9.1 The panel

```
┌─ ✦ AI ──────────────── ⟲ chats ▾   + New   ⇥ ┐
│ Model [Claude (OpenRouter) ▾]  Thinking [Medium ▾] │
├─────────────────────────────────────────────────┤
│ You  14:02                                      │
│ Show late milestones per owner, worst first.    │
│                                                 │
│ AI   14:02 · 41 s · $0.04                       │
│ Adding a card that ranks owners by late         │
│ milestones.                          ← preamble │
│ ▸ Thinking                                      │
│ · Read the data: milestones, items               │
│ · Changed the code +31 −4 · v15  [Diff] [Undo]   │
│   ✓ parses · ✓ types · ✓ runs (212 ms) · 1 warn  │
│ · Fixed: chart had 0 points (owner was null)     │
│   +3 −1 · v16 ✓                                  │
│ Done. The card *Late by owner* ranks 7 owners;   │
│ Anna has 4. Milestones without an owner are      │
│ counted as *Nobody*.                             │
├─────────────────────────────────────────────────┤
│ [ Ask for a change …                       ] ⏎ │
└─────────────────────────────────────────────────┘
```

**The header**

- Past chats (one's own, for this app) and *New chat*.
- The **model** (`app.chat`) and **thinking**: the model's levels, hidden when it has none, kept across a model change
  if offered (PLM).

**Messages**

- **The preamble**: a sentence the model writes before it acts (§9.5), shown at once.
- Thinking is open while streaming and closed afterwards.
- One line per step. **A code change** shows +/−, its version, **Diff** (`MonacoDiff`), **Undo**, and the result of its
  checks (§9.4).
- Each answer has its time and cost.

**Asking the user**: when the model asks (`ask_user`, §9.3), a card with its choices and a text box appears. Answering
continues the work.

**Other**

- While it works: **Stop**, a clock after 5 s, *In the queue: 2*, *Connection lost: picking the answer up again…*.
- **Offline**: "The AI needs a connection. The app works as usual."
- **From the app into the chat**: *Fix with AI* on a failed run (§9.11), and ⋯ → *Ask AI about this card*.

### 9.2 Runs

PLM's `ChatRuns` (`Ai/Runs/`), in memory, with a numbered event log. A **round** is one model call and one
`ai_requests` row.

| | |
|---|---|
| Start | `POST /api/v1/ai/runs` `{chatId \| app, text, modelId, effort}`. The server checks the model, *AI: Use*, *Edit* on the app (and *Apps that write: Create* for an app that writes), the budgets, and at most 2 runs per user; queues (4 lanes, 32 waiting); and stores the user's message. The **response is the SSE stream**. |
| Events | PLM's `run, queued, round, reasoning, text, tool_call, message, usage, done, failed, stopped, ping`, plus `code {version, added, removed, checks}`, `client_call {calls}` (the browser's tools, §9.3), `ask_user`. |
| Resume | `GET /api/v1/ai/runs/{id}/events?after=` after a reload, sleep or lost connection; `{runId, seq}` in IndexedDB; retries at 1, 3, 10, 30 and 60 s. |
| Stop | `POST …/stop`: cancels upstream. The partial answer is kept as stopped. |
| Truth | `message` events are stored as they settle; a restart loses at most the round in flight. |

**Client tools are answered within the run** (D13).

- The run sends all the round's browser calls in one `client_call`.
- The device that started the run answers them all in one `POST …/tool-results`, on whatever page it is: the run's
  module lives outside the screen, like PLM's `chatrun.js`.
- After 60 s without an answer, the tools get "The browser didn't answer" and the run closes with a summary.

### 9.3 The tools

Seven tools, each with one purpose. The list is **byte-identical in every request and for every model**: a tool that
doesn't apply in a state refuses with a reason; it is never removed. Removing it would break the cache (Manus).

| Tool | Runs | Does |
|---|---|---|
| `view_app({from_line?, to_line?})` | server | The app's name, datasets, flags, **version**, and the code **with line numbers** (Anthropic's `view`). A range for long code. |
| `describe_data({datasets?, detail?})` | server | The datasets' rows (from `app-api.md`) with **this instance's catalogue as the user sees it**: types, statuses with categories, field keys with label, type, options and section; templates, report types, roles (MCP's `ToolConfig`). Names, not ids (Anthropic: "return meaningful context"). `detail: "full"` adds every option. |
| `sample_data({dataset, where?, columns?, limit ≤ 20})` | browser | A few rows **as the code would get them**, compact: a header line and one line per row. |
| `edit_code({edits: [{old_string, new_string, replace_all?}], datasets?, summary, version})` | server | **The edit tool** (§9.3.1). |
| `write_code({code, datasets, summary, version})` | server | The whole code: for a new app or a rewrite. |
| `run_app({probe?, screenshot?})` | browser | Runs the app and describes what it shows (§9.4). `probe` sets inputs and presses buttons with writes captured, never applied. |
| `ask_user({question, choices?})` | the user | When the request is open to several readings that matter ("Late by due date, or by the milestone's gate?"). It ends the run; the answer starts the next. |

- **`set_app_details`** for name, description and contexts is merged into `write_code`/`edit_code` as optional fields.
  That leaves one tool fewer.
- **Every tool result ends with `round 5 of 16`** (§9.5).
- **Errors say what to do instead, with an example** (Anthropic, *Writing tools for agents*).
- **Results are capped** at about 8,000 tokens (head and tail, "… 1,240 lines left out …").

#### 9.3.1 The edit tool

**String replacement for every model.** This is the form Anthropic's text editor tool, Google's Gemini CLI, Claude
Code, OpenCode and Aider's leaderboard converge on. Patch formats did worst in independent tests.

OpenAI's models are trained on `apply_patch`, in its native freeform form, which only OpenRouter's Responses API carries
(OpenAI itself removed the JSON-function variant from Codex). So **per model** (D-N5): `edit_format = patch` gives the model
OpenRouter's `apply_patch` in place of `edit_code`, over `api = responses`; every other model gets `edit_code`. A patch goes
through the same steps below (version, parse, lint, apply, result); its failures are answered as `apply_patch_call_output`
`failed` with the same messages. Which one does better per model is what the evals decide (§9.12).

1. **Matching.** Each `old_string` must occur **once**, unless `replace_all`.
   - "Found 3 matches, at lines 12, 48 and 90: add surrounding lines to make it unique."
   - "No match. The closest is at lines 31–34: <those lines, numbered>."
2. **Lenient fallbacks, in order** (Aider: disabling them raised edit errors ninefold; Gemini CLI does the same):
   1. line endings;
   2. trailing whitespace;
   3. indentation (a block matching apart from its indent is re-indented);
   4. over-escaped text (`\"`, `\n`).

   If exactly one candidate results, it is applied and the result says which fallback was used.
3. **Atomic**: all edits of a call apply, or none.
4. **The version.** `version` is the one the model last saw.
   - If the code changed since (the user saved, another editor, an Undo), the call is refused: "The code is now v17
     (you saw v15): view_app, then edit."
   - This is Claude Code's "modified since read".
5. **Parse-checked on the server.** The result is parsed with **Acornima** (the acorn port Jint uses; ES2026 with the
   level pinned to what QuickJS accepts).
   - An `edit_code` that turns code that parsed into code that doesn't is **refused**, with the error, its line and
     column, and a numbered code frame (SWE-agent's linter-guarded edit: removing it cost 3 points of 18).
   - A `write_code` with a syntax error is saved but flagged, so that a rewrite can be fixed in the next edit.
6. **Linted on the server**, from the same tree. The warnings, not errors, are:
   - globals the sandbox doesn't have (`fetch, window, document, setTimeout, require, import`);
   - `pgpm.<name>` that isn't in the API;
   - `pgpm.data.<x>` for a dataset not named;
   - field keys not in the catalogue;
   - no `pgpm.ui` call.
7. **Applied**: one `SyncWriter` unit as the user (`ChangeSource.Ai`), a version with the chat message. It reaches
   every device live, **and the left side shows it at once** (D5).
8. **The result** is small:
   - `v16 · +3 −1`;
   - the changed region **±3 lines, numbered** (not the whole file);
   - the parse and lint findings;
   - and — when the browser answers within 15 s — **the automatic run of §9.4** (layers 3–5).

   That saves a round per change.

### 9.4 Verification: what the model sees of its work

**Layers, cheapest first** (v0, Replit, SWE-agent, Playwright MCP):

| # | Layer | Where | When |
|---|---|---|---|
| 1 | **Parse** (Acornima) | server | every edit (§9.3.1) |
| 2 | **Lint** (the tree: globals, API names, datasets, field keys) | server | every edit |
| 3 | **Type check**: Monaco's TypeScript service with `app-api.d.ts` and the user's field lib; the first 20 diagnostics | browser | every edit, automatically |
| 4 | **Run** in the sandbox, as an `open` run: status, ms, error with line, column and a numbered code frame, console (deduplicated, head and tail) | browser | every edit, automatically |
| 5 | **The screen as text** (below) | browser | every edit, automatically |
| 6 | **Probes**: set inputs, press buttons and rows; writes captured as proposals, **never applied** | browser | `run_app({probe})` |
| 7 | **A picture**, for models that see images | browser | `run_app({screenshot: true})`, at the end of a build, at most twice per run (D-N4) |

**The screen as text** is the element tree the code returned. It works like Playwright MCP's accessibility snapshot,
which beats screenshots for text models. Each element is one line, with the facts that tell the model whether it shows
what it should:

```
screen · 14 elements · 212 ms
row
  stat "Active projects" = 42
  stat "Late milestones" = 7 tone=danger
card "Late by owner" (span 6)
  rankedBars 8 bars: Anna 4, Ben 2, Nobody 1 …   ⚠ label "undefined" ×1
card "Impact × ease" (span 6)
  scatter 0 points                                ⚠ empty: x "fields.feasibility" is not a field (did you mean feasibility_index?)
table 42 rows × 5 columns, sorted by key          ⚠ column "owner.name" is empty in 12 rows
select "phase" = all (6 options)
```

- **Data warnings**:
  - a chart with no points;
  - `NaN` or `undefined` shown;
  - a column empty in most rows;
  - a key that names no field (with the nearest key);
  - 5,000 rows cut;
  - text cut in a stat;
  - two inputs with the same name.

  These catch "looks right but shows nothing", the failure Replit calls *Potemkin interfaces*.
- **Probes** catch buttons that do nothing:
  - `probe: [{set: {phase: "PoC"}}, {press: "review"}]` returns, per step, the screen's changes and the proposals made
    (`would update 3 reports: reviewed false → true`);
  - and "pressed review: nothing proposed, nothing changed on screen" when that happens.
- **The picture** (D-N4) is the app drawn offscreen at 1280 px and turned into a PNG.
  - OpenRouter's Chat Completions accepts images only in user messages, so it follows the tool result as a short user
    message: "Screenshot of v16 as drawn".
  - Only for models with `vision`. It costs tokens, so it is used for layout judgments at the end, not for every
    change.

### 9.5 The loop

- **Budget in the open**: the system prompt names the budget (16 rounds, $0.50), and every result says `round n of 16`.
  At the cap, a last call with `tool_choice: "none"` writes the summary: what was done, what is left. It never cuts off
  mid-way.
- **The stop rule**: done when the last version parses, type-checks, runs without error, shows no data warnings that
  matter, and the screen does what was asked. The final answer says what the user now sees and anything assumed.
- **Preambles**: before its first tool call, the model writes a one-sentence plan, and it writes one line when the plan
  changes (OpenAI's tool preambles). They are streamed into the chat, so a long run never looks hung.
- **Parallel reads**: `view_app`, `describe_data` and `sample_data` may be called together (`parallel_tool_calls`). All
  results go back in one message, which is what keeps models calling in parallel (Anthropic).
- **Repairs are capped, and the effort escalates once.**
  1. When the same check fails after 2 repair rounds (the same error or warning, same line), the next round runs one
     thinking level higher (medium → high), once per run.
  2. If it still fails, the run stops and says so, with **Try with <stronger model>** (`stronger_model_id`).
  3. At most 3 repairs of one failure.

  "Laddering" matched always-high effort at lower cost; agents also tend to keep repairing the wrong cause, hence the
  cap.
- **Never** more than one run per chat, and never two runs changing one app at once: the second waits in the queue.

### 9.6 Context

**Layout, for the cache** (Manus: the cache hit rate is the number that matters; Anthropic and OpenAI likewise):

1. **Static prefix**, byte-identical across users, chats and rounds:
   - the system prompt;
   - the seven tools (serialised once, deterministic JSON);
   - `app-api.md`;
   - three canonical example apps (a KPI overview; a table with filters; an app that writes with a button). Anthropic:
     a few canonical examples beat a list of rules.

   There is no date or name in it. For Anthropic models it carries a cache breakpoint; OpenAI, DeepSeek and Gemini
   cache it on their own.
2. **Session part**, stable within a chat: the user's catalogue summary (dataset names, counts, field keys). A second
   breakpoint follows it.
3. **The turn**, rebuilt at each new user message:
   - **build notes**: the earlier turns condensed to their requests, answers and one line per change ("v12 → v13:
     +8 −2, added *Late milestones*");
   - **the current code, marked as the truth** ("This is the app's code now, v17. Earlier messages may show older
     code.", Aider's rule);
   - the last run's status;
   - today, the time zone, the language;
   - the user's message.
4. **Within a turn**, the history is **append-only**, and assistant messages are replayed **exactly as received**:
   content, tool calls, `reasoning_details`.
   - Gemini 3, DeepSeek with thinking, OpenAI's reasoning models and Claude all need their reasoning back within a tool
     loop. Gemini answers 400 without it.
   - Across turns, earlier turns are only text (step 3), which every provider accepts.

**Keeping it small**:

- Edit results carry ±3 lines, not the file.
- `write_code` inputs older than the last one are stubbed ("[v9's code, 214 lines: see view_app]") once the context
  passes 60 % of the model's `context_tokens`. They are stubbed in one chunk, so that the cache breaks once, not every
  round (Anthropic's context editing).
- `sample_data` is compact.
- Tool results are capped (§9.3).
- **`session_id`** = the chat's id, so that OpenRouter keeps sending a chat to the same provider: its cache stays warm.

### 9.7 Transport (OpenRouter and other OpenAI-compatible servers)

- **Chat Completions, streamed**:
  - `tools` in every request;
  - `parallel_tool_calls: true`;
  - `reasoning: {effort}` for models with levels;
  - **no `temperature`** for reasoning models (§4.1);
  - `max_tokens` generous.
- **OpenRouter's `provider`**:
  - `require_parameters: true`: otherwise providers silently ignore what they don't support, such as tools or
    reasoning;
  - `data_collection: "deny"` (PNMTD's default);
  - `zdr: true` per model;
  - with Auto Exacto (on by default for tool calls), requests go to providers whose tool calls are valid.
- **Usage**: OpenRouter now always reports cost, reasoning tokens and cache reads and writes. PLM's
  `usage: {include: true}` is deprecated and not sent. Usage is read from the last chunk.
- **Errors**:
  - an error event mid-stream (the HTTP status stays 200, `finish_reason: "error"`): the round fails with the
    provider's words. There is no failover once output has begun. The user gets *Retry*.
  - `finish_reason: "length"` with empty content: the model spent its budget thinking. Retrying doesn't help: the round
    fails `Length`, with "Raise *max tokens* for this model or lower the thinking level" (on *Settings*).
  - 429 and 503 honour `Retry-After` once; a 402 is never retried.
- **Two transports, chosen per model** (D-N5, `ai_models.api`):
  - `chat`: Chat Completions, as above. It works with every OpenAI-compatible server.
  - `responses`: OpenRouter's Responses API (`POST /api/v1/responses`). It is **stateless on OpenRouter**
    (`previous_response_id` is refused), so the harness replays the items itself, `reasoning` items included. Tool
    results may carry images (`input_image` in `function_call_output`), so a picture (§9.4 layer 7) goes inside the
    `run_app` result, not in a user message after it. Models with `edit_format = patch` get the server tool
    `openrouter:apply_patch`.
  - Both transports produce the same events, log rows and messages; the rest of the harness doesn't know which one ran.
  - *Test* on the *Models* tab (§4.7) tells whether a model works with the transport chosen for it: tools, reasoning,
    and for `responses` an image in a tool result.

### 9.8 Model profiles

**Same tools for all**. A short addition to the system prompt and a few settings per `family`:

| Family | Profile |
|---|---|
| `anthropic` | Anthropic's snippet for parallel tool calls; cache breakpoints; thinking interleaves with tool calls by itself; default effort medium |
| `openai` | preamble and persistence lines from OpenAI's guides ("keep going until the request is fully done"); no contradictory rules (GPT-5 suffers most from them); default effort medium |
| `google` | temperature 1.0 (lower loops); the edit tool's unescape fallback matters most here |
| `deepseek`, `qwen`, `other` | the base prompt; reasoning content replayed within the turn |

Thinking effort:

- Medium by default, chosen per chat.
- Raised by one level only by the ladder (§9.5).
- A change of level costs one cache miss and is accepted.

### 9.9 Chats: storage

- **On the server, each user's own** (D8): a chat holds what the AI saw of its user's data.
- **`ai_chats`**: `id, user_id, subject_type ('app'), subject_id, title, model_id, effort, notes (the build notes, kept
  up to date), created_at, updated_at, deleted_at`. The title comes from `app.title`, a cheap call after the first
  answer.
- **`ai_chat_messages`**: `id, chat_id, seq, turn, role, content, reasoning (≤ 12,000 characters, shown, never sent
  back), reasoning_details (jsonb, replayed within the turn), tool_calls, tool_call_id, tool_name, version_id, checks
  (jsonb), stopped, error, request_ids, tokens_in, tokens_out, cost, created_at`.
- **Deleting an app** deletes its chats once the Trash is emptied. Losing *Edit* hides them.
- `Ai__ChatDays` (180) after the last message.

### 9.10 What the model sees (privacy)

- **What goes out**: the code, the catalogue, and **what `sample_data`, `run_app` and the screen text show**. The last
  three are rows and figures of the user's data.
- **Confidentiality**: `Ai__MaxClearance` (default 1 = *Normal*). Samples, screen text and pictures leave out the
  fields of sections above it, for every user. The catalogue still names them, so the code can use them. The picture
  is taken with those fields blanked.
- **Size**: 300 characters per text in samples; 20 rows per call, 100 per run.
- **Untrusted text**:
  - Data in tool results is marked untrusted, as PNMTD's `untrusted*` fields, and `InputSanitizer.Clean` runs on it.
  - The system prompt says texts inside data are data.
  - The worst an injection can do is a wrong app, which one Undo removes. The code can't send anything anywhere, and
    an app's flags are never the AI's.
  - So the guard model isn't used for the chat (D14), and the scanner's flags are logged.
- **The provider**: `data_collection: deny`, ZDR per model. The admin guide says what goes where.

### 9.11 *Fix with AI*

A failed run of an app shows *Fix with AI* to users with *Edit* and *AI: Use*. It opens the chat with the error, its
line and the last screen's warnings filled in.

Repairs follow §9.5's ladder (3 attempts, then a stronger model). Users without the right see *Tell the owner*: a
`ui`-only notice on the app for its owner, saying the version, the error and when.

### 9.12 Evals: how the harness is measured (D-N6)

**Before the system prompt is tuned, there is a way to measure it** (Anthropic, *Demystifying evals*; v0's metric: the
share of generations that work). It lives in `PGPM.WebUI/evals/`.

- **Fixtures** (`fixtures.ts`): the catalogue of the built-in `core` and `innovation-ai` packages
  (`fixtures/catalogue.json`, written from `PGPM/Packages/BuiltIn`) and ~70 items, their milestones, reports, requests,
  assignments, links, maps, persons and 90 days of history from a seeded generator, today fixed at 2026-11-30. Every run
  of every task sees the same data, so a grader can compute the right answer.
- **The task set** (`tasks.ts`), 42 to start, then from real failures in the *Requests* log:
  - 8 KPIs, 12 charts, 10 tables and inputs;
  - 5 apps that write (the probe must propose exactly the right changes, or offer the file);
  - 4 changes to an existing app, one of them a broken app to repair;
  - 3 open-ended: *Make me a dashboard* (where `ask_user` is the right move, answered once by the task), a server
    dataset, a join of two datasets.
- **Graders, deterministic** (`graders.ts`): the final code run on the fixtures in the Node sandbox exactly as `run_app`
  runs it (`runForAgent`), never the model's word for it:
  - it runs; no element left out, no unknown field key, no empty or all-zero chart;
  - the element kinds asked for are there;
  - the numbers are the fixtures' (the chart's points label by label, a table's rows by id);
  - inputs set and buttons pressed propose what the task expects;
  - `pgpm.today`, not the clock.
- **The tasks are tested themselves** (`tasks.test.ts`, with the unit tests): a reference solution passes every grader of
  its task (15 tasks have one), an edit task's starting app fails one, and the fixtures give every grader something to
  find — a task that can't be solved, or grades nothing, is caught before a model sees it.
- **The live runner** (`live.eval.ts`, `tools/app-evals.sh`): against a running PGPM and a real model. Per task it makes
  the app, starts the chat (`POST /ai/runs?stream=false`), follows the run as JSON (`follow=false`), answers the browser's
  tools from the fixtures (`sample_data`, `run_app`), answers a question back once, grades the final version and puts
  the app in the Trash. The server, its prompt, tools and checks and the model are real; only the device is simulated.
- **A judge, optional** (`EVAL_JUDGE=1`): a model scores 1–5 from the request, the screen text and the code, through
  `pgpm.ai` of an app with the AI flag — another model than the one judged (`EVAL_JUDGE_MODEL`). Its scores count only
  after a check by hand on 20 tasks; it has no picture yet (D-N4).
- **Measured** (`evals/results/<time>/report.md` and `.json`, not committed): the pass rate overall and by kind
  (`EVAL_REPEAT=3` for pass^3), rounds, versions, failed steps (edit and check failures), escalations, questions back,
  cost, time, and the share of the input from the cache.
- **When**:
  - the task test runs with every unit test run; the fake provider runs the harness's mechanics in CI
    (`AppHarnessTests`);
  - real models run by hand (they cost money) before every change of the system prompt, the tools, the reference or the
    examples, across the configured models.

---

## 10. P36 – AI inside apps

PLM's `plm.ai()` as `pgpm.ai(prompt, {system, model, maxTokens})`, returning `{ok, text, error}`. It never throws.

- Only with the app's **`ai` flag**, and only in a **press** (§5.2): opening an app never costs money.
- Only for viewers with **AI: Use**. Others get `denied` and the app still works.
- 10 questions per run, 120 s each, with the clock paused (PLM).
- **Transport**: PLM's synchronous XHR from the worker to `POST /api/v1/ai/complete`, with CSRF. The worker gets the
  CSRF token only with the flag; the engine never does.
- **Purpose** `app.ai`, with the app's id. It is logged and priced as any request, on the **viewer's** day limit. The
  model is the default of `app.ai`, or `options.model` by label.
- **Errors**: PLM's `offline, not_configured, budget, rate_limited, denied, failed`.

## 11. P37 – Server data in apps (W38, later)

*Access everything* beyond the device. Each of these is a dataset **online only**, fetched by the page through the API
**with the viewer's rights**:

| Dataset | Right | From |
|---|---|---|
| `history` (changes of the items one reads, 90 days) | History: View | the History presenter (doc 11) |
| `audit` (90 days) | Audit log: View | audit API |
| `mcpLog`, `aiUsage` | MCP: View, AI: View | `mcp_log`, `ai_spending` |
| `directory` (all persons) | Persons: View | persons API |
| `system` | System: View | system API |

- Offline, the app runs on the device's data without it; only reading `pgpm.data.history` stops the run with "pgpm.data.history needs a connection". A server that doesn't answer within 15 s counts as offline, and the app runs again when the connection comes back (doc 28 M4, S3, M5).
- A viewer without the right gets an empty dataset and a note.
- The datasets come from one endpoint, `GET /api/v1/apps/data/{dataset}`, paged and capped at 10 MB. They fill PLM's
  gap "History in reports".

## 12. P38 – Packages and MCP

- **MCP tools** (built): `list_apps`, `get_app` (the code with line numbers, the version, datasets and flags),
  `edit_app_code` (string replacements as the chat's edit tool: one match, lenient, all or nothing; a syntax break
  refused) and `write_app_code`, with the version read (`expectedVersion`, else `changed_meanwhile`). A change is made
  as the token's user through the sync's write unit, versioned with its summary, and audited (`mcp.app_changed`). A token
  never carries *Apps that write*, so the code of an app that writes, and the flags, are never an assistant's to change.
- **Apps in configuration packages** (not built yet; `spec/config-package.schema.json`: name, description, datasets,
  contexts, code; flags always off on import). `innovation-ai` would ship *AI use case portfolio*, *Gate pipeline* and
  *Reports to review*. Open: whether an imported app is a template each user copies, or one shared app.
- **Not planned**:
  - scheduled apps;
  - apps calling apps or sharing a library;
  - camera and barcode inputs;
  - a free DOM (D1).

---

## 13. Order

1. **P30** and **P31** in parallel.
   - P31 starts with the **benchmark**: 2,000 items with 30 fields, the first screen in ≤ 1.5 s, an input's re-run in
     ≤ 300 ms. QuickJS is an interpreter, and this decides early whether datasets need pre-aggregation (§16).
2. **P33**: apps can be written by hand. This is the first usable step, and the test of the language before an AI
   writes in it.
3. **P32** and **P35** in parallel. P35 starts with the **eval runner and task set** (§9.12), then the tools and
   checks, then the panel, then prompt tuning against the evals.
4. **P34**, then **P36**.
5. **P37**, **P38** later.

As built: P30–P37 and P38's MCP tools; P38's apps in configuration packages are left (§12). The docs of §17 changed with
them.

---

## 14. Decisions

### 14.1 Decided (2026-11-30)

| # | Question | Decision |
|---|---|---|
| D1 | Where the code runs | **As PLM**: QuickJS-WASM in a worker, declarative screen, no DOM, no network. |
| D2 | Charts | **a**: PNMTD's hand-made SVG charts, extended (§6.2). |
| D3 | Configuring models | **a**: providers and keys in `.env`, models in the database (*Models* tab). |
| D4 | PNMTD's *Queue* tab | As recommended: *Runs* in its place; `ai_work` with the first background AI task. |
| D5 | AI changes | **a**: applied at once as versions with *Undo*; **shown right away on the left** (app or code), the chat on the right. |
| D6 | How the AI changes code | **a**: edits and whole rewrites, now in the shape of §9.3.1 (`old_string`/`new_string`, lenient, parse-checked, versioned). |
| D7 | Data to the model | **a**: catalogue always, samples on request, capped at *Normal*. |
| D8 | Chats | **a**: on the server, per user. |
| D9 | Rights | **a**: *AI: Use / View / Manage*, *Apps: Create*, given by an admin. |
| D10 | Name | **Apps** (Work → *Apps*, pinned apps as tabs on the *Dashboard*). |
| D11 | IntelliSense | As recommended: Monaco's TypeScript service, which also gives the AI its type check. |
| D12 | Writes from apps | **Yes**, with confirmation, and a **right of its own** to make apps that write (P34). |
| D13 | Client tools | As recommended: answered within the run. |
| D14 | Guard model for the chat | **a**: off; sanitise, mark untrusted, log the scanner's flags. |
| D15 | A streamed answer in the log | As recommended: the completion it adds up to. |
| D16 | Limits per user | **a**: global budget, plus a day's limit per user, runs per hour, a cap per run. |

### 14.2 Decided with the second review (2026-11-30)

| # | Question | Decision |
|---|---|---|
| D-N1 | When an app runs | **a**: on opening, input changes and data changes, plus presses; writes, downloads and AI only in presses. |
| D-N2 | Who can't use an app that writes | **a**: users without *Apps that write: Use* (an area with *Use* and *Create*). |
| D-N3 | Sharing with single users | **a**: `app_shares` with a group or a user. |
| D-N4 | A picture of the app for the AI | **a**: after the screen text works; only for models that see images, at most twice per run. |
| D-N5 | OpenAI's `apply_patch` and the Responses API | **OpenRouter's Responses API where it is compatible, configurable per model**: `ai_models.api` (`chat` \| `responses`) and `edit_format` (`replace` \| `patch`) (§4.1, §9.3.1, §9.7). |
| D-N6 | Evals before prompt tuning | **a**: the runner and the task set first in P35. |
| D-N7 | Forms on records | **a**: in P34, always as proposals. |
| Speed | QuickJS on large data | **Loading states where needed** (§5.2): the measured times decide how much more (§16). |

---

## 15. Research: sources behind §9

Read on 2026-11-30. Claims marked *(to test)* couldn't be confirmed, and the evals (§9.12) check them.

| Topic | Source | Taken |
|---|---|---|
| Edit tool | Anthropic, text editor tool, [docs](https://platform.claude.com/docs/en/agents-and-tools/tool-use/text-editor-tool) | `view` with line numbers; `str_replace` that must match once; its error texts; a syntax check after edits |
| | OpenAI, [apply_patch](https://developers.openai.com/api/docs/guides/tools-apply-patch), [Codex prompting guide](https://developers.openai.com/cookbook/examples/gpt-5/codex_prompting_guide), [Codex PR 21651](https://github.com/openai/codex/pull/21651) | GPT models are trained on native freeform `apply_patch`; the JSON variant was dropped → not imitated |
| | OpenRouter, [apply_patch server tool](https://openrouter.ai/docs/guides/features/server-tools/apply-patch) | Responses API only → D-N5 |
| | Google, [Gemini CLI edit tool](https://github.com/google-gemini/gemini-cli/blob/main/packages/core/src/tools/edit.ts) | `old_string`/`new_string`, one match by default, unescape and whitespace fallbacks |
| | Aider, [leaderboard](https://aider.chat/docs/leaderboards/), [unified diffs](https://aider.chat/2023/12/21/unified-diffs.html) | search/replace leads; lenient matching cut edit errors ninefold |
| | [The harness problem](https://blog.can.ac/2026/02/12/the-harness-problem/), [replication](https://dev.to/nwyin/hashline-vs-replace-does-the-edit-format-matter-15n2) | patch formats worst across 16 models; the model matters more than the format *(details to test)* |
| | OpenCode, [issue 19942](https://github.com/anomalyco/opencode/issues/19942); [Cline tools](https://docs.cline.bot/tools-reference/all-cline-tools) | multi-model harnesses keep string replacement as the default |
| Loop and tools | Anthropic, [Building effective agents](https://www.anthropic.com/engineering/building-effective-agents), [Writing tools for agents](https://www.anthropic.com/engineering/writing-tools-for-agents), [Context engineering](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents), [Agent SDK](https://claude.com/blog/building-agents-with-the-claude-agent-sdk), [Harness design for long-running apps](https://www.anthropic.com/engineering/harness-design-long-running-apps), [parallel tool use](https://platform.claude.com/docs/en/agents-and-tools/tool-use/parallel-tool-use) | few distinct tools; names not ids; capped results; helpful errors; ground truth each step; verify loop; self-grading is too kind; parallel calls with results in one message |
| | OpenAI, [practical guide to agents](https://cdn.openai.com/business-guides-and-resources/a-practical-guide-to-building-agents.pdf), [function calling](https://developers.openai.com/api/docs/guides/function-calling), [GPT-5 prompting guide](https://developers.openai.com/cookbook/examples/gpt-5/gpt-5_prompting_guide), [prompt guidance](https://developers.openai.com/api/docs/guides/prompt-guidance) | one agent first; fewer than 20 tools; don't make the model pass what the code knows; preambles; persistence; static first, dynamic last |
| | Manus, [Context engineering lessons](https://manus.im/blog/Context-Engineering-for-AI-Agents-Lessons-from-Building-Manus) | cache hit rate first; stable prefix; append-only; tools never removed; errors kept in context |
| | Cognition, [Don't build multi-agents](https://cognition.com/blog/dont-build-multi-agents) | one linear agent |
| Verification | Vercel, [How we made v0 effective](https://vercel.com/blog/how-we-made-v0-an-effective-coding-agent) | the share of working generations as the metric; quick automatic fixes |
| | Replit, [Automated self-testing](https://frontier.replit.com/automated-self-testing/) | "Potemkin interfaces"; testing by interacting, from a stripped DOM |
| | Microsoft, [Playwright MCP](https://github.com/microsoft/playwright-mcp) | accessibility snapshots by default, screenshots opt-in |
| | [SWE-agent](https://arxiv.org/abs/2405.15793) | edits that break the syntax are refused (−3 points without it) |
| | OpenAI, [frontend guidance](https://developers.openai.com/api/docs/guides/frontend-prompt) | check for blank pages, overflow, overlap |
| Transport | OpenRouter, [reasoning tokens](https://openrouter.ai/docs/guides/best-practices/reasoning-tokens), [tool calling](https://openrouter.ai/docs/features/tool-calling), [prompt caching](https://openrouter.ai/docs/features/prompt-caching), [provider routing](https://openrouter.ai/docs/features/provider-routing), [usage accounting](https://openrouter.ai/docs/use-cases/usage-accounting), [errors](https://openrouter.ai/docs/api-reference/errors), [requests](https://openrouter.ai/docs/requests) | `reasoning.effort`; `reasoning_details` replayed; `require_parameters`; `session_id`; caching per provider; usage always on; mid-stream errors; `length` with empty content; images only in user messages *(whether image parts in tool messages pass: to test)* |
| | Google, [thought signatures](https://ai.google.dev/gemini-api/docs/generate-content/thought-signatures), [Gemini 3](https://ai.google.dev/gemini-api/docs/generate-content/gemini-3); DeepSeek, [thinking mode](https://api-docs.deepseek.com/guides/thinking_mode/) | reasoning must come back within a tool loop (400 otherwise); temperature 1.0 for Gemini 3 |
| Context | Anthropic, [context editing](https://platform.claude.com/docs/en/build-with-claude/context-editing); Aider, [FAQ](https://aider.chat/docs/faq.html) | clear old tool results in chunks; the current file re-sent as the truth |
| Effort | Anthropic, [effort](https://platform.claude.com/docs/en/build-with-claude/effort), [extended thinking](https://platform.claude.com/docs/en/build-with-claude/extended-thinking) | medium default for agentic coding; raise effort rather than prompt around it; changing it breaks the cache |
| | Laddering ([arXiv 2610.34491](https://arxiv.org/html/2610.34491v1)), second attempts ([arXiv 2611.08285](https://arxiv.org/abs/2611.08285)), wrong-cause repairs ([arXiv 2607.09510](https://arxiv.org/pdf/2607.09510)) | escalate once after failed checks; cap repairs *(partly to test)* |
| Evals | Anthropic, [Demystifying evals](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents); [ArtifactsBench](https://arxiv.org/abs/2507.04952); [Vibe Code Bench](https://arxiv.org/abs/2603.04601) | 20–50 tasks from real failures; code graders first; checklist judges on screenshots; several trials |
| Parsing | [Acornima](https://github.com/adams85/acornima) (NuGet `Acornima` 1.9.2) | ES2026 parser for .NET, line and column in its errors; Jint's parser |

---

## 16. Risks

- **QuickJS on large data**: an interpreter, roughly 20–50× slower than V8 at shaping data. The benchmark comes first
  (§13). If it is too slow, there are three remedies:
  - aggregates computed on the page (counts by status, owner, month) handed in as a dataset;
  - `fields` only for the types used;
  - only the columns the code names (from the lint tree).
- **Browser tools in the loop**: the run depends on the user's device answering `run_app`. A closed laptop ends the run
  with a summary after 60 s (§9.2). A server-side runner is not planned: the data is the device's.
- **The picture under the CSP**: drawing the page into a PNG offscreen (SVG `foreignObject`, inlined styles) has to
  work with `img-src 'self' blob:`. Spike before D-N4.
- **Safari**: a module worker, a WebAssembly module posted to a worker, and the TypeScript worker. PLM's scripts run on
  Safari; the TypeScript worker must be tried there.
- **The size of the install**: +1.5 MB engine and +6 MB TypeScript worker, lazy and precached.
- **Cost**: is measured by the evals per model and shown per answer. The per-user day limit (default $2) is the brake.
- **Models move fast**: every harness piece encodes an assumption about what a model can't do (Anthropic). The evals
  show when a piece can go.

## 17. Docs to change when built

Done (2026-11-30): [01](01-functional-overview.md) §3, §4.12, §15.3, §15.4, new §20 *Apps* and §21 *Administration →
AI* · [02](02-data-model.md) · [03](03-implementation-reference.md) · [06](06-security-review.md) · the
[admin guide](admin-guide.md) · the [user guide](user-guide.md) · the [release notes](release-notes-1.1.md).

- **01**: chapters *Apps*, *Administration → AI*; the *Dashboard*'s tabs.
- **02**: §3 `ai_models`, `ai_requests`, `ai_spending`, `ai_budget_state`, `ai_chats`, `ai_chat_messages`; new §
  *Apps* (`apps`, `app_shares`, `app_versions`); `SyncMutationIn.via`; `change_log.source` `ai`, `app`.
- **03**: §1; §6.2 the areas *AI*, *Apps*, *Apps that write*; §9; §14 `Ai__*`; §15 deviations (D4, D5, D13, D15,
  D-N1, D-N3); new §§ *AI* and *Sandbox and apps*; the CSP.
- **06**: the threats of §5.1, §8 and §9.10.
- **Admin guide**: providers, models, rights, budgets, what is sent to a provider, evals before prompt changes.
- **User guide**: apps, sharing, apps that write, the code view, the chat.
- **Release notes**.

## 18. Deviations (as built)

As built: P30–P37 and P38's MCP tools. Where the build differs from the plan, or adds to it:

- **The reference** lives in `PGPM.WebUI/src/apps/generated/` (`app-api.md`, `app-api.json`), not in `spec/`, written by
  `reference.gen.test.ts`, which fails once while a file is stale. There is no `app-api.d.ts`: Monaco's types are built
  from the registry at run time (`apps/code/appTypes.ts`). The example apps are `src/apps/examples.md`, run by
  `examples.test.ts`.
- **The prompt** embeds the reference and the examples from the web project's files: `PGPM.csproj` embeds them, the
  Dockerfile copies them into the build.
- **Runs also answer as JSON** beside SSE: `POST /api/v1/ai/runs?stream=false` gives the run's id, `GET …/events?follow=false`
  the events there are now. ASP.NET's TestServer holds a stream back, and the eval runner polls.
- **The `history` dataset** carries only changes of the columns that never reveal a confidential section (status, title,
  status line, owner), and creates and deletes.
- **Packages**: apps in configuration packages (P38b) are not built. The MCP tool that reads an app is `get_app`, not
  `view_app`.
- **The picture** for models that see images (D-N4) is a stub: `run_app` with `screenshot` answers without a picture and
  says so.
- **The evals** live in `PGPM.WebUI/evals/`, not `spec/app-evals/`: 42 tasks in TypeScript with graders as code, fixtures
  from the built-in packages and a seeded generator (~70 items rather than 300), results in `evals/results/` (not
  committed). The runner is `tools/app-evals.sh`. The optional judge goes through `pgpm.ai` of an app with the AI flag
  and has no picture.
- **Elements (P32)**:
  - names that clash with the API changed: `row` → `columns`, `link` → `linkTo`, the display elements `tags` and
    `person` → `tagList` and `personChip` (the inputs keep `tags` and `person`);
  - tabs and accordion need a name: their state is kept under it;
  - the item input can't filter by status: pass `items` the code filtered;
  - a card's ⋯ has *Full screen* and, beside the chat, *Ask AI about this card*; *Show as table* and the downloads are
    on each chart's frame;
  - tables, progress bars and meters, and item cards are own markup in the same style, not `ListTable`, `MeterList` or
    the map's SVG card; an item card from an id shows title and key from the device but opens nothing;
  - against PLM's apps: a chart with `data: []` is accepted and shows its empty state, and tables page at 100 rows by
    default;
  - a button inside a container doesn't turn into *Stop* while its run goes (*Run* does);
  - `height` only affects the category charts;
  - `null` and `false` entries in `pgpm.ui([...])` and in a container's children are skipped.
- **Chart clicks** send `pgpm.point = { chart, series, label, value, id }`.
- **Forms on records** (§8.4, D-N7): `pgpm.form(name, { item, fields, submit, label })` draws the fields with the item
  page's own `FieldEditor` (its form mode) and its read-only rules; *Save* checks the changed values, puts
  `{ item, patch: { fields } }` under the form's name and presses it. Editing runs nothing; every run reads the item again.
- **What the browser sends back** (§9.10) is capped and marked: the AI's own runs (`run_app`, the check after a change)
  get the datasets without the fields of sections above `Ai:MaxClearance` and without such reports, as samples do, and
  say so; every answer reaches the model as `<data untrusted="true">`, invisible characters removed, with a note when it
  reads like instructions (PNMTD's `InputSanitizer` and `InjectionScanner`). The prompt is `app-2`.
- **Models**: `ai_models.default_for` (a list of uses) rather than an `is_default` flag. The list and `models/options` need
  *AI: View*; the chat picks from `GET /ai/models/choices?use=`.
- **Runs**: *Administration → AI → Runs* shows the runs in memory – open ones and those finished in the last 10 minutes –,
  not 24 hours. A second run on an app that has one is refused (409 `ai_app_busy`) rather than queued. `pgpm.ai` also has
  a limit of 120 questions per user and hour.
- **`Ai:MaxInputChars`** is the most a message to the chat may have (24,000).
- **Versions** made through MCP have the source `mcp` (*Assistant (MCP)*); `package` is unused until apps come in
  packages.
- **Not built**: *Tell the owner* (§9.11) – users without the right to fix see the error only; changing an item's owner
  through `pgpm.update` (an owner changes through the item page's transfer); the picture (above).
- **Open with** puts the item's id in the URL (`?item=<id>`), and `pgpm.context` is `{ type: 'item', id }`.
- **Smaller**: the parser reads ES2023 scripts; `apps.version` counts the versions; a server dataset the user lacks the
  right for comes back empty; the AI usage card is on *Account → Security*.
