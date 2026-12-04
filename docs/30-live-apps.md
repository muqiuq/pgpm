# PGPM – Live apps: sessions that keep running, on JSPI with an Asyncify fallback (plan)

> Status: built (2026-12-04), packages **P41–P45**, with the *Deviations* at the end (§14). **L1 decided** (JSPI, with
> Asyncify where JSPI is missing); L2–L10 built as recommended (§12) · wishes W49–W54 (§1) · the trial's numbers in §5.6
> Builds on: apps (doc 25: the sandbox §5.1, the run model §5.2, the API §5.3, the harness §9, `pgpm.ai` §10, the evals
> §9.12, the deviations §18), storage for apps (doc 29)
> Sources: V8, [JSPI](https://v8.dev/blog/jspi); WebKit, [Safari 27.0](https://webkit.org/blog/18325/webkit-features-for-safari-27-0/);
> [caniuse: JSPI](https://caniuse.com/wf-wasm-jspi); A. Zakai, [Asyncify](https://kripken.github.io/blog/wasm/2019/07/16/asyncify.html);
> [quickjs-emscripten](https://github.com/justjake/quickjs-emscripten) (its Asyncify build's size)
> Changes when built: [01](01-functional-overview.md) §20 · [02](02-data-model.md) § *Apps* (`apps.mode`) ·
> [03](03-implementation-reference.md) *Sandbox and apps* · [06](06-security-review.md) · [25](25-apps.md) §5, §9 ·
> [29](29-app-storage.md) §4.2–§4.3 · `tools/quickjs.sh` · `HostingSetup.cs` (none expected) · user guide · admin guide

## 1. The wishes

As written on 2026-12-04, numbered on from doc 29.

| # | Wish | Package |
|---|---|---|
| W49 | **Live dashboards that tick**: an app that updates itself while it is open. | **P42** |
| W50 | **Timers**: countdowns, "every 30 s", waiting inside a flow. | **P42** |
| W51 | **Apps that talk to the AI in a streaming dialogue**: the answer appears as it is written, and the conversation goes on. | **P43** |
| W52 | **Apps that keep running in the background** (§6.10 says how far a browser allows it). | **P42** |
| W53 | **On every browser**: JSPI where the browser has it, **Asyncify where it doesn't** (L1). | **P41** |
| W54 | **The AI that builds apps knows all of it**: it can choose, write, run and check live apps as well as it does apps today. | **P44** |

| Package | Size | Depends on |
|---|---|---|
| P41 An engine that can wait: JSPI, the Asyncify file, the choice between them, the trial | M | – |
| P42 Sessions: the event loop, events and abilities, timers, limits, the page | L | P41 |
| P43 Waiting for the world: streaming AI, `confirm`, storage in sessions | M | P42 |
| P44 The AI builder for live apps: reference, types, prompt, lint, checks with a virtual clock, examples, evals | L | P42 (P43 for its parts) |
| P45 Docs, guides, release notes | S | all |

---

## 2. Today

### 2.1 The run model

- **One run, one worker, one engine instance** (`sandbox/run.ts`, `worker.ts`). The page hands in one JSON document on
  standard input: the code, the trigger, the datasets, the values. The driver (`sandbox/driver.js`) runs the top level
  and, for a press, the button's handler. It prints one marked `answer` line, and the run ends the moment that line is
  written (`wasi.ts` `fd_write` throws `WasiExit`). The worker is then terminated.
- **"Nothing left to run" is already detected.** The driver writes its answer from `later(answer, 0)`, the engine's own
  `os.setTimeout` taken by the prologue before `os` is deleted. QuickJS fires that timer only once no promise job is
  left (`driver.js:293`, `prologue.js:43`).
- **One place where the engine waits: `fd_read` on standard input** (`wasi.ts:227`). `pgpm.ai()` prints an `ask` line,
  then reads the next line, which the host's `more()` supplies *synchronously*. The worker blocks meanwhile in a
  synchronous XHR (`sandbox/ai.ts`). An empty `more()` is the end of the file, for good. `poll_oneoff` answers every
  wait at once, so a timer inside the engine can never keep a run waiting.
- **The clock** counts only engine time (`pausableClock`, held while the AI answers). The limit is per run, 3–60 s,
  default 10 (`clampLimit`).
- **Triggers** (doc 25 §5.2): `open`, `input`, `data`, `press`. Writes, downloads and `pgpm.ai` only in a press. State
  between runs: `keep` (16 KiB) and the input values.
- **Measured** (`apps.perf.test.ts`, Node, Apple silicon): 2,000 items × 30 fields, first screen 73 ms, a re-run 67 ms.

### 2.2 What the AI builder knows (found 2026-12-04)

| Where | What it says or does today |
|---|---|
| `Apps/Harness/AppPrompt.cs` (`app-3`) | Rules: "QuickJS, with no DOM, no network, **no timers**, no imports and no Intl"; "call `pgpm.ui` once". The static part embeds `app-api.md` and `examples.md`. The turn has `<app name version datasets flags>`, the numbered code, `<last_run>`, today. |
| `apps/reference.ts` → `generated/app-api.md`, `app-api.json` | "How an app runs" (top to bottom, "No … timers", "Limits: 10 s per run (settings)"). One hand-written line per member (`API_TEXT`). `app-api.json` `names` feed the server's lint. |
| `apps/code/appTypes.ts` | Monaco's types: a third description of every member (`API_DECLARATIONS`). A new member is written in **four places**: `API_NAMES` (`elements/registry.ts`), `API_TEXT`, `API_DECLARATIONS`, `sandbox/api.js`. |
| `Apps/Harness/JsCheck.cs` | Lint: `setTimeout`, `setInterval`, `requestAnimationFrame` are "an app has no timers"; unknown `pgpm.X`; `pgpm.data.D` outside the datasets; no `pgpm.ui` call. |
| `Apps/Harness/AppTools.cs`, `AppHarness.cs` | `view_app`, `describe_data`, `sample_data` (client), `edit_code`, `write_code`, `run_app` (client), `ask_user`. After each change the browser runs a `check`. Results capped (`FormatRun`: screen 12,000 chars, ≤ 10 changes per probe step, 30 console lines). |
| `apps/agent.ts` `runForAgent`, `chat/clientTools.ts` `checkApp` | **One-shot**: an `open` run, then one run per probe step (`{set}`, `{press}`), state carried as `screen`, `values`, `kept`. No time passes between steps. |
| `evals/` (`tasks.ts`, `graders.ts`, `server.ts`) | About 40 one-shot tasks. Graders look at the final screen. The Node sandbox. |
| Settings | **The AI neither sees nor sets `apps.settings`** (`timeLimit`, `refreshOnChange`): not in the turn, `view_app`, `get_app` or the edit tools. |

---

## 3. The design on one page

```
 Page (app open)                         Worker (one per session)                 Engine (QuickJS, one instance)
┌──────────────────────────┐   events   ┌───────────────────────────┐   line   ┌──────────────────────────────────┐
│ LiveSession              │──────────► │ queue of events           │────────► │ driver: later(wait, 0) → read ⏸  │
│  timers (real or virtual)│            │ host calls: fetch (AI),   │          │   dispatch: press/input/timer/…  │
│  press, input, data      │ ◄──────────│  confirm, storage, …      │ ◄─────── │   handlers run, promises settle  │
│  screen ≤ 10/s, Output   │   steps    │ the step clock            │   step   │   step line: screen, output, …   │
└──────────────────────────┘            └───────────────────────────┘          └──────────────────────────────────┘
                                         the engine waits in fd_read:  JSPI (WebAssembly.Suspending) where present,
                                                                       else the Asyncify file (unwind / rewind)
```

- **An app is either a run app (as today) or a live app** (`apps.mode`, L2). Run apps don't change at all and keep the
  pinned engine on every browser.
- **A live app is a session.** On opening, one worker and one engine instance start and stay until the app is closed.
  The top level runs once, registers handlers and draws. Then the engine **waits for the next event without blocking
  anything**. A press, an input, a timer, a data change, or the reply to an AI question wakes it.
- **Waiting is the one new thing the engine needs**, and it happens where it already waits: reading the next line of
  standard input. With JSPI the read hands back a promise and the browser parks the engine. Without JSPI, the Asyncify
  build of the same pinned file unwinds and rewinds itself.
- **Abilities belong to presses, not to runs.** A press handler gets `ev`, and only `ev` can propose changes, write
  shared storage, ask the AI, download or ask for confirmation. Timers and data changes can read and redraw, never write
  or spend. This is doc 25's D-N1 carried over: **nothing happens without a click**.
- **The AI builds live apps as it builds run apps.** The prompt, reference, types and lint know both modes. Its checks
  run a live app on a **virtual clock**, so "every 30 s" is checked in milliseconds. New examples and evals measure
  whether it gets them right.

---

## 4. Live or run: the mode

| | Run app (today) | Live app |
|---|---|---|
| `apps.mode` | `run` (default) | `live` |
| Lifetime | one run per event, worker ended | one session while open |
| State | `keep`, input values | variables in memory, plus `keep` and `pgpm.mine` (doc 29) for what outlives the session |
| Data | handed in and parsed on every run | handed in once, again on each data change (§6.9) |
| Timers, streaming, `await` on the page | no | yes |
| Engine | pinned file, synchronous | pinned file + JSPI, or the Asyncify file |
| Browsers | all | all (L1); slower on browsers without JSPI |

- **`apps.mode`** is a new column, `text NOT NULL DEFAULT 'run'`, CHECK `run | live`. It is **versioned** like
  `datasets` (`AppsTable.Versioned`) and patchable with *Edit*.
- **The AI may set it** (L5). It isn't a safety flag: a live app can do nothing a run app can't (§6.4).
- **Settings** (`apps.settings`) gain `background` (bool, default false, §6.10). `timeLimit` keeps its meaning, now per
  step (§6.6). `refreshOnChange`, typed but never read (§2.2), is removed.

---

## 5. P41 – An engine that can wait

### 5.1 One point of suspension

The driver waits in exactly one place: reading the next line of standard input. In a session, `more()` (`wasi.ts`)
becomes **asynchronous**: it answers with the next event when there is one, or with a promise for it.

- **JSPI path**: the host wraps `fd_read` as `new WebAssembly.Suspending(fdRead)` and `_start` as
  `WebAssembly.promising(_start)`. When the event queue is empty, `fdRead` returns a promise and the browser parks the
  engine's stack. The worker's event loop runs on (fetch, messages). The promise resolves with the event, and the engine
  continues inside the read.
  - `host.start()` becomes `async`. `WasiExit` thrown from `proc_exit` arrives as a rejection.
  - **The pinned `qjs-wasi.wasm` is used unchanged.** JSPI acts at the boundary between WebAssembly and JavaScript,
    and our imports are plain functions that never call back into the engine, the case JSPI is made for. V8's own
    demo rebuilds with Emscripten's flag, so **the trial (§5.6) proves this first**.
- **Asyncify path**: a second file, **`qjs-wasi.asyncify.wasm`**, derived from the pinned one by Binaryen:

  ```
  wasm-opt qjs-wasi.wasm -O1 --asyncify \
    --pass-arg=asyncify-imports@wasi_snapshot_preview1.fd_read -o qjs-wasi.asyncify.wasm
  ```

  - **`-O1`**, not higher: higher levels inline in ways that confuse Asyncify (Zakai).
  - Only `fd_read` may unwind. Indirect calls can't be ignored, because the path from the app's code to the read goes
    through a C built-in called by pointer.
  - When `fdRead` has no event, it calls `asyncify_start_unwind(buffer)` and returns. `_start` returns to the host.
    The host awaits the event, then calls `asyncify_start_rewind(buffer)` and `_start` again. The read is reached
    again; it calls `asyncify_stop_rewind()` and answers the event.
  - **The unwind buffer**: a region of the engine's memory the host takes once (`memory.grow`, size from the trial,
    1 MiB to begin with). An overflow traps and ends the session with a message.
  - **One suspension at a time** is all Asyncify allows, and all the design needs. Concurrency lives in the worker,
    not the engine (§6.8).

### 5.2 The pin

`tools/quickjs.sh` gets **`derive`**:
- Binaryen at a pinned version: `binaryen=…` in `VERSION`, run from its release archive or the `binaryen` npm package
  of that version.
- The command of §5.1 run on the pinned file.
- `sha256_asyncify=…` written to `VERSION`.

`check` verifies both files. `engine.test.ts` checks both against `VERSION`, so a derived file changed any other way
fails the tests, as the pinned file's checksum does today. **The Asyncify file is reproducible from PLM's file**: doc
25's D1 holds in substance.

### 5.3 Which engine a session gets

```ts
const jspi = typeof WebAssembly.Suspending === 'function' && typeof WebAssembly.promising === 'function'
engineFor('run')  → pinned file, synchronous (as today, every browser)
engineFor('live') → jspi ? pinned file + JSPI : Asyncify file
```

- `?engine=asyncify` in development, and a test switch, force the fallback on browsers that have JSPI, so both paths run
  in CI's browsers.
- The live app's status line says which: *Live* or *Live · compatibility engine (slower)*. Its ⋯ → *About* names the
  engine and why.
- JSPI support today: Chrome / Edge 137 (May 2025), Firefox 153 (July 2026), Safari 27 on macOS and iOS (autumn
  2026); about 80% of users worldwide (caniuse). The fallback carries the rest: older iPads and Macs, Firefox ESR before
  153.

### 5.4 Delivery and offline

- **The PWA precaches only the pinned file**, as today. Browsers with JSPI never download the Asyncify file.
- Browsers without JSPI **fetch the Asyncify file after sign-in, in idle time**, into the runtime cache, so a live app
  opens offline there too. Until it is cached, a live app opened offline says "This app needs its engine, which isn't on
  this device yet: connect once."
- Its size is measured in the trial: about 2× the pinned file by quickjs-emscripten's numbers.

### 5.5 Sandbox checks

Doc 25 §5.1's checks run on **three paths**: the pinned file synchronous, the pinned file with JSPI, the Asyncify file.

- **Doc 25's checks**: no network, `indexedDB`, `postMessage` or `importScripts`; an endless loop ends at the limit;
  memory and stack limits; the stack thief; tampered built-ins; `import('qjs:std')`.
- **New**:
  - an endless loop **in a step** ends the session at the step limit, while the engine is not suspended;
  - Stop **while suspended** terminates the worker cleanly;
  - the stack limit holds on JSPI's secondary stack;
  - nothing the engine held before a suspension is reachable differently after it (the prologue's snapshots of the
    built-ins survive a rewind);
  - an hour-long session with a 1-s timer keeps its memory flat.

### 5.6 The trial (the gate before P42)

| Question | Pass |
|---|---|
| JSPI on the **unchanged** pinned file | the session example (§6.3) runs in Chrome 137, Firefox 153, Safari 27 on macOS and iPad |
| Asyncify file | builds reproducibly; size ≤ 2.5× |
| Speed of the Asyncify file on doc 25's benchmark | first screen ≤ 1.5 s (as today's gate), a re-run ≤ 2× today's 67 ms |
| One suspension and resume | ≤ 1 ms on JSPI, ≤ 5 ms on Asyncify |
| An hour with a 1-s timer | memory flat, no step over 50 ms |

**If JSPI fails on the unchanged file**: the Asyncify file serves everyone while the cause is found. **If Asyncify
fails its gates**: live apps need a JSPI browser, and the alternative from the discussion, QuickJS built as a library
that never needs to pause, becomes its own plan. Either way the trial's report decides before P42 begins.

**The trial's report (2026-12-04, Node 24 in the project's container, Apple silicon)**:

