# Offline audit of releases 1.1.5 and 1.1.6

> Status: audit and fixes (2026-12-04) · covers the commits from `9935c84` (doc 23) to `292da6c` (release 1.1.6) ·
> **every finding is fixed** (§7), one remainder of M12 noted there

## 1. Summary

**Verdict: the app still works offline.** Nothing in 1.1.5 or 1.1.6 breaks offline use. A device that has been online
once can start without a network and do everything it could before.

What I checked in a real browser with the network switched off:

- **Start offline.** A full page load with no network opens the app from the service worker. The *Dashboard* shows,
  with the sync indicator on *Offline*.
- **Apps run offline.** An app opens and runs on the data on the device. Its engine (QuickJS) loads from the precache.
- **Duplicate works offline.** *Duplicate…* on a note creates the copy at once.
- **Sync afterwards.** After reconnecting, every queued change reached the server, with no conflicts and no refused
  changes.
- **No errors.** No script errors and no CSP violations at any point.

The new features that are offline-capable by design (Apps, *Duplicate…*, the template switch, layer locks, hollow
shapes, the new rights, map thumbnails, *High Contrast*) read from the device and write through the outbox, as the
offline contract requires.

**No blockers, 7 should-fix items, 13 minor ones – all fixed since (§7).** Nearly all of them concerned online-only
screens that didn't say "needs a connection" clearly enough, or lost a small thing when used offline. None of them lost
data. The offline browser test (S7) now runs with the other browser tests.

| # | Should fix (fixed, §7) | Where |
|---|---|---|
| S1 | An app's **Versions** panel shows an empty list offline instead of "available online only" | Apps |
| S2 | An app's **Share** dialog shows an error toast offline, although the shares are already on the device | Apps |
| S3 | An app that reads a **server dataset** (History, audit…) can hang on a bad connection: no timeout | Apps |
| S4 | The **AI chat** beside an app doesn't load after the connection comes back, until the page is reopened | AI |
| S5 | **New app** created offline silently drops its "What should it do?" text | Apps / AI |
| S6 | **Duplicate…** copies images from sections the user may see but not edit; the server refuses them, so the user sees *Change undone* | Duplicate |
| S7 | **No browser test** runs Apps or *Duplicate…* offline, though doc 25 §7 promises one | Tests |

The accepted exceptions are unchanged. Files and videos whose bytes are only on the server stay online-only, and so do
administration, sharing changes, trash, history, MCP and the AI. *Duplicate…* even handles server-only files: the copy
reuses the stored bytes, so nothing needs to be on the device.

## 2. What was audited

| Commit | Change | Offline impact |
|---|---|---|
| `9935c84` | Duplicating and switching templates on and off (doc 23) | ✅ *Duplicate…* is on the device and works offline · ⚠️ S6 |
| `94be581` | Hollow shapes, locked layers, the lock hint, a group's projects (doc 24) | ✅ map changes work offline · the group's item list is online-only (minor) |
| `144ef6f` | Apps and the AI underneath (doc 25) | ✅ apps run and save offline · ⚠️ S1–S5, S7 |
| `bc10b51` | Light-mode contrast and *High Contrast* | ✅ stored in localStorage, Monaco's built-in themes, no network |
| `9687a37` | `./reset-password.sh` for the dev stack | – not part of the app |
| `0bd87e3` | Map thumbnails under the CSP (doc 27) | ✅ thumbnails decoded from IndexedDB into `blob:` URLs, offline too |
| `57b7681` | Who can do what: Manage All, Default Share, direct shares, rights matrices (doc 26) | ✅ access is computed by the server and synced · display gaps only (minor) |
| `292da6c` | Release 1.1.6 | – version numbers and notes |

## 3. How it was checked

1. **Production build** (`vite build` in the container, `tools/npm.sh`). All 485 files the app can load are in the
   service worker's precache, including:
   - the apps' engine `qjs-wasi-*.wasm` (1.5 MB);
   - the sandbox worker, the TypeScript worker (`ts.worker-*.js`, 6.9 MB) and Monaco's editor worker;
   - pdf.js' worker.

   Only PrimeIcons' fallback fonts (eot, ttf, woff, svg) are left out, which is intended (docs/03 §11.1). No built file
   refers to another origin.
