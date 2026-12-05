# PGPM – Performance (release 1.0)

> Status: v1.2 (2026-11-29) · phase 7 hardening, track H1; §2.3's list during a first sync: follow-up after H2; the 1.x
> packages: roles in the pull (§1.1, P6), persons in the first sync (§1.2, P9), guards (§3); the second round's menus by
> access (§3, doc 20 P11); a device at doc 34's scale (§2.4, doc 35 P54–P57)
> Targets: [05 Build plan](05-build-plan.md) §3 phase 7 (10,000 items in lists, 1,000-element maps, 50 concurrent live
> clients on one instance), §7 spikes S1/S2 · implementation: [03](03-implementation-reference.md) §11.6, §12.3, §13.1

## 0. Summary

| What | Before | After | How measured |
|---|---|---|---|
| 50 live clients, 5 others pushing 20 notes/s: delivery latency p50 / p95 | 1,992 / 8,073 ms | **77 / 101 ms** | §1, `LiveLoadTests` |
| 〃 at 5 notes/s: p50 / p95, server+clients CPU | 129 / 156 ms, 164 % of a core | **64 / 74 ms, 67 %** | §1 |
| Table reads per pull (live feed after a commit) | 26.1 | **1.9** | §1, `SyncReader.Counters` |
| Item list, 10,000 ideas: default sort (newest change) | 232 ms | **16 ms** | §2.1, `useLocalTable.perf.test.ts` |
| 〃 sort by title / by status then date / search one word | 168 / 202 / 70 ms | **12 / 15 / 11 ms** | §2.1 |
| First sync, ~10,000 rows (the admin of the used e2e stack) | 12.2 s | **2.8 s** | §2.3 |
| First sync of 10,000 notes with the notes list open, until it counts them | 11.3–12.8 s | **3.3–4.6 s** | §2.3, `e2e/perf.spec.ts` |
| 1,000-element map, real app: pan and zoom | spike S2 (playground): 60 fps, throttled zooms 43–54 fps | **60 fps in every phase**; 4× throttled 55–60 fps | §2.2, `e2e/perf.spec.ts` |
| First sync of 10,000 shared notes, roles that grant access in the pull (P6) | 1,018–1,438 ms (without the roles term) | 1,036–1,433 ms (ratio 1.00–1.03) | §1.1, `ProjectOwnerLoadTests` |
| A teammate's first sync, 5,000 persons in the tenant (P9): persons delivered | 5,006 (the whole directory, 3.1 MB more) | **502**; the sync 4.2 MB in 215 ms | §1.2, `PersonsPullLoadTests` |
| Doc 34's device (43,000 items, ~200,000 rows): the *Projects* list open while 50 tasks are ticked (doc 35) | 100 re-runs, 15–18 s of queries | **none** | §2.4, `scale.perf.test.ts` |
| 〃 the global search, per keystroke | 580–700 ms | **12 ms** (after one read of ~0.6 s when it opens) | §2.4 |

## 1. Server: the live feed under load

**Setup.** `PGPM.Tests/Sync/LiveLoadTests.cs` (MSTest category `Load`, skipped unless `PGPM_LOAD=1`): one `TestApp`
(in-process TestServer, the real live hub and sync), PostgreSQL 18 from `tools/test-db.sh` (podman, `fsync=off`), 50
reader users in one group, each with one live WebSocket after a first HTTP sync; 5 writer users push notes, each insert
with its share to the group in one batch, at a fixed rate. Latency = from sending the push to a reader receiving the row
in a `changes` message (every reader acks every message). CPU = the test process (server **and** the 55 clients), as a
share of one core. Apple-silicon Mac, 14 cores.

```
PGPM_LOAD=1 [PGPM_LOAD_RATE=20] [PGPM_LOAD_PUSHES=200] [PGPM_LOAD_READERS=50] [PGPM_LOAD_BASELINE=1] \
  dotnet test --project PGPM.Tests/PGPM.Tests.csproj --filter TestCategory=Load --output detailed
```

**Finding.** Every commit wakes every live connection (`ChangeFeed.Publish`), and each connection's pull queried all 26
synced tables plus the evictions, in its own snapshot – 50 × 27 queries per commit, nearly all of them answering
nothing. At 20 commits/s the database was busy with those empty reads, so the pushes themselves queued (p50 1.9 s) and
deliveries fell seconds behind.