| Question | Result |
|---|---|
| JSPI on the **unchanged** pinned file | **passes**: `fd_read` as `WebAssembly.Suspending`, `_start` through `WebAssembly.promising`; the engine waited three times, promise jobs ran between, it ended normally |
| Asyncify file | **passes**: Binaryen 132.0.0, `-O1 --asyncify`, only `fd_read` may unwind; **2.25 MB against 1.57 MB (1.44×)**; derived twice, the same SHA-256 |
| Speed of the Asyncify file | **passes**: doc 25's workload (2,000 items × 30 fields) 31 ms against 21 ms, **1.5×** |
| One suspension and resume | **passes** once the engine's own timer is fixed (below): 2,000 waits were 2,011 ms on JSPI and 2,002 ms on Asyncify – the 1 ms was the timer's, not the wait's |
| Waiting many times while allocating | **passes** on both (the session tests: 300 steps, 10 KB kept per step) |

**Found in the trial**: QuickJS-NG's `setTimeout(…, 0)` – the driver's "nothing is left to run" – waits at least a
millisecond, and the host's `poll_oneoff` answered every wait at once, so the engine spun about 4,500 times per
millisecond: 1 ms of busy CPU per run, and per step of a session. The host now moves the engine's monotonic clock to the
end of the sleep it asked for (a floor that real time catches up with, `Date` untouched): 2,000 sleeps take 18 ms
instead of 2,012 ms. Run apps gain the millisecond too.

