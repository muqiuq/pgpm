# PGPM – Recent changes on the Dashboard (plan)

> Status: built (2026-12-04), released in 1.1.7, with the *Deviations* at the end · decisions answered 2026-12-04: §11
> Builds on the History (doc 11: `change_log`, `HistoryPresenter`, *History: View*), the Dashboard (doc 21 §2) and who can
> do what (doc 26: readable objects, Manage All, Default Share, direct shares) · picks up doc 11 §2.6's *"A cross-item
> activity feed"*, left out there
> Changes: [01](01-functional-overview.md) §4.12 (Dashboard), §15 (rights) · [02](02-data-model.md) `group_rights`,
> `change_log` (index) · [03](03-implementation-reference.md) §3.3 (endpoints), §6.2 (rights), §7 (MCP), §12 (Dashboard)
> · [06](06-security-review.md) (a new S entry) · [07](07-performance.md) (a measurement) · admin guide, user guide,
> release notes

## 1. Goal

The Dashboard gets a block **Recent changes**. It lists which of the projects, ideas, leads, notes, initiatives and maps
one can read other people changed lately, in plain sentences:

> **Ben Keller** updated project **P-42 Invoice capture** · 20 minutes ago

Each object appears **once**, however often it changed. The block never says *what* changed; the item's History is the
place for that.

Two limits:

- **A right.** The block needs a new right, **Recent changes: View**. Without it, the block isn't there and the endpoint
  and the MCP tool refuse.
- **Only readable objects.** The block lists only objects the user can read *now*. Changes the user couldn't see in the
  item's History don't count. These are the same rules as the History tab, not a second set of rules.

## 2. Today

- **The Dashboard** (`PGPM.WebUI/src/views/home/`) shows the blocks of `blocks.ts` in their `order`.
  - *Requests for me* (10), *Reports to review* (12), *Due soon* (15), *Recent reports* (20), *My items* (30), *Requests
    I sent* (40).
  - A block is a component without props. It reads its own data and shows nothing when it has nothing (`dashboard.ts`).
  - Every block reads the device's IndexedDB, so the page works offline.
  - Nothing on it shows what others changed. *Recent reports* covers status reports on *my* items only.
- **`change_log`** (docs/02 §12) has one row per change of a synced row, written by `SyncInterceptors.Collect`.
  - Each row has `item_id` (the root item) or `map_id`, plus `user_id`, `source`, `action`, `changes`, `batch_id`,
    `correlation_id` and `app_id`.
  - Indexes: (`item_id`, `at desc`), (`map_id`, `at desc`), (`item_id`, `batch_id`), (`entity`, `entity_id`). None of
    them serves "the newest rows across many objects".
  - Not logged (`History => false`): `item_shares`, `map_shares`, `app_shares`, configuration tables, `saved_views`,
    user settings.
  - `map_elements` rows are pruned after 90 days (`SyncPruning`). An `apps` row has neither `item_id` nor `map_id`.
- **`HistoryPresenter.Rows(itemId, filter)`** (`PGPM/Sync/History/`) holds the History's visibility rules. They cover
  visible fields and sections, form requests, reports within clearance and section files. The method is tied to one
  item.
- **`HistoryController`** (`api/v1/history`, in `Api/V1/ItemsController.cs`) carries `[RequireRight(Area.History,
  Level.View)]` on the class. It checks read access on the one item.
- **Readable objects.** `AccessService.Readable(items, viewer)` and `ReadableMaps(maps, viewer)` are the queries the pull
  uses. They cover ownership, group shares (Default Share included), direct shares, role assignments, Manage All, admins,
  and map templates for everyone.
- **Rights.** `Rights.cs` lists 16 areas. `group_rights.area` has a check constraint generated from the enum
  (`EnumCheck<Area>`), so a new area needs a migration.
- **MCP.** `HistoryTools` registers `get_history` with `(Area.History, Level.View, ToolKind.Read, …)`. A tool outside a
  token's rights isn't offered, and a call is refused `not_available`. `McpRights` caps both tokens' areas.
