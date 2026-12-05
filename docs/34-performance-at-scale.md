# PGPM – Performance at scale: 1,000 projects with tasks, comments and meeting notes (analysis)

> Status: analysis (2026-12-05) · the easy fixes of §4 are built as [doc 35](35-performance-easy-fixes.md) (2026-12-05;
> measured: docs/07 §2.4 – *Recent changes* and 300 live readers stay open there) · the measures are ordered **easy
> first** (§4 → §6)
> Looks ahead to doc 32 (comments, tasks, boards, meeting notes) on top of today's code (1.1.9)
> Builds on [07 Performance](07-performance.md) (10,000 items, 1,000-element maps, 50 live clients), docs/03 §11
> (the sync), [18](18-persons-on-device.md) (persons on the device)

## 0. Summary

**Will it still work well?** Mostly, but not without changes. Doc 07 measured and tuned the app for **10,000 items**.
With doc 32 in heavy use, a device with broad access holds **roughly 500,000 synced rows (about 250 MB)**: tasks are
items, and comments, meeting notes and reports pile up. That is 30–50 times doc 07's case.

- **Fine as it is**: opening one map, one item page, one board, the Dashboard's own blocks, the live feed's table
  skipping, persons on the device. All of these read through an index (`mapId`, `itemId`, `personId`) and stay fast
  however much else is on the device.
