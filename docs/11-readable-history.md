# PGPM – Readable history (plan)

> Status: built (2026-11-28) · package **P2** of [09](09-roadmap-1.x.md) · wishes W11, W8
> Changes: [01](01-functional-overview.md) §4.8, §15.3 · [02](02-data-model.md) §3 `group_rights`, §12 `change_log` ·
> [03](03-implementation-reference.md) §3.3 (History endpoints), §6.2, §7.3–§7.4, §11.15 (presenter), §12.11 (History tab) · decisions to confirm: §9

## 1. Goal

The History tab should read like a project diary, not like a database log: **what** changed, in words; **when**, as a
date and time; **who**; and one entry per thing a person did.

And **not everyone sees it** (W8, answered 2026-11-28): the History needs a right of its own, *History: View* (§2.5).

**Today** (release 1.0), creating a project from a template and rating one statement:

```
2 hours ago   Anna Muster   Created   Item: 0193a…  Field: 0193b…  Value: 3
2 hours ago   Anna Muster   Created   Item: 0193a…  Section: 0193c…  Sort order: a0
2 hours ago   Anna Muster   Created   Title: – → Invoice capture  Status: – → 0193d…  Template: – → 0193e…  …
3 days ago    Ben Keller    Changed   Status: 0193d… → 0193f…
```

**Planned:**

```
Today
  14:32  Anna Muster   Rated  Feasibility › We have access to the data   2 → 4
  09:05  Ben Keller    Status  Preparing test → Prototype / PoC   (after 12 days)
         made offline at 08:40, synced at 09:05
Thursday, 26 November 2026
  16:10  Anna Muster   Created project P-0042 from template AI use case
                       5 sections · 7 milestones and gates · shared with Innovation team (edit)       Show details
```

## 2. Behaviour

### 2.1 One entry per operation

- The rows written by one operation are **one entry**, with a headline and details on demand. Examples of one
  operation: a create dialog's batch (item, shares, sections, defaults, milestones), a conversion, a restore, a
  conflict resolution. A single edit stays one entry.
- The grouping key is the outbox batch the change came in (new column `batch_id`, §3). Changes without a batch are
  grouped by request. These are MCP calls and admin actions.