**Browsers**: Chromium, Firefox and WebKit run `e2e/apps-live.spec.ts` (Playwright's projects of their own), each
printing the engine it used; Chromium again with the fallback forced (`?engine=asyncify`).

### 5.7 Tests

- **Unit**: `wasi.ts` with an asynchronous `more()` on all three paths; the unwind/rewind of the Asyncify host;
  `engineFor`.
- **Browser**: the trial's checks kept as tests, on Chromium, Firefox and WebKit in Playwright, with the fallback forced
  on one of them.

---

## 6. P42 – Sessions

### 6.1 Lifetime

| Starts | Ends |
|---|---|
| The live app is opened (its page, or its tab on the *Dashboard*) | Closed, after 30 s of grace for coming back (or kept, §6.10) |
| *Restart* | *Stop*; an error at the top level; a step over its limit; memory over the ceiling |
| A new version of the code reaches the device (saved, by the AI, restored) | Sign-out; the app lost (evicted); the tab closed |

- **A new version restarts the session.** Memory is lost; `keep` and `pgpm.mine` aren't. The page says *Restarted with
  version 15*. The AI's changes thus show at once on the left (doc 25 W39), as they do now.
- **The last screen** is saved per device every 10 s while it changes, and on the end (`app_screens`, doc 25 §5.2).

### 6.2 The driver's event loop

```
top level runs → (its promise settles) → later(wait, 0)
wait: step line out → read next line (the engine waits here) → dispatch the event → later(wait, 0)
```

- `later(…, 0)` fires only once no promise job is left (§2.1), so **a step is everything that runs between two waits**:
  the handlers of one event and every promise they settled.
- **Each step ends with a `step` line**:
  - the screen if it changed;
  - the Output since the last step;
  - the proposals, files and storage writes of the press the step belongs to;
  - the open host calls and the timers.

  It replaces the run's single `answer` line. `fd_write` ends the engine only on `answer`, which run apps keep.
- **The protocol stays PLM's**: marked lines out, one JSON line in. New lines out are `step` and `call <id> <json>` (a
  host call, §6.8). Lines in are events: `{type: 'press' | 'input' | 'data' | 'timer' | 'reply' | 'visible' | 'stop',
  …}`.