2. **Unit tests** (`tools/npm.sh test`): 182 files, 1441 tests passed, 13 skipped (the perf benches).
3. **Browser test against the real image** (`tools/e2e.sh`, Chromium, production CSP, service worker active). The test
   was temporary and is deleted again. It did the following:
   - signed in, then let the service worker take control of the page;
   - went offline and did a full page load of `/dashboard`;
   - opened an app and checked that it drew its screen from the device's items;
   - opened *Versions* and *Share* on the app, to record how they behave offline (findings S1 and S2);
   - ran *Duplicate…* on a note;
   - went online again and checked that the outbox emptied and no conflicts appeared.

   It passed, with no script errors and no CSP violations.
4. **Code review per commit.** Each finding below was traced to the code. The *Checked* column says how far:
   - *browser*: seen in the test above;
   - *code*: read and confirmed in the source;
   - *code (review)*: found by a reviewer reading the code, and not re-checked.

## 4. Findings

### 4.1 Should fix

**S1 – Apps: Versions has no offline state.** Checked: browser.

- [VersionsDrawer.vue:20-24](../PGPM.WebUI/src/views/apps/VersionsDrawer.vue) loads the versions with `useQuery` and
  shows no error and no offline state.
- Offline, *⋯ → Versions* opens an empty list beside "Choose a version to see it against the current code.", so it
  looks as if the app had no versions.
- Fix: the usual "Available online only" empty state while offline, and the error state on failure.

**S2 – Apps: Share reads from the server what the device already has.** Checked: browser.

- [AppShareDialog.vue:66-78](../PGPM.WebUI/src/views/apps/AppShareDialog.vue) calls `appsApi.shares()`, although
  `app_shares` is a synced table ([tables.ts](../PGPM.WebUI/src/local/tables.ts)).
- Offline, the dialog itself is correct: "Changing the sharing needs a connection." But a red toast also appears:
  *The sharing could not be read – The server cannot be reached*. The group list says "No group shares" even when there
  are some.
- Fix: read the current shares from Dexie and keep only the *reach* call (who has access) online.

**S3 – Apps: a server dataset can hang an app's run.** Checked: code.

- `readServerDataset` ([appData.ts:60-73](../PGPM.WebUI/src/local/appData.ts)) uses a plain `fetch` with no timeout and
  no `AbortSignal`. The runner waits for the data before the sandbox's time limit starts
  ([runner.ts:316](../PGPM.WebUI/src/apps/runner.ts)).
- True offline is fine: the request fails at once, and the app says *Needs a connection: history.*
- On a captive portal or a very weak connection, though, an app reading `history`, `audit`, `mcpLog`, `aiUsage`,
  `directory` or `system` sits on "Preparing…" until the browser gives up. Stop doesn't cancel it.
- Fix: a timeout (for example 10 s) with an `AbortController` tied to Stop.

**S4 – AI chat: it doesn't load after reconnecting.** Checked: code.

- [AppChatPanel.vue:87-106](../PGPM.WebUI/src/apps/chat/AppChatPanel.vue): `onMounted` returns early when offline, and
  nothing loads the models and chats once the `online` event fires.
- Open an app offline, then reconnect. The composer turns on, but the model list and earlier chats stay empty. A message
  then starts a new chat on the default model instead of continuing the last one.
- Fix: watch `online` and run the same load once it turns true.

**S5 – New app offline: the description is lost.** Checked: code.

- [AppsView.vue:102-103](../PGPM.WebUI/src/views/apps/AppsView.vue) opens the new app with `?ask=<text>`.
  [AppView.vue:243-252](../PGPM.WebUI/src/views/apps/AppView.vue) passes it to `panel.send()` and removes it from the
  URL.
- `send()` returns silently when offline ([AppChatPanel.vue:225](../PGPM.WebUI/src/apps/chat/AppChatPanel.vue)), so the
  text is gone, with no message.
- Fix: offline, call `panel.ask(text)` instead, which fills the composer and waits for the connection.

**S6 – Duplicate…: images from sections the user can't edit.** Checked: code.

- `duplicateItem` collects the Markdown fields of every section that fits the type, whether or not the user can edit it
  ([items.ts:927-933](../PGPM.WebUI/src/local/items.ts)). It copies their embedded images with the section's id
  ([items.ts:602-640](../PGPM.WebUI/src/local/items.ts)).
- The values of such sections are skipped later ([fields.ts:185](../PGPM.WebUI/src/local/fields.ts)), but the image
  copies are pushed. The server refuses them: "The section is not editable for you."
  ([FilesTable.cs:116-127](../PGPM/Files/FilesTable.cs)).
