# PGPM – Performance at scale: the easy fixes (plan)

> Status: built (2026-12-05) · packages **P54–P59** · the decisions of §9 as recommended · the numbers: docs/07 §2.4
> The easy measures E1–E10 of [34 Performance at scale](34-performance-at-scale.md) §4, made concrete against the code
> of 1.1.9. No data model change, no IndexedDB version, no change of the sync protocol.
> Changes: [03](03-implementation-reference.md) §11.4, §11.7, §12.5, §14 (settings) · [07](07-performance.md) (a new
> section with the scale numbers) · [32](32-comments-tasks-boards-traffic-light-meeting-notes.md) (§8 here) ·
> [06](06-security-review.md) (two S entries) · admin guide, `deploy/README.md`, release notes

## 1. Goal

A device that holds the scenario of doc 34 §1 (~435,000 rows: 3,000 items, 40,000 tasks, 52,000 reports, 100,000 map
elements, …) stays responsive:

| What | Target |
|---|---|
| Open the *Projects* list | first answer < 300 ms |
| While others tick 2 tasks/s | the *Projects* list's lookups don't re-run at all |
| Global search, one word | < 100 ms after the first keystroke's corpus load |
| An item's edit page | reads no table as a whole |
| First sync / reset of the admin's device | ≥ 5× fewer bytes; half the round trips |
| Deleted rows on a device | gone 30 days after their deletion |
| Server, 300 live connections at 10 commits/s | p95 delivery < 500 ms |

Each package is small (≤ 1–2 days) and stands alone. **P54 first** (the numbers before), **P56 before doc 32's P50**
(else the *Tasks* page inherits the whole-table lookups).

| Package | Doc 34 | Size | Where |
|---|---|---|---|
| P54 A scale bench (the baseline) | §7 | S | client bench, server load tests |
| P55 Compressed sync, larger first-sync pages | E1, E2 | S | server, client one line, deploy docs |
| P56 Item lists read by index | E3 | M | client |
| P57 Live queries: slow ones throttled, search not live, pickers only when open | E4, E5, E6 | S–M | client |
| P58 Deleted rows: swept from devices, the Trash emptied on its own | E7 | S | client, server option |
| P59 Server under many clients: Recent changes, the live delay | E8, E9 | S | client one constant, server |

---

## 2. P54 – A scale bench (the baseline)

Measure first, so that every later package has a before and after.

### 2.1 Client: `src/local/scale.perf.test.ts`

Beside `composables/useLocalTable.perf.test.ts`, run by `tools/npm.sh run bench` (skipped by `npm test`), with
fake-indexeddb and the real `applyChanges` in pages of 500 rows, as doc 07 §2.3's bench does.