### 6.3 What a live app looks like

```js
// mode: live
let items = pgpm.data.items
let chat = []                                     // memory: lives as long as the session

const render = () => pgpm.ui([
  heading('Open gates'),
  value('Due this week', items.filter(dueThisWeek).length),
  text(`Updated ${pgpm.format.time(pgpm.now)}`),
  textarea('question', 'Ask about the portfolio'),
  button('ask', 'Ask'),
  ...chat.map((m) => markdown(m.text)),
])

pgpm.on('data', () => { items = pgpm.data.items; render() })
pgpm.every(30_000, render)                        // a timer: reads and redraws only

pgpm.on('ask', async (ev) => {                    // a press: ev carries the abilities
  chat.push({ role: 'user', text: pgpm.inputs.question })
  const answer = { role: 'assistant', text: '' }
  chat.push(answer)
  for await (const part of ev.ai.stream({ messages: chat, system: 'Answer from the data.' })) {
    answer.text += part
    render()                                      // shown as it arrives (§6.5)
  }
})

render()
```

### 6.4 Events and abilities

| Event | Handler | `ev` can |
|---|---|---|
| Opening | the top level | read, draw, register handlers and timers |
| **Press** (button, canvas or chart click, row action) | `pgpm.on(name, async (ev) => …)` | **everything a press can today**: `ev.create/update/delete/link/unlink` (proposals, P34), `ev.shared(…)` writes (doc 29), `ev.ai`, `ev.download`, `ev.confirm`; with the app's flags and the user's rights as today |
| Input | `pgpm.on(name, fn)` for inputs with `onChange`, as today | read, draw |
| Timer | `pgpm.every(ms, fn)`, `pgpm.after(ms, fn)`, `await pgpm.sleep(ms)` | read, draw |
| Data | `pgpm.on('data', fn)` | read, draw |
| Visible / hidden | `pgpm.on('visible' \| 'hidden', fn)` | read, draw |
| Stopping | `pgpm.on('stop', fn)`: the last step, 1 s at most | `pgpm.mine` writes, `keep` |

- **An `ev`'s abilities last until its handler's promise settles.** After that, `ev.update(…)` throws at its line: "This
  press has ended: its handler returned before this line. Await what comes before it."
- **In live apps, `pgpm.create/update/…`, `pgpm.ai` and `pgpm.download` don't exist**; only `ev.…` does. Run apps keep
  `pgpm.…` unchanged. One rule per mode, and the lint and types enforce it (§8).
- **The press's proposals** go to the proposals panel at the end of its handler, as today: *Apply* asks first; *Save new
  without asking* is the same.

### 6.5 The screen

- `pgpm.ui([...])` may be called any number of times. **The last call of a step is shown at the step's end.** A handler
  that draws, then awaits, shows its progress, because every `await` on the page ends a step.
- The page shows at most **10 screens a second** (the last wins). Inputs keep their values and focus across redraws, as
  they do across runs today.
- Screen limits as today (2 MiB, 5,000 rows) per step.

### 6.6 Time and memory

- **The step limit** is `settings.timeLimit` (3–60 s, default 10), counted as engine time per step. `pausableClock` is
  run on resume and held on suspension. A step over the limit terminates the worker: "The app stopped: one step ran
  longer than 10 s (line 42). **Restart**".
- **Waiting costs nothing.** A session may wait for hours.
- **Memory**: QuickJS's 256 MiB ceiling, now for the whole session. The worker reports the engine's memory size after
  each step. Over the ceiling, the session ends with "The app used all its memory after 2 h 14 min." Output keeps the
  last 500 lines.
- **Three timeouts in a row** stop data-change runs today (doc 25 §5.2). For sessions a step over the limit ends the
  session, so this rule has no counterpart.

### 6.7 Timers

- **They live on the page, not in the engine.** `pgpm.every/after/sleep` register with the host, which sends `timer`
  events. One clock source, which the AI's checks replace (§8.5).