- A refused mutation doesn't abort the batch, so the copy itself arrives. The user sees a *Change undone* message after
  the sync, and an orphan blob stays on the device.
- This happens when a project has a *Confidential* section the user can read but not edit, and that section holds an
  image.
- `convertItem` uses the same helper ([items.ts:725-748](../PGPM.WebUI/src/local/items.ts)), so conversion had this
  before doc 23.
- Fix: pass only the Markdown fields of sections with `canEdit` to `filesToCopy`.

**S7 – No offline browser test for the new offline features.** Checked: code.

- docs/25 §7 lists a browser test "offline: open, run, edit, save". [apps.spec.ts](../PGPM.WebUI/e2e/apps.spec.ts) has
  no `setOffline`, and neither does [duplicating.spec.ts](../PGPM.WebUI/e2e/duplicating.spec.ts).
- Nothing guards these against regressions:
  - the wasm in the precache;
  - an app running offline;
  - *Duplicate…* offline;
  - the sync afterwards.
- The temporary test from §3 covers exactly that and could be added permanently.

### 4.2 Minor

| # | Finding | Checked |
|---|---|---|
| M1 | **AI Stop does nothing offline.** [chatRun.ts:143-147](../PGPM.WebUI/src/apps/chat/chatRun.ts) swallows the error and doesn't retry after reconnecting. The run keeps going on the server, and costing, while the panel stays busy. The Stop button isn't disabled offline. | code (review) |
| M2 | **The AI chat can stay "Connection lost…" for good** when the server is down but the browser thinks it is online. After its retries ([chatRun.ts:231-232](../PGPM.WebUI/src/apps/chat/chatRun.ts)) it waits for an `online` event that never comes. Real offline recovers fine. | code (review) |
| M3 | **Administration → AI tabs and the account's AI usage card spin forever offline.** vue-query pauses the requests instead of failing. *Statuses* and *Roles* show "Available online only" instead. The MCP pages already behave like this. | code (review) |
| M4 | **One unreachable server dataset fails the whole app run.** An app reading `items` + `audit` can't show even its items offline ([appData.ts:575-583](../PGPM.WebUI/src/local/appData.ts)). This matches docs/25 §11 but is harsh. | code (review) |
| M5 | **No re-run when the connection returns.** An app showing *Needs a connection: history* keeps the message until the user presses something. | code (review) |
| M6 | **"Fix with AI" is offered for connection failures** ([AppScreen.vue:214](../PGPM.WebUI/src/apps/AppScreen.vue)). It fills a composer that can't send. | code (review) |
| M7 | **Duplicate… skips some attachments silently.** An attachment still uploading from another device, with no bytes here, is left out ([items.ts:590](../PGPM.WebUI/src/local/items.ts)), and the dialog doesn't say so. | code |
| M8 | **Duplicate… can't clear the start date.** An emptied *Start date* falls back to the original's (`options.startDate ?? source.projectStartDate`). This isn't about offline. | code |
| M9 | **A group's "Shared with" list has no offline state.** It is online-only through `useServerTable` ([GroupView.vue:78](../PGPM.WebUI/src/views/admin/GroupView.vue)) and shows a bare panel offline. That is an admin page, so it is acceptable, but not tidy. | code (review) |
| M10 | **Share no longer lists role access offline or for non-managers.** The local "Access through roles" list gave way to the online, manager-only *People with access*. | code (review) |
| M11 | **"No group shares" on an item reached by a direct share or Manage All.** The device only knows group and default shares, so the display is wrong. Access itself is correct: the server computes `access` per row and syncs it. | code (review) |
| M12 | **Editing Default Shares resets devices once per type.** Each change bumps the members' `access_epoch`, and [GroupView.vue](../PGPM.WebUI/src/views/admin/GroupView.vue) saves each type with its own PUT. Changing three types on *All users* re-pulls every device three times. The outbox is kept, so nothing is lost, only bandwidth. | code (review) |
| M13 | **The test fake ignores the new access sources.** [fakeSyncServer.ts:410,422](../PGPM.WebUI/src/test/fakeSyncServer.ts) still computes access from owner, admin and group shares only, so client tests don't exercise Manage All, Default Share or direct shares. | code (review) |

**A note on size.** The precache is now about 25 MB in 485 files. About 9.5 MB of that came with Apps:

- the TypeScript worker, 6.9 MB;
- Monaco's TypeScript mode, 0.75 MB;
- QuickJS, 1.5 MB;
- the runner and the sandbox worker, 0.3 MB.

