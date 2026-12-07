# PGPM – Comments, traffic light, tasks, boards, flags and meeting notes (plan)

> Status: built (2026-12-06), released in 1.1.11, packages **P46–P53**, the decisions of §13 as recommended, with the *Deviations* at the end ·
> wishes W55–W73 (§1) · migrations `Comments`, `TrafficLight`, `MapFlags`, `ItemParents`, `Tasks`, `MeetingNotes` ·
> IndexedDB 11 · not yet: the two gates of §14 (doc 35's open points) and the documentation of step 9 beyond the release
> notes and the admin guide's upgrade
> Builds on items (docs/02 §6, docs/03 §11), confidentiality (doc 14) and the report's per-row level (doc 16, doc 21 §4),
> milestones and gates (docs/02 §8), assignments and granting roles (doc 15, doc 26), icons on maps (doc 21 §7), the
> menu by access (doc 20 §5) and *Recent changes* (doc 31); kept to the performance work of 1.1.10 (docs 34, 35 as
> built, §2.3)
> Changes: [01](01-functional-overview.md) (items, navigation, maps, rights) · [02](02-data-model.md) `items`,
> `comments` (new), `map_elements`, `app_settings`, `saved_views`, `group_rights`,
> `default_shares`, `sync_evictions`, §14 (IndexedDB 11) · [03](03-implementation-reference.md) §6.2, §7 (MCP), §11,
> §12, §13 · [06](06-security-review.md) (new S entries) · admin guide, user guide, release notes

## 1. The wishes

As written on 2026-12-04, numbered on from doc 30:

| # | Wish | Package |
|---|---|---|
| W55 | Projects, ideas and the other items get **comments**. A comment's confidentiality defaults to the **highest level its author is cleared for** (an admin's: *Strictly confidential*). A lower one can be chosen, **also after posting**. | **P47** Comments |
| W56 | Comments **can be deleted**. | **P47** |
| W57 | The **latest comments** show in the Overview's right column **below Details**, with a box to add one. | **P47** |
| W58 | **All comments** in a tab of their own. | **P47** |
| W59 | **Tasks**, with **subtasks**. Only the top level of tasks shows in lists and boards. | **P49** Items inside items, **P50** Tasks |
| W60 | A task is **done or not** and can have **someone assigned**. | **P50** |
| W61 | Tasks are managed on a **Kanban board**, with **statuses one can define** (not the configured lifecycle of the other types). | **P50**, **P51** Boards |
| W62 | **Kanban boards for every other type** too. | **P51** |
| W63 | Every project, idea, lead and initiative has a **traffic light** (*Ampel*: green, yellow, red), **easy to set**, shown on its **card on maps**. | **P48** Traffic light |
| W64 | The traffic light **can be switched off**. | **P48** |
| W65 | A button **evaluates the traffic light from the milestones**. | **P48** |
| W66 | Tasks have **their own menu entry**. | **P50** |
| W67 | **Analyse the code properly** and build it well structured. | **P46** One registry of item types (§2 is the analysis) |
| W68 | On maps, a button **inserts flags** – those of **all countries**. | **P53** Flags |
| W69 | A new object type, the **meeting note**. | **P52** Meeting notes |
| W70 | A meeting note can be **attached to every object**. | **P49**, **P52** |
| W71 | A meeting note on a map **shows its note**. | **P52** |
| W72 | A meeting note has **attachments**. | **P52** (the items' attachments) |
| W73 | A meeting note has **one editor field, comments, attendees**, and the obvious: date, time, place. | **P52**, **P47** |

| Package | Size | Depends on |
|---|---|---|
| P46 One registry of item types (no new behaviour) | M | – |
| P47 Comments | M | – (P46 first is easier: the Comments tab is one more rule) |
| P48 Traffic light | S–M | – |
| P49 Items inside items: a parent, access from the root | M | P46 |
| P50 Tasks | L | P46, P49, P47 (comments on tasks) |
| P51 Boards for every type | L | P50 for the task boards; the other types' boards need nothing |
| P52 Meeting notes | M | P46, P49, P47 |
| P53 Flags on maps | S–M | – |

---

## 2. The analysis: what the code looks like today

### 2.1 Adding an item type is spread over ~35 places

`ItemEntity` (`PGPM/Items/ItemEntity.cs`) is **one class**, not an EF TPH hierarchy (docs/02 §6 still says TPH – fixed
with P46). `ItemType` has five values. The type's facts live in many separate lists:

- **Server**
  - `ItemEntity.Prefix()` – the key prefix, a `switch`.
  - `ItemsTable` (`Items/ItemTables.cs`) – `Creatable`, `ConvertsTo`, `AreaOf`, the status rules, per-type validation.
  - `Rights.cs` – one `Area` per type; `McpRights.Ceiling`; `RightsMatrixController.SharedAreas`; `SeedGroups`.
  - `ConfigEntities.cs` – `ViewItemType` (saved views), `SectionTypes.All`; `ConfigService` – the status validators;
    `ReportTypeService.ItemTypes`.
  - MCP – `ItemKinds.cs`, branches in `ConvertTools`, `ItemTools`, `ItemDetails`, `LookupTools`.
  - Packages – `PackageChecker.cs` and its twin `tools/check-packages.py`.
  - Database CHECKs – `ck_items_type`, `statuses.item_type`, `saved_views.item_type`, `ck_group_rights_area`,
    `ck_default_shares_area`.
- **Client**
  - `local/rows.ts` – the `ItemType` union, `itemKey`'s prefixes, `sectionItemTypes`, `reportItemTypes`.
  - `domain/itemTypes.ts` – `itemTypes`, `itemTypeList`, `tabRules` (routes come from it).
  - `maps/cards.ts` – `TYPE_ICONS`, `TYPE_LABELS`, `KEY_PREFIX`, `TYPE_COLORS`; `maps/types.ts` – `ITEM_TYPES`,
    `FILTER_TYPES`.
  - `layouts/navigation.ts`, `local/tables.ts` (default columns), `views/trash/*` (icons), `views/home/dashboard.ts`
    (`typeOrder`), the admin pages (`StatusesView`, `SectionDialog`, `RightsMatrix`, `GroupView`), apps
    (`elements/inputs.ts`, `registry.ts`).

The same fact is written twice or three times (a prefix in `ItemEntity`, `rows.ts` and `cards.ts`; a label in
`itemTypes.ts` and `cards.ts`). Doc 20 §6.9–6.10 needed a checklist for the initiative. Two new types would repeat it
twice. That is what P46 fixes.

### 2.2 Other findings that shape the plan

- **The item page.** `ItemOverview.vue` (552 lines) has a `two-columns` layout. The right column's *Details* panel is
  inline markup (a `<dl class="facts">`), followed by the cover image and `AssignmentsPanel`. Tabs come from
  `tabRules` in `domain/itemTypes.ts`. Each tab body is a `v-else-if` in `ItemView.vue`.
- **A per-row confidentiality level** exists once: `status_reports.level`.
  - `ReportRules.Visible` hides a row when `level > clearance`.
  - `ValidateAsync` caps the level at the author's clearance.
  - `PatchAsync` evicts readers when the level is raised (`DeleteRootKind.Report`).
  - Files and the History follow the report's level.
  - Comments copy this pattern (§4.4).
  - **One gap today**: `PersonRefsInterceptor` (`Persons/PersonRefs.cs`) adds the author of *every* row below an item as
    a person of that item, whatever the row's level. A reader not cleared for a confidential report still gets its
    author onto their device. §4.2 closes it for reports and comments alike.
- **Clearance**: `ClearanceAsync` takes the highest clearance of the user's groups. It is *Normal* without groups and
  always *Strictly confidential* for admins. The client knows it from `/auth/me` (`stores/session.ts` `clearance`).
- **Every write goes through the sync push.** A new synced table needs an entity, a `SyncTable<T>` descriptor
  registered in order in `SyncTables.cs`, a migration, a `TableDef` in `local/tables.ts` and a Dexie version. History
  rows, stamps and person refs come from the interceptors.
- **Access** is computed per item (`AccessService.Readable`): owner, Manage All, group grants (`object_grants`),
  direct shares, role assignments. **Nothing inherits access from another item.** Milestones, reports and files are
  child *rows*, not items.
- **Statuses** are admin configuration (`statuses` [S, ro], per type, per template via `template_statuses`), written
  online with *Configuration: Manage*. There is **no transition graph**: any allowed status may follow any other. The
  checks to reuse are `allowedStatuses` (`local/templates.ts`), `canChangeStatus` (edit access plus the type's
  `statusRight`, e.g. *Initiatives: Triage*) and `bulkPatch`'s skips.
- **No board, no drag-and-drop list** exists. The map canvas has its own pointer handling. `items` has no ordering
  column. Fractional keys are ready (`domain/fractional.ts`, `PGPM.Lib/Helper/FractionalKey.cs`).
- **Milestones** have `due_date`, `status` (planned, in progress, done, cancelled), gates also `decision`. The client
  has `isMilestoneOverdue` and `countsAsDone` (`domain/milestones.ts`). There is no *at risk* computation anywhere.
- **Map cards** (`maps/elements/ItemCard.vue`): an SVG paper with an HTML `foreignObject` at full detail (head with
  key and status pill, title, status line, Markdown excerpt, badges). At low detail it is only a coloured rectangle
  with the title. A note's description shows as an excerpt (1 line compact, 3 expanded).
- **Icons on maps** (doc 21 §7) are inline SVG path data in `maps/icons.ts`, a fixed key list on the server
  (`MapTables.IconKeys`). The CSP allows `img-src 'self' blob:` only. The PWA precaches js, css, html, woff2, mjs and
  wasm, not loose `.svg` files.

### 2.3 Performance: what 1.1.10 built, and what this plan keeps to

Doc 34 sized this plan's load: ~435,000 rows on a device that reads everything, 40,000 tasks, 10,000 meeting notes,
30,000 comments. Doc 35 built the easy fixes (P54–P59, release 1.1.10). As built, they differ from doc 35's plan in
ways that matter here (its *Deviations*):

| Built in 1.1.10 | What it means for this plan |
|---|---|
| **List lookups by index** (`local/listLookups.ts`): one `where(key).equals(id)` per item, in parallel. Dexie's `anyOf` was **20× slower** than a whole table and is not used. Above `BY_INDEX_MAX` (2,000 ids) the table is read whole and filtered. | Never `anyOf`. Child rows of shown items (subtasks, comment counts, card extras) are read with the same helper, **for the ids actually shown**, which stay below 2,000. `rowsOfType('task')` would cross the limit (40,000 tasks) and read whole tables again: the *Tasks* page reads by the shown tasks' ids instead (§7.1). `rowsOf` is exported as `rowsOfIds` for this. |
| **Slow live queries are held**: a query whose last two runs took over 150 ms re-runs with the next burst, at most 5 s later. | A big board or the *Tasks* page's *All* can be such a query, so one's own drag or tick could show up to 5 s late. Boards and task lists keep an **optimistic overlay**: the moved card or ticked box shows its new state at once, until the query's next answer has it (§7.4, §8.2). |
| **The search's corpus**: read once when the box opens, items with their **whole description** normalised in memory; reports without bodies in a second pass. | 40,000 tasks and 10,000 meeting notes (~35 MB of notes) would go into memory on every opening. The corpus keeps the first **1,000 characters** of a task's and a meeting note's description (§9.3, decision #29). Comments are **not** in the global search, as report bodies aren't (doc 16 decision #8). |
| **Recent changes: 5.8 s** per call at 500,000 `change_log` rows in 14 days; no cache built; *the query needs another shape*, a package of its own. | Task ticks, board drags and comments are the largest new source of `change_log` rows. Task reordering (`sort_key`) is kept out of the History (`NotInHistory`), and the reshaped *Recent changes* query is a **prerequisite of P50** (§14). |
| **The live feed at 300 readers, 10 commits/s**: p95 delivery 15–20 s, open (likely the database's connection pool). | Ticks, drags and comments are exactly such small, frequent commits. P50 and P51 ship only once `LiveLoadTests` at 300 readers meets doc 35's target (p95 < 500 ms) (§14). A drag is one mutation (column or status and `sort_key` together); removing a column with its tasks is one batch. |
| **Tombstones swept from devices after 30 days**; the Trash optionally emptied (`Sync:TrashDays`). | A deleted comment's tombstone would keep its text on devices for 30 days: the client stores a comment tombstone without `body` (§4.5). Children in the Trash (P49) go with their root's batch: nothing to add. |
| **Pickers read only while open, by type.** | The new pickers (a task's parent, *Move to…*, *New task*'s item, attendees) follow: only while open, by the `type` index, **never subtasks** (§7.4, §6.3). |
| **Resets** are the heaviest event at scale (doc 34 §3.4, not fixed yet). | Nothing in this plan triggers a reset: a level raise and *Move to…* evict, switches and columns are row changes. One existing trigger gains weight: changing the *grants* of a role resets its holders, and *Assignee* and *Attendee* may have thousands. The admin guide says to set those two roles' grants **before** rollout (decision #18). |

---

## 3. P46 – One registry of item types (W67)

No user-visible change. It makes P50 and P52 a matter of one entry each, and the compiler finds what is missing.

### 3.1 Server: `ItemTypeCatalog`

A new `PGPM/Items/ItemTypeCatalog.cs` with one record per type:

```csharp
public sealed record ItemTypeInfo(
    ItemType Type, string Prefix, Area Area,
    bool HasStatuses, bool HasSections, bool HasReports, bool HasMilestones,
    bool HasHealth,                // P48: may have a traffic light
    ItemType[] ConvertsTo,
    ItemType[]? Parents = null);   // P49: null = top-level only; else the types it may sit below
```

- `ItemEntity.Prefix()`, `ItemsTable.AreaOf/Creatable/ConvertsTo`, `SectionTypes.All`, `ReportTypeService.ItemTypes`,
  the status validators, `McpRights.Ceiling`, `RightsMatrixController.SharedAreas`, `ItemKinds` and the package
  checker read it.
- A test asserts that every `ItemType` has exactly one entry, and that the database CHECKs list the same values.
- `tools/check-packages.py` keeps its own list. A test compares it with the catalogue, as the twin already is compared.

### 3.2 Client: `domain/itemTypes.ts` becomes the only list

`ItemTypeInfo` gains `prefix`, `color`, `features: { statuses, sections, reports, milestones, health, board,
comments, parents }`. Then:

- `rows.ts` (`itemKey`, `sectionItemTypes`, `reportItemTypes`), `maps/cards.ts` (`TYPE_ICONS`, `TYPE_LABELS`,
  `KEY_PREFIX`, `TYPE_COLORS`), `maps/types.ts`, the trash icons, `dashboard.ts`'s `typeOrder` and the admin pages'
  type selectors derive from it.
- `tabRules` reads the feature flags instead of type lists (`{ tab: 'reports', when: f => f.reports }`).
- `itemTypes.test.ts` compares the client's prefixes and type list with the server's (through the OpenAPI enum, which
  `check:api` keeps current).

### 3.3 The Overview's right column in components

`ItemOverview.vue`'s right column is split into `components/items/ItemDetailsPanel.vue` (today's *Details*),
`CoverImagePanel.vue` and the existing `AssignmentsPanel`. It is a list of panels per type in `itemTypes.ts`
(`sidePanels`), so P47's comments panel and P52's attendees are one entry each. `ItemOverview.vue` drops to about
250 lines.

### 3.4 Tests

Existing tests pass unchanged (`ItemOverview.test.ts`, `ItemView.test.ts`, the e2e suite). New: the catalogue tests
above.

---

## 4. P47 – Comments (W55–W58, W73)

### 4.1 Behaviour

```
Overview – right column
┌ Details ─────────────────────────┐
│ …                                │
└──────────────────────────────────┘
┌ Comments (12) ───────── All → ───┐
│ ┌──────────────────────────────┐ │
│ │ Write a comment…             │ │
│ └──────────────────────────────┘ │
│ [Strictly confidential ▾] [Post] │
│                                  │
│ Anna Muster · 20 min ago  [SC]   │
│ The vendor confirmed the date.   │
│ Ben Keller · yesterday           │
│ Can we move the PoC by a week?   │
│ Carla Rossi · 2 Dec  [C]         │
│ Budget approved by the board…    │
└──────────────────────────────────┘
```

- **Where.** On every item type (notes, ideas, leads, projects, initiatives, and P50's tasks and P52's meeting notes).
  Not on maps, milestones or reports (decision #3).
- **The panel** below *Details* shows the **3 newest** comments, the composer on top, and *All →* to the tab. A long
  comment is cut after 4 lines with *More*.
- **The *Comments* tab** (after *Overview*, decision #4) lists all of them, oldest first like a conversation, with the
  composer at the bottom. The tab label carries the count of the comments the viewer can see. `?comment=<id>` scrolls
  to one and highlights it (for links from the History and *Recent changes*). A long thread shows its newest 50 with
  *Show earlier* (doc 35 §8).
- **Counting at scale** (doc 35 §8): the tab's count by `where('itemId').equals(id).count()`, never a whole table.
  Decision #7 (a count on map cards) stays off; a count column in lists, if ever, reads through `rowsOfType`.
- **The text** is Markdown with PNMTD's editor in its small mode (bold, lists, links, item links, pasted images not:
  decision #5), 1–10,000 characters. Ctrl/⌘+Enter posts.
- **The level.**
  - The picker shows the levels up to the author's clearance and **defaults to the highest** of them. An admin's
    default is *Strictly confidential*. A user cleared for *Normal* only sees no picker.
  - The last choice is not remembered: the default is always the highest (W55). A user who wants *Normal* picks it
    each time.
  - Each comment shows its level as the tag `levelTag` already draws (*C*, *SC*; none for *Normal*).
  - **Changing it later:** the comment's ⋯ menu has *Confidentiality…* with the levels up to the author's clearance.
    Lowering makes it visible to more people at once. Raising it removes it from the devices of those no longer
    cleared (the report's eviction, §4.4).
- **Hidden without a trace** (doc 14 §2.4): a user cleared below a comment's level must not be able to tell that it
  **exists** – not its text, not its author, not its time, not that there is one. §4.2 lists every path.
- **Editing and deleting.**
  - The author may edit the text. An edited comment shows *edited* with the time in its tooltip.
  - **Delete**: the author, and anyone with *manage* on the item (moderation, decision #6). A confirmation, then the
    comment is gone for everyone. The History keeps it for those with *History: View* and the clearance.
  - Changing the level: the author only (and admins).
- **Who may write.** *Report* access and above (decision #2). Readers read.
- **Offline**: posting, editing, deleting and changing the level work offline through the outbox like every row.
- **Live**: others' comments appear within a second (the live feed).
- **Elsewhere**:
  - The History: *Anna Muster commented*, with the text for those cleared. *Restore* doesn't apply.
  - *Recent changes* (doc 31): the verb *commented on*.
  - Not on map cards in this package (a comment count badge is decision #7).

### 4.2 Hidden without a trace: every path

The pull's level filter alone isn't enough: a comment can show through counts, timestamps, the History, people, errors
and live signals. Each path, and what this package does about it. The same rules hold for status reports, which have a
level already; where reports miss one today, it is fixed here too.

| # | Path | A trace would be … | Rule |
|---|---|---|---|
| 1 | The pull and the live channel | the row itself | `CommentRules.Visible` (item readable and `level <= clearance`) on the HTTP pull **and** on the live delivery, which uses the same descriptor. |
| 2 | Counts | *Comments (12)* when 11 are visible | Every count is computed from what the viewer has: on the device from its rows, on the server (MCP `get_item`, any later endpoint) through `Visible`. No count is stored on the item. |
| 3 | The item's own row | *Updated 2 min ago*, a new `rev`, the list sorted by *Updated* | Posting, editing, deleting or re-levelling a comment **never touches the `items` row** (no `updated_at`, no `rev`, no seq). A test asserts it. |
| 4 | The History | a line, an entry in an operation (*and 1 more change*), a timeline dot, an operation count | `HistoryPresenter.Visible` drops the rows before grouping; an operation made only of hidden rows doesn't exist for the viewer; `?operation=` of such an operation answers like an unknown one. |
| 5 | *Recent changes* (doc 31) | a line, *and 2 others*, a newer time, a *New changes* dot | It reads through `HistoryPresenter.Visible`: a hidden comment is no change, its author isn't counted in `userCount`, its time never becomes the line's time. |
| 6 | Persons on the device | the author arrives as a person of the item | `person_refs` gains `level` (default 1). An author ref from a levelled row carries the row's level, and the persons pull counts a ref only when `level <= clearance`. The same for report authors (the gap of §2.2). On a re-level the refs follow; the persons reconcile drops a person no longer referenced. |
| 7 | Errors | *forbidden* for a hidden id, *not found* for a made-up one | A patch, delete or MCP call on a comment the caller can't see answers exactly as for an id that doesn't exist (`not_found`, `current: null`). |
| 8 | Evictions | *A comment was removed* | A raise evicts silently: no toast, no list jump. The user's own unsent changes to it are dropped without a message. (They saw it before, so its existence is no news; the removal must not draw attention either.) |
| 9 | Presence | *Anna is writing a comment…* | The composer has no presence target: the level isn't known until posting. |
| 10 | The level picker | the name *Strictly confidential* shown to someone cleared for *Normal* | The picker offers levels up to the viewer's clearance only; a user cleared for *Normal* has no picker. A moderator with *manage* but lower clearance can't see – so can't delete – higher comments; only admins see all. |
| 11 | Search | an item found by words only a hidden comment contains | Comments are not in the global search at all (§2.3, as report bodies). Server search (MCP `search`) doesn't index comment text into the item; `list_comments` reads through `Visible`. |
| 12 | The Trash, delete confirmations | *Delete project and its 3 comments?*, *restored with 3 comments* | Such texts count visible rows only, or don't name comments at all (recommended). |
| 13 | Copying | a duplicated or converted item carrying hidden comments | *Duplicate…* and *Convert* don't copy comments. |
| 14 | Apps and the AI | an app or the chat reading comments | They read the device's rows (already filtered); a server dataset with comments, if ever, goes through `Visible`. |
| 15 | The traffic light and the status line set by a report (P48) | *Set from a report* when no report is visible | `health_source = report` keeps the report's id; the line says *from a report* (and links it) only when that report is on the device; otherwise just *Set by Anna Muster*. The History line likewise. |
| 16 | The sync cursor | the global `head` moving | Accepted: it counts every change of the instance, says nothing about one item, and moves for unrelated rows all the time. |

### 4.3 Data model: `comments` [S]

| Column | Type | Notes |
|---|---|---|
| `id` | uuid v7 | |
| `item_id` | uuid not null | FK items, cascade; `DeletedWithParent` |
| `body` | text not null | Markdown, 1–10,000 |
| `level` | smallint not null | 1–3, CHECK; ≤ the author's clearance on insert and on every level change |
| `edited_at` | timestamptz null | server-set when `body` changes |
| + synced-row columns | | `created_by` is the author; `deleted`, `delete_batch_id` |

Index `(item_id, created_at)`. IndexedDB 11: the store `comments` with the index `itemId`.

`sync_evictions.root_kind` and `DeleteRootKind` gain `comment` (migration `Comments`, the CHECK re-created).

`person_refs` gains `level` smallint not null default 1 (§4.2 #6), and its key becomes `(person, item, kind, level)`:
a person who wrote a *Normal* and a *Confidential* comment on one item has two refs, and a reader cleared for *Normal*
gets the person through the first one only. The migration recomputes the author refs of existing status reports
with their reports' levels.

### 4.4 Server

- `PGPM/Comments/CommentEntity.cs`, `PgpmDbContext.Comments.cs`, `CommentsTable : SyncTable<CommentEntity>`
  registered after `status_reports` in `SyncTables.cs`.
- `Parents`: the item, `DeletedWithParent: true`. `ItemOf` → `change_log.item_id`. `Patchable`: `body`, `level`.
  `ServerOwned`: `edited_at`.
- `Visible`: `CommentRules.Visible` = item readable **and** `level <= viewer.Clearance` (as `ReportRules.Visible`).
- `AuthorizeInsert`: *report* on the item. `AuthorizePatch`: the author (or admin). `AuthorizeDelete`: the author or
  *manage* on the item.
- `ValidateAsync`: the body's size; `level` 1–3 and ≤ the writer's clearance.
- `PatchAsync`: a raised level evicts the users cleared below it (`Confidentiality.UsersClearedBetween`,
  `AccessService.EvictAsync(…, DeleteRootKind.Comment, …)`), copied from `StatusReportsTable.PatchAsync`. Shared code
  between the two goes into a helper `LevelledRows.EvictOnRaiseAsync`.
- History: `HistoryCatalog.Tables` gains `comments`, labels for `body` and `level`, `HistoryPresenter.Visible` filters
  by level, `HistoryText` the verb *commented*. `RecentChangesReader` the verb.
- `PersonRefsInterceptor`: an author ref carries the level of the row it comes from (comments and status reports; 1
  for every other row), and a level change moves it. The persons pull and `ReconcilePersons` count a ref only with
  `level <= clearance`.
- `CommentsTable.ItemTouch => false`: no write to a comment changes its item's row (§4.2 #3); `SyncTable`'s default is
  checked so that no child table bumps its parent – if one does today, it is listed and left as is for unlevelled
  rows.
- `rejected` results and MCP errors for a comment outside `Visible` use the unknown-id code and `current: null`.

### 4.5 Client

- `local/tables.ts`: `comments` (`parents: items`, `root: 'comment'` for the eviction, defaults `{ level: clearance }`).
- `local/comments.ts`: `postComment`, `editComment`, `setCommentLevel`, `deleteComment`, `useComments(itemId,
  { limit })` (live query by the `itemId` index, sorted, tombstones out; never a whole-table read).
- `local/apply.ts`: a comment's tombstone is stored without its `body`, so a deleted text doesn't stay on devices until
  the 30-day sweep (doc 35 P58).
- `components/items/CommentsPanel.vue` (the right column), `views/items/ItemComments.vue` (the tab),
  `components/comments/CommentView.vue` (one comment: author, time, level tag, *edited*, ⋯ menu) and
  `CommentComposer.vue` (editor, level picker, Post). The composer keeps a draft in `drafts`
  (`comment:<itemId>`), as report drafts do.
- `views/items/historyText.ts`: the lines for comments.

### 4.6 MCP

`list_comments(item, limit)`, `add_comment(item, text, level?)` (level defaults to the token user's clearance),
`delete_comment(id)`. Writes go through `ToolWrites`, so the table's rules apply. `get_item` gets the comment count.

### 4.7 Tests

- **Server** (`CommentsTests`): visible only with read access and the clearance; insert needs *report*; a level above
  the clearance is refused on insert and patch; a raise evicts exactly the users between the levels; a lowering
  delivers to them on the next pull; delete by author and by *manage*, refused for others; cascade with the item to the
  Trash and back; `SyncRegistryTests` fixture row.
- **No trace** (`CommentsNoTraceTests`, one test per row of §4.2, for a reader cleared below a comment):
  - the pull and the live channel don't deliver it; `get_item`'s count leaves it out;
  - the item's `updated_at`, `rev` and seq are unchanged by its insert, edit, re-level and delete;
  - the History: no line, no part of an operation, no timeline entry, `?operation=` answers as unknown;
  - *Recent changes*: no line, not counted among the users, not the line's time;
  - its author is not a person on the reader's device (and the same for a confidential report's author – the fix of
    §2.2);
  - a patch, delete and MCP call by id answer `not_found`, as for a random id;
  - MCP `search` doesn't find the item by the comment's words;
  - a raise evicts without a client message; a lowering delivers it.
- **Client**: the default level is the clearance (1, 2, 3, admin 3); the picker is hidden at clearance 1; the panel
  shows 3 newest and the count; the tab's order and `?comment=`; offline post and delete.
- **End-to-end** (`e2e/comments.spec.ts`): Anna (cleared *Strictly confidential*) posts; Ben (cleared *Normal*) sees
  nothing – no comment, no count on the tab, no *Updated* change, no History line, no *Recent changes* line, and Anna
  not among Ben's persons if she is nowhere else on his items; Anna lowers it to *Normal*; Ben sees it live; Anna
  deletes it; it is gone for Ben. Axe audit of the panel and the tab.

---

## 5. P48 – Traffic light (W63–W65)

### 5.1 Behaviour

```
P-0042  Invoice capture with AI   [Prototype / PoC]  ● Yellow          12 days in status
                                                     └ click: ┌──────────────────────────┐
                                                              │ (●) Green  On track      │
                                                              │ (●) Yellow Needs attention│
                                                              │ (●) Red    At risk       │
                                                              │ ( ) Not set              │
                                                              │ ─────────────────────────│
                                                              │ ⟳ Evaluate from milestones│
                                                              │ ⊘ Switch off             │
                                                              └──────────────────────────┘
```

- **Which items.** Projects, ideas, leads and initiatives by default. *Administration → Settings → Traffic light*
  switches it per type (`app_settings.health_types`). Notes, tasks and meeting notes don't have one (decision #8).
- **States**: *Not set* (grey ring), **Green** *On track*, **Yellow** *Needs attention*, **Red** *At risk*. Never colour
  alone: each has its label in the tooltip and accessible name, and at full detail a symbol inside (✓, !, ✕) for
  colour-blind readers.
- **Easy to set** in one click and one choice, wherever the item appears:
  - the item page's header, next to the status badge (above);
  - the map side panel's quick edit (`ItemQuickEdit.vue`);
  - the list: a column *Traffic light* with an inline picker, a filter, and *Set traffic light* in the bulk actions;
  - P51's board cards (the dot, its menu).
  - Needs *edit* access. With *report* access, a status report can set it (decision #9), as it can the status line.
- **Who and when**: below the picker, *Set by Anna Muster · 27 Nov 2026, 14:32* (or *Evaluated from milestones*). Set
  by a status report, it says *from a report* with a link **only when the viewer has that report**; otherwise just *Set
  by Anna Muster* – a confidential report must not show through (§4.2 #15).
- **Switched off** per item: *Switch off* hides it everywhere for that item (header, card, list shows *Off*).
  *Switch on* in the header's ⋯ menu brings it back as *Not set*. Switching off needs *edit*.
- **On maps**: a dot left of the status pill on the card's head, and – unlike the head – drawn as an SVG circle at the
  card's top-right corner also at lower detail, so a zoomed-out map still shows red projects. A map setting
  *Traffic lights on cards* (`maps.settings.cardHealth`, default on), as the status line has.
- **Evaluate from milestones** (projects, the only type with milestones; hidden for others):
  - The client computes a suggestion and shows it with its reason: *Yellow – 1 milestone overdue: M3 Pilot (5 days)*.
    *Apply* sets it. Nothing changes without the click.
  - The rule (pure function `evaluateHealth(milestones, today)` in `domain/health.ts`; open = not done, not cancelled,
    a gate not counting as done):
    - **Red**: an open milestone or gate overdue by more than 14 days, or 2 or more overdue, or a gate decided *no-go*
      that is the latest decision.
    - **Yellow**: one open milestone or gate overdue by up to 14 days, or a gate due within 7 days whose Definition of
      Done is less than half complete.
    - **Green**: none of these, and at least one milestone.
    - No milestones: *Nothing to evaluate*, the button disabled with that reason.
  - The thresholds are fixed in this package (decision #10). An automatic mode that follows the milestones by itself is
    later (decision #11).

### 5.2 Data model

`items` gains (migration `TrafficLight`):

| Column | Type | Notes |
|---|---|---|
| `health` | text null | `green` \| `yellow` \| `red`; null: not set (CHECK) |
| `health_off` | bool not null default false | switched off |
| `health_changed_at`, `health_changed_by` | | server-set when `health` changes, as `status_line_changed_*` |
| `health_source` | text null | `manual` \| `milestones` \| `report`: what the *Set by* line says |
| `health_report_id` | uuid null | the report that set it (`health_source = report`); the client names it only when the report is on the device |

CHECK: `health` and `health_off` only on types with `HasHealth` (from the catalogue). `app_settings.health_types`
text[] (default the four types). No index in IndexedDB: the list filters in memory, as for the status. No new
IndexedDB version.

`status_reports` gains `sets_health` text null (decision #9), applied as `sets_status_line` is.

### 5.3 Server, client, MCP

- **Server**: `ItemsTable` – `Patchable` gains `health`, `health_off`, `health_source`; `ServerOwned` the stamps;
  `StampHealth` beside `StampStatusLine`; validation against `app_settings.health_types`. `HistoryCatalog` labels;
  `HistoryText` *set the traffic light to Red*.
- **Client**: `domain/health.ts` (states, labels, colours, `evaluateHealth`), `components/items/HealthBadge.vue` (the
  dot and its popover), `ItemView.vue` header, `ItemQuickEdit.vue`, `itemList.ts` (column, filter), `BulkActions.vue`,
  `maps/cards.ts` (`CardModel.health`), `ItemCard.vue`, `maps/model.ts` and `MapProperties.vue` (the setting),
  *Administration → Settings*. Colours checked for 3:1 in both themes and High Contrast.
- **MCP**: `update_item` accepts `health` (`green`, `yellow`, `red`, `none`, `off`); `get_item` and `search` return it;
  `evaluate_health(project)` returns the suggestion and its reason without writing (the rule is mirrored in C#,
  `HealthRule.cs`, with shared test cases in a JSON file both test suites read).

### 5.4 Tests

`evaluateHealth` table tests (each rule, the boundaries 14 and 7 days, cancelled and done, gates without a decision,
no milestones) – the same JSON cases for `HealthRule.cs`; the server refuses health on a note and on a type switched
off in the settings; the card draws the dot at every detail level and hides it when off or with the map setting off;
end-to-end: set *Red* in the header, see it on the map card live in a second browser, evaluate a project with an
overdue milestone and apply *Yellow*.

---

## 6. P49 – Items inside items: a parent, access from the root (W59, W70)

Tasks below a project, subtasks below a task, meeting notes below any item: they all need **one item below another**.
This package builds that once, for item types that allow it (`ItemTypeInfo.Parents`).

### 6.1 Rules

- `items.parent_item_id` (null: a top-level item) and `items.root_item_id` (server-set: the topmost ancestor; null for
  top-level items).
- Only types with `Parents` may have a parent, and only of those types:

  | Type | May sit below |
  |---|---|
  | task | any item type (a project, an idea, …, a meeting note, or another task: a subtask) |
  | meeting note | any item type except tasks and meeting notes |
  | every other type | nothing (top-level only) |

- **Depth**: at most 3 levels below the root (project → task → subtask → sub-subtask). Deeper is refused (decision
  #13).
- **Access comes from the root.** A child item has **no shares of its own**. Whoever can read the root reads the whole
  tree, at the root's level. Its *Share* button reads *Access comes from P-0042 Invoice capture* with a link.
  - Two exceptions widen it: the child's owner keeps *manage* on their own child, and a person assigned with a
    granting role gets that role's access to the child (and only the child). Both are what `Readable` already does for
    every item, so nothing new.
  - *Report* access on the root lets one tick tasks done, move them on a board and comment (decision #14).
- **A child without a parent** (a standalone task, a standalone meeting note) is a top-level item: its own owner,
  shares and Default Share, like any item.
- **Moving**: the parent can change within the same root (a subtask to another task of the project). Moving to another
  root, or to or from top level, is *Move to…* with a confirmation, since access changes; the server recomputes
  `root_item_id` for the subtree and evicts those who lose access (decision #15).
- **The Trash**: deleting an item trashes its children in the same batch (`DeletedWithParent`), and *Restore* brings
  them back. Deleting a child alone trashes it with its own children.
- **Converting** an idea into a project leaves its children with the idea. *Move to…* moves them.

### 6.2 Server

- Migration `ItemParents`: the two columns, FK `parent_item_id` → items (no cascade: the sync deletes), index
  `(parent_item_id)` and `(root_item_id)`, CHECK *a parent only on types that allow one*.
- `ItemsTable`: `parent_item_id` insertable and patchable (with the move rules); `root_item_id` server-owned;
  `ValidateAsync` checks the parent's type against the catalogue, the depth, and that no cycle forms.
- `AccessService.Readable`: an item is readable when it, **or its root**, passes today's test:

  ```csharp
  var readableRoots = /* today's predicate on items */;
  return items.Where(i => readableRoots.Contains(i.RootItemId ?? i.Id) || /* the owner and role exceptions on i */);
  ```

  `ItemAccessAsync` takes the higher of the child's own (owner, role) and the root's access. `item_shares` refuses rows
  on a child. `object_grants` stays per root, so no view change.
- `EvictAsync` for an item evicts its subtree. `UsersWithItemAccessAsync` for a child is the root's.
- The History: `ItemOf` of a child returns **its own id** (it has its own History). *Recent changes* folds a child's
  changes into **its root's line** (*Ben Keller updated project P-0042 Invoice capture*), so 40,000 tasks don't
  flood the Dashboard; the reshaped query (§2.3) groups by `coalesce(root_item_id, item_id)`.
- Measure the pull with 50,000 items of which 40,000 children (doc 07; doc 34's scale, doc 35 §8): `root_item_id`
  keeps the test one indexed lookup.

### 6.3 Client

- `local/tables.ts`: the indexes `items.parentItemId` and `items.rootItemId` (IndexedDB 11).
- `local/items.ts`: `childrenOf(id, type?)`, `ancestors(id)`, `moveItem(id, parentId)`.
- The header shows the path: *P-0042 Invoice capture › T-12 Contract draft › T-15 Legal review*.
- `ShareDialog`: the *Access comes from* state for children.
- The parent picker of *Move to…* reads only while open, by the `type` index, without subtasks (doc 35 P57).

### 6.4 Tests

Access: a reader of the root reads a grandchild; removing the share evicts the subtree; a child refuses shares; the
owner and role exceptions; depth 4 refused; a cycle refused; a type not allowed below another refused; *Move to…* to
another root evicts; the Trash takes and restores the subtree.

---

## 7. P50 – Tasks (W59–W61, W66)

### 7.1 Behaviour

- **A new item type `task`**, key `T-12`, icon `pi pi-check-square`, menu entry **Tasks** under *Work* (after
  *Initiatives*), shown by the menu rule of doc 20 §5 (the right *Tasks: Create*, or tasks on the device).
- **Fields**: title, description (Markdown), **done** (a checkbox), **status** (§7.2), **due date**, **assignee**,
  owner, colour, tags, attachments, links, comments (P47), History. No sections, no reports, no milestones, no traffic
  light.
- **Done.** A checkbox, with `done_at` and `done_by` recorded. When the board has a *done column* (§7.2), the two go
  together: moving a task there ticks it, ticking it moves it there, unticking moves it to the first column.
- **Assignee.** One person (decision #16), picked like any person, external persons included. *Assigned to me* is the
  person linked to the user. The assignee is stored as an **assignment** with the seeded role *Assignee* (grants
  nothing by default; an admin may make it grant *report*). That reuses the person on the device, the person pickers,
  person cards' *Show assignments*, and access by role, with no new person reference.
- **Subtasks** (P49): a task's page has a **Subtasks** checklist in the Overview – tick, title, assignee avatar, due
  date, drag to reorder, *Add subtask* inline. A subtask opens as a task page of its own (with its own subtasks, up to
  the depth).
- **Only the top level shows** in the *Tasks* list, on boards, in search results' first page and on the Dashboard. A
  top-level task is a task whose parent is not a task. Each shows its progress (*2 / 5*) and, with a subtask
  overdue, the overdue mark. Search finds subtasks too, labelled with their path. The progress and the mark read the
  subtasks with `rowsOfIds(db, 'items', 'parentItemId', shownIds)` – one indexed `equals` per **shown** task, never
  `anyOf` and never every task (§2.3).
- **Tasks are switched on per item, and are off by default.** Each project (and each idea, lead, initiative, note or
  meeting note: every type that can have tasks below it) has *Tasks* in its *Details* panel, a switch, **off** for
  new and existing items. Switching needs *edit* on the item and is an ordinary change of the item: offline too, in
  the History (*switched tasks on*).
  - **Off**: no Tasks tab, no *New task* on the item, no task count, and the item isn't offered as a parent anywhere
    (the *Tasks* page's *New task*, MCP). The server refuses a new task below it.
  - **On**: the **Tasks** tab appears (after *Overview*) with the item's top-level tasks as a list or a board (P51),
    and *New task* (edit access on the item). The tab carries the count of open tasks.
  - **Switching off an item that has tasks** asks first (*3 open tasks*). The tasks are kept, not deleted: the tab
    goes, and they still show on the *Tasks* page, on the Dashboard and in their assignees' lists, with their item's
    name, so nobody loses a task assigned to them. Switching on again shows the tab with them as they were (decision
    #28).
  - A **project template** can switch tasks on for the projects made from it (decision #27).
- **The *Tasks* page** (`/tasks`): quick filters *Assigned to me* (default), *Created by me*, *All*; *Open* / *Done*;
  grouped by the item they belong to (*Without item* last); list or board (P51). *New task* creates a standalone task
  or one below a chosen item. *Assigned to me* (the default) reads the assignments by `personId`, then those tasks by
  `bulkGet`. *All* reads the tasks by the `type` index – the page's one large read, held by the slow-query rule – and
  shows the open top-level ones, 50 per item group with *Show more*. The lookups (assignments, links, subtasks) are read
  with `rowsOfIds` for the **shown** tasks, not with `rowsOfType('task')`, which would cross `BY_INDEX_MAX` and read
  whole tables (§2.3). A ticked task shows ticked at once (the overlay, §7.4).
- **Dashboard**: a block **My tasks** (order 14, half width): my open top-level tasks, overdue first, then by due
  date, 5 with *Show more*; a tick marks one done in place. It reads the assignments by `personId`, then the tasks by
  `bulkGet`, as *Assigned to me*.
- **Maps**: a task card shows a checkbox state, the assignee's avatar, the due date and the subtask progress. Cards are
  placed like any item (library panel, MCP).

### 7.2 Board columns: separate from the statuses

A task's place on a board has **nothing to do with the configured statuses** of the other types (`statuses`,
*Administration → Statuses*). No shared table, no admin page, no categories, no templates. The columns are a
**field of the item the tasks belong to**:

- **Every item's Tasks board has its own columns**, stored on that item (`items.task_columns`). A new board starts with
  **To do · In progress · Done** (a constant in code); nothing is stored until someone changes them.
- **Who and how**: anyone with *edit* on the item, right on the board – *+ Add column* at the end; a column header's ⋯
  menu: *Rename*, *Colour*, *Done column* (at most one per board), *Remove*; drag a header to reorder. It is an
  ordinary change of the item, so it works **offline**, syncs, is in the History (*changed the task board's
  columns*), and two editors changing the columns at once get the usual sync conflict on that field.
- **Removing a column** with tasks in it moves them to the first column, in the same change.
- **A task stores the key of its column** (`task_column`). A missing or unknown key shows the task in the first column.
- **Stored once per board.** The column list lives on the one item (P-0042 holds `[To do, In progress, Review,
  Done]` once, however many tasks it has); each task holds only its short key, the size of a status id. Items with
  the built-in columns store nothing (`null`), and tasks never have the field. Renaming, recolouring, reordering or
  adding a column writes only the item; removing one also writes the tasks that were in it; moving a task writes only
  its key.
- **Subtasks** have no column: they live in their task's checklist, not on boards (only the top level shows, W59).
- **Standalone tasks** (below no item) use the built-in three columns; they can't be changed (decision #17).
- **The *Tasks* page** shows tasks of many items, each with its own columns. Its board has two columns, **Open** and
  **Done** (the checkbox), and each card shows its column's name. Filtered to one item, it shows that item's board
  (decision #17).

### 7.3 Data model

`items` gains (migration `Tasks`; CHECKs: only on tasks):

| Column | Type | Notes |
|---|---|---|
| `task_done` | bool not null default false | |
| `task_done_at`, `task_done_by` | | server-set |
| `task_column` | text null | the key of the task's column on its item's board; null or unknown: the first column. Top-level tasks only |
| `task_due` | date null | |
| `sort_key` | text null COLLATE "C" | fractional; a task's place within its column and among its siblings; `NotInHistory` (reordering writes no `change_log` row, §2.3) |

`items` gains two more columns, on every type that can have tasks below it (all but tasks):

| Column | Type | Notes |
|---|---|---|
| `tasks_enabled` | bool not null default false | the switch; false for every existing item after the migration |
| `task_columns` | jsonb null | `[{ "key": "k3f9", "name": "Review", "color": "#7c3aed", "done": false }, …]`: 1–12 columns, names 1–40 and unique on the board, keys 1–12 characters and unique, at most one `done: true`; null: the built-in *To do* · *In progress* · *Done* (done) |

- `project_templates.tasks_enabled` bool not null default false: the value a new project from the template starts
  with (decision #27).
- `assignment_roles`: the seeded role *Assignee* (fixed id, `grants = none`), and assignments on tasks are limited to
  one with that role (the task's assignee); other roles may be added too, as on every item.
- `ItemType`, `group_rights.area`, `default_shares.area`, `saved_views.item_type`: `task` and the area **Tasks**
  (*Create*, *Manage All*). Grants: decision #18. `statuses` is untouched: tasks have no rows there.
- No new table and no IndexedDB index: a board groups its item's tasks in memory (they come by `parentItemId`, P49).

### 7.4 Server, client, MCP

- **Server**: the catalogue entry (P46); `ItemsTable` – validation of `task_columns` (`TaskColumns.cs`, with the
  built-in three) and of the task fields, stamps for `task_done`, and the coupling of done and the done column (on a
  patch of either, the server sets the other from the parent's columns, so two offline devices converge); History
  labels and verbs (*completed*, *reopened*, *moved to Review*, *changed the task board's columns*); *Recent changes*
  verbs.
- **Server, the switch**: `ItemsTable` – a task insert (or a move) below an item with `tasks_enabled = false` is
  rejected (`tasks_disabled`), as is a task below a type that can't have tasks. Switching off never touches the tasks.
  A new project takes its template's `tasks_enabled`.
- **Client, the switch**: `tabRules` gets a rule that reads the item, not only its type (`{ tab: 'tasks', when:
  (item) => item.tasksEnabled }`), so `itemTabs` takes the item; the switch in `ItemDetailsPanel.vue`; the parent
  pickers list only items with tasks on; a link to `/<list>/:id/tasks` on an item with tasks off opens the Overview.
- **Client, at scale** (§2.3): `local/listLookups.ts` exports `rowsOfIds`; `local/pendingOverlay.ts` holds the
  state of ticks and moves made on this tab (row id → patched fields) until a live answer carries the row's new
  `rev`, so lists and boards show them at once even when their query is held; the parent pickers read only while open,
  by type, without subtasks.
- **Client**: `itemTypes.ts` entry; `local/tasks.ts` (`toggleDone`, `moveTask`, `columnsFor(scope)`,
  `topLevelTasks`, `progress`); `views/tasks/TasksView.vue`; `components/tasks/SubtaskList.vue`, `TaskCard.vue`,
  `TaskTab.vue`, `BoardColumnMenu.vue`; `domain/taskColumns.ts` (the built-in three, validation – the same rules as
  `TaskColumns.cs`); `views/home/MyTasksBlock.vue`; the map card's task extras.
- **MCP**: `create_task` comes with `Creatable` (with `parent`, `assignee`, `due`, `column` by name); `list_tasks(
  assignee?, item?, done?)`; `complete_task(id, done)`; `move_task(id, column)`; `get_item` returns an item's columns.

### 7.5 Tests

Done ↔ done column in both directions, also offline on two devices (the server's coupling wins), and no coupling on a
board without a done column; `task_columns` validation (size, names, keys, one done column) on both sides; an unknown
key shows in the first column; removing a column moves its tasks in the same change; the built-in three on a new board
and on standalone tasks; subtasks hidden from `/tasks`, the board and the Dashboard, shown in the checklist; progress
(decision #13); one *Assignee* only; *Assigned to me*; menu entry by right and by presence; the switch: off for new
and migrated items, no tab and no *New task* while off, a task insert below an item with tasks off rejected (also one
queued offline before someone else switched it off: the usual rejection toast), switching off keeps the tasks on the
*Tasks* page and the Dashboard, on again shows them, a template's value taken by a new project, the tab's URL on an
item with tasks off opens the Overview; end-to-end: switch tasks on for a project, create a task, add two subtasks,
tick one, the card shows *1 / 2*, drag the task to *Done*, the tab's count drops; switch tasks off, the tab is gone,
the task is still on the *Tasks* page.

---

## 8. P51 – Boards for every type (W61, W62)

### 8.1 Behaviour

```
Projects                                              [≡ List] [▦ Board]   Saved views ▾
┌ Idea (3) ───────────┐ ┌ Prototype / PoC (2) ┐ ┌ MVP (4) ─────────────┐ ┌ Operation (7) ┐
│ ┌─────────────────┐ │ │ ┌─────────────────┐ │ │ ┌──────────────────┐ │ │ …             │
│ │● P-0042         │ │ │ │● P-0051         │ │ │ │● P-0017          │ │ │               │
│ │Invoice capture  │ │ │ │Supplier portal  │ │ │ │Data platform     │ │ │               │
│ │AM · 12 d        │ │ │ │BK · overdue     │ │ │ │CR · 3 / 8 tasks  │ │ │               │
│ └─────────────────┘ │ │ └─────────────────┘ │ │ └──────────────────┘ │ │               │
└─────────────────────┘ └─────────────────────┘ └──────────────────────┘ └───────────────┘
```

- **A *Board* view** next to *List* on every list page with statuses (ideas, leads, projects, initiatives, tasks) and
  on every item's Tasks tab (where tasks are switched on). Notes and meeting notes have no statuses and so no board (decision #19).
- **Columns**: on a Tasks board, the item's own columns (§7.2). On the other types' boards, the configured statuses
  in their order (archived ones left out, a column for an archived status only while
  items are in it). *Closed* statuses fold into a narrow column that opens on click (decision #20).
- **The filters, search and saved views of the list apply.** The board is a mode of the same page: the saved view
  stores `mode: 'board'` beside its filters.
- **A card**: traffic light (P48), key, title, owner's or assignee's avatar, days in status or overdue mark, and the
  type's extras (a project's milestone progress, a task's subtasks and due date). Click opens the item; the side of
  the card has the quick menu (status, traffic light, assignee).
- **Moving a card** changes its status. The rules are today's (§2.2):
  - edit access, and the type's status right (*Initiatives: Triage* for initiatives);
  - a project only into statuses its template allows – a column it can't enter is dimmed while it is dragged, and a
    drop there is refused with the reason;
  - leaving an item without the right in place, with the reason in a toast.
  - A status that suggests something (a gate's decision, a conversion) is not triggered by a drag, as it isn't by the
    select today.
- **Order within a column**: tasks keep a manual order (`sort_key`, dragged). The other types follow the list's sort
  (default: days in status); there is no manual order for them (decision #21), so no new column on their items.
- **Without a pointer**: each card's quick menu has *Move to →* with the columns; the keyboard picks a card up with
  Space, moves it with the arrow keys and drops it with Space, announcing each step in a live region.
- **Phones**: one column at a time with the column names as tabs; *Move to →* instead of dragging.
- **Large boards**: each column shows 50 cards and *Show more*; the list's filters narrow it. A column renders only
  its visible cards (the list's virtual scroller). The cards' extras (milestone progress, subtasks) are read for the
  shown cards only, with `rowsOfIds` (§2.3).

### 8.2 Client only

No server change: a drop is the same patch as the status select, through `bulkPatch`'s rules.

- `components/board/BoardView.vue`, `BoardColumn.vue`, `BoardCard.vue` (generic: columns, cards, an `onMove`
  callback), `composables/useBoardDrag.ts` (pointer events with touch, autoscroll, keyboard).
- **Drag-and-drop: own pointer code**, as the map canvas has (decision #22). The alternatives were native HTML5 drag
  and drop (no touch, poor keyboard story) and SortableJS / `vue-draggable-plus` (a dependency for one feature, and the
  keyboard moves still to write).
- `views/items/boards.ts`: columns per type – the configured statuses for ideas, leads, projects and initiatives (the
  template's allowed statuses per card), the item's `task_columns` for a Tasks board, *Open* / *Done* across items –
  and `canMove(card, column)` reusing `allowedStatuses` and `canChangeStatus`. The two kinds of column share the
  components, not the data.
- `ItemList.vue`: the *List* / *Board* toggle in the `FilterBar`'s end slot; `local/savedViews.ts` – `definitionOf`
  and `sameDefinition` keep `mode`.
- **A drop shows at once**: the board applies P50's `pendingOverlay` to its cards, since its query may be held up to
  5 s (§2.3). A drop is one mutation (status or column, and `sort_key`), so the live feed carries one commit per drag.

### 8.3 Tests

`canMove` per type and rule (template, triage, read access); the saved view keeps the mode; keyboard moves; a refused
drop leaves the card and says why; end-to-end: drag a project to *MVP*, a colleague sees it move; drag a task to *Done*
and its checkbox ticks; axe audit of a board, light and dark, desktop and phone.

---

## 9. P52 – Meeting notes (W69–W73)

### 9.1 Behaviour

- **A new item type `meeting`**, shown as **Meeting note**, key `M-7`, icon `pi pi-comments`, menu entry **Meeting
  notes** under *Work* (by the same menu rule; right **Meeting notes: Create**).
- **Fields**:
  - **Title**, **date** with **start and end time** (default: now, rounded to the half hour, one hour), **place**
    (one line, a room or a link).
  - **Attendees**: persons, external ones included, as assignments with the seeded role *Attendee* (grants nothing by
    default, as *Assignee*). Shown as avatars with names; *Add attendee*; persons not in the directory are added as
    external persons on the spot.
  - **The note**: one Markdown editor field – the item's `description`, with the editor's full mode (headings,
    checklists, tables, pasted images, item links), *Save* stays, *Save & close* closes (doc 21 §6).
  - **Attachments**: the items' `AttachmentsPanel`, uploaded and cached as every item's.
  - **Comments** (P47), **links**, **History**, Trash, owner, colour, tags.
  - No status, sections, reports, milestones or traffic light.
- **Attached to every object** (P49): a meeting note below a project, idea, lead, initiative or note. Each of those
  gets a **Meetings** tab (after *Tasks*) listing its meeting notes newest first, with *New meeting note* (edit access
  on the item). A standalone meeting note has its own sharing. Below an item, it reads the item's access (decision
  #23).
- **Action items**: with tasks switched on for the meeting note (off by default, as for every item), the note's page
  has *Add task* – a task below the meeting note (P50), shown under the note as *Tasks from this meeting*. Optional;
  the plain Markdown checklist keeps working.
- **On a map** a meeting note's card **shows its note**:

  ```
  ┌──────────────────────────────────────────┐
  │ ▣ M-7 · 3 Dec 2026, 14:00–15:00          │
  │ Steering committee, December             │
  │ 👤👤👤 +4                                 │
  │ ──────────────────────────────────────── │
  │ ## Decisions                             │
  │ - PoC extended to 20 Dec                 │
  │ - Budget for phase 2 approved            │
  │ ## Open points                           │
  │ - Vendor contract …                      │
  └──────────────────────────────────────────┘
  ```

  - The rendered Markdown (headings, lists, bold – no images or tables on the card) fills the card's height. The card
    is resizable like every card (compact: 3 lines; expanded: up to 20; resized: as many as fit), and a fade marks
    cut text.
  - At lower detail only the title and date, as other cards. The note is no list column either (doc 35 §8): a list
    of meeting notes reads no note text.
  - Click opens it in the side panel with the whole note, editable.
  - Rendering stays cheap: the card's Markdown is rendered once per change and cached by `rev`, as the excerpt is
    today.
- **Dashboard**: none in this package (a *Next meetings* block later).

### 9.2 Data model

`items` gains (migration `MeetingNotes`; CHECKs: only on meetings):

| Column | Type | Notes |
|---|---|---|
| `meeting_start` | timestamptz null | required on meetings |
| `meeting_end` | timestamptz null | ≥ start |
| `meeting_place` | text null | ≤ 200 |

`ItemType` and the CHECKs: `meeting`; `Area` **MeetingNotes** (*Create*, *Manage All*); `assignment_roles`: the seeded
*Attendee*. The note is `description`, attachments are `files.item_id`: nothing new.

### 9.3 Server, client, MCP

- **Server**: the catalogue entry; `ItemsTable` validation; History labels (*held on*, *place*); MCP `search` finds the
  note's text.
- **The global search** (`local/search.ts` `prepareItem`): a meeting note's and a task's description enter the corpus
  cut to their first 1,000 characters (decision #29); title, key, place and date in full.
- **Client**: `itemTypes.ts` entry (its side panels: date and place, attendees); `components/meetings/
  MeetingHeader.vue`, `AttendeesPanel.vue` (on `AssignmentsPanel`), `views/items/ItemMeetings.vue` (the tab);
  `maps/cards.ts` and `ItemCard.vue` – a `meeting` body that renders the note with the card's height.
- **MCP**: `create_meeting_note` (with `parent`, `start`, `end`, `place`, `attendees`, `note`), `list_meeting_notes(
  item?)`; `get_item` returns attendees and the note.

### 9.4 Tests

Validation (end before start, a meeting below a task refused); attendees as assignments with the role; the tab lists
the item's notes; a reader of the project reads its meeting notes and their attachments; the card renders the note to
its height and the fade; end-to-end: from a project's *Meetings* tab create a note, add two attendees, write the note,
attach a PDF, place the note on the project's map and read the decisions on the card.

---

## 10. P53 – Flags on maps (W68)

### 10.1 Behaviour

- The map toolbar gets the tool **Flag** (next to *Icon*). It opens a popover:
  - a search box (*Switzerland*, *CH*, *Schweiz*) on top, focused;
  - *Recent* (the last 8 flags used on this device);
  - all flags in a grid, sorted by name in the user's language;
  - arrows, Enter, Esc, as the icon palette.
- **The set**: the 249 ISO 3166-1 alpha-2 countries and territories, plus the **European Union** and the **United
  Nations** (decision #24). Names come from the browser's `Intl.DisplayNames` (offline, translated, nothing to ship).
- **On the canvas**: a flag 64 × 48 px (4:3) by default; resizable 16–512 px keeping its proportions; an optional
  caption below (≤ 60, as icons); a thin border so white flags show on white; *Rounded* or *Circle* in the style
  editor. Accessible name: *Flag: Switzerland – Zurich office*.
- At low detail: a rectangle of the flag's main colour (precomputed), no paths.
- *Change flag* in the side panel; lines connect to flags; the filter bar counts them among drawings; map templates,
  the clipboard, undo and the map preview handle them.

### 10.2 How flags are drawn: the options

| | Option | For | Against |
|---|---|---|---|
| **1** | **Generated SVG module** (recommended) | at build time `tools/gen-flags.mjs` reads a pinned MIT set (`flag-icons`, 4:3), optimises each with SVGO, **prefixes every `id`** (flags use gradients and clip paths, which would clash on one canvas), and writes `maps/flags.generated.ts` – one lazy chunk (`import('./flags.generated')`), loaded the first time the tool or a map with flags opens. A js chunk, so the service worker precaches it and it works offline. Drawn as nested `<svg viewBox>`s, plain SVG, no `foreignObject`. | the chunk: the set is ~1 MB unoptimised; after SVGO ~400 KB, ~150 KB gzipped (to measure in the spike, budget 200 KB gzipped). A few flags with coats of arms (Spain, Mexico …) are heavy: they get simplified or replaced by the set's simpler variant. |
| 2 | 251 `.svg` files in `public/flags/`, drawn as `<image href>` | the browser caches them; tiny js | the precache must add them (`globPatterns`), 251 requests on a first map; `<image>` in SVG isn't styled (border, circle via clip). |
| 3 | Emoji regional indicators (🇨🇭) | no assets | doc 21 §7.3's reasons: Windows has **no flag emoji** at all (it shows *CH*), Linux lacks them without a colour emoji font. |
| 4 | Flags as icon keys (`icon` kind, `config.icon = 'flag-ch'`) | no new kind | the icon kind's colour override and square shape don't fit; 251 keys in the server's icon list. |

**Recommendation: 1**, with a new element kind `flag`.

### 10.3 Data model, server, client, tests

- **Data model**: `map_elements.kind` gains `flag` (migration `MapFlags`, `ck_map_elements_kind` re-created);
  `config.flag` – a lower-case ISO alpha-2 code, or `eu`, `un`; `text` the caption; `style.shape` `rect` \| `rounded`
  \| `circle`. No IndexedDB version.
- **Server**: `MapElementsTable.ValidateFlag` – the code in `FlagCodes` (a list generated by the same script into
  `PGPM/Maps/FlagCodes.g.cs`, so client and server agree), caption ≤ 60, proportions 4:3 (or 1:1 for circle). MCP
  `add_map_element` accepts `kind: flag`.
- **Client**: `tools/gen-flags.mjs`, `maps/flags.ts` (lazy loader, names via `Intl.DisplayNames`, recents in
  localStorage), `maps/elements/FlagElement.vue`, `SceneLayer.vue`, `maps/tools.ts`, `chrome/MapToolbar.vue` and
  `chrome/FlagPicker.vue`, `MapSidePanel.vue` (`KIND_LABELS` etc. force the entries), `StyleEditor.vue`,
  `maps/filter.ts`, `maps/preview.ts`. The licence file names `flag-icons` (MIT).
- **Tests**: every generated flag parses and has only prefixed ids; the server refuses an unknown code; the picker
  finds *Schweiz* in a German browser and *CH*; the chunk loads once; a map with 200 flags pans at 60 fps (doc 07's
  map benchmark); end-to-end: place Switzerland and Germany, a colleague sees them live, offline after a reload the
  picker still works.

---

## 11. Data model, all packages

| Table | Change | Package | Migration |
|---|---|---|---|
| `comments` | new [S] | P47 | `Comments` |
| `person_refs` | `level`, in the key; report authors' refs recomputed with their levels | P47 | `Comments` |
| `sync_evictions` | `root_kind` gains `comment` | P47 | `Comments` |
| `items` | `health`, `health_off`, `health_changed_at/by`, `health_source`, `health_report_id` | P48 | `TrafficLight` |
| `app_settings` | `health_types` | P48 | `TrafficLight` |
| `status_reports` | `sets_health` (decision #9) | P48 | `TrafficLight` |
| `items` | `parent_item_id`, `root_item_id` | P49 | `ItemParents` |
| `items` | `task_done`, `task_done_at/by`, `task_column`, `task_due`, `sort_key`, `tasks_enabled` (default false), `task_columns`; `type` gains `task` | P50 | `Tasks` |
| `project_templates` | `tasks_enabled` (default false) | P50 | `Tasks` |
| `assignment_roles` | seeded *Assignee* | P50 | `Tasks` |
| `group_rights`, `default_shares` | area **Tasks** | P50 | `Tasks` |
| `saved_views` | `item_type` gains `task`; `definition.mode` (no migration: free JSON) | P50, P51 | `Tasks` |
| `items` | `meeting_start`, `meeting_end`, `meeting_place`; `type` gains `meeting` | P52 | `MeetingNotes` |
| `assignment_roles` | seeded *Attendee* | P52 | `MeetingNotes` |
| `group_rights`, `default_shares`, `saved_views` | area **MeetingNotes**, type `meeting` | P52 | `MeetingNotes` |
| `map_elements` | `kind` gains `flag` | P53 | `MapFlags` |

IndexedDB **11** adds `comments` (index `itemId`) and the indexes `items.parentItemId` and `items.rootItemId`. Built in another order, each package that changes the
local schema takes the next version.

Configuration packages: the roles *Assignee* and *Attendee*, and `app_settings.
health_types` are package content; `spec/config-package.schema.json` and both checkers follow.

## 12. Security review

To add to [06](06-security-review.md):

| # | Area | Finding | Handling |
|---|---|---|---|
| S-a | Comments | A comment above a reader's clearance must leave no trace that it exists: not the row, a count, the item's *Updated*, the History, *Recent changes*, its author among the reader's persons, an error code, presence, search, or a *from a report* line. | The sixteen rules of §4.2, each with its test in `CommentsNoTraceTests`. |
| S-a2 | Status reports (existing) | A confidential report's author becomes a person on the device of readers not cleared for it (`PersonRefsInterceptor` ignores the level). | Fixed in P47: `person_refs.level` (§4.2 #6). |
| S-b | Comments | Raising a level must remove it from devices that had it. | Eviction `comment`, as reports'. |
| S-c | Comments | Markdown from other users. | Rendered with the existing sanitising Markdown renderer; no raw HTML. |
| S-d | Items inside items | A child must not be readable by someone who can't read its root, and a child must not widen the root's access. | `Readable` by root; shares refused on children; the exceptions (owner, role on the child) give access to the child only; tests. |
| S-e | Items inside items | *Move to…* changes who may read a subtree. | Needs *manage* on both roots; evictions for those who lose access; audited. |
| S-f | Board columns | A JSON field users write. | Validated on the server (`TaskColumns.cs`: shape, sizes, at most 12, one done column); *edit* on the item, as every field. |
| S-g | Flags | SVG inserted as markup. | Only build-time content from a pinned package, generated and reviewed in the repo; never user SVG; the server accepts codes, not markup. |

## 13. Decisions to confirm

| # | Question | Recommendation |
|---|---|---|
| 1 | Package order | **P46 → P47 → P48 → P53** (each useful alone, P53 independent), then **P49 → P50 → P51 → P52**. |
| 2 | Who may comment? | **Report access and above.** Readers read only, as everywhere else. Alternative: everyone who reads. |
| 3 | Comments on maps, milestones or reports too? | **Not now.** Items only. Reports have their review note (doc 21 §4). |
| 4 | Where does the Comments tab go? | **Right after Overview.** |
| 5 | Pasted images and files in comments? | **Not in P47.** Text and links only; attachments belong to the item. Images need `files.comment_id` and level-following files – a later package. |
| 6 | Who may delete a comment? | **The author and anyone with manage on the item.** |
| 7 | A comment count on map cards? | **No** in P47; easy later as a badge. |
| 8 | Which types have a traffic light? | **Projects, ideas, leads, initiatives**, switchable per type in the settings; not notes, tasks, meeting notes. |
| 9 | May a status report set the traffic light? | **Yes**, as it sets the status line: the report form gets an optional *Traffic light*, applied when the report is accepted in its review (doc 21 §4.5). |
| 10 | The evaluation's thresholds | **Fixed**: red at > 14 days overdue or ≥ 2 overdue or a no-go; yellow at any overdue or a gate due in 7 days with DoD < 50 %. Configurable later. |
| 11 | Evaluate automatically all the time? | **No**: a button with a suggestion, as asked. A per-project *Automatic* mode later. |
| 12 | Should the evaluation count overdue tasks too (after P50)? | **Yes, after P50, where tasks are switched on**: an overdue top-level task counts as an overdue milestone for yellow, never alone for red. |
| 13 | Depth of subtasks; does progress count all levels? | **3 levels below the root; progress counts the direct subtasks only** (2 / 5), the overdue mark looks at all. |
| 14 | What may *report* access do with the root's tasks? | **Tick done, move on a board, comment.** Not create, edit text or delete. |
| 15 | Moving children to another root | **Allowed with *Move to…*, needing manage on both**; within the same root, edit access suffices. |
| 16 | One assignee or several? | **One** (the card shows one face, *Assigned to me* is clear). The model (assignments) would allow several later. |
| 17 | Board columns of standalone tasks and of the *Tasks* page | **Standalone tasks: the built-in three, fixed. The *Tasks* page across items: *Open* / *Done*** (the checkbox), each card naming its own column; filtered to one item, that item's board. Alternative: merge columns of the same name across items – nicer, but a drop into *Review* then fails for items without one. |
| 18 | Who gets *Tasks: Create* and *Meeting notes: Create*? | **Every group that has *Create* on any item type**, granted by the migration (unlike doc 31's view right: these are work types people expect). Admins adjust. The roles *Assignee* and *Attendee* grant nothing; if they should, set it before rollout – changing a role's grants later resets every holder's device (§2.3). |
| 19 | Boards for notes and meeting notes? | **No board** (no statuses). Grouping a board by another field (owner, tag) is later. |
| 20 | Closed columns | **Folded** into a narrow column that opens on click. |
| 21 | Manual card order for ideas, projects …? | **No**, they follow the list's sort; only tasks have a manual order. A shared order would be one more column everyone fights over. |
| 22 | Drag-and-drop library | **Own pointer code** (`useBoardDrag`), with keyboard moves. |
| 23 | A meeting note below an item: own sharing or the item's access? | **The item's access** (P49), so a project team reads its meetings without extra shares. A confidential meeting is a standalone note with its own shares. |
| 24 | Which flags? | **All ISO 3166-1 alpha-2 plus EU and UN**, from `flag-icons` (MIT). Regional flags (Swiss cantons, US states) later. |
| 25 | Should a delete confirmation or the Trash name the comments it takes along? | **No**: *Delete project P-0042?* without counts, so nothing has to be counted per viewer (§4.2 #12). |
| 26 | Confidentiality levels on tasks or meeting notes too? | **Not in these packages.** A confidential meeting is a standalone meeting note with its own shares. A level on whole items would have to hide them without a trace from lists, boards, maps (a card on a shared map), links, parents' tab counts and the menu's presence – a package of its own, built on §4.2's rules. |
| 27 | May a project template switch tasks on for its projects? | **Yes**: `project_templates.tasks_enabled`, off by default; the project can still switch it either way. Other types have no templates: off, switched per item. |
| 28 | Switching tasks off on an item that has tasks | **Allowed, after asking; the tasks are kept** and stay on the *Tasks* page and the Dashboard. Alternative: refuse while open tasks exist – stricter, but a project couldn't hide a finished board without closing every task first. |
| 29 | How much of a task's or meeting note's text goes into the search's corpus? | **The first 1,000 characters** (§2.3): the corpus stays near today's size; MCP `search` on the server still finds the whole text. Alternative: all of it, ~35 MB more memory per search at doc 34's scale. |

## 14. Steps

| Step | Content | Size |
|---|---|---|
| 1 | P46: `ItemTypeCatalog`, the client registry, the right-column panels, the catalogue tests, docs/02's TPH fix | M |
| 2 | P47: `comments`, eviction kind, table, History, *Recent changes* verb, client panel and tab, MCP, tests | M |
| 3 | P48: columns, settings, stamps, `HealthBadge`, list and map, `evaluateHealth` and `HealthRule` with shared cases, MCP, tests | S–M |
| 4 | P53: a spike on the flag chunk's size first, then the generator, the element, the picker, the server codes, tests | S–M |
| 5 | P49: parent and root, `Readable` by root, shares refused on children, evictions of subtrees, *Move to…*, the measurement, tests | M |
| 6 | P50: the type, the board columns field, *Assignee*, subtasks, Tasks tab and page, *My tasks*, menu, MCP, tests | L |
| 7 | P51: the board components, drag code, rules per type, the saved view's mode, phone layout, tests | L |
| 8 | P52: the type, *Attendee*, Meetings tab, the card with the note, MCP, tests | M |
| 9 | Docs: 01, 02, 03, 06, 07, admin guide (traffic light settings, the new rights), user guide, release notes | S |

Doc 35's item lists by index (P56) are built (1.1.10). Two open points of doc 35 gate the task packages (§2.3):

- **Before P50**: *Recent changes* reshaped (doc 35 deviation 10: 5.8 s at 500,000 rows), as its own package, with
  children folded into their root's line (§6.2).
- **Before P50 and P51 ship**: the live feed at 300 readers and 10 commits/s meets p95 < 500 ms (doc 35 deviation
  11), measured with `LiveLoadTests`.
- P54's bench (`scale.perf.test.ts`) gets cases for this plan: the *Tasks* page (*Assigned to me*, *All*) with 40,000
  tasks, a project's board with 200 tasks, an item page with 500 comments, the search corpus with 10,000 meeting notes
  – each with its numbers in docs/07 §2.4.

**Done when** `dotnet test`, the client checks (`check:api`, lint, unit tests) and the Playwright suite pass, and by
hand: a confidential comment is invisible to an uncleared colleague until lowered; a red project shows red on its map
card at every zoom; a task with subtasks moves across a board and ticks itself done; a meeting note below a project
shows its decisions on the map; a Swiss flag sits next to a card, offline too.

## Deviations

As built: P46–P53. Not built: the end-to-end specs of §4.7, §5.4, §7.5, §8.3, §9.4, §10.3 (server and client unit tests
cover each package; the existing browser suite runs green), the load measurement of §6.2, and step 9's documentation
(01, 02, 03, 06, 07, the guides, release notes). Where the build differs from the plan, or adds to it:

| # | Plan | As built |
|---|---|---|
| 1 | §14: before P50, *Recent changes* reshaped; before P50 and P51 ship, the live feed at 300 readers. | **Both still open** (doc 35 deviations 10, 11). Built, not shipped: these two gate a release. |
| 2 | P46 §3.1: the Python checker compared with the catalogue. | `tools/check-packages.py` got the named lists `STATUS_TYPES` and `SECTION_TYPES`; `ItemTypeCatalogTests` reads them and the `COLUMNS` keys. |
| 3 | P47 §4.1: the composer is PNMTD's editor in its small mode. | A plain text box whose Markdown is rendered once posted (the editor is built for whole pages). Ctrl/⌘+Enter posts. |
| 4 | P47 §4.2 #11. | Comments aren't in the global search at all (§2.3), as report bodies aren't. |
| 5 | P47 §4.3: `person_refs.level`. | In the key `(person, kind, item, map, section, user, level)`; the migration gives existing report authors their level from `change_log` (a person whose only changes on an item were confidential reports and their files). `Down` keeps the lowest level of each ref. |
| 6 | P48 §5.1, decision #9: a report's traffic light applied when the report is accepted. | Applied when the report is written, as its status line is; `health_source = report` with `health_report_id`, named only to who has the report. |
| 7 | P48 §5.3: `evaluate_health` mirrored in C#. | `HealthRule.cs` and `domain/health.ts` both pass `spec/health-vectors.json` (16 cases). |
| 8 | P53 §10.2: nested `<svg>`s, budget 200 KB gzipped. | The set is 251 flags, 1.6 MB raw, ~500 KB gzipped (a few coats of arms make most of it: Serbia alone 180 KB); rounding coordinates saved little. It is one lazy chunk, loaded with the picker or a map with flags, precached like every chunk (the app precaches ~24.5 MB). A flag is drawn as **one `<image>` from a `blob:` URL**, not as markup: a coat of arms costs the map one element. The generator is `PGPM.WebUI/scripts/gen-flags.mjs` (`npm run --silent gen:flags > PGPM/Maps/FlagCodes.g.cs`); `flag-icons` 7.6.0 is a devDependency. |
| 9 | P53 §10.3: MCP `add_map_element` takes flags. | There is no such tool; flags are placed in the browser only. The shape is set in the side panel (with *Change flag*), the opacity in the style editor. |
| 10 | P49 §6.2: `Readable` by root. | The access views do it: `object_grants` copies every grant of a root onto the items below it, `share_objects.root_id` names the root, Default Shares skip children. `Readable` also reads the user's own grants from the view (a root's owner and direct shares). Every reader of the views – the pull, access levels, audiences, evictions – follows. |
| 11 | P49 §6.1: the Trash, re-stamping, evictions of a subtree. | `items` is its own parent (`parentItemId`, deleted with it): the sync's cascades, re-stamps and the client's eviction cascade take subtrees as they take any child rows. A restore takes a batch's rows in the order they were created, so a parent comes back before its children. |
| 12 | P49 §6.1, decision #15: *Move to…* another root. | Not built: a move stays below the same root (the server refuses others). |
| 13 | P49 §6.2: *Recent changes* folds children into their root's line. | Not built: it needs the reshaped query (1). A child has its own line. |
| 14 | P50 §7.3: `task_columns` jsonb. | Text holding the JSON, validated by `TaskColumns.cs` (and `domain/taskColumns.ts`). |
| 15 | Decision #18: *Tasks: Create* (and *Meeting notes: Create*) for every group that may create items. | For every group that may create notes, ideas, leads or projects: every group may submit initiatives, which would have given the rights to everybody. The roles *Assignee* and *Attendee* are seeded with their package keys and are in `core` 1.5.0. |
| 16 | P50 §7.1: *My tasks* lists top-level tasks. | It lists every open task assigned to me, subtasks too: an assigned subtask is one's work. |
| 17 | P50 §7.4: MCP `list_tasks`, `complete_task`, `move_task`. | `create_task` (with `parent`, `done`, `due`, `column`), and `update_item` and `search_items` for the rest. |
| 18 | P50 §7.1: a task card's checkbox, assignee and progress on maps. | Not built: a task's card is an item card. |
| 19 | P51 §8.2: `local/pendingOverlay.ts`. | The overlay lives in `BoardView` (until the device's rows carry a move, at most 10 s); a list's tick shows when its live query answers. |
| 20 | P51 §7.2: column headers dragged to reorder. | *Move left* and *Move right* in a column's ⋯ menu; the rest as planned (add, rename, colour, done column, remove with its tasks moved). |
| 21 | P51 §8.1: the list's virtual scroller in a column. | 50 cards, then *Show more*. |
| 22 | P52 §9: `create_meeting_note`. | The type is `meeting` (key `M-`, route `/meetings`, area *Meetings* shown as *Meeting notes*), so the tool is `create_meeting`. Its times are edited as the browser's local time (`datetime-local`). |
| 23 | P52 §9.1: *Tasks from this meeting* under the note. | Tasks switched on for the meeting note give it a Tasks tab like any item's. |
| 24 | — | `InlineField` got a `datetime` type; `AssignmentsPanel` a title (*Attendees*); the client's table registry several index revisions per table (`items` changed in versions 2 and 11). |
| 25 | — | Two browser tests found the rights group *Notes* by a part of its name, which *Meeting notes* now matches too: their locators are exact (`identity.spec.ts`, `rights-matrix.spec.ts`). |
| 26 | — | The create dialog (*New* on the lists) asks the type's facts whether it needs a status, not whether it is a note: tasks and meeting notes are created there too, a meeting note with the default times. The menu has *Tasks* and *Meeting notes* after *Notes*, before *Reports*. |