- **Seed** (`src/test/scaleSeed.ts`, deterministic): 1,000 projects, 2,000 ideas, leads and notes, 40,000 *notes* standing
  in for tasks (P50 isn't built: what matters is many rows in `items` of another type), 45,000 assignments, 6,000
  shares, 8,000 links, 75,000 field values, 26,000 status reports with ~2 KB bodies, 20,000 milestones. Map elements are
  left out: nothing in this plan reads them.
- **Cases**, each the median of 5 after 2 warm-ups:
  1. The *Projects* list's queries, as `ItemList.vue` runs them: time to the first answer, rows read.
  2. The same list open, then 50 writes to other notes, one at a time: the lookups' re-runs and their total time.
     `useLive` gets a test-only counter of real runs per query (it has `began`/`ended` already).
  3. `searchLocal` for one word and for two words.
  4. `ItemPicker`'s query, the dialog closed.
- The numbers go into doc 07 as a new §2.4, before and after each package.

### 2.2 Server

- `LiveLoadTests` with `PGPM_LOAD_READERS=300 PGPM_LOAD_RATE=10` (the variables exist): delivery p50/p95, CPU.
- `RecentChangesLoadTests` (new, category `Load`): 500,000 `change_log` rows in 14 days over 3,000 items, a reader with
  access to all. Times `RecentChangesReader.ListAsync`.

---

## 3. P55 – Compressed sync, larger first-sync pages (E1, E2)

### 3.1 Compression

- `Hosting/HostingSetup.cs`: `services.AddResponseCompression(o => {
  o.EnableForHttps = true; o.Providers.Add<BrotliCompressionProvider>(); o.Providers.Add<GzipCompressionProvider>();
  o.MimeTypes = ["application/json"]; })`, both providers at `CompressionLevel.Fastest` (Brotli's default level is too
  slow for a live answer).
- `Program.cs`, before `UseRouting`: `app.UseWhen(c => c.Request.Path.StartsWithSegments("/api/v1/sync") &&
  !c.WebSockets.IsWebSocketRequest, b => b.UseResponseCompression())`. **Only the sync's HTTP answer** (decision #1):
  it carries rows, never a token, a CSRF value or a secret, and it's the only large answer. The live channel's messages
  are small and stay uncompressed.
- `deploy/README.md`: the Caddy and nginx examples get a note that the app compresses the sync itself, and that a
  proxy that compresses too should leave `application/json` of `/api/v1/sync` alone (double compression does no harm,
  but costs CPU). No proxy change is needed.
- The browser decompresses on its own (`Accept-Encoding`), so the client needs no change.

### 3.2 Larger pages for a first sync and a reset

`local/sync.ts` (line 495, `limit: this.options.pageLimit ?? 500`): ask for **1,000** (the server's maximum) while the
cursor is 0 or the pull has `more` (decision #2). A live catch-up stays at 500. The server needs no change: `limit` is
validated (1–1,000) already.

### 3.3 Tests

- `SyncCompressionTests`: `/api/v1/sync` with `Accept-Encoding: br` answers `Content-Encoding: br` and the same JSON;
  `/api/v1/auth/me` is not compressed; the live WebSocket upgrade still works.
- `sync.test.ts`: the first pull asks for 1,000, a live catch-up for 500.
- P54's bench: bytes of the first sync with and without (the e2e perf spec measures the time).

---

## 4. P56 – Item lists read by index (E3)

### 4.1 Today

`views/items/ItemList.vue` (lines 103–170) reads `assignments`, `item_shares`, `item_links` and `field_values` whole,
every item (`types`), and `status_reports` whole with their bodies, for every list. `views/maps/quadrants.ts`
(`useItemQuadrants`, lines 47–62) reads `field_values` and `item_shares` whole once a matrix map shows the type. Each
of these is a `liveQuery` over a whole table: any change of that table re-runs it.

### 4.2 Change: the list's own ids, then by index

A helper in `local/lookups.ts`:

```ts
/** The live rows of `table` whose `key` is one of the ids of the items of `type` (by index; observes only those keys). */
export async function rowsOfType<T>(db: PgpmDb, type: ItemType, table: string, key = 'itemId'): Promise<T[]> {
  const ids = await db.synced('items').where('type').equals(type).primaryKeys()
  const rows = (await db.synced(table).where(key).anyOf(ids).toArray()) as unknown as (T & { deleted?: boolean })[]
  return rows.filter((r) => !r.deleted)
}
```

Each lookup reads its own ids inside its query. So it observes the items of its type (a project edited: the lookup
re-runs, cheaply) and the child rows of those items only. A ticked task, another type's assignment or a report on
an idea no longer wakes the *Projects* list. No ids are handed between queries, and no new `useLive` key plumbing is
needed.

| Lookup | Becomes |
|---|---|
| `assignments`, `item_shares`, `field_values` | `rowsOfType(db, type, table)` |
| `item_links` | one query: `rowsOfType(…, 'item_links', 'fromItemId')` and `…'toItemId'`, then the **other ends' types** by `bulkGet` of their ids. That replaces `types` (every item read) with the few linked ones. The query answers `{ outgoing, incoming, types }`. |
| `status_reports` | `rowsOfType(…)`, **and only while needed**: the columns *Last report* or *Attention reports* are shown, or the sort uses them (`useLive`'s key: that flag). They aren't default columns, so the *Projects* list reads no report by default. |
| `quadrants.ts` | `field_values` and `item_shares` through `rowsOfType` for the type. |

Unchanged (small or already by index): `templates`, `forms`, the initiatives' `keys`, the catalogue, statuses, persons.

Field values stay always on (by index): the search, the overdue filter (`timeboxReason`), field columns, filters
and scores all use them.

### 4.3 What to watch

- `anyOf` with many keys: for 10,000 notes, `anyOf` of 10,000 ids walks the index with jumps. P54's bench must show the
  doc 07 §2.1 case (10,000 ideas) **not slower** than today. If it is: when the type holds more than half of `items`,
  read the table whole (the old way) for that lookup – one condition in `rowsOfType`.
- The `ListContext` shape stays, so `itemList.ts` and its tests don't change. `ItemList.vue` only changes where it
  reads.

### 4.4 Tests

- `lookups.test.ts`: `rowsOfType` returns only the type's rows, without the deleted ones.
- A new `ItemList.live.test.ts`: with the list of projects open, writing a note's assignment, a
  link between two notes and a report on an idea re-runs none of the lookups (the run counter of P54); writing a
  project's assignment re-runs the assignments lookup once.
- The *Links* column and the link filter with target types still work (`itemList.test.ts` unchanged, a component test
  for a link to an idea from a project).
- P54's bench: cases 1 and 2 before and after.

---

## 5. P57 – Live queries: slow ones throttled, search not live, pickers only when open (E4, E5, E6)

### 5.1 Slow live queries wait their turn (E4)

`local/useLive.ts`: today a change re-runs a query at once, except during a pull (bursts). Add one rule: **a query
whose last real run took longer than `SLOW_RUN` (50 ms, decision #3) is held like during a pull** and re-runs with the
next burst, at least `PULL_PAUSE` (500 ms) or twice the last burst's length later.

- In `run`: measure the real run's time (from `began` to the resolve, per subscription: `lastRunMs`). The condition
  `if (!fresh && pulling)` becomes `if (!fresh && (pulling || lastRunMs > SLOW_RUN))`. The burst machinery
  (`held`, `scheduleBurst`, `burst`) is reused as is.
- A fresh subscription (a new key, `refresh`, the first run) always reads at once, as now.
- Fast queries (an item page, a count, the outbox badge) stay immediate, so one's own edit shows at once. A slow list
  shows it up to ~0.5 s later.

Tests in `useLive.test.ts`: a query made slow (a fake delay) re-runs at most once per pause under 20 changes in a row; a
fast one re-runs on each; a slow query that becomes fast is immediate again.

### 5.2 The global search: a corpus while open, reports in a second pass (E5)

`components/GlobalSearch.vue` and `local/search.ts`:

1. **Not live.** `useLive(() => searchLocal(…))` becomes a plain async search on the query (a generation counter drops
   stale answers).
2. **A corpus while the search is open.** On the first keystroke `loadCorpus(db)` reads `items` once with `.each()`.
   It keeps per live item what `itemRank` reads – id, type, number, title, the normalised `key title description
   statusLine`, `updatedAt` – plus the persons (small since doc 18) and the report types. Typing then searches memory.
   The corpus is dropped 30 s after the box closes, and loaded again on the next search. A change while the box is open
   isn't seen until it's opened again: accepted (decision #4).
3. **Reports in a second pass.** The items and persons answer first. The reports are searched after them, only for a
   query of ≥ 3 characters, with `.each()` over `status_reports` (no 130 MB array), stopping when the next query
   arrives. Their results are added below the items as today. The ranking and the result list stay the same, the
   reports only come a moment later.

Tests in `search.test.ts`: the same results as today for the existing cases; `loadCorpus` once for several queries; a
stale answer is dropped; reports below items, after them.

### 5.3 Pickers only when open, by type (E6)

- `components/items/ItemPicker.vue` is mounted, hidden, in five edit pages (`ItemEditView`, `FieldEditView`,
  `ReportEditView`, `MilestoneEditView`, `ItemLinks`). Its `useLive` reads every item from the moment the page opens.
  Change: the query reads only while `visible` (`useLive`'s key: `visible`; hidden answers `[]`), and with `types` given
  by the `type` index (`anyOf(types)`).
- `views/maps/LibraryPanel.vue`: by the `type` index when a type filter is set. Otherwise as today, with P57.1
  throttling it.
- The rest of doc 34 §3.3 (`GateDecisionsView`, `ReportsView`, `RequestsBlock`, `proposals.ts`): reading the whole
  table is what those pages are for. P57.1 throttles them, and nothing else changes.

Tests: `ItemPicker` closed reads nothing (a spy on the store); opened with `types` reads only those; picking still
works (existing tests).

---

## 6. P58 – Deleted rows: swept from devices, the Trash emptied on its own (E7)

### 6.1 Today

A tombstone keeps the whole row on the device under `deleted: true` (`local/apply.ts` `settledRow`). It's never
removed: not after the server prunes it, and not after an admin's purge (only devices behind the horizon reset). A
device that took part in two years of deletions holds every deleted item, comment and report with its text.

### 6.2 The device's sweep

`local/sweep.ts` (new), run by the leader tab after a successful sync, at most once a day (`meta` key
`tombstonesSweptAt`, added to `MetaKey`):

- For every synced table (`tables.ts`), find the rows with `deleted === true` and `updatedAt` (the deletion's stamp)
  older than **30 days** (decision #5). Skip any row that has an outbox entry or a conflict. Remove each with the
  existing `removeTree` (its children, drafts and bytes go with it).
- Read with `.filter(r => r.deleted === true)` on each table in one pass (booleans are no IndexedDB keys), once a day,
  while the sync isn't pulling.
- **Safe**: a restore re-stamps the rows (`deleted: false`, a new seq). The pull delivers them whole, and
  `settledRow` takes a live row without a stored one. A first sync never delivers tombstones of rows the device never
  had (same rule). So the device ends in the state a fresh device would have.
- **Visible consequence**: after 30 days a map card or a link to an item in the Trash shows like an item the user
  can't see (*restricted*) instead of *deleted*. The Trash page is online and unchanged.

Tests (`sweep.test.ts`): an old tombstone goes with its children and bytes; a young one, one with a pending change and
one with a conflict stay; a restore after the sweep brings the item back with its children (with `apply.test.ts`'s
helpers); once a day.

### 6.3 The Trash emptied on its own (server, optional)

- `SyncOptions.TrashDays` (`Sync:TrashDays`, **default 0 = never**, decision #6): item, map and app batches in the
  Trash longer than that are purged.
- `TombstonePrunerTask` (hourly) calls a new `TrashService.PurgeExpiredAsync(days)`. It runs `PurgeAsync`'s steps per
  batch, with `AuditWho.System` and `ChangeSource.Admin`, at most 100 batches per run (one transaction each, under the
  counter's lock like every write), and audits `trash.purged` per batch as a manual purge does.
- The admin guide recommends 180 days for large instances. The setting appears in docs/03 §14.

Tests (a new `TrashPurgeTests` in `PGPM.Tests/Sync`): a batch older than `TrashDays` is purged with its rows and files, a younger one and a
restored one aren't; 0 purges nothing; audited as system.

---

## 7. P59 – Server under many clients (E8, E9)

### 7.1 Recent changes: read less often

- `views/home/recentChanges.ts`: `recentChangesThrottle` 10 s → **60 s** (decision #7). Today every device with the
  Dashboard open asks again after a pull, at most every 10 s. With many writers that's every 10 s per open
  Dashboard. The block's *New changes* dot shows at most a minute late.
- A server cache only if P54's `RecentChangesLoadTests` stays above 100 ms after that: `IMemoryCache` (registered
  already) by user and `take` for 30 s. Not built otherwise.

Tests: `recentChanges.test.ts` (`refetchDelay` with the new constant).

### 7.2 The live delay grows with the connections

`Sync/Live/LiveConnection.cs` line 172 waits a fixed 25 ms before a pull, so that a burst of commits is one pull. It
becomes `hub.FeedDelay`: **25 ms up to 100 connections, 100 ms up to 300, 250 ms above** (decision #8), read from
`LiveSyncHub.Count`. `LiveOptions.FeedDelayMs` (null: adaptive) lets an admin fix it.

More commits per pull, fewer pulls per commit. A delivery stays far below a second.

Tests (`LiveSyncTests`): the delay for 50, 150 and 400 connections; the option overrides. P54's 300-reader run before
and after.

---

## 8. Changes to doc 32 (E10)

Folded into doc 32 before its packages are built (decision #9):

| Doc 32 | Change |
|---|---|
| §6.2 P49, *Measure the pull* | 50,000 items of which 40,000 children (not 10,000 / 6,000). |
| §7.1 P50, *the Tasks page* | *Assigned to me* (the default) reads `assignments` by `personId`, then the tasks by `bulkGet`. *All* reads by `type`. Its list uses P56's `rowsOfType`. |
| §7.1, §8.1 progress *2 / 5*, the overdue mark | Subtasks by `where('parentItemId').anyOf(shown ids)`, never all tasks. The same for boards' card extras (milestone progress). |
| §4.1 P47, the count on the tab | `where('itemId').equals(id).count()`. Decision #7 (a count on map cards) stays off. A count column in lists, if ever, by `rowsOfType`. |
| §4.1 P47, the *Comments* tab | The newest 50, *Show earlier*. |
| §9 P52, meeting notes | The body isn't a list column. On map cards only at full detail, as notes. |
| §14 Steps | P56 before P50. |

---

## 9. Decisions to confirm

| # | Question | Recommendation |
|---|---|---|
| 1 | Compress only `/api/v1/sync`, or every JSON answer? | **Only the sync.** The only large answer, and no secrets in it (BREACH). Others can follow one by one. |
| 2 | Pages of 1,000 for first syncs only, or always? | **First sync and catch-ups with `more`.** Live pulls are small anyway. |
| 3 | When is a live query *slow*? | **50 ms** (three frames), re-run at least 500 ms apart. |
| 4 | The search's corpus doesn't see changes while the box is open | **Accept.** Reopening reloads. A search over hours-old data is fine for a box open a few seconds. |
| 5 | How long a device keeps deleted rows | **30 days.** The Trash is online, and a restore brings the rows back whole. |
| 6 | Empty the Trash on its own by default? | **No (0).** Purging can't be undone. Offered as a setting, recommended at 180 days for large instances. |
| 7 | Recent changes at most every 60 s | **Yes.** It's a Dashboard overview, not a live feed. |
| 8 | Live delay steps | **25 / 100 / 250 ms** at ≤ 100 / ≤ 300 / more connections. |
| 9 | Fold §8 into doc 32 now | **Yes**, before P46 starts. |

---

## 10. Security review

| # | Area | Risk | Handling |
|---|---|---|---|
| S-a | Compression (P55) | BREACH: a compressed answer that holds a secret and text an attacker controls leaks the secret by its size | Only `/api/v1/sync` is compressed. Its answer carries rows the viewer may read and the cursor, never a token, a CSRF value or a password. Authentication, TOTP, MCP tokens and file downloads aren't compressed. A test asserts that `/auth/*` isn't compressed. |
| S-b | Trash auto-purge (P58) | Data deleted for good without a person deciding | Off by default. Audited per batch as `trash.purged` by *system*. Within the backups' retention like a manual purge. |

The device sweep removes only rows the user had already lost (deleted). It never widens what a device holds.

---

## 11. Steps

| # | Step | Size |
|---|---|---|
| 1 | P54: the seed, the client bench, the server load variants; the baseline in doc 07 §2.4 | S |
| 2 | P55: compression, the page size, the deploy note; tests; numbers | S |
| 3 | P56: `rowsOfType`, `ItemList.vue`, `quadrants.ts`; tests; numbers (with the 10,000-ideas check) | M |
| 4 | P57: `useLive`'s slow rule, the search's corpus and second pass, `ItemPicker` and `LibraryPanel`; tests; numbers | S–M |
| 5 | P58: the device's sweep; `Sync:TrashDays` and `PurgeExpiredAsync`; tests | S |
| 6 | P59: the throttle constant, the adaptive delay; the Recent changes measurement (the cache only if needed) | S |
| 7 | Docs: 03, 07 (§2.4 complete), 06 (S entries numbered), 32 (§8), admin guide, `deploy/README.md`, release notes | S |

Steps 2–6 are independent of each other after step 1. Step 3 must land before doc 32's P50.

## Deviations

1. **P56 – `local/listLookups.ts`, not `local/lookups.ts`.** `lookups.ts` pulls in the app's stores (Pinia, the
   session); the lookups and the bench need only the database.
2. **P56 – one `equals` per item, not `anyOf`.** §4.2's `anyOf(ids)` walks a cursor row by row: at a tenth of doc
   34's scale the *Projects* list's lookups took 1,148–1,382 ms against 56–71 ms for the whole tables (§4.3 feared it).
   One `where(key).equals(id)` per item in parallel took 36 ms and is what `rowsOfType` does; §4.3's fallback became a
   fixed limit (`BY_INDEX_MAX`, 2,000 items: the table read whole and filtered), not *more than half of the items*: a
   count of every item would make the live query observe the whole `items` table again.
3. **P56 – an initiative's *Converted to*** needs its targets' types (the old `types` held every item's): its keys
   query answers the types too, merged into the list's `types`.
4. **P56 – the tests** are `local/listLookups.test.ts` (the rows, the links and types, the limit, and that a live
   query over them doesn't re-run for another type's change), not a component test `ItemList.live.test.ts`; the
   existing list tests cover the page.
5. **P57 – the slow rule's pause is capped at 5 s** (`MAX_PAUSE`): after a long stretch of back-to-back runs the pause
   (twice the burst's length) had grown to 36 s in the bench.
6. **P57 – the search's second pass reads the reports into the corpus** (without their bodies, which the search never
   read: doc 16 decision #8), rather than searching them with `.each()` per query: the reports are read once per
   opening too, and the results are the same as before.
7. **P57 – `useLive` exports `setSlowRun`** for the bench, which measures 1.1.9's behaviour with the rule off.
8. **P57 – slow is two runs over 150 ms, not one over 50 ms** (decision #3). With 50 ms, a small query on a busy
   machine was held too: the web suite, run beside the server's, caught the History's *Restore* acting on a value read
   before a change half a second old. A query is held now only when its last two runs each took longer than 150 ms –
   the large lists' whole-table reads, not a page's few rows.
9. **P58 – the automatic purge's change source is `system`**, not `admin`: no admin starts it. `purged_by` stays
   empty; the audit log names the system.
10. **P59 – no Recent changes cache.** `RecentChangesLoadTests` measured **5.8 s** per call at 500,000 rows (docs/07
    §2.4): a 30 s cache leaves every first call at that, so it wasn't built. The query needs another shape – a
    package of its own, not an easy fix. The client's 60 s throttle stands.
11. **P59 – the live feed at 300 readers stays open.** The adaptive delay cut the pulls by 24 %, but at 10 commits/s
    neither mode kept up (deliveries p95 15–20 s) while the CPU stayed low: likely the database's connection pool,
    to be confirmed (docs/07 §2.4).