Workbox installs all or nothing, so a first visit on a slow connection takes longer before the app is available offline.
This is not a defect, but worth knowing. Loading the TypeScript worker only on demand, outside the precache, would
lose offline type-checking of app code.

## 5. What is confirmed to work offline

- **Start and navigation.**
  - A cold start without a network opens the app shell from the service worker.
  - The menu (including *Apps*) is built from local data and saved rights.
  - The *Dashboard*, its pinned app tabs, item pages and the maps list need no network call.
- **Apps** (docs/25).
  - `apps` and `app_shares` are synced tables (Dexie version 9, additive). The last screen is kept per device
    (`app_screens`).
  - Creating, editing code, saving, duplicating, deleting, pinning and the app's inputs all go through the outbox.
  - Apps with the *Write* flag queue their proposals in the outbox with `via`, which isn't merged with normal edits.
  - The QuickJS engine and the worker come from the same origin and are precached.
  - `pgpm.ai()` answers *offline* at once; the AI features say they need a connection.
- **Duplicate…** (doc 23) for notes, ideas, leads, projects, milestones and gates.
  - All rows are created in one Dexie transaction, parents before children, with IDs made on the device.
  - Files whose bytes are only on the server are copied by hash: the server reuses the stored bytes.
- **Templates** (doc 23). *New project* and *Convert* offer only enabled templates, from local data. The server accepts
  a project naming a template that was disabled after it was created offline.
- **Maps** (doc 24). Hollow shapes, lock and "locked but selectable" (stored in the synced row, no new index needed),
  and the editor leaving locked layers alone all work on the device. Lock changes made offline sync later (covered by
  `maps.spec.ts`).
- **Rights** (doc 26).
  - Manage All, Default Share and direct shares all go into the server's `access` value per row, which is pulled to the
    device.
  - Gaining or losing access re-sends or evicts the rows, or resets the device. A reset keeps the outbox.
  - Default shares are synced on `groups` rows, so the inherited level in *Share* shows offline.
  - The new rights are cached with the session, so a user with only *Manage All* can create and edit after an offline
    cold start.
  - No offline edit can be refused later for access reasons, since the device's `access` and the server's check come
    from the same `EffectiveAsync`.
- **Map thumbnails** (doc 27) and **High Contrast**: purely on the device.

## 6. Suggested order of work (done: §7)

1. **S7 first**: add the offline browser test, so the rest can be fixed against it.
2. **S1, S2, S5**: small UI changes in the app page, each a few lines.
3. **S3**: the timeout for server datasets.
4. **S4, M1**: reload the chat on reconnect, and disable or queue Stop.
5. **S6**: one filter in `duplicateItem` (and `convertItem`).
6. Minor items as they come up. M3 and M9 could share a small "online-only query" helper that shows the usual empty
   state while offline.

## 7. Fixes

Every finding of §4 is fixed. The offline browser test
[apps-offline.spec.ts](../PGPM.WebUI/e2e/apps-offline.spec.ts) checks the main paths in Chromium against the real
image: the cold start, an app running offline, *Versions* and *Share*, *Duplicate…*, and the sync afterwards.

### 7.1 Should fix

| # | Fix | Tests |
|---|---|---|
| S1 | *Versions* says "Available online only" offline, shows an error with *Retry* on a failed load (the list and a single version), and disables *Restore* offline ([VersionsDrawer.vue](../PGPM.WebUI/src/views/apps/VersionsDrawer.vue)). | browser |
| S2 | *Share* reads the app's shares from the device (`app_shares`) and asks the server only online, for the names and *who has access*. No error toast offline ([AppShareDialog.vue](../PGPM.WebUI/src/views/apps/AppShareDialog.vue)). | browser |
| S3 | A server dataset gives up after 15 s (`SERVER_DATASET_MS`) and counts as unreachable. *Stop* works while data is still loading: the engine never starts ([appData.ts](../PGPM.WebUI/src/local/appData.ts), [runner.ts](../PGPM.WebUI/src/apps/runner.ts)). | unit |
| S4 | The chat loads its models and chats when the connection comes back, not only when it opens ([AppChatPanel.vue](../PGPM.WebUI/src/apps/chat/AppChatPanel.vue)). | unit |
| S5 | Offline, a new app's "What should it do?" goes into the composer instead of being dropped. *Send* works once online. | unit |
| S6 | *Duplicate…* and *Convert* carry only the values and images of sections the user may edit. An image of another section stays with the original, even when the description links to it ([items.ts](../PGPM.WebUI/src/local/items.ts)). | unit |
| S7 | [apps-offline.spec.ts](../PGPM.WebUI/e2e/apps-offline.spec.ts), as above. | browser |