- **The History tab** (`views/items/ItemHistory.vue`) reads `what`, `user`, `from` and `to` from the URL. It doesn't
  read an operation. The API already answers `?operation=` with the page that holds it (the timeline's jump).

## 3. Behaviour

### 3.1 The block

Desktop: a full-width block after *Recent reports*.

```
┌ Recent changes ─────────────────────────────────────────────────────────────────────────┐
│ ● Ben Keller updated project P-42 Invoice capture                       20 minutes ago  │
│ ● Anna Muster updated map Customer journey                                  1 hour ago  │
│   Carla Rossi and 2 others updated initiative I-12 Meeting notes           3 hours ago  │
│   Ben Keller created project P-51 Supplier portal                            yesterday  │
│   Dario Weber reported on project P-17 Data platform                        2 days ago  │
│                                                                    Show more (12)       │
└─────────────────────────────────────────────────────────────────────────────────────────┘
```

- **One line per object.** All the changes in the period of one item (with everything below it) or one map make one
  line, placed by the newest change.
- **The sentence:** *<person> <verb> <type> <key title>*, with the time on the right.
  - **The person** is whoever made the newest change.
  - **More people:** *Carla Rossi and Ben Keller updated …* for two, *Carla Rossi and 2 others updated …* for more. The
    tooltip on *2 others* names them.
  - **The verb** comes from the newest change:

    | Newest change | Verb |
    |---|---|
    | The object was created | *created* |
    | A status report was written or changed | *reported on* |
    | Anything else, on an item or a map | *updated* |
  - **The type** is the item's type as the menu names it (*project*, *idea*, *lead*, *note*, *initiative*), or *map*.
  - **The object** is its key and current title, linked to its page. A map opens the map.
- **Time** is relative (*20 minutes ago*, *yesterday*, *3 days ago*). The full date and time are in its tooltip
  (`RelativeTime.vue`).
- **History link.** With *History: View*, the time links to the item's History tab at its newest change
  (`…/history?operation=<id>`, §7). Without it, the time is plain text. Maps have no History, so their time is always
  plain text.
- **New since the last visit:** a dot (●) marks objects changed after the newest change the user saw on this device.
  - That position is kept in localStorage (`pgpm.dashboard.recent-seen`, the newest change id).
  - It moves on when the block has been visible for 3 s.
  - Nothing goes to the server.
- **Amount:** the last **14 days**, **5 lines**. *Show more (N)* expands the block to at most **20**, and *Show fewer*
  folds it again. The device remembers the choice. There is no paging beyond 20; the item's History is the place for
  more.
- **No filters.** Own changes are left out. When an object's newest change is the user's own, the line names the newest
  other person and that person's change.
- **Empty:** *Nothing changed in the last 14 days on what you can see.* The block stays, so the user knows it works.
- **Live:** the block reads again when the device has pulled (`lastSyncAt` in the sync store changes), at most every
  10 s, and when the tab becomes visible.
- **Offline:** the block shows the last answer of this page visit, greyed out, with *As of 14:32 · available online*.
  - Without an answer from this visit, it shows only that line.
  - Nothing is stored on the device (decision #6).
- **Phone (< 600 px):** the sentence wraps, and the time goes below it.
- **Tile** (`DashboardTiles.vue`): *N new changes*, shown when N > 0, linking to the block. There is no sidebar badge
  (decision #7).

### 3.2 What counts

| Counts | Doesn't count |
|---|---|
| Items of every type the user can read now: their own rows and the rows below them (sections, field values, milestones, criteria, assignments, files, links, status reports, form requests) | Objects the user can't read now, even if they could at the time of the change |
| Maps the user can read now: the map, its layers and elements | Map templates (configuration, not work; decision #4) |
| Changes through the browser, MCP and apps | Objects in the Trash (decision #5) |
| Changes made before the user gained access (as the History tab shows them) | The user's own changes |
| | Changes without a user: system jobs, directory sync |
| | Conflict rows (`conflict`, `conflict_resolved`) |
| | Apps (decision #3) |

Inside an item, only changes the user could see in its History count, because the feed uses the History's filter
(§6.1):

- A change to a field value or section the user can't see (groups, confidentiality) doesn't count.
- Nor does a change to a status report above the user's clearance, or to its files.
- An item whose only recent changes are such changes has no line. Otherwise the line itself would tell that something
  hidden changed.

### 3.3 Rights together

| Rights | Result |
|---|---|
| Recent changes: View **and** History: View | The block, with each item line's time linking to the History |
| Recent changes: View only | The block, with plain times |
| History: View only | No block. The History tab is unchanged |

The block never shows values, so it needs nothing more than *Recent changes: View* (decision #2).

## 4. The right

| Area | Level | Allows |
|---|---|---|
| Recent changes | View | The Dashboard's *Recent changes*, and MCP's `list_recent_changes`: who changed which of the items and maps one can read, in the last 14 days, without what they changed. |

- **A new area,** `Area.RecentChanges`, stored as `recentchanges`. It is not a second level of *History*: in an area a
  higher level includes the lower ones (decision #1).
- **Nobody gets it automatically,** on an upgrade or a new installation. Admins hold every right. Admins grant it in
  *Groups & Rights* (decision #8, as doc 22 decision #1).
- **The right never widens visibility.** It lists readable objects only, as *History: View* shows readable items only
  (doc 11 §2.5).
- **Changing a group's rights** forgets its members' sessions (`GroupService.SetRightsAsync`). Live clients receive
  `session/rights_changed`, so the block appears and disappears at once. Devices need no reset: the right changes
  nothing about what a device holds.

## 5. Data model

Migration **`RecentChanges`**:

- `ck_group_rights_area` gains `recentchanges`. It is generated from the enum, so the migration only re-creates it.
- New index on `change_log (at desc)`, for the feed's time window across objects (§6.3). The existing (`item_id`,
  `at desc`) index serves one item, not thousands.
- No grants, no backfill, no new table. The "seen" position and the expanded state live on the device.

Packages: `spec/config-package.schema.json` gets `"RecentChanges": { "enum": ["View"] }`. `core` and `innovation-ai`
grant nothing. A package that names the area on an older server is refused there, as any unknown area is.

## 6. Server

### 6.1 Sharing the History's filter

Split `HistoryPresenter.Rows(itemId, filter)` into:

- `Visible(IQueryable<ChangeLogEntity> rows)`: the field, section, form request, file and report predicates, and
  `HistoryCatalog.Shown`. They are unchanged, but no longer tied to one item.
- `Rows(itemId, filter)`, which becomes `Visible(db.ChangeLog.Where(c => c.ItemId == itemId))` plus the filters.

The History tab and the feed then share one place for the visibility rules. Doc 11's principle "a new table's rows are
filtered here" keeps holding. `HistoryTests` must pass unchanged.

### 6.2 `RecentChanges` (new, `PGPM/Sync/History/RecentChanges.cs`)

One method, `ListAsync(viewer, take, ct)`, with `take` at most 20, used by the endpoint and the MCP tool:

1. **Scope.** The rows that count:
   - visible rows (`Visible`, §6.1) with `at >= now − 14 days`, `user_id is not null` and `user_id <> me`;
   - `action` not `conflict` or `conflict_resolved`;
   - on a readable, live object:
     - `item_id in Readable(db.Items, viewer).Select(i => i.Id)` (the query filter leaves out deleted items), or
     - `map_id in ReadableMaps(db.Maps, viewer).Where(m => !m.IsTemplate && !m.Deleted).Select(m => m.Id)`.
2. **One line per object.** Group by `item_id` or `map_id`, ordered by `max(id)` descending, and take `take`. Each line
   gets:
   - its newest row's `id`, `at`, `user_id`, `entity` and `action`;
   - the number of distinct users;
   - up to 3 user ids, newest first, for the sentence and the tooltip;
   - the total number of objects in the scope, for *Show more (N)*.

   It is one SQL query plus a count.
3. **The verb**, from the newest row (§3.1): *created* for `action = create` on `items` or `maps`; *reported on* for
   `status_reports`; *updated* for everything else.
4. **The History link** (only with *History: View*, and items only): the newest row's operation key, as the History
   groups it (`batch_id`, else `correlation_id`, else the row's id). Otherwise null.
5. **Names.**
   - Users through `UserNamesAsync`; a deleted user is *A former user*.
   - Objects with their current key, title and type.
   - Person names are plain text. No *Persons: View* is needed, since names on items are plain text without it (doc 22
     §3.3).

No `changes` are read, and no presenter runs.

### 6.3 Performance

The window keeps the scan short: 14 days of `change_log` through the new `(at desc)` index, then semi-joins against the
readable sets the pull already uses, and a GROUP BY over the objects. Users with Manage All or a wide Default Share have
large readable sets; admins skip that predicate.

- **Measure** with doc 07's setup of 10,000 items: two weeks of changes on 500 of them, as a user with access to all
  of them through Default Share, and as one with 20 assignments.
- **Budget:** p95 under 200 ms.
- **If it is slower:** a covering index `(at desc) include (item_id, map_id, user_id)`.

### 6.4 The endpoint

`GET /api/v1/recent-changes?take=5|20` in a new `RecentChangesController`, with
`[RequireRight(Area.RecentChanges, Level.View)]` on the class. It is not part of `HistoryController`, whose class
requires *History: View*.

```
{ items: [ { at, kind: 'created' | 'updated' | 'reported',
             object: { kind: 'item' | 'map', id, type?, key?, title, mapKind? },
             users: [ { id, name } ],      // newest first, at most 3
             userCount: number,
             operation: string | null } ], // the History link; null without History: View, and for maps
  total: number, since: string }
```

- `take` is 1–20, default 5. The block asks for 5, or for 20 when expanded.
- Rate: the `api` policy's default. The block's 10-second throttle (§3.1) keeps it low.
- Not audited (`[NotAudited("A read of what the History shows.")]`), as the History.
- **OpenAPI:** the Debug build writes `PGPM.WebUI/src/api/openapi.json`. Commit it with the change; CI checks it.

### 6.5 Rights catalogue

`Rights.cs`:

- `Area.RecentChanges`, after `History` in the enum and the catalogue.
- Label *Recent changes*, the text of §4.
- Update the class comment.

### 6.6 MCP: `list_recent_changes` (decision #9)

- **The tool:** `Mcp/Tools/RecentChangesTools.cs`, `list_recent_changes { limit? }`.
  - `limit` is 1–20, default 20.
  - It is registered with `(Area.RecentChanges, Level.View, ToolKind.Read, …)`. Without the right in the token's rights,
    it isn't offered, and a call is refused `not_available`, as `get_history` is.
- **The answer:** the same lines as the block, one per object, as text:
  `Ben Keller updated project P-42 Invoice capture – 2026-12-04 14:32 (20 minutes ago) [id …]`.
  - The object's id lets the assistant go on with `get_item` or `get_history`.
  - The same scope as §6.2, for the token's holder: own changes left out, 14 days.
- **Caps:** `McpRights.Ceiling` and `ReadOnlyCap` get `[Area.RecentChanges] = Level.View`.
- **Docs:** the tool list in docs/03 §7 and the user guide's MCP section.

## 7. Client (`PGPM.WebUI/src`)

| Where | Change |
|---|---|
| `api/recentChanges.ts` (new) | `recentChangesApi.list({ take })`; the types from `schema.d.ts` (`tools/npm.sh run gen:api`) |
| `views/home/RecentChangesBlock.vue` (new) | §3.1. Shown only with `session.allows(['RecentChanges', 'View'])`. The lines, *Show more (N)* / *Show fewer*, the offline state, the dots |
| `views/home/recentChanges.ts` (new) | Pure: the sentence (*X and 2 others updated project …*), the "seen" position (read, compare, move on), the expanded state, the throttle's decision; unit-tested apart from the component |
| `views/home/blocks.ts` | `{ key: 'recent-changes', order: 25, width: 'full', component: RecentChangesBlock }`; the comment lists it |
| `views/home/dashboard.ts` | The plug-in comment names doc 29 |
| `views/home/DashboardTiles.vue` | The tile *N new changes* (§3.1), from the block's last answer and the seen position; no request of its own |
| `views/items/ItemHistory.vue` | Reads `operation` from the URL. It asks the API for the page that holds it (`?operation=`, already there), scrolls to it and highlights it once, as the timeline's jump does |
| `test/catalogue.ts` | `['RecentChanges', 'Recent changes', ['View']]` |
| `components/RightsTable.vue` | Nothing: the catalogue brings the area |

The block reads no IndexedDB tables, so the plug-in rule "a block reads its own data" holds with an API call. It is the
first online-only block on the Dashboard; its comment says so.

## 8. Security (docs/06, a new S entry)

| Threat | Answer |
|---|---|
| Changes on objects the user can't read | The scope is `Readable` / `ReadableMaps`, evaluated per request. Losing access removes the line at the next read |
| Activity in hidden sections and confidential reports | Only rows that pass the History's filter (`Visible`, §6.1) count, so an item whose only changes are hidden has no line |
| The values of changes | Never shown, and never read: the feed doesn't read `changes` |
| Map templates' authors and edits for everyone | Templates are left out |
| Trashed objects' titles | Left out, as the device drops them too |
| Enumerating the log | 14 days, at most 20 objects, no paging; MCP the same |

## 9. Tests

- **Server (`PGPM.Tests`)**, new `Sync/RecentChangesTests`:
  - The right: without *Recent changes: View*, 403 `missing_right`. Admins pass.
  - Readable only:
    - a change on an unshared item never appears;
    - after a group share or a Default Share it does;
    - after the share is removed it is gone;
    - Manage All reaches every item of its type;
    - a direct share and a role assignment count.
  - Hidden changes: an item changed only in a section the viewer can't see, or only by a report above their clearance,
    has no line. With one visible change besides, it has.
  - One line per object:
    - ten changes by two users make one line with `userCount` 2, the newest user first;
    - an offline batch over two items makes two lines;
    - a change below an item (a milestone, a field value) counts for the item.
  - The verb: *created*, *reported* and *updated* from the newest row.
  - Own changes: never counted. An object whose newest change is the viewer's names the newest other user. An object
    changed only by the viewer has no line.
  - Left out: map templates, trashed items and maps, rows without a user, conflict rows, rows older than 14 days.
  - `take`: 5 and 20, at most 20 (400 above), and `total` counts every object in the scope.
  - `operation`: set with *History: View* for items, null without it and for maps. The History's `?operation=` finds it.
  - `McpRecentChangesToolTests`:
    - not offered without the right;
    - the same lines as the endpoint for the holder;
    - `limit` at most 20;
    - `McpTokenTests` cap *Recent changes* at *View*.
- `Hosting/EndpointAuditTests`: `GET /api/v1/recent-changes` under *Recent changes: View*.
- `Auth/AdministrationTests.TheRightsCatalogueIsTheDocs`: the new area.
- `Sync/HistoryTests`: unchanged and passing after §6.1's split.
- **Client unit tests**
  - `recentChanges.test.ts`:
    - the sentence for one, two, three and more users and for each verb and type;
    - the seen position;
    - the expanded state;
    - the throttle.
  - `RecentChangesBlock.test.ts`:
    - hidden without the right;
    - 5 lines, *Show more (N)* to 20 and back;
    - the History link only with *History: View* and never for maps;
    - offline with and without an earlier answer;
    - the empty line.
  - `DashboardTiles` test: the tile only with new changes.
  - `ItemHistory.test.ts`: `?operation=` opens its page and highlights it.
  - `DashboardView.test.ts`: the block's place in the order.
- **End-to-end** (`e2e/recent-changes.spec.ts`):
  - Ben changes the status of a project shared with Anna's group, then a field. Anna's open Dashboard shows one line,
    *Ben … updated project …*, after the pull, with a dot.
  - A change on a project not shared with her never shows.
  - Without *History: View* the time is plain. With it, the link opens the History at the change.
  - Axe audit, light and dark, desktop and phone.
  - `no-dead-controls.spec.ts`: the block only for users with the right.
- **Performance:** §6.3's measurement in a new `RecentChangesLoadTests`, with its numbers in doc 07.

## 10. Steps

| Step | Content | Size |
|---|---|---|
| 1 | The right: catalogue, migration `RecentChanges` (constraint, index), package schema, catalogue tests | S |
| 2 | Server: split `Rows` into `Visible` (§6.1), `RecentChanges`, the controller, the MCP tool and caps, `openapi.json`, server tests, the measurement | M |
| 3 | Client: API, block, pure helpers, tile, `?operation=` in the History tab, unit tests | S–M |
| 4 | End-to-end, docs: 01 §4.12, 02, 03 §3.3 / §6.2 / §7 / §12, 06, 07, admin guide (*grant Recent changes: View to the groups that should see it*), user guide (the Dashboard, the MCP tool), release notes | S |

**Done when:**

- `dotnet test`, the client checks (`check:api`, lint, unit tests) and the Playwright suite pass.
- By hand:
  - a user without the right sees no block, gets 403 from the endpoint and has no `list_recent_changes`;
  - with the right, they see one sentence per changed item or map they can read, and none for others;
  - with *History: View*, the time opens the History at the change.

## 11. Decisions

All answered on 2026-12-04.

| # | Question | Decision |
|---|---|---|
| 1 | A new area, or a level of *History*? | **A new area, *Recent changes: View*.** In an area a higher level includes the lower ones. "History: Feed" would give the per-item History to everyone with the feed. A new area costs one constraint in a migration, which a new level would cost too. |
| 2 | What does a line show? | **An easy sentence, one line per object:** *Ben Keller updated project P-42 Invoice capture · 20 minutes ago*. Never what changed; the History link (with *History: View*) leads there. So the block needs only *Recent changes: View*. |
| 3 | Apps in the feed? | **Not now.** An app's rows carry neither `item_id` nor `map_id`, and its versions already have Diff and Restore. |
| 4 | Map templates? | **Left out.** Everybody reads them, they are configuration, and their edits would reach every user's Dashboard. |
| 5 | Objects in the Trash? | **Left out**, with the move to the Trash. The device drops them, and a line would link to nothing. |
| 6 | Offline | **The last answer of this visit, greyed, "available online"**, nothing stored on the device. |
| 7 | A sidebar badge for new changes? | **No.** The badge counts what waits for the user (requests, reviews). A tile on the page is enough. |
| 8 | Who gets the right? | **Nobody automatically**, on an upgrade or a new installation; admins grant it (as *Persons: View*, doc 22 #1). |
| 9 | An MCP tool? | **Yes:** `list_recent_changes`, the block's lines as text, with *Recent changes: View* in both token caps (§6.6). |
| 10 | How many lines? | **5, expandable to 20**, from the last 14 days; no paging beyond. |
| 11 | Merging changes | **One line per object** (decision #2), placed by its newest change, naming its newest other person and how many others. |
| 12 | Filters | **None.** No *Only my items* and no *Include my changes*: own changes are always left out. |

## Deviations

As built: everything of §4–§9 except the measurement of §6.3, and the documentation of §10 step 4. Where the build differs from the plan, or adds to it:

| # | Plan | As built |
|---|---|---|
| 1 | §3.1, §6.4: the block asks for 5 lines, or for 20 when expanded. | It always asks for 20 (`take=20`) and shows 5 until *Show more (N)*: expanding needs no second request, and the tile *New changes* counts from the same answer (one vue-query, `['recent-changes']`, shared by the block and the tile). *Show fewer* folds it again. |
| 2 | §3.1: the seen position is the newest change id. | The newest change's **time** (`at`): the answer has no change ids. Before the first visit nothing is marked new, so a first look isn't all dots. |
| 3 | §3.1: *20 minutes ago*. | The app's relative time (`RelativeTime.vue`: *20 min ago*), with the full date and time in its tooltip. |
| 4 | §6.3: measure with 10,000 items, p95 under 200 ms. | Not measured yet; the `(at desc)` index is in. To do before a release: a `RecentChangesLoadTests` beside `ProjectOwnerLoadTests`, its numbers in doc 07. |
| 5 | §6.6: `limit` 1–20. | A larger `limit` is clamped to 20, not refused, as `get_map`'s. MCP's keys are its own (`P-42`, as every tool writes them); the browser pads projects (`P-0042`). |
| 6 | §3.1, §7: the block reads again when `lastSyncAt` changes. | It watches the engine's cursor (`sync.status.cursor`) instead: `lastSyncAt` is written after a whole sync run only, and the changes the live feed brings – the usual way with the Dashboard open – move the cursor without one (found by the browser test). |
| 7 | §5: no grants. | As planned; `RecentChanges` re-creates `ck_group_rights_area` and adds `ix_change_log_at`. The area sits after *History* in the enum and the catalogue (stored by name, so the order is free). |
| 8 | — | `McpReportToolTests` read the newest `status_reports` row of the whole test database, which another class's report (this doc's tests write one) could beat in a parallel run; it now reads its own report's row. |
| 9 | §10 step 4: the release notes. | Written with the release, 1.1.7, as the other packages' notes were. |
| 10 | The file name. | `docs/31-…`: 29 and 30 were taken by other plans meanwhile. |