- **At least 1,000 ms apart.** A shorter interval is raised to 1,000 with a note at its line. At most **20** at once.
- **No backlog**: a timer that comes due while a step runs fires once, after it.
- **Paused while the app isn't visible** (another page, a hidden tab, a locked phone) unless `background` (§6.10).
  `pgpm.on('visible')` lets the app catch up.
- `pgpm.cancel(id)` stops one. All end with the session.

### 6.8 Waiting for the page: host calls

- A call that needs the page (`ev.ai.ask/stream`, `ev.confirm`, a storage write's confirmation, P43) prints
  `call <id> <json>` and hands the app a promise. The worker does the work **asynchronously** and sends `reply`
  events.
- **Several at once**: `await Promise.all([ev.ai.ask(a), ev.ai.ask(b)])` works. At most 16 open calls per session.
- **One press of the same button at a time**: the button shows its running state and becomes *Stop this* (doc 25's
  ■ Stop, per button). Other buttons and inputs stay usable.
- A handler still waiting when nothing can settle it (no open call, no timer) gets doc 25's message after 5 s, in the
  Output: "The handler for “ask” awaits a promise that nothing settles."

### 6.9 Data changes

- A data change (2 s after the last, as today) sends a `data` event with the new datasets. The engine parses them, as
  a run does today, and `pgpm.data` is replaced.
- **Without `pgpm.on('data')` a live app's screen does not change by itself.** Re-running the top level would throw its
  state away. The lint warns "a live app that reads datasets without pgpm.on('data') shows old data" (§8.3), and the
  examples always register it (L6).

### 6.10 In the background

- **Only while a PGPM tab is open** (L4). Sessions belong to a manager per tab (`apps/live/sessions.ts`), so moving to
  another PGPM page doesn't end them.
- **With `settings.background`**: timers keep running when the app isn't visible.
  - At most **3 background sessions per tab**; a fourth asks which to end.
  - One tab only: the leader (`local/leader.ts`) runs an app's background session; other tabs show "running in another
    tab".
- **`pgpm.notify(text)`**: a PGPM toast and a dot on the app in *Apps* and on the *Dashboard*. At most one per minute
  per app. It needs no press: it leaves the device for nobody.
- **Not in this plan: apps that run while no PGPM tab is open.** Browsers don't allow it: service workers live seconds
  to minutes. It needs an engine and data on the server and a decision on whose rights a scheduled app runs with (doc 25
  §12, "scheduled apps: not planned").

### 6.11 The page

- **Status line**: *Live · 2 timers · waiting for the AI (3 s)*. *Stop* / *Restart*. The compatibility engine is named
  when it is used.
- **Output** goes on as a ring of 500 lines, each with its step's time.
- **A failed step** (an error in a handler) shows the red strip with its line, *Show in code* and *Fix with AI*, **and
  the session goes on**. An error at the top level ends it.
- On the **Dashboard** (`AppEmbed.vue`), a live app ticks as on its own page and counts toward the tab's sessions.

### 6.12 Tests

- **Unit**:
  - the driver's loop (steps, `step` lines, the no-backlog timers);
  - abilities ending with the handler;
  - the per-step clock;
  - a new version restarting;
  - pause on hidden.
- **Browser**, on both engines:
  - a ticking dashboard ticks;
  - Stop while waiting;
  - an error in a handler leaves the session running;
  - a timer can't propose (`ev` absent, `pgpm.update` absent);
  - background with and without the setting;
  - three sessions' cap;
  - offline;
  - axe and `no-dead-controls`.

---

## 7. P43 – Waiting for the world

### 7.1 The AI, streamed and in dialogue

`ev.ai.ask(prompt | {messages, system, model, maxTokens})` → `Promise<{ok, text, error}>` and
`ev.ai.stream(same)` → an async iterable of text parts.

- **Transport**: `fetch` from the worker, with **no synchronous XHR in sessions**. The endpoint is
  `POST /api/v1/ai/complete` with `stream: true`, answered as SSE from P30's streaming client.
  - `messages` (`[{role: 'user' | 'assistant', text}]`, at most 40 and 256 KiB) carries the dialogue. The app keeps
    it in memory.
  - The CSRF token stays in the worker, as today (doc 25 §10).
- **The rules of `pgpm.ai`**:
  - only with the app's `ai` flag and the viewer's *AI: Use*;
  - only from a press's `ev`;
  - 10 questions per press, 120 per user and hour;
  - logged and priced as `app.ai` on the viewer's limits;
  - a streamed answer is logged as the completion it adds up to (doc 25 D15).
- **Stop** (the button's *Stop this*, or the session's) aborts the fetch and the request upstream.
- **Errors**: doc 25's `offline, not_configured, budget, rate_limited, denied, failed`. The iterator ends and `error`
  says why.
- Waiting isn't step time (§6.6), so a long answer never hits the limit.

### 7.2 Confirmation

`await ev.confirm(text, {ok: 'Send', cancel: 'Cancel', danger: false})` → `true | false`. It uses PGPM's own dialog
(`ConfirmDialog`), and only a press can ask. It answers `false` when the session ends meanwhile.

### 7.3 Storage in sessions (doc 29)

Doc 29 hands storage in as a snapshot and collects writes after the run. In a session:

- **The snapshot is handed in once.** Changes from elsewhere come as `storage` events that keep it current, so reads
  stay synchronous.
- **Writes are applied at once**: `await ev.shared('votes').add(v)` and `await pgpm.mine('prefs').set(…)` resolve
  when IndexedDB and the outbox have them.
- **Conflicts come as events** (`pgpm.on('conflict', fn)`), where doc 29's run apps get `pgpm.conflicts` in the next
  run.
- **Doc 29's rules hold**: shared writes only from a press, which now means only through `ev`; own entries from any
  step; the guard of doc 29 §6.

### 7.4 Tests

- **Unit**: the stream's parts and its end; errors; Stop aborts; 10 per press; `confirm` both ways and at the session's
  end.
- **Server**: the streaming endpoint (limits, the log, the abort upstream).
- **Browser**: a streaming dialogue with `FakeOpenRouter`, on both engines.

---

## 8. P44 – The AI builder for live apps

The AI must know **when** to build a live app, **how** to write one, and be able to **see it work** before it says it
is done. Every place of §2.2 changes.

### 8.1 One source for the API (fixing the four places)

A new **`apps/api/members.ts`** describes each `pgpm` member once:
- name;
- signature;
- one-line text;
- TypeScript declaration with JSDoc;
- the modes it exists in (`run`, `live`, or both);
- whether it is a press ability (`ev.…`).

From it come:
- `API_NAMES`;
- the reference's lines (`reference.ts` `API_TEXT` goes);
- Monaco's declarations (`appTypes.ts` `API_DECLARATIONS` goes);
- `app-api.json`, now with `modes` per name;
- a test that `api.js` builds exactly the members the table names for each mode, as `engine.test.ts:50` checks
  `API_NAMES` today.

**A member added in one place reaches the AI, the editor and the lint at once.**

### 8.2 The reference and the prompt

- **`app-api.md`**: "How an app runs" becomes two sections, *Run apps* and *Live apps*. The live section gives:
  - the session, steps and events;
  - `ev` and its abilities;
  - timers and their minimum;
  - the screen per step;
  - `pgpm.on('data')`;
  - the step limit and memory;
  - background and `notify`;
  - what isn't possible (running with no tab open).

  Each member's line says its modes. The limits line says "10 s per run, or per step of a live app (settings)".
- **`AppPrompt.cs` → `app-4`**:
  - The rules lose "no timers" for live apps and say: "Run apps: no timers; call `pgpm.ui` once. Live apps: timers
    through `pgpm.every/after/sleep` only, ≥ 1 s; draw through one `render()` called from every handler; abilities only
    through `ev`; always register `pgpm.on('data')`."
  - **Choosing the mode**, as a rule: "Build a run app unless the user asks for something that changes by itself
    (ticking, countdowns, refreshing), waits mid-flow (confirmation, streaming, a dialogue with the AI), or keeps state
    in memory across interactions. Say which mode you chose and why in your reply."
  - `<app>` in the turn gets `mode` and `settings` (`timeLimit`, `background`).
  - `<last_run>` for a live app becomes `<last_session>`: steps, timers, the last error, memory, the engine.
- **`edit_code` and `write_code`** take `mode` and `settings.background`; `view_app` and MCP's `get_app` show them. The
  flags stay out of the AI's reach (doc 25 §8.1); `timeLimit` stays the user's.
- **Prompt caching**: the static part changes once with `app-4`. The tool list's order is kept (`AppTools.cs`).

### 8.3 The lint (`JsCheck.cs`), mode-aware

| Finding | Mode | Says |
|---|---|---|
| `setTimeout`, `setInterval`, `requestAnimationFrame` | run | "a run app has no timers: make it a live app (mode: live) and use pgpm.every / pgpm.after" |
| | live | "use pgpm.every / pgpm.after / pgpm.sleep" |
| `pgpm.every/after/sleep/on('data')`, `ev.ai.stream`, `ev.confirm` | run | "needs mode: live" |
| `pgpm.create/update/delete/link/unlink/ai/download` | live | "in a live app, use ev.… inside a press handler" |
| `ev.…` outside a `pgpm.on` handler's parameter | live | "ev is a press's: it exists only in its handler" |
| a literal interval < 1000 in `pgpm.every/after/sleep` | live | "at least 1,000 ms" |
| reads `pgpm.data.*` without `pgpm.on('data', …)` | live | "shows old data after a change" |
| `ev.ai.stream(…)` not in `for await` | live | "iterate it with for await" |
| `ev.ai.ask/confirm/…` result used without `await` | live | Monaco's type check catches it (§8.4); the lint repeats it for MCP, which has no browser |

`app-api.json`'s `modes` decide "unknown member" per mode.

### 8.4 Types (`appTypes.ts`, from §8.1)

- **Per mode**: a run app's `pgpm` has no timers; a live app's `pgpm` has no press abilities.
- `pgpm.on(name, (ev: PressEvent) => …)` types `ev`: `ev.ai.stream` returns `AsyncIterable<string>`, `ev.confirm`
  `Promise<boolean>`.
- The type check the AI already gets after each change (`checkApp`, `code/typecheck.ts`) thus finds a missing `await`,
  a timer in a run app, or `pgpm.update` in a live app, with line numbers.

### 8.5 Checks with a virtual clock

`runForAgent` (`apps/agent.ts`) gets a **session mode** for live apps:

- **The clock is virtual.** The host's timers and the engine's `Date`/`pgpm.now` (`clock_time_get` in `wasi.ts`
  takes a clock source) follow a fake clock, so `{wait: 60000}` fires the timers of a minute in milliseconds,
  deterministically.
- **The AI is stubbed in checks.** `ev.ai.ask/stream` answers "[An AI answer would appear here]", streamed in three
  parts, and costs nothing (L9). `ev.confirm` answers `true`, or a probe's `{confirm: false}`.
- **Probe steps**: today's `{set}`, `{press, row?, selection?, point?}`, plus:
  - `{wait: ms}`: advance the clock;
  - `{data: 'changed'}`: a data event with the same data;
  - `{hide: true}`, `{show: true}`;
  - `{confirm: bool}`: the answer to the next confirmation.
- **The check after a change** (`ChangeAsync`) runs a live app as `open`, then `{wait: 65000}`. A ticking screen is
  seen ticking, and a timer that throws on its second firing is caught.
- **What is described back** (`FormatRun`, same caps):
  - the screen at the end;
  - a **timeline** of at most 10 steps (`t+30 s timer: "Updated 10:00:30" (1 line changed)`);
  - the timers (count, intervals);
  - open calls at the end;
  - steps over 1 s;
  - memory;
  - the engine.
- **New warnings** in `snapshot.ts`:
  - "the screen didn't change in 3 timer steps" (a dashboard that doesn't tick);
  - "a press handler was still waiting at the end";
  - "an interval was raised to 1,000 ms";
  - "pgpm.on('data') is missing".
- **Engines in checks**: the browser's, as for the user. In the evals' Node sandbox, whichever path Node offers; CI runs
  the evals once with the Asyncify file forced, so the fallback is measured too.

### 8.6 Examples

`src/apps/examples.md` gets three live examples, run by `examples.test.ts` on the virtual clock:

1. **Gate countdown**: `pgpm.every(60_000)`, `pgpm.on('data')`, a render function.
2. **Portfolio assistant**: the streaming dialogue of §6.3, with `ev.ai.stream({messages})`.
3. **Send reminders**: a press that `ev.confirm`s, proposes updates through `ev.update`, and shows progress while it
   awaits.

The prompt says which example fits which wish, so the model copies the right shape.

### 8.7 Evals (doc 25 D-N6: before prompt tuning)

`evals/tasks.ts` gets the kind **`live`**, about 10 tasks:
- a ticking clock;
- a countdown to gates;
- refreshing a KPI every 30 s;
- a streaming dialogue with memory of the conversation;
- confirm-then-propose;
- a timer that must not write (the grader expects the proposal refused);
- a data change redrawn;
- a background notifier;
- **two traps**: a static report asked for (the grader expects `mode: run`), and "show a clock" asked of a run app
  (expects the switch to `live`).

New graders:
- `modeIs`;
- `ticks(n)` (the screen changes across `n` timer steps);
- `streams` (≥ 2 screens during one press);
- `noAbilityOutsidePress`;
- `timeline(fn)`.

`server.ts`'s `checkFixture` passes `timeLimit` and the mode (today it passes no `timeLimit`, §8.8). The eval report
shows live and run tasks apart, per model and engine.

### 8.8 Found on the way, fixed in P44

- `run_app`'s schema documents `{"row": {"table", "index"}}`, but `ProbeStep` (`agent.ts:17`) has no bare `row`
  step: it falls into the press branch with no button. Either the schema or the step is fixed.
- MCP's `list_apps` says "docs: get_app's reference", but `get_app` returns no reference. `get_app` gets the reference
  for the app's mode.
- `settings.refreshOnChange` is typed (`local/rows.ts:583`) but never read: removed (§4).
- The evals' `checkFixture` ignores `timeLimit`.

### 8.9 Tests

- **Unit**:
  - `members.ts` against `api.js` per mode;
  - the reference regenerated (`reference.gen.test.ts`);
  - the types per mode;
  - the virtual clock;
  - the new probe steps and warnings;
  - `examples.test.ts`.
- **Server**:
  - `JsCheck` per mode, each finding of §8.3;
  - `app-4`'s turn with mode and settings;
  - `edit_code` setting the mode, versioned;
  - the AI still can't set a flag.
- **Evals**: the live tasks pass on the default models at ≥ the run tasks' rate before `app-4` ships.

---

## 9. Security (for doc 06)

- **Nothing happens without a click**: abilities exist only on a press's `ev` and end with its handler. Timers, data
  events and background sessions can read and redraw, never propose, write shared storage, download or spend on the AI.
  The server's checks of P34 (`Via`, flags, rights) and doc 29 §6 apply unchanged.
- **A session holds the viewer's data longer**: in memory, in the worker, for as long as it lives. It ends on
  sign-out, on losing the app, and on the tab's close. Nothing new is stored.
- **The Asyncify file** is derived reproducibly and pinned by checksum (§5.2), and it is served from PGPM's origin
  under the existing CSP (`'wasm-unsafe-eval'`). JSPI needs no CSP change and no cross-origin isolation.
- **`pgpm.notify`** shows only the app's own text on the user's own device, rate-limited.
- **The streaming endpoint** keeps `pgpm.ai`'s checks: flag, right, budget, rate, CSRF from the worker only.

---

## 10. Order

1. **P41 trial** (§5.6). Its report decides P42.
2. **P41 rest**: `derive`, `engineFor`, delivery, the three paths' sandbox checks.
3. **P42**: sessions. Live apps can be written by hand; the first usable step.
4. **P44 starts with its evals** (§8.7) and `members.ts` (§8.1), alongside **P43**.
5. **P44**: types, lint, virtual clock and checks, prompt `app-4`, tuned against the evals.
6. **P45**: docs of §13, user and admin guides, release notes.

---

## 11. Risks

- **JSPI on the unchanged file is unproven** (§5.1). The trial comes first; Asyncify carries everyone if it fails.
- **Asyncify on an interpreter**: QuickJS's interpreter loop is one huge function, the kind Asyncify slows most (SQLite:
  about 5×, Zakai). Only live apps on browsers without JSPI pay it; the trial's gates bound it.
- **Long sessions**: leaks in app code or QuickJS show only after hours. Memory is reported per step and capped.
- **Batteries**: timers pause when hidden unless `background`; the 1-s minimum and the cap of 3 hold the rest.
- **Async code from models**: missing `await`, races between presses, state changed mid-await. The types, the lint, the
  examples and the evals are the defence; the evals measure it before release.
- **Two engines to keep working**: every sandbox test runs on all three paths in CI.
- **Safari 27 adoption** on managed iPads may be slow: the fallback covers it, slower.

---

## 12. Decisions

| # | Question | Options | Recommended / decided |
|---|---|---|---|
| L1 | How the engine waits | JSPI only · **JSPI with an Asyncify fallback** · Asyncify for all · QuickJS as a library | **Decided 2026-12-04: JSPI with an Asyncify fallback** |
| L2 | Live for all apps, or per app | **a** per app (`mode`, default `run`) · **b** every app a session | **a**: run apps stay simple, fast on every browser, and the AI's proven path |
| L3 | Where the abilities live | **a** on the press's `ev` only · **b** on `pgpm`, checked against the current event | **a**: the rule is visible in the code, typed and linted |
| L4 | Background | **a** while a PGPM tab is open, opt-in per app · **b** also with no tab open (server-side engine, scheduled apps) | **a**; **b** is a plan of its own |
| L5 | Who sets the mode | **a** *Edit* and the AI · **b** *Manage* only | **a**: it grants no ability |
| L6 | A data change without `pgpm.on('data')` | **a** nothing changes, the lint warns · **b** the top level runs again (state lost) | **a** |
| L7 | Timers | ≥ 1 s, ≤ 20, paused when hidden · finer | as proposed |
| L8 | Sessions at once | 3 in the background per tab, plus the visible ones · unlimited | as proposed |
| L9 | The AI inside the builder's checks | **a** stubbed, free · **b** real answers, priced | **a**: checks run after every change |
| L10 | The step limit | `timeLimit` per step (3–60 s) · a separate setting | per step, the same setting |

---

## 13. Docs to change when built

- **01** §20 *Apps*: live apps, background, the compatibility engine.
- **02** § *Apps*: `apps.mode`, `settings.background`; `refreshOnChange` gone.
- **03** *Sandbox and apps*: the two engines, the session protocol (`step`, `call`, events), the virtual clock, the
  streaming endpoint.
- **06**: §9.
- **25**: §5.1, §5.2 (live apps beside the run model), §5.3 (the members, from `members.ts`), §9.3–§9.5 (checks, prompt
  `app-4`), §9.12 (live evals).
- **29**: §4.2–§4.3 (storage in sessions, §7.3).
- **User guide**: live apps, background, Stop and Restart. **Admin guide**: the engines, the browsers, what costs what.
- **Release notes**.

---

## 14. Deviations (as built)

Built: P41–P45. Where the build differs from the plan, or adds to it:

- **`pgpm.render(() => [...])`** is how a live app draws: the session calls it after every step and shows what it
  returns. With it, a data change, an input or a timer redraws without code of its own, so **L6 needed no lint**: there
  is no "shows old data without `pgpm.on('data')`" warning, and `pgpm.on('data')` is there for apps that keep derived
  state. `pgpm.ui()` still sets the screen by hand.
- **Inputs with `onChange` are presses**, as they are in run apps (doc 25 §5.2): their handlers get `ev` (with
  `ev.changed`). An input without `onChange` is an `input` event, `pgpm.on('input', (name) => …)`.
- **No per-button *Stop this***: a button whose handler runs is busy (a spinner, disabled) and the rest of the screen
  stays usable; the session's *Stop* ends everything.
- **The clock floor** (§5.6) is new in `wasi.ts` and serves run apps as well.
- **The Asyncify unwind buffer** is taken at the first wait (`memory.grow`), never before the program starts: pages grown
  before the allocator's first `malloc` would be its heap. 1 MiB.
- **The step limit** is timed on the page from the worker's `busy` (an event reached the engine) to its `step`.
- **Background (§6.10)**: a live app with `background` keeps its session when its page is left – the runner is kept per
  tab (`apps/backgroundSessions.ts`), at most 3, the one kept longest ending for a fourth, all ending at sign-out – and
  its page takes it back. **Not built**: the leader tab; each tab runs its own. *Apps* shows a *Live* tag and a dot for
  a notice not yet seen; the *Dashboard*'s pinned tabs run live apps as their page does.
- **The AI's checks** (§8.5): questions to the AI get `[An AI answer would appear here]`, streamed in three parts, free
  (`stubAi`, in the worker and in Node alike); a confirmation answers yes unless the probe said `{ confirm: false }`. The
  timeline also lists the elements whose content changed under the same line of the screen's text ("markdown 2
  changed: …"), so a streamed answer shows. `run_app`'s `{ row: { table, index } }` presses the table's `onRow` with
  that row, in run and live apps (§8.8).
- **The evals**: 9 live tasks (the two traps among them), each with a reference its test runs; graders `modeIs`,
  `ticks`, `timersEvery`, `streams`, `noAbilityOutsidePress`, and a notice check. `checkFixture` passes the mode; there
  is no time limit to pass, as the Node sandbox has none (§8.8's item was moot).
- **One description per member** (§8.1) lives in `src/apps/api/members.ts`; `app-api.json` has `modes` (the names of one
  mode) and `press` (`ev`'s members).
- **The server** (as its own package of P42–P44): `apps.mode` and `app_versions.mode` (migration `LiveApps`); a mode
  change is a version, a settings-only change (`background`) isn't; restoring a version restores its mode. The prompt is
  `app-4`. MCP's `get_app` has `reference: true` for the API text, and `edit_app_code`/`write_app_code` take `mode` and
  `background`. `POST /api/v1/ai/complete` takes `messages` and `stream: true` (server-sent events).
- **Storage in sessions** (§7.3), built with doc 29: the snapshot is handed in at the start and again with each `data`
  step – a change of the app's storage from elsewhere is a data change, so there is no `storage` event and no
  `pgpm.on('conflict')`; `pgpm.conflicts` is current after each data step. Writes are synchronous (read your writes, as in
  a run app) and saved as the step ends (`stored` in the step line), not awaited one by one. A write the device refuses
  (compare-and-set, the guard) is named in the strip and the Output, and the app gets a data step with the device's
  storage again. `pgpm.shared(…)` reads in every step; its writes throw – shared entries are written through
  `ev.shared(…)` only. A step that ends the session (`fatal`) saves nothing.