### 7.2 Minor

| # | Fix |
|---|---|
| M1 | *Stop* turns into *Stopping…*. A stop that can't be sent is sent again as soon as the run answers ([chatRun.ts](../PGPM.WebUI/src/apps/chat/chatRun.ts)). |
| M2 | Following a run keeps trying every 60 s after its retries, so a server that was down is found again without an `online` event. |
| M3 | *Administration → AI* (settings, models, runs, the request log and a request) and the account's AI usage card say "Available online only" offline instead of spinning. |
| M4 | An app runs without the server datasets it can't have. Reading one, for example `pgpm.data.history`, stops the run with "pgpm.data.history needs a connection". An app that reads `items` + `audit` shows its items offline ([api.js](../PGPM.WebUI/src/apps/sandbox/api.js), [runs.ts](../PGPM.WebUI/src/apps/runs.ts)). |
| M5 | An app that had to do without a server dataset runs again when the connection comes back. |
| M6 | *Fix with AI* isn't offered for a failure for want of a connection. |
| M7 | *Duplicate…* says when attachments were left out because they are still uploading from another device. |
| M8 | Clearing *Start date* in *Duplicate…* gives a project without a start, and nothing is moved. |
| M9 | A group's *Shared with* list says "Available online only" offline and shows an error with *Retry* on failure ([GroupView.vue](../PGPM.WebUI/src/views/admin/GroupView.vue)). |
| M10 | *Share* shows the local "Access through roles" list again wherever *People with access* isn't shown: below *manage*, or offline ([ShareDialog.vue](../PGPM.WebUI/src/components/share/ShareDialog.vue)). |
| M11 | Under *Shared with*, an item says where access the device can't explain comes from: "You manage every project (Manage All)." or "You have edit access through a direct share." ([sharing.ts](../PGPM.WebUI/src/local/sharing.ts) `unexplainedAccess`, [ItemOverview.vue](../PGPM.WebUI/src/views/items/ItemOverview.vue)). |
| M12 | A group's Default Shares are saved in one request, `PUT /api/v1/groups/{id}/default-shares` with `{levels: {Notes: "read", …}}` (types not named stay as they are). That means one audit entry and one device reset per save, none if nothing changed. It replaces `PUT …/default-shares/{area}` ([RightsMatrixController.cs](../PGPM/Api/V1/RightsMatrixController.cs)). **Remainder:** a save that also changes the group's *Manage All* or clearance still resets twice, because the group's own update bumps the epoch too. Avoiding that would mean folding Default Shares into `PUT /groups/{id}`. |
| M13 | The test fake computes access as the server does: owner, admin, Manage All, group shares, Default Shares, direct shares and map templates. It also gets the endpoints' effects (one reset per Default Share save, re-sends and evictions on direct shares). Roles and MCP ceilings are still not modelled ([fakeSyncServer.ts](../PGPM.WebUI/src/test/fakeSyncServer.ts)). |


### 7.3 Test run and one open item

The full check (`./run-tests.sh --only dotnet,web,contract,e2e,shell`) passed apart from two browser tests:

- **`rights-matrix.spec.ts`** clicked the first cell labelled *Read · Default Share* before the note search had narrowed
  the columns, and other notes of the run carry the same label. It now clicks the note's own cell, and passes.
- **`files.spec.ts`, "a file attached offline uploads on reconnect…": open, flaky, not caused by these changes.**
  - What happens: an attachment added offline sometimes stays *Pending upload* for more than 20 s after reconnecting.
  - How often: it failed 3 times in about 20 runs, on the unmodified 1.1.6 code (a clean worktree) as well as with these
    fixes. It passed at every commit tried (`0bd87e3`, `57b7681`, `292da6c`, `8fe9eec`) and 8 times in a row in
    isolation.
  - Suspects in `FilePipeline.flushPendingUploads` ([files.ts](../PGPM.WebUI/src/local/files.ts)):
    - a run that ends *stopped: offline* drops the `again` asked for meanwhile;
    - the upload is only started again after the next sync run that reaches the server.
  - Next step: a trace of a failing run.