**Fix** (docs/03 §11.6, §15 #80): the pull first reads the head, the tombstone horizon and every table's highest seq in
one statement (`SELECT max(seq)` is an index lookup on the unique seq index of each table) and leaves out the tables –
and the evictions – without anything above the cursor. In the pull's own REPEATABLE READ snapshot, so the answer is
exactly the same; `SyncReaderTests` compares both ways from every cursor of a history with inserts, patches, a
re-stamp, an eviction, a delete and full pages. Coalescing was already there (a 25 ms debounce per connection, and at
most one unacknowledged batch): 10,000 deliveries took 8,163 pulls.

| 50 readers, 5 writers | pushes | delivery p50 / p95 / p99 / max (ms) | push p50 / p95 (ms) | CPU | table reads / pull |
|---|---|---|---|---|---|
| baseline, 20/s | 200 | 1,992 / 8,073 / 10,684 / 12,751 | 1,894 / 7,948 | 308 % | 26.1 |
| **skipping, 20/s** | 200 | **77 / 101 / 125 / 190** | **30 / 50** | 208 % | **1.9** |
| baseline, 5/s | 100 | 129 / 156 / 238 / 348 | 12 / 16 | 164 % | 26.1 |
| **skipping, 5/s** | 100 | **64 / 74 / 86 / 178** | 14 / 18 | **67 %** | **2.0** |
| skipping, 50/s | 500 | 819 / 4,638 / 7,013 / 8,370 | 831 / 4,653 | 274 % | 1.8 |

Of the ~65 ms at low load, 25 ms are the debounce, ~15 ms the push, the rest the pull and the WebSocket. **Limit**: all
writes take the global counter's lock (docs/03 §11.5), one at a time; with 50 live readers on this machine about 35–40
commits/s are sustained, beyond that pushes queue (the 50/s row). A team of 50 people editing by hand stays far below
(the e2e co-editing measures 200–300 ms end to end between two browsers). Scale-out remains `LISTEN/NOTIFY` (§11.6).

Not changed, for later if the numbers ever require it: the per-pull `ItemAccessAsync` (two queries for the computed
`access` of delivered items), one pull per connection even for users of the same groups (a shared page would need
per-user visibility anyway), the debounce of 25 ms.

### 1.1 Roles in the pull (P6, doc 15 §6)

Project owners ([15](15-project-owners.md)) add an access path: an item is readable through an assignment of the user's
person with a role that grants access. `Readable` gains `OR id IN (the person's items through a granting role)` – an
uncorrelated set the database reads once per query – and, for deleted items only, an `EXISTS` on the assignments deleted
with them; `ItemAccessAsync` reads the groups' shares and the person's role grants in one `UNION ALL`, so a pull makes
no more queries than before. The baseline is the same code for a user without a person, which leaves the roles term out
(`PGPM_LOAD_UNLINKED=1` for the live feed). Measured on the machine of §1 while other jobs kept it at a load average of
11–13 (of 14 cores), so single runs vary more than the variants do.

| What | without the roles term | with it | How measured |
|---|---|---|---|
| First sync, 10,000 shared notes (100 of them also through a report role), median of 5 | 1,018–1,438 ms | 1,036–1,433 ms (ratio 1.00–1.03) | `ProjectOwnerLoadTests` |
| A pull's page: 500 items and their access, median of 200 | 3.5–7.4 ms | 3.8–6.6 ms (ratio 0.90–1.08) | 〃 |
| Live feed, 5/s, 4 runs each: delivery p50 / p95 | 68–83 / 85–105 ms | 72–80 / 88–228 ms (one run's p95 228) | `LiveLoadTests` |
| 〃 CPU (server and clients) | 71–78 % | 72–80 % | 〃 |

Within the 10 % of doc 15 §6. Two first attempts cost more and were dropped: the roles term as a correlated `EXISTS`
(first sync +9 %), and the roles folded into `ItemAccessAsync`'s items query as a collection (a page +12 %, for the
baseline too). At 20 commits/s – near the knee of §1 on a loaded machine – both variants scattered (p50 93–193 ms
without, 97–892 ms with, the pushes themselves queuing); that row wants a run on an idle machine.

```
PGPM_LOAD=1 dotnet test --project PGPM.Tests/PGPM.Tests.csproj --filter "FullyQualifiedName~ProjectOwnerLoadTests" --output detailed
PGPM_LOAD=1 PGPM_LOAD_RATE=5 PGPM_LOAD_PUSHES=100 [PGPM_LOAD_UNLINKED=1] dotnet test --project PGPM.Tests/PGPM.Tests.csproj \
  --filter "FullyQualifiedName~LiveLoadTests" --output detailed
```

### 1.2 Persons in the first sync (P9, doc 18 §8)

Since persons on the device ([18](18-persons-on-device.md)) a device receives only the persons a `person_refs` row makes
visible to its user (docs/02 §5), not the whole directory. `PersonRefs.Visible` is three `EXISTS`, one per reason (own,
item, map), each an index probe by person; one `EXISTS` with the three reasons OR-ed made PostgreSQL hash every
readable item first. The persons' page of the pull and the reconcile run with `SET LOCAL jit = off`: for a directory of
thousands the planner's estimate passed `jit_above_cost`, and compiling took longer than the query.

**Setup.** `PGPM.Tests/Sync/PersonsPullLoadTests.cs` (category `Load`): 5,000 directory persons, 2,000 notes shared
with a team, 500 of them with a person assigned; a teammate's first sync in pages of 500. In the browser,
`e2e/persons-on-device.spec.ts` with 5,000 manual persons in the tenant (the e2e stack has no Microsoft Graph).

| What | Measured |
|---|---|
| The teammate's first sync | 4.2 MB in 215 ms, with 502 persons (the whole directory would have added 4,504 persons and 3.1 MB) |
| The persons' part of that pull | 11 ms for its 502 rows (a plain page-through of all 5,006 rows: 14 ms), about 5 % of the pull; with JIT 68 ms |
| A fresh device in the browser, 5,000 persons in the tenant | *Live* after 1.7 s, 4 persons stored instead of 5,000 (its user's own, the note's owner, the assigned person, the owners of the seeded map templates) |

Within doc 18 §8's 10 % of the pull.

```
PGPM_LOAD=1 dotnet test --project PGPM.Tests/PGPM.Tests.csproj --filter "FullyQualifiedName~PersonsPullLoadTests" --output detailed
```

## 2. Client

### 2.1 Lists with 10,000 items

**Setup.** `PGPM.WebUI/src/composables/useLocalTable.perf.test.ts` (`tools/npm.sh run bench`; skipped by `npm test`):
10,000 ideas with titles, descriptions, statuses, owners, timestamps; the list's real text, filter and sort functions
(`views/items/itemList.ts`) through `matchRows`, the work `useLocalTable` does on every change of data, search, filter or
sort. Each case is warmed up three times, then the median of 20 runs (Node 24 in the node container, jsdom).

| Case (10,000 ideas) | before (ms) | after (ms) |
|---|---|---|
| no search, newest change first (the default) | 232 | 16 |
| search one word (2,667 hits) | 70 | 11 |
| search two words, one with a diacritic | 40 | 10 |
| sort by title | 168 | 12 |
| filter two statuses, closed hidden | 51 | 5 |
| sort by status, then newest change | 202 | 15 |

**Hot spots and fixes** (shared code, `composables/useLocalTable.ts`, docs/03 §15 #84):

1. `compareValues` called `localeCompare(…, undefined, { numeric, sensitivity })` – a new collator per comparison,
   ~140,000 comparisons per sort. Now one `Intl.Collator` with the same options (identical order).
2. The sort read each row's sort value twice per comparison (a person's name, a score, a status lookup); now once per row
   and sort (`matchRows`).
3. The search normalised a row's text once **per word**, and again on every keystroke; now once per row, and
   `normalise()` remembers the texts it saw last (bounded to 8 M characters).

Spike S1's question – Dexie `liveQuery` plus Vue with 10,000 items – is answered by the same numbers: the list's
computation is now well below a frame's budget; the remaining cost is IndexedDB's read on a change (outside these
numbers) and rendering one page (50–200 rows) of the DataTable.

### 2.2 A 1,000-element map in the real app

**Setup.** `PGPM.WebUI/e2e/perf.spec.ts` (`E2E_PERF=1 tools/e2e.sh perf.spec.ts`; skipped otherwise): spike S2's stress
map (600 item cards of 300 notes, 300 rectangles, ellipses and texts, 100 connected lines on a 40-column grid) pushed
through the sync by its user, opened at `/maps/{id}` after the normal sign-in and first sync, then panned with the
middle button and zoomed with the wheel – real input events – while a `requestAnimationFrame` loop records every frame.
Production build in the e2e stack, headless Chromium of the Playwright image in a Linux container on an Apple-silicon
Mac (software raster, 1440 × 900) – the spike's environment, but the real app instead of the playground.

The map opens fitted (about 12 %, every card in LOD); the wheel zooms 1.2× per notch, a notch every 50 ms (so a zoom
phase's frames include the idle ones between notches – its *max* is the one to read); pans are 2 × 120 pointer moves.

| Phase | fps | p50 / p95 / max (ms) | 4× CPU throttling: fps, max (ms) | zoom, drawn |
|---|---|---|---|---|
| pan the whole map (opening view, LOD) | 60 | 16.7 / 16.7 / 16.8 | 59.5, 50 | 0.12, 1,000 |
| zoom in to about 50 % (crosses LOD), 8 notches | 60 | 16.7 / 16.7 / 16.8 | 59.3, 33 | 0.51 |
| pan at about 50 % (full detail, culled) | 60 | 16.7 / 16.8 / 16.8 | 58.6, 50 | 0.51, 326 |
| zoom in to about 100 %, 4 notches | 60 | 16.7 / 16.8 / 16.8 | 60, 17 | 1.06 |
| pan at about 100 % | 60 | 16.7 / 16.7 / 16.8 | 60, 17 | 1.06, 99 |
| zoom out to the whole map, 12 notches | 60 | 16.7 / 16.8 / 16.8 | 55, 67 | 0.12, 1,000 |

**Compared with spike S2** (the playground, the view set from `requestAnimationFrame`): the real app – with the sync,
the side panel's stores, the live channel and the production build – holds the same 60 fps cap in every phase; with
4× throttling only single frames miss it (the culling region renewed, the LOD threshold crossed: up to 67 ms, the spike
saw up to 150 ms), where the spike's throttled zooms ran at 43–54 fps. No change was needed; the guard in the spec fails
when a phase's p95 exceeds 100 ms.

### 2.3 The first sync of 10,000 items

**Setup.** `e2e/perf.spec.ts` (second test): one user pushes 10,000 notes, each shared with the team (20,000 rows, 49 s
through the sync at 200 mutations per request); a teammate signs in for the first time at `/notes`; then a search is
typed into the list and cleared. Same environment as §2.2.

**Hot spot found and fixed** (shared code, `local/apply.ts`, docs/03 §15 #84): a pull page was applied row by row – a
read of the stored row, a query of the outbox for that row, a write – about 3 IndexedDB requests per row, one after the
other. Now per table of the page: one `bulkGet`, one outbox query for the table, one `bulkPut` (the same rebase of
pending entries; `apply.test.ts`, `sync.test.ts` unchanged and green). The admin's first sync of the used e2e stack
(1,546 items, 5,087 map elements, their shares and children – about 10,000 rows) went from **12.2 s to 2.8 s**.

| 10,000 notes, a teammate's first sign-in (H1, before the follow-up below) | time |
|---|---|
| landing on `/maps`: until the indicator says *Live* | 2.2 s |
| then `/notes` until it counts 10,000 | 1.0 s |
| landing on `/notes` (the list open while the pages arrive): until it counts 10,000 | 11.8 s |
| search "chatbot" (2,000 hits, the 250 ms debounce included) / cleared | 0.33 s / 0.34 s |

**Fixed** (phase 7 follow-up, shared code `local/useLive.ts`, docs/03 §12.10, §15 #89). A list open during a large
first sync re-read all its rows after every page's transaction (Dexie `liveQuery` via `useLive`), and those reads
queued the next page's write. Instrumenting the notes list showed three heavy queries, not one: its rows, the type of
every item (`types`) and every share (`item_shares`) – 10,000 rows each, each re-running on its own. Now, while the
engine pulls (`status.syncing`, in every tab: boot.ts hands it to `setLivePulling`), a change only holds a live query
back; the held ones re-run **together, in bursts**, when the last burst has been over for **500 ms** (or for twice its
length, if longer – a burst's end taken after the task its answers render in), and **once right after the pull**.
Between bursts the pull's pages are written without waiting. Outside a pull every change re-runs a query at once, as
before. Dexie still calls the query on a change: `useLive` then reads nothing (it hands over the last run's result if
Dexie dropped it for a change during that run, so the count still grows) and subscribes anew with the burst – one real
run that observes again. Every list benefits (all of them read through `useLive`), so do the detail pages and the
sync indicator's counts.

| 10,000 notes, a teammate's first sign-in (`e2e/perf.spec.ts`, runs of the same session) | before | after |
|---|---|---|
| landing on `/notes` (the list open while the pages arrive): until it counts 10,000 | 12.8 / 12.1 / 11.3 s (H1: 11.8 s) | **4.6 / 3.3 s** |
| another teammate, the list closed: landing on `/maps` until *Live*, then `/notes` until it counts 10,000 | 1.8 + 0.9 / 1.7 + 0.8 s | 2.2 + 0.9 / 1.6 + 0.8 s |

Before and after alternated on the same machine (other test runs active on it, so single runs vary by a second or
two). The spec measures both cases now: the list-closed teammate signs in after the list-open one (warm server caches –
the comparison favours the closed case), so an open list now costs about a second over landing elsewhere, instead of
nine. A first version that spaced each query's re-runs on its own (500 ms after its last one) gained little – 11.3 and
7.1 s: the three heavy queries took turns and kept IndexedDB busy nearly all the pull (an instrumented run: 30 runs
adding up to 6.3 s of query time in a 6.3 s pull); bursts leave the pauses free for the pages.

In the bench (`tools/npm.sh run bench`: the 10,000 ideas and a share each applied in pages of 500 rows per table, one
transaction each as the engine does, into fake-indexeddb, with the list's three heavy queries; median of three):

| First sync of 10,000 ideas | list closed | list open, before | list open, after |
|---|---|---|---|
| no time between the pages: until the list counts all; the queries' runs | 229 ms; 3 | 1,874 ms; 66 | **365 ms; 6** |
| 50 ms per request: until the list counts all; the queries' runs | 1,224 ms; 3 | 1,992 ms; 66 | **1,496 ms; 12** |

(fake-indexeddb reads 10,000 rows faster than a browser's IndexedDB, which is why the real app gains more.)
`src/local/useLive.test.ts` counts the re-runs of a 16-page pull (bursts at least 500 ms apart and one after it; a run
per page without the coalescing) and checks that the held queries run together.

### 2.4 A device at doc 34's scale (doc 35)

**Setup.** `PGPM.WebUI/src/local/scale.perf.test.ts` (`tools/npm.sh run bench`, `PGPM_SCALE` to shrink it; skipped by
`npm test`), seeded by `src/test/scaleSeed.ts`: 1,000 projects, 2,000 ideas, 40,000 notes standing in for tasks
(P50 isn't built: what matters is many rows of another type in `items`), 45,000 assignments, 6,000 shares, 8,000
links, 75,000 field values, 26,000 status reports with ~2 KB bodies – written straight into fake-indexeddb (Node 24 in
the node container, as §2.1). Fake-indexeddb reads slower per request and faster per row than a browser; the
comparison is what counts. Two runs each.

| Case | 1.1.9 | doc 35 |
|---|---|---|
| The *Projects* list's lookups, first answer (median of 5) | 572–585 ms, 204,000 rows (every assignment, share, link, item, field value and report) | **520–529 ms, 29,440 rows** (the projects' own, by index); with the *Last report* column 625–670 ms, 38,440 rows |
| The list open while 50 tasks are ticked (a note's title and its assignment, 20 ms apart) | 100 re-runs, 15.0–18.1 s of queries in 16.9–19.8 s | **0 re-runs** (by index); whole tables with only the slow rule (two runs over 150 ms): 52 re-runs, 1.4 s |
| The global search, 7 queries typed (`w` … `website relaunch`) | 580–704 ms per query (every item, report and person read each time) | the corpus: items after 329–370 ms, reports after 526–593 ms, then **11.7–12.2 ms per keystroke** |

**What changed** (docs/03 §12.15, doc 35 §4–§5):

1. The list's lookups read the projects' rows by index (`local/listLookups.ts`), so a live query observes only those
   keys. A first version used Dexie's `anyOf`, which walks a cursor row by row: **1,148–1,382 ms** at a tenth of the
   scale against 56–71 ms for the whole tables. One `equals` per item in parallel (a `getAll` of a key range each)
   took 36 ms there – the version built; above 2,000 items of a type the table is read whole.
2. `useLive` holds a query whose last two runs each took more than 150 ms like during a pull (§2.3's bursts); a burst's pause
   is at most 5 s (a long stretch of back-to-back runs had made it 36 s).
3. The search reads its corpus once when it opens; the reports come second, without their bodies.

§2.1's bench is unaffected (its cases run `matchRows` on rows in memory): 5–19 ms in the same runs.

**Server at that scale** (doc 35 P54, P59; the machine of §1):

| What | Measured | How |
|---|---|---|
| *Recent changes* with 500,000 `change_log` rows in its 14 days over 3,000 readable items | **5.8 s per call** (median of 5: 5,756 ms for 5 lines, 5,862 ms for 20) – far above the 100 ms aimed at | `RecentChangesLoadTests` (`PGPM_LOAD=1`) |
| Live feed, 300 readers, 10 commits/s, 25 ms delay / adaptive (100 ms at 300) | 22,232 / 19,842 of 60,000 deliveries; delivery p50 2.8 / 4.0 s, p95 14.5 / 19.8 s; push p50 3.4 / 4.8 s; 10,840 / 8,259 pulls (−24 %); CPU 35 / 29 % of a core | `LiveLoadTests` (`PGPM_LOAD_READERS=300 PGPM_LOAD_RATE=10`) |

Both are **open**. *Recent changes* groups every row of the window per request; a cache can't help the first call, the
query needs another shape (e.g. a per-object summary kept as changes come). The live feed at 300 readers doesn't keep
up in either mode while the CPU stays low – the pushes queue, which points at the database (each pull is a query on a
pooled connection; Npgsql's default pool is 100), not yet confirmed; the in-process harness (all 300 clients in the
test process) may add to it. Fewer pulls per commit (the adaptive delay) is right, but not enough. 50 readers stay as
in §1.

## 3. What was checked and left

- **Re-stamp on sharing a large map** (docs/05 §6): one `UPDATE … FROM unnest()` per table of the subtree, inside the
  write unit; a 1,000-element map re-stamps in one statement per table (unchanged).
- **Pull pages** stay at 500 rows per table (`Sync:PageLimit`); a first sync of 10,000 items is ~20 pages per table that
  has them, now without the empty tables' queries.
- For H2 (views, not changed here): the item list renders the page's rows with PrimeVue's DataTable; with 200 rows per
  page and many dynamic columns this, not the computation, is the larger cost of a keystroke.
- **Guards of the 1.x packages** (end-to-end checks, their numbers not kept here): with 2,000 groups the *Share* dialog
  opens in under 200 ms (`e2e/groups.spec.ts`, doc 12 §7); offline, a map with 50 videos opens within 10 % (and one
  frame, and 1 ms per video for its overlay on slower machines such as CI's runners) of the same map with 50 images, median of four opens each, and nothing is requested for the videos while it
  opens (`e2e/map-media.spec.ts`, doc 13 §2.3).
- **Menus by access** (doc 20 P11, *Deviations – P11* #2; not measured): the drawer asks the device *whether* it holds
  something, not how much – per item type the first live item through `items`' `type` index, the first map that isn't
  a template, and only without a *Create* right the first item or map with *manage*. Each query stops at its first row,
  so nothing walks every item on a change (`useNavPresence`, docs/03 §12.14).