- Consecutive changes of the **same field by the same person within 10 minutes** collapse into one line: first *old*,
  last *new*, with a *3 changes* hint (decision #2). This is done when shown; the log keeps every row.

### 2.2 Words instead of ids

Each line names its **subject** and shows **values as the user knows them**:

| Row | Subject shown | Values |
|---|---|---|
| `items` | – (the item itself) | status → status name (with *after N days*), template → name, cover image → *changed*, colour → swatch, dates formatted, owner → name |
| `field_values` | *Section › Field* | by field type: option labels, person names, rating with *n/a*, number with unit, date, yes/no; Markdown → *changed* with *Show changes* (diff) |
| `item_sections` | *Section* | *added* / *removed* |
| `assignments` | person name (and *on milestone …*) | *assigned as Project owner*, *role: Contact → Sponsor*, *removed* |
| `milestones` | milestone or gate title | due date, status, decision with note, *done* |
| `dod_items` | *Milestone › criterion* | *done*, *n/a* with note, reopened |
| `files` | file name | *attached*, *renamed to …*, *deleted* (embedded files: *image added to the description*) |
| `item_links` | relation and target (*contributes to P-12 AI ambition*) | *added* / *removed*; an unreadable target: *a restricted item* |
| `item_shares` | group name | *read → edit*, *no access* |
| conflicts | field | *kept mine*, *kept theirs*, *edited* |

**Never shown:** ids, `sort_order`, `z`, hashes, sizes and widths, thumbnails, upload states, and the parent ids that
make up the subject.

A create shows a summary, not every column: *Created project P-0042 from template AI use case*, the counts, and
*Show details* for the rest.

Names are resolved **on the server**, with the viewer's visibility (§4). A deleted or archived object keeps its name
(*Data access (archived)*). Something the viewer may not see never shows its name.

### 2.3 Time

- **Grouped by day**: *Today*, *Yesterday*, then *Thursday, 26 November 2026*.
- **An absolute time on every entry** (*14:32*). The relative time (*2 hours ago*) and the full timestamp with time zone
  are in the tooltip.
- **Offline work**: when the device's change time (`client_changed_at`) is more than a minute before the server's, the
  entry adds *made offline at 08:40, synced at 09:05*.
- **Durations**: a status change says how long the item was in the previous status (*after 12 days*). A gate decision
  says how long after the due date it came (*3 days late*).
- **Timeline strip** above the list (decision #3): status changes, gate decisions and milestones done, on a time axis
  from creation to today. A click jumps to the entry.

### 2.4 Filtering

Above the list:
- **What:** *Content* (title, description, status line), *Status*, *Fields*, *Persons*, *Milestones and gates*,
  *Files*, *Links*, *Sharing*, *Conflicts*. P7 adds *Reports* and P8 *Requests*.
- **Who:** a person.
- **When:** a period.

The filters run on the server (paging stays correct). A deep link keeps them (`…/history?what=status`).

### 2.5 Who sees the History

- A new right, **History: View**: *the History of the items one can read*. It is granted to groups like every right
  (*Administration → Groups & Rights*); admins have it, as they have every right.
- Without it:
  - the item page has no *History* tab;
  - the History endpoint answers `403 missing_right`;
  - MCP's `get_history` (§6) is refused.

  Reading the item is unchanged.
- With it, the History shows what the user may see, as today: filtered by groups and, with P5, by level. The right never
  widens visibility.
- **Not affected:** the overview's *Created … by* and *Changed … by* lines, the *Submitted by …* state of a request
  (P8), and the *edited* mark of a report (P7). These are states of the object, not its History (decision #8).
- **Seeds and upgrade** (decision #7): `core` grants *History: View* to *Members*. The upgrade grants it to every
  existing group with any *Create* right, so that today's working users keep it, and not to the others, such as
  *Viewers*. Admins adjust afterwards.

### 2.6 Not part of this change

- A history of maps (element moves are logged compactly and pruned after 90 days, docs/02 §12). The map keeps its
  undo/redo.
- Restoring a single old value from the History (*Restore this value*): comes with P8, where requested values apply
  directly (doc 17 §2.3).
- A cross-item activity feed. *My work* in P6 shows what is new on one's own items.

## 3. Data model

`change_log`:

| Column | Type | Notes |
|---|---|---|
| `batch_id` | uuid null | the outbox batch (docs/02 §14.1) of the mutation; null for MCP, admin, system |

- The push already receives `batch` per mutation. `ChangeContext` carries it into the interceptor.
- Index (`item_id`, `batch_id`) for the grouping query.
- No backfill: old entries are grouped by `correlation_id`.

Nothing else changes in storage. The names are resolved when the History is read, so renames show the current name
(decision #4).

`group_rights`: a new area `history` with the level `view` (`Rights.cs`: `Area.History`). The migration grants it as in
§2.5. Configuration packages carry it like every right.

## 4. Server

- **`HistoryPresenter`** (new, `Sync/History/`): turns a page of `change_log` rows into entries:
  - **Grouping**: page over operations (`batch_id`, else `correlation_id`), newest first, with the filters of §2.4.
  - **Subject** per entity (§2.2), resolved with `IgnoreQueryFilters` so that deleted rows keep their names, and checked
    against the viewer: `VisibleFields` and `VisibleSections` as today (S-01), `ReadableItems` for link targets, and
    P5's levels once they exist.
  - **References** in values: status, person, option (from the field's `config`), group, template, file, milestone.
    The page returns them as `refs: { "<id>": { kind, name, archived } }`. Raw values stay in the entry, so the client
    can format by field type.
  - **Hidden columns** per table: a list next to `SyncTable.NotInHistory` (`HistoryHidden`), so that every new table
    declares them.
  - **Durations**: the previous status change of the same item (one query per page).
- `GET /api/v1/history` gains `what`, `userId`, `from`, `to` and returns `HistoryOperation[]`:
  `{ id, at, clientChangedAt, user, source, kind, headline, entries: [{ entity, entityId, action, subject, changes:
  [{ field, label, old, new }] }], refs }`. The old shape goes: the History tab is its only client (decision #5).
- The visibility rules of S-01 move into the presenter, so new tables (reports, requests, comments) are filtered in one
  place.
- **The right:** `HistoryController` requires *History: View* before anything else. `/auth/me` already returns the
  rights, so the client knows whether to show the tab.

## 5. Client

| Where | Change |
|---|---|
| `api/sync.ts` | `HistoryOperation`, the filters |
| `views/items/ItemHistory.vue` | day groups, time column, operation rows with *Show details*, filters, deep link; *Not synced yet* stays on top, rendered by the same line renderer from local rows |
| `views/items/historyText.ts` (new) | one line per change: label, values by field type (reusing `domain/fields/renderValue`), `refs`, collapsing (§2.1); unit-tested apart from the component |
| `views/items/HistoryTimeline.vue` (new, decision #3) | the strip of §2.3 |
| `components/DiffView.vue` | *Show changes* for Markdown and long texts |
| `components/RelativeTime.vue` | a variant with absolute time and relative tooltip |
| `views/items/ItemView.vue` | the *History* tab only with *History: View* |
| `components/RightsTable.vue` | the new right (from the catalogue, no special case) |

On a phone (< 600 px) the time sits above the line and the details fold.

## 6. MCP

No History tool today. Optional (decision #6): `get_history { id, what?, since? }` returns the operations as text
lines. AI assistants could then answer "what happened on P-42 this week". It needs *read* access and *History: View*,
and has the same visibility as the tab.

## 7. Tests

- **Server:**
  - grouping by batch and by request;
  - subjects and references for every table of §2.2;
  - deleted and archived names;
  - hidden columns;
  - durations;
  - filters with paging (an operation never split across pages);
  - visibility: S-01's test extended, i.e. a hidden section's field label and option labels never appear in
    `refs`, a restricted link target shows no title;
  - the right: without *History: View* the endpoint and MCP answer `missing_right`; the upgrade grants it to groups
    with a *Create* right only.
- **Client:**
  - `historyText` for every value type;
  - collapsing;
  - offline note;
  - day grouping across time zones (server UTC, display local);
  - the component's filters and deep link;
  - no *History* tab without the right.
- **End-to-end:**
  - create a project from a template, change status and a rating;
  - the History shows three readable entries with no id (a regular expression for UUIDs finds nothing on the page);
  - axe audit.

## 8. Steps

| Step | Content | Size |
|---|---|---|
| 0 | The *History: View* right: catalogue, migration, endpoint check, tab; tests. It can ship alone, before the rest. | S |
| 1 | Server: `batch_id`, presenter (subjects, refs, hidden columns, grouping, filters, durations), endpoint; tests | M |
| 2 | Client: `historyText`, tab with days, times, operations, filters, diff; tests | M |
| 3 | Timeline strip (if confirmed), MCP tool (if confirmed), end-to-end, docs | S |

## 9. Decisions to confirm

| # | Question | Recommendation |
|---|---|---|
| 1 | Group by the outbox batch (new column) or only by request? | By batch. A request can carry hours of offline work for several items. |
| 2 | Collapse edits of the same field by the same person within 10 minutes | Yes, when shown. The stored log keeps every row. |
| 3 | Timeline strip of status changes, gates and milestones | Yes, small. It is the "time element" the History lacks most. |
| 4 | Show current names (resolved when read) or the names at the time (stored with the entry)? | Current names, marked *archived* or *deleted* where so. Stored names would duplicate data and keep names after a section became hidden. |
| 5 | Change the endpoint's shape (only the History tab uses it) | Yes, in one step with the client. |
| 6 | MCP `get_history` | Yes, small, read token, with *History: View*. |
| 7 | Who gets *History: View*: seeds and upgrade | `core`: *Members*. Upgrade: every group with a *Create* right; *Viewers* and the others not (§2.5). |
| 8 | Do the overview's *Created / Changed by* lines need the right too? | No. They show the current state, not the History. |

## Deviations

What the build did differently from the plan above (decisions #1–#8 as recommended):

- **Option labels** come with a field value's change as the field's `config` (options, scale, unit), not as `refs`
  entries: the client shows a value exactly as the field does (`renderValue`), *(removed option)* included. A share's
  group names its change (`label`) instead of a ref. `refs` name statuses, users, persons, templates and items.
- **The response has more than §4 lists:** `summary` (a create's counts) on the operation; `type` (how to read the
  values), `config`, `afterDays`, `lateDays`, `by` and `resolution` on a change; `detail` (a file's purpose, a
  milestone's kind) on an entry; `deleted` besides `archived` on a ref. `GET /api/v1/history?operation=` answers the page
  that holds an operation (the timeline's jump), and **`GET /api/v1/history/overview`** the item's start, the persons who
  changed it (the *Who* filter) and the timeline's points; both need *History: View*.
- **MCP without *History: View*:** `get_history` is not offered, and a call is refused `not_available` (strike), as for
  every tool outside a token's rights – not `missing_right`. Both tokens' caps include *History: View*.
- **`batch_id`** is stored for the browser's pushes only; an MCP call's rows stay one operation by their request.
- **Durations** are whole days: *after N days* from one day on, *N days late* only when late.
- **The upgrade grant** is plain SQL in the migration (no audit entry); it includes deleted groups with a *Create* right.
- **Not synced yet** shows the item's own pending changes, as before (not those of rows below it), in the same words.
- **Collapsing** happens within the page shown, for edits whose first and last are at most 10 minutes apart.
- **Seeds:** besides *Members* (`core`), `innovation-ai` grants *History: View* to *Innovation team*, the one other seeded
  group with a *Create* right – so a fresh installation matches an upgraded one. Both packages are version 1.1.0.
- **When** is two date inputs (*From*, *To*, both inclusive). The rights catalogue lists *History* after *Maps*.
  `DiffView.vue` needed no change.