- **Will get slow** – the patterns that read **whole tables** and re-read them **on every change**:
  1. **Item lists.** Each list (e.g. *Projects*) reads all assignments, shares, links, items, field values and status
     reports of **every** type, report bodies included. It reads them again on every change to any of those tables,
     e.g. a colleague ticking a task (§3.1).
  2. **The global search** reads every item, report and person on each search, and again on every change while it's
     open (§3.2).
  3. **Pickers** (*Link item*, the map's library panel) read every item live (§3.3).
  4. **Resets.** A change of a group's membership, rights, clearance or a section's access wipes the affected devices,
     which then download everything again. Some admin actions reset **every** user at once (§3.4).
  5. **First sync** of a new device: no compression, pages of 500 rows (§3.5).
- **Easy fixes first (§4)**: compress the sync, read list lookups through the index of the shown items and only when a
  column needs them, throttle slow live queries, make the search non-live, auto-empty the Trash, and seven small
  adjustments to doc 32's plan *before* it is built. Each is a day or less, and none changes the data model or the sync
  protocol.
- **Medium (§5)** and **large (§6)**: resets without a blank app and without a stampede, one shared in-memory index for
  lists, a search index, then only if measurements demand: a sync scope that leaves archived work on the server.

---

## 1. The scenario

Assumptions for a large organisation two years into heavy use, with doc 32 built. The sizes are **estimates**: the
average JSON size of a row of that kind with realistic text. They are not measurements (§7 says how to measure).

| What | Count | Rows | ~Size |
|---|---|---|---|
| Projects; ideas, leads, initiatives, notes | 1,000; 2,000 | 3,000 items | 3 MB |
| Tasks with subtasks (P50), ~40 per project | 40,000 | 40,000 items | 25 MB |
| Meeting notes (P52), ~10 per project | 10,000 | 10,000 items | 35 MB |
| Comments (P47) | ~10 per project, 1 per 2 tasks | 30,000 | 18 MB |
| Assignments (a task's assignee is one, P50) | | 45,000 | 13 MB |
| Field values (~25 per item with sections) | | 75,000 | 15 MB |
| Milestones and their DoD items | | 40,000 | 16 MB |
| Status reports (every 2 weeks, 2 years) | | 52,000 | 130 MB |
| Maps: 500 with ~200 elements | | 100,000 | 40 MB |
| Files (rows only; bytes are not synced) | | 20,000 | 8 MB |
| Shares, links, sections, persons, configuration | | ~20,000 | 5 MB |
| **Total for a user who can read everything** (admin, *Manage All*) | | **~435,000** | **~310 MB** |

A typical team member reads perhaps a tenth of it. The admin, the PMO and portfolio managers read all of it, and they
are the ones who use lists, boards and the Dashboard most.

**What grows most**: tasks multiply the `items` table by ~15 (53,000 items instead of 3,000). Status reports are the
largest single block of bytes. Every task tick, board drag and comment is a live change that every connected device
of a reader receives.

---

## 2. What stays fine

| Area | Why it scales |
|---|---|
| A map (1,000 elements at 60 fps, doc 07 §2.2) | Elements are read by `mapId`; other maps' elements cost nothing but storage. |
| An item's page, its tabs, its comments (P47), its board (P51) | By `itemId` / `parentItemId` (P49's new index). |
| Dashboard: *My items*, reports and milestones due | Read through `assignments.personId`, then `anyOf(itemIds)`. |
| Board columns | 50 cards per column, virtual scroller (doc 32 §8.1). |
| The server's pull | Skips tables with nothing new (doc 07 §1). Pages of 500. The access test is indexed. P49 keeps it indexed with `root_item_id`. |
| Applying pulled pages | `bulkGet` / `bulkPut` per table (doc 07 §2.3). Live queries are held back in bursts while pulling. |
| File bytes | Only covers, map images and embedded images are prefetched, within the 200 MB cache budget. Attachments (also meeting notes', P52) load on demand. |
| Persons | Only those the user works with (doc 18). |

---

## 3. What will get slow, and why

### 3.1 Item lists read whole tables, live

`views/items/ItemList.vue` (lines 103–170) loads these through `useLive` (Dexie `liveQuery`) for **every** list:

| Lookup | Reads | Re-runs when |
|---|---|---|
| `assignments` | all rows (45,000) | any assignment changes – every task assignee change |
| `item_shares` | all rows | any share changes |
| `item_links` | all rows | any link changes |
| `types` | every item (53,000, `.each`) | **any item changes – every task tick, board drag, title edit** |
| `field_values` (types with sections) | all rows (75,000) | any field value changes |
| `status_reports` (types with reports) | all rows **with their bodies** (52,000, ~130 MB) | any report changes |

The list's own rows use the `type` index, so they stay cheap. The lookups don't. A full-table `toArray()` makes Dexie
observe the **whole table**, so a change anywhere re-runs it. Doc 07's coalescing (`useLive`, bursts) helps **only
during a pull**. In live mode every change re-runs the query at once.

**Expected effect** (estimate; IndexedDB reads roughly 50–150k rows/s in Chromium for rows of this size): opening the
*Projects* list reads ~300,000 rows, a few seconds plus a large heap (report bodies). With colleagues ticking tasks,
the open list keeps re-reading 53,000 items, and IndexedDB and the main thread stay busy. Typing and scrolling stutter.
P50's *Tasks* page is an `ItemList` too: it gets the same lookups, at the largest table.

### 3.2 The global search reads everything, live

`local/search.ts` `searchLocal` reads all `items`, `status_reports`, `report_types` and `persons` with `toArray()` for
every query. `GlobalSearch.vue` runs it through `useLive`, so it also re-runs on every change of these tables while the
box is open. At the scenario's size that is ~100k rows and ~170 MB of text per keystroke (after the 80 ms debounce).
Doc 32 adds subtasks and meeting notes to the search.

### 3.3 Pickers and other whole-table live reads

About 95 `toArray()` calls read a whole synced table. Most of them are on small configuration tables (statuses,
sections, field definitions) and harmless. The ones on big tables:

- `components/items/ItemPicker.vue`, `views/maps/LibraryPanel.vue`, `apps/proposals/proposals.ts`: every item.
- `views/maps/quadrants.ts`: every field value and share (matrix maps).
- `views/gates/GateDecisionsView.vue`: every milestone.
- `views/reports/ReportsView.vue`: every status report.
- `views/home/RequestsBlock.vue`: every form request.

### 3.4 Resets download everything again, for many users at once

A reset (`AccessService.BumpAccessEpochAsync`) empties the device's synced stores (`clearSyncedTables`). The device
then pulls from 0. The app is nearly empty until the pull is done. Triggers:

- a group's members, rights or clearance (its members);
- a Microsoft sign-in that adds or removes an app-role group;
- a role's *grants* (its holders);
- **a section's group access** (`ConfigService`: the users whose view changes), and **deleting a group that restricted
  a section: every non-admin user** (`GroupService`).

In the scenario a reset re-downloads up to ~310 MB uncompressed per device. All affected devices start at the same
moment, because the live channel tells them at once. One admin click can mean 300 devices × 30–300 MB within a
minute: a load spike on the database, the server and the network, and minutes of an empty app for everyone.

### 3.5 First sync of a new device

- **No compression.** Neither the app (no `ResponseCompression`) nor the proxy examples in `deploy/README.md` (Caddy
  without `encode`, nginx without `gzip`) compress `/api/v1/sync`. Sync JSON compresses about 5–10×.
- **Pages of 500 rows per table** (`Sync:PageLimit`): ~435,000 rows are hundreds of round trips.
- Linear from doc 07's numbers (10,000 rows in 2.8 s), the scenario's admin needs **2 minutes or more**, and Safari,
  iOS in particular, may refuse or evict storage of this size.

### 3.6 Server

- **Live fan-out.** Every commit wakes every live connection, and each pulls (debounced by 25 ms). Doc 07: 50 clients
  at 20 commits/s cost ~2 cores. 300 connected users at 5–10 commits/s (task ticks, board drags, comments) is
  ~1,500–3,000 pulls/s. That still works, but it's the server's largest cost. The global counter lock caps writes at
  ~35–40 commits/s per instance.
- **Recent changes** (`RecentChangesReader`) groups **all** `change_log` rows of 14 days over the readable items and
  maps, on every Dashboard load. Task ticks, comments and map moves can make that hundreds of thousands of rows.
- **`change_log` grows without bound** (only map elements' History is pruned, after 90 days). Its indexes keep the
  History fast, but backups and the window queries grow with it.
- **The Trash**: deleted items and their children stay on the server **and on every device** until an admin purges
  them (`TombstonePruner` prunes only `other` batches).

---

## 4. Easy fixes (each ≤ 1 day, no data model or protocol change)

Ordered by benefit per effort.

### E1 Compress the sync responses

- **App**: `AddResponseCompression` (Brotli, gzip) for `application/json` on `/api/v1/sync`, or for the API as a
  whole. Alternatively, or as well, document `encode zstd gzip` (Caddy) and `gzip on; gzip_types application/json;`
  (nginx) in `deploy/README.md`.
- **Gain**: a first sync or reset downloads ~5–10× fewer bytes. Large on mobile and VPN connections.
- **Security note** (BREACH): compression with secrets in the same response as attacker-influenced text. The sync's
  answers carry rows, no tokens or CSRF values. Keep it off for responses that contain secrets (auth, TOTP, MCP tokens),
  i.e. enable it for the sync path only. Add an S entry to doc 06.

### E2 Larger pages for a first sync

`Sync:PageLimit` 500 → 1,000 (the allowed maximum), or let the client ask for `limit: 1000` when `since == 0`. That
halves the round trips. One line, and the server already validates `limit`.

### E3 Item lists: read lookups for the shown items, and only when needed

In `ItemList.vue`:

1. **By index, not the whole table.** Read `assignments`, `item_shares`, `field_values` and `status_reports` with
   `where('itemId').anyOf(ids)` for the ids of the list's rows. Read links with `where('fromItemId').anyOf(ids)` and
   `where('toItemId').anyOf(ids)`. Dexie then observes **only those keys**: a ticked task no longer re-runs the
   *Projects* list's lookups.
2. **`types`**: only for the other ends of the shown links (`bulkGet` of the link targets), not every item.
3. **Only when used.** Load reports and field values only while a column, filter, sort or search that uses them is
   on. The last-report and attention columns are the only users of report bodies, and they don't need the body. A
   later step (§5) could keep reports' bodies out of list reads entirely.

**Gain**: opening *Projects* reads ~1,000 items plus their own child rows instead of ~300,000 rows. Other types'
changes cost nothing. Covered by the existing `useLocalTable.perf.test.ts` bench and `itemList.test.ts`.

### E4 Throttle slow live queries outside pulls too

In `local/useLive.ts`: today a change re-runs a query at once outside a pull. Make a query whose **last run took more
than ~50 ms** wait at least `max(500 ms, 2 × its last run)` after its previous run, the rule bursts already use. Fast
queries (an item page, a count) stay immediate, so one's own edits still show at once.

**Gain**: whatever whole-table query is left can't keep a tab busy under a stream of live changes. A safety net for
everything in §3.3, at one place.

### E5 Global search: not live, items first

- Run `searchLocal` on the query only (a plain async call, or `useLive` without observing: Dexie's `liveQuery` is the
  issue). A search result that is a second old is fine.
- Search items (titles, keys, status lines) first. Search report bodies only when fewer than `limit` items were found,
  or with a *Search reports too* line, read with `.each()`, not `toArray()`, so no 130 MB array is built.

**Gain**: one read per typed query instead of one per change, and usually only the items.

### E6 Pickers by type and not live

`ItemPicker`, `LibraryPanel`: read by the `type` index for the types the picker offers, without subtasks (P49:
`parentItemId` null or not a task). Load once on open, refresh on reopen. The rest of §3.3 (`quadrants`,
`GateDecisionsView`, `ReportsView`, `RequestsBlock`): `anyOf` by the item ids or by an index where one exists, and E4
covers what remains.

### E7 Empty the Trash automatically

A setting *Trash: delete permanently after N days* (default 90, 0 = never), run by the existing `TombstonePruner`
(item, map and app batches too). That bounds the deleted rows on every device and the server. It has the same
consequences as a manual purge (the horizon rises, devices behind it reset), which the code handles today.

### E8 Recent changes: a short cache

Cache `RecentChangesReader.ListAsync`'s answer per user for 60 s (the Dashboard reloads it on every visit), and
measure the query with 500,000 rows in the window (§7). If it's too slow, limit the window to 7 days or leave map
element moves out (they're the bulk and say little on a Dashboard).

### E9 Adaptive live debounce

`LiveOptions`: the per-connection debounce 25 ms → 100–250 ms once more than ~100 connections are open. Delivery stays
well under a second, and each pull carries several commits. One condition in the hub.

### E10 Adjustments to doc 32, cheap now, expensive later

| # | Where (doc 32) | Adjustment |
|---|---|---|
| a | P50 *Tasks* page (`/tasks`) | *Assigned to me* (the default) reads `assignments.personId` → `bulkGet` of the tasks, not every task. *All* reads by `type` and is the only full read. With E3 built first, the page doesn't inherit the whole-table lookups. |
| b | P50 progress *2 / 5*, overdue mark on lists, boards, cards | Read subtasks by `where('parentItemId').anyOf(shown ids)`, never all tasks. |
| c | P47 comment counts | Count with `where('itemId').equals(id).count()` per item page. Keep decision #7 (no count on map cards or list columns) **off**, or count only for shown rows. |
| d | P47 *Comments* tab | Long threads: render the newest 50, *Show earlier*. |
| e | P49 measurement (§6.2) | Measure the pull with **50,000** items of which **40,000** children, not 10,000/6,000. That's the scenario's size. |
| f | P52 meeting notes | Keep the body out of list columns and map card excerpts at low detail (as notes do today). Attachments stay on demand. |
| g | P51 boards | The board's card extras (milestone progress, subtasks) read by `anyOf` of the board's visible card ids, as in (b). |

---

## 5. Medium measures (a package each)

### M1 Resets: keep the data, no stampede, fewer resets

1. **Re-pull into place, then sweep.** Instead of `clearSyncedTables` first: remember the reset's start, pull from 0
   over the existing rows (rows seen get a pass marker), then delete the rows not seen. The app stays usable during the
   reset. Rows the user may no longer read are gone at the end, as today. Until then they stay readable on the device
   for the minutes the pull takes. They were there before the change, so this only delays the removal, but doc 14's
   view on that must be confirmed.
2. **Spread the start.** When the live channel resets many devices at once, each waits a random 0–60 s (not the
   device whose own user triggered it).
3. **Fewer resets.**
   - Deleting a group that restricted a section resets only the users whose view of that section changes, as editing
     the section's access already does, instead of every non-admin.
   - A change that only **widens** access (a member added, a right raised) could deliver the newly visible rows by
     re-stamping them for that user. That's harder; measure first how often resets happen (`sync_clients`, the audit
     log).

### M2 One in-memory index per tab, kept current by the sync

`apply.ts` knows exactly which rows each page or live message changed. One tab-wide store keeps a few maps current:
item id → type, title, key, parent; assignments by item and by person; children by parent. It loads once and is patched
by the change sets (table + ids), instead of every view re-reading tables. Lists, pickers, boards, the search and
the Dashboard read from it. With E3 done, this is the step that makes 100,000 items feel like 1,000.

### M3 A search index

An inverted index (e.g. MiniSearch, or own normalised word → ids maps) built from M2's store in the background and
patched by changes. Searching subtasks and meeting notes then costs the same as items today.

### M4 Do the sync's work in a worker

Move `applyChanges` (JSON parse of large pages and the IndexedDB writes) into a dedicated worker. The main thread then
stays free during first syncs and resets. Dexie works in workers. Check that the tabs' `liveQuery` hears the worker's
writes, as it hears other tabs'. Doc 07's burst coalescing (`setLivePulling`) moves along.

---

## 6. Large measures (only if §7's measurements demand them)

### L1 Sync scope: archived work stays on the server

The big lever: the device holds what is **active**, not two years of history.

- Items **closed** (a closed status, or tasks done) for more than N months (setting, e.g. 12), with their children,
  comments, reports and field values, are no longer synced. They're found and opened **online**: this needs a read
  endpoint for an item and its rows, which the UI lacks today (MCP's `get_item` and `search` read them on the server
  already). A *Keep offline* pin per item or user brings them back.
- Status reports and meeting notes older than N months, also of active items: the newest K per item stay on the device,
  older ones online only.
- Server: `Visible` gains the age rule. Rows ageing out create no change, so devices drop them in a local daily
  cleanup by the same rule.
- This changes the promise *everything you can read works offline*. It's a product decision and needs its own plan
  (doc 14's view on online-only reads, the History, apps' datasets, the AI's tools).

In the scenario this cuts the device's data to perhaps a third.

### L2 Maps on demand

Elements of maps not opened for N days are fetched when opened (online). Pinned and recently opened maps stay offline.
The same mechanism as L1, for the second-largest table.

### L3 Server scale-out and history

- More than one instance: `LISTEN/NOTIFY` for the live feed (docs/03 §11.6 has it planned).
- `change_log`: partition by month, an optional retention (e.g. 3 years) for rows of items no longer existing.

---

## 7. Measure before and after

The existing harnesses only need a larger seed:

| What | Where | Target |
|---|---|---|
| The scenario's rows (§1) as a seed: 1,000 projects, 40,000 tasks, 30,000 comments, 52,000 reports, 100,000 map elements | a new `tools/seed-scale` script, or `PGPM.Tests` load fixtures | – |
| *Projects* list open: first answer; re-runs while another user ticks 2 tasks/s | `useLocalTable.perf.test.ts` (bench) and `e2e/perf.spec.ts` | < 300 ms; no re-run of the lookups for task changes |
| Global search: one word, all types | bench | < 100 ms |
| First sync of the admin, compressed | `e2e/perf.spec.ts` | bytes and time; usable (*Live*) < 60 s |
| A reset of 100 devices at once | `LiveLoadTests` variant | server CPU, database time, time until each is *Live* |
| Recent changes with 500,000 rows in 14 days | `RecentChangesReader` load test | < 100 ms |
| Live feed: 300 connections, 10 commits/s | `LiveLoadTests` (`PGPM_LOAD_READERS=300`) | p95 delivery < 500 ms |

Do E1–E6 and E10 together with doc 32's P46 (no user-visible change, a good moment). E3 and E10 (a, b) **before** P50:
the *Tasks* page and its 40,000 rows otherwise inherit the whole-table lookups on day one.
