# PGPM – Storage for apps: shared and per user (plan)

> Status: built (2026-12-04), packages **P39–P40**; S1–S6 as recommended (§10), with the *Deviations* at the end (§13) ·
> wishes W46–W48 (§1)
> Builds on: apps (doc 25: the sandbox §5.1, the run model §5.2, the datasets §5.5, `apps` and `app_shares` §7.1, apps
> that write §8), the sync (`SyncTable`, `SyncWriter`, `DuplicateMerge`, docs/03 §11), `user_settings` (docs/02 §13),
> clearance (doc 14), the Trash
> Changes when built: [01](01-functional-overview.md) §20 *Apps* · [02](02-data-model.md) § *Apps* (`app_records`) ·
> [03](03-implementation-reference.md) *Sandbox and apps*, §11 · [06](06-security-review.md) · [25](25-apps.md) §5.3,
> §5.5 · user guide · admin guide

## 1. The wishes

As written on 2026-12-04, numbered on from doc 25.

| # | Wish | Package |
|---|---|---|
| W46 | An app has a **storage of its own that all its users share** (global). | **P39** |
| W47 | An app has a **storage per user**. | **P39** |
| W48 | Simple objects are stored **as JSON, or in something more performant**. | P39 (§3, S1) |

| Package | Size | Depends on |
|---|---|---|
| P39 Storage: the table, its sync, the device's store, `pgpm.shared` / `pgpm.mine` | M | P33, P34 |
| P40 Storage on the page, in the code view and for the AI | S | P39, P35 |

---

## 2. Today

- **An app keeps almost nothing.** It reads the datasets (doc 25 §5.5) and returns a screen. What it may keep:
  - **`keep` values**: up to 16 KiB of JSON (`KEPT_BYTES`), per user, carried from one good run to the next;
  - **input values**, per user.

  Both are kept in **one** `user_settings` row `app:<id>` (`apps/deviceStores.ts`, `UserSettingsValuesStore`). The
  row is synced, at most 64 KiB (`UserSettingsTable.MaxValueLength`), and rewritten whole on every change. It is screen
  state, not data.
- **Nothing is shared between users of an app.** A shared app shows each user their own data, never the author's (doc 25
  §3). An app that wants a poll, a checklist, team notes or a ranking that everybody sees has nowhere to put it, unless
  it writes PGPM objects (P34), which need *Apps that write* and aren't made for this.
- **The engine is synchronous.** QuickJS can't wait for a promise from the page. `pgpm.ai` waits in a synchronous XHR
  from the worker (`sandbox/ai.ts`). Everything else goes in on stdin before the run and comes out in the answer after
  it: the datasets, the inputs, `keep`, the proposals, the files.
- **The sync already has what storage needs** (`Sync/SyncTable.cs`):
  - rows with `rev`, `seq` and soft delete;
  - patches with `old`/`new` per key and conflicts per key;
  - `SamePair` with `DuplicateMerge.PatchFromNull` (may conflict) or `PatchOverwrite` (the later write wins, as for
    `user_settings`);
  - `Parents` with eviction and the Trash;
  - `Visible(viewer)` filtering.

---

## 3. The design on one page

```
 Browser                                                     Server
┌───────────────────────────────────────────────┐
│ Worker → QuickJS                               │
│   pgpm.shared('votes').add({choice: 'B'})      │
│   pgpm.mine('prefs').set('sort', 'due')        │
│       reads: a snapshot handed in on stdin     │
│       writes: collected, returned in the answer│
└───────────┬───────────────────────────────────┘
            │ the run ended ok → all its writes
            ▼ (one outbox Batch, offline too)
   IndexedDB app_records ──── sync ────►  app_records (Postgres, value jsonb)
   (shared rows of apps on the device,     visible: shared rows of apps the viewer can use,
    the user's own rows)                   own rows of the viewer
```

- **One row per entry.** An entry is a *collection*, a *key* and a JSON *value*. Shared entries have no user; per-user
  entries name their user. This makes storage fast where it counts:
  - a change syncs one entry, not a blob;
  - two users changing different entries never conflict;
  - the device and the server read an app's entries through an index.

  It is not a single JSON document per app (S1).
- **Reads come from a snapshot, writes are collected.** As with the datasets, the page hands in the app's storage on
  stdin, built from IndexedDB and cached until it changes. A run reads its own writes at once. Its writes come back in
  the answer and are applied only if the run ended ok, all together, through the outbox. A failed run changes nothing.
  This works offline and needs nothing new from the sandbox.
- **Shared entries are written in presses, own entries in any good run** (S3, after doc 25's D-N1). Opening an app never
  changes what other users see.
- **Shared storage is a new way for data to pass between users.** Without a guard, the code could copy what one user
  sees into what everyone sees. Writing shared entries from an app that reads PGPM data therefore needs the trust of
  *Apps that write* (S2, §6).

---

## 4. P39 – Storage

### 4.1 Data model

**`app_records` [S]**:

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | v7, from the client |
| `app_id` | uuid → apps | parent; deleted, restored and evicted with the app |
| `user_id` | uuid → users, null | **null: shared**; else the entry belongs to this user |
| `collection` | text | 1–64, `[a-z0-9_-]` |
| `key` | text | 1–200 |
| `value` | jsonb | any JSON value, at most 64 KiB as text |
| `created_by`, `updated_by` | uuid → users | server-owned: who wrote it (shown for shared entries) |
| `app_version` | int | server-owned: the app's version that last wrote it |
| + synced-row columns (`rev`, `seq`, `deleted`, `created_at`, `updated_at`) | | |

- **Unique** `(app_id, user_id, collection, key)` among rows not deleted, with `NULLS NOT DISTINCT`. Index
  `(app_id, user_id, collection)`.
- **No History** (as `user_settings`). A shared entry shows its last writer and time; the app's History shows nothing
  of its storage.
- **`SamePair`** is the unique key. Two devices that create the same key offline are merged:
  - shared entries: `PatchFromNull`, which may conflict (§4.5);
  - own entries: `PatchOverwrite`, where the later write wins, as for `user_settings`.
- **Not versioned.** Restoring a version of the app's code leaves its storage alone. A *Duplicate* starts empty. Apps
  in packages (P38b) bring no storage.

**`AppRecordsTable`** (`Apps/AppTables.cs`):

| | Rule |
|---|---|
| `Visible` | shared rows of `access.ReadableApps(viewer)`; own rows (`user_id = me`) of the same apps |
| Insert, patch | *Use* access to the app; a shared row is also checked against §6; own rows only as their user (`PrepareInsert` sets `user_id` from the mutation's scope, never another user's) |
| Delete | own rows: their user. Shared rows: the app's *Use* (a delete written by the code, §5) or *Manage* (the storage drawer, §7.1) |
| Patchable | `value` only |
| Limits | §4.4, checked in the same unit |

The client's `tables.ts` adds `app_records` with `parents: [{ table: 'apps', key: 'appId' }]`, `writes: 'all'`, indexes
`appId`, `[appId+userId+collection]`, and a Dexie version bump. Losing an app evicts its entries with it. The server
keeps a user's own entries, so they come back if the user regains the app.

### 4.2 On the device

`apps/storage.ts`, next to `deviceStores.ts`:

- **`StorageSnapshot`**: built per app from IndexedDB:
  - `{ shared: {<collection>: [{key, value, rev, by, at}]}, mine: {…} }`;
  - kept as a JSON string, keyed by the change counter of `app_records` for this app, as the datasets are (`local/appData.ts`, doc 25 §5.5);
  - a run that changes nothing re-uses it.
- **`applyWrites(appId, writes)`**: the answer's writes, checked again against the limits (§4.4), written to IndexedDB
  and the outbox as **one `Batch`**, with the `Via {app, version}` of doc 25 §8.3.
  - Each patch carries what the run read as `old`. A shared entry changed since is a conflict (§4.5), never silently
    overwritten.
- **The `data` trigger** (doc 25 §5.2) watches `app_records` for the app. Changes that this device's own runs wrote are
  not data changes: an app that writes its storage on every run must not run itself in a loop.

### 4.3 In the sandbox: `pgpm.shared` and `pgpm.mine`

Pure JavaScript in the driver over the snapshot handed in, frozen like the helpers:

```js
const votes = pgpm.shared('votes')     // a collection all users of the app share
const prefs = pgpm.mine('prefs')       // a collection only this user has (in this app)

votes.add({ choice: 'B', at: pgpm.now })      // a new entry with a new key (v7): never conflicts; → key
votes.set('question', { text: 'Which?' })     // put by key
votes.get('question')                         // the value, or null
votes.has('question')
votes.entries()                               // [{ key, value, by, at }] by key; `by` = { id, name } for shared
votes.values()                                // [value]
votes.size
votes.delete(key)
prefs.set('sort', 'due')
pgpm.shared.collections()                     // ['votes'] — names with entries
```

- **Read your writes**: after `set`, `get` in the same run answers the new value.
- **Values are JSON**: plain objects, arrays, strings, numbers, booleans and null. Anything else throws at its line,
  as `keep` does ("A Date can't be stored: store pgpm.format.date(d) or d.toISOString()").
- **When writing is allowed** (S3):
  - `pgpm.mine(…)` writes in any run;
  - `pgpm.shared(…)` writes only in a `press`. Outside one it throws at the line, in doc 25's words: "pgpm.shared('votes').add() only works when a button is pressed: this run was started by opening the app."
- **What the run returns**: the answer gets `stored: [{scope, collection, key, op: 'set' | 'delete', value, rev}]`.
  `rev` is what the run read, null for a new key. The page re-checks it, as it does the proposals (`app.ts`).
- **No counters, no queries in v1.** Counting is `add` plus `size` or `groupBy` over `values()`: conflict-free, and
  fast enough at the limits of §4.4. An `increment` would need a merge rule on the server; it waits for an app that
  needs it.

### 4.4 Limits

Fixed in `LIMITS` (`sandbox/app.ts`), checked on the server with the same numbers (`AppStorageLimits`):

| | Limit |
|---|---|
| A value | 64 KiB as JSON (as a `user_settings` value) |
| Shared, per app | 10,000 entries, 8 MiB |
| Own, per user and app | 2,000 entries, 2 MiB |
| Collections | 50 per app and scope |
| Writes per run | 1,000, 2 MiB together (as `proposalBytes`) |

- A write past a limit throws at its line: "The app's shared storage is full (10,000 entries): delete entries first."
  The server refuses the batch (`storage_full`) if devices filled it together offline.
- `pgpm.shared.usage` and `pgpm.mine.usage` give `{entries, bytes, maxEntries, maxBytes}`.
- **Why these numbers**: the shared storage of every app a user can use is on their device, and the snapshot goes in on
  stdin (32 MiB). 8 MiB of JSON parsed by QuickJS is the benchmark of §8.

### 4.5 Conflicts

- **Own entries**: the later write wins (`PatchOverwrite`, and last-writer-wins on `value` for rows with a user). One
  user on two devices doesn't need a dialog.
- **Shared entries** (S4): compare-and-set. A `set` or `delete` of an entry that someone else changed since the run read
  it is refused. The entry keeps their value.
  - The app's page shows the refusal in its strip: "1 change to shared storage wasn't saved: Anna changed *question*
    at 14:32. **Run again**". The Output lists the entries.
  - `pgpm.conflicts` in the next run gives `[{collection, key, yours, theirs, by, at}]`, so an app can merge them
    itself.
  - **`add` never conflicts**, because each entry has a new key. Apps where many users write (votes, comments,
    check-ins) are written that way. The reference and the examples say so (§7.3).
- The same `old`/`new` patch the sync already uses, so `SyncTable` needs only one addition: last-writer-wins chosen per
  row (`LastWriterWinsFor(row)`) instead of per table.

### 4.6 Tests

- **Unit**:
  - the API: read your writes, JSON only, every limit, press-only shared writes;
  - the snapshot and its cache;
  - a failed run applies nothing;
  - own writes don't trigger `data`;
  - `pgpm.conflicts`.
- **Server**: `app_records` in the sync tests' matrix:
  - visibility of shared and own entries;
  - another user's entries never pulled;
  - an insert as another user refused;
  - limits under concurrent batches;
  - `PatchFromNull` for shared and `PatchOverwrite` for own entries;
  - the guard of §6;
  - the Trash with the app;
  - eviction on losing access.
- **Browser**:
  - two users of one shared app vote, and each sees both votes after sync;
  - offline: write, reload, still there, synced when online;
  - a conflict on a shared key shows the strip;
  - a user without *Apps that write: Use* can't write shared entries in an app that reads datasets (§6).

---

## 5. Who may do what

| | Shared entries | Own entries |
|---|---|---|
| Read (in the app) | everyone with *Use* | their user |
| Write from the code | *Use*, in a press, guarded by §6 | their user, any good run |
| See in the storage drawer (§7.1) | *Use*: read only; *Manage*: delete entries, clear a collection, clear all | their user: delete, clear |
| Export as JSON | *Manage* | their user |
| Admins | as *Manage*, through the app's access | never another user's own entries (as `user_settings`) |

The AI never writes storage. The chat's runs of the app (`run_app`, the check after a change, doc 25 §9.4) run on a
copy: their writes are shown to the model as a list and thrown away. An assistant through MCP doesn't reach storage in
v1.

## 6. The guard: shared storage and confidential data

**The risk.** An app runs on the viewer's data, with their access and clearance. If it could copy what it reads into
shared storage, a confidential field the viewer sees could reach every user of the app, including the author who wrote
the code. Today no path does that without a confirmed proposal (P34) or a download to the viewer themselves.

**The rule** (S2, recommended):

- An app whose datasets are only `catalogue` and `me` (polls, checklists, team notes, retros) writes shared entries with
  *Use*. Only what its users type can reach the storage.
- An app that reads any other dataset (`items`, `reports`, …, and P37's server datasets) writes shared entries only with
  its **`write` flag**:
  - its users need *Apps that write: Use*;
  - its code needs *Apps that write: Create* to change;
  - this is the trust doc 25 §8.2 already built for apps that change data.
- Users without the right still use the app. Their shared writes are refused at the line: "Saving to this app's shared
  storage needs *Apps that write: Use*: the app reads PGPM data."
- The server checks the same rule on every shared write against the app's current datasets and flags, so a changed
  client can't skip it.
- **Own entries are not guarded**: they never leave their user.

---

## 7. P40 – Storage on the page, in the code view, for the AI

### 7.1 The storage drawer

⋯ → ***Storage*** on `/apps/:id`:

- **Tabs**: *Shared* and *Mine*, each with its usage bar (entries, size, limit).
- **Collections** as a list, then their entries:
  - columns key, value (shortened, opens as formatted JSON), and for shared entries *by* and *when*;
  - search; paged at 100.
- **Actions** (§5): *Delete*, *Clear collection*, *Clear all* (asks first), *Export JSON*.
- **Online and offline**: it reads the device.

### 7.2 The code view

- A chip beside the datasets: *Storage 340 entries · 1.2 MB*. It opens the drawer.
- Monaco's types (`apps/code/appTypes.ts`) for `pgpm.shared`, `pgpm.mine`, the collection object and
  `pgpm.conflicts`.

### 7.3 For the AI

- **The reference** (`apps/generated/app-api.md` from `apps/reference.ts`) documents the API, the limits, when writing
  is allowed, the guard, and **`add` for what many users write**.
- **Examples** (`src/apps/examples.md`), run by `examples.test.ts`:
  - *Poll*: `add` per vote and `groupBy` for the result;
  - *Team checklist*: shared `set` with conflicts handled;
  - *My follow-ups*: `mine` beside `items`.
- **`describe_data`** lists the app's collections with counts and up to 3 sample entries each, capped and marked
  untrusted like the datasets' samples (doc 25 §18). Shared entries may hold what users typed.
- **Evals** (`PGPM.WebUI/evals/`): four tasks:
  - a poll;
  - a shared checklist under two users;
  - a per-user filter remembered;
  - a refusal of shared writes in an app that reads items without the flag.

### 7.4 Tests

- **Browser**: the drawer, with *Manage* and with *Use*, phone and desktop; `no-dead-controls`; axe.
- **Unit**: the three examples, the reference regenerated (`reference.gen.test.ts`).

---

## 8. Order

1. **The benchmark first**: a snapshot of 8 MiB (10,000 entries) through QuickJS. The first run must finish in ≤ 300 ms
   more than without storage. If it doesn't, apply the remedy of §11.
2. **P39**: the table and its sync, the device's store, the API in the driver, the guard. With it, apps can be written
   by hand.
3. **P40**: the drawer, the code view, the reference, the examples, the evals.
4. Docs of §12; release notes.

---

## 9. What `keep` becomes

`keep` and the input values stay as they are: small screen state in `user_settings`. `pgpm.mine` is for data an app
owns. The reference says which to use. If later wanted, `keep` can move onto `pgpm.mine('_keep')` without changing the
API. It is not part of this plan.

---

## 10. Decisions to take

| # | Question | Options | Recommended |
|---|---|---|---|
| S1 | How entries are stored (W48) | **a** one row per entry (collection, key, JSON value) in `app_records`, synced as everything else · **b** one JSON document per app and per user (as `user_settings`: simple, but every change sends the whole document, any two writers conflict, 64 KiB) · **c** SQLite in the browser (wa-sqlite on OPFS): real queries and indexes, but +1 MB, Safari's OPFS, and its own replication beside PGPM's sync, with no server-side rights per row | **a**. "More performant" comes from the granularity, the index and the cached snapshot. A JSON value is fast in jsonb and in IndexedDB. **c** solves queries that apps at these limits don't need. |
| S2 | Shared storage and confidential data (§6) | **a** shared writes from apps that read PGPM data need the `write` flag and *Apps that write: Use*; apps with only `catalogue`/`me` write freely · **b** every shared write needs a new flag `sharedStorage`, set by *Manage* with *Apps that write: Create* · **c** no guard | **a** |
| S3 | When the code may write | **a** shared in presses, own in any good run · **b** both only in presses · **c** both in any run | **a**: opening never changes what others see (D-N1), and an app may remember a user's last state without a button. |
| S4 | Conflicts on shared entries | **a** compare-and-set: refused, shown, `pgpm.conflicts`; `add` never conflicts · **b** last writer wins, silently | **a** |
| S5 | Limits (§4.4) | as proposed · larger, configurable per instance (`Apps__Storage__*`) | as proposed, fixed. Configurable later if an instance needs it. |
| S6 | Clearing shared storage | **a** *Manage* only · **b** *Edit* too | **a** |

---

## 11. Risks

- **QuickJS parsing large snapshots.** If 8 MiB is too slow:
  - hand in only the collections the code names, found by the lint tree in `pgpm.shared('…')` and `pgpm.mine('…')`
    with literals, falling back to all;
  - or lower the shared limit to 4 MiB.
- **Every device of every user holds every usable app's shared storage.** 8 MiB per app is the ceiling. The storage
  drawer and the admin's system page show the largest stores.
- **Schema changes in app code.** Entries written by an older version keep their shape. The examples show a `version`
  in values, and the AI's reference says to read old shapes. PGPM doesn't migrate storage.
- **Abuse as a file store**: the per-value and per-app limits hold it. Files stay in PGPM's files (doc 13).

## 12. Docs to change when built

- **01** §20 *Apps*: storage, the drawer, the guard.
- **02** § *Apps*: `app_records`.
- **03** *Sandbox and apps*: the snapshot, the answer's `stored`, the limits, the `data` trigger; §11 per-row
  last-writer-wins.
- **06**: §6 as a threat with its control.
- **25** §5.3 (`pgpm.shared`, `pgpm.mine`, `pgpm.conflicts`), §5.5 (the snapshot beside the datasets).
- **User guide**: storage in apps, the drawer. **Admin guide**: the limits, what the guard means for *Apps that write*.
- **Release notes**.

## 13. Deviations (as built)

- **S1–S6 as recommended**: one row per entry (`app_records`), the guard of §6, shared writes in presses and own ones in
  any good run, compare-and-set for shared entries, the limits fixed, clearing shared storage with *Manage*.
- **Sizes are characters of compact JSON** (`JSON.stringify(v).length`), on the device and on the server alike – the
  server keeps each value's size in a hidden column `value_size` so its sums never re-read the values. The value limit is
  65,536 characters, the scopes' 8 Mi and 2 Mi characters.
- **No lock of its own on the server**: the sync already serialises batches (`SyncWriter.BeginAsync` locks the global
  counter), so concurrent batches can't both pass a limit; a test races four devices for the last free entry.
- **Compare-and-set on the device by value, not by `rev`**: a write carries the value the run read (`old`, and whether
  the entry `existed`); the device compares it with what it holds, the server with what it holds (the patch's
  `old`/`new`, as every table). A `rev` would go stale as soon as the device's own write was acknowledged.
- **No `via`** for storage writes: `AppRecordsTable` checks the app's access and the guard itself; a batch that carries
  `via` for `app_records` is refused. MCP and the AI never write storage (`not_supported`, `missing_right`).
- **IndexedDB `app_records` is indexed by `appId` only** (Dexie version 10): a shared entry's null `userId` is no
  IndexedDB key, so a compound index would leave the shared entries out.
- **Conflicts** of `app_records` land in the device's conflict store as any table's, but the sync dialog and its count
  leave them out: they are the app's (`pgpm.conflicts`), handed to the next good run once and then resolved as *theirs*.
  The strip names a write the device itself refused (*1 change to shared storage wasn't saved: … changed it first*),
  with *Run again*.
- **The data trigger** follows the app's entries and conflicts by content: this device's own writes (and the server's
  acknowledgement of them) are no data change; another user's or device's are.
- **`describe_data`** lists an existing app's collections with their counts; up to 3 entries each only when the app reads
  nothing beyond `catalogue` and `me` (or the AI's clearance cap allows), since own entries are unguarded and may hold
  confidential values.
- **The AI's runs** (`run_app`, the check) get a copy of the device's storage (`MemoryAppStorage`): what they write is
  listed for the model (*Would write to storage (not saved)*) and thrown away. The prompt is `app-5`.
- **Live apps**: see doc 30 §14 (*Storage in sessions*).
- **The examples** are *Team poll* (a key per user), *Team checklist* (`add`, ticked by a click on the row) and *My
  follow-ups* (`pgpm.mine` beside `items`). The evals have four tasks: a poll and a checklist graded by two users writing
  at the same moment (no entry both touch, both shown), a per-user filter remembered across openings, and a trap that
  asks to share item data without the Write flag.
- **The browser test** (`apps-storage.spec.ts`) covers two users voting, a vote offline, the drawer without *Clear* for a
  user, and the guard's refusal. A conflict on a shared key is covered by the unit tests (device and server), not in the
  browser: two devices racing the same key can't be timed there reliably.
- **Not built**: the admin's system page listing the largest stores (§11); a storage chip anywhere but the code view.
