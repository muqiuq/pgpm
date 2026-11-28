# PGPM – Status line (plan)

> Status: built (2026-11-28) · package **P1** of [09](09-roadmap-1.x.md) · wish W1
> Changes: [01](01-functional-overview.md) §10.1, §4.3, §12.3, §12.5 · [02](02-data-model.md) §6 `items`, §9 `maps.settings` ·
> [03](03-implementation-reference.md) §7.3–§7.4 (MCP), §11.14, §12.11, §13.9 (client) · decisions to confirm: §9

## 1. Goal

A project gets **one line of free text that says where it stands**, written by the people running it. Examples:
*Waiting for the vendor's contract, PoC starts on 3 Dec*, *Pilot live in two branches, feedback round until Friday*,
*On hold until the budget decision in January*.

It is not the *status*. The status is the configured lifecycle state (*Prototype / PoC*) and drives filters, aging and
gates. The status line is what a reader wants to know at a glance, on the project page and on every map.

```
P-0042  Invoice capture with AI    [Prototype / PoC]  12 days in status
┌──────────────────────────────────────────────────────────────────────────────┐
│ ● Waiting for the vendor's contract, PoC starts on 3 Dec           ✎        │
│   Anna Muster · 27 Nov 2026, 14:32                                           │
└──────────────────────────────────────────────────────────────────────────────┘
Description                                                              Edit
…
```

## 2. Behaviour

### 2.1 The line

- One line of text, 1–200 characters after trimming. It holds no line breaks or other control characters, and an empty
  text means no status line.
- Projects only (decision #1).
- Optional. A project without one shows *No status line yet* to editors, with *Add*. Readers see nothing (decision #2).
- Below the text: who wrote it and when, with an absolute date and time (P2's format, doc 11 §2.3). The server records
  both when the text changes.
- Edited inline like any field (the `InlineField` pattern): click or Enter edits, Enter saves, Esc cancels. Needs *edit*
  access. It works offline through the outbox, and others see it live.
- While someone edits it, others see *… is editing*. The presence target is `status_line`.
- *Report* access (P6) can't edit it directly. A status report can update it (doc 16 §2.4, decision #4).

### 2.2 Where it appears

| Place | Shown |
|---|---|
| Project page, *Overview* tab | a box above the description: text, who and when; inline edit |
| Map side panel (quick edit) | the same box, above the description |
| Map: item card, expanded and compact | one muted line below the title, cut with "…"; the full text, who and when in the tooltip |
| Map: low card (matrix) and far zoom | not shown |
| Project list | an optional column *Status line* (hidden by default) and *Status line updated* (date, sortable); the list search finds it |
| Global search (Ctrl/⌘K) | searched, like title and description |
| History | *Status line: "old" → "new"* (P2 renders it) |
| Conflict dialog | *Status line*, a text field: *Keep mine / Keep theirs / Edit* |
| MCP | `get_item`, `search_items`, `update_item`, `create_project` (§6) |

A map's properties get a switch **Show status lines on cards**, on by default (`maps.settings.cardStatusLine`). A
workshop map can hide them.

### 2.3 Stale lines (optional, decision #3)

A status line older than a configurable number of days gets a muted *stale* marker: *Updated 41 days ago*. The setting
is per template, like a status's *max. days*. Off by default.

## 3. Data model

`items`, project rows only (`CHECK type = 'project' OR status_line IS NULL`):

| Column | Type | Notes |
|---|---|---|
| `status_line` | text null | 1–200 characters, one line |
| `status_line_changed_at` | timestamptz null | set by the server when `status_line` changes |
| `status_line_changed_by` | uuid null | the user; no foreign key (as `owner_user_id`) |

- Migration: three nullable columns, no backfill.
- On the wire, `statusLine` is insertable and patchable. `statusLineChangedAt` and `statusLineChangedBy` are read-only,
  written by the server like `status_changed_at`.
- `maps.settings.cardStatusLine`: bool, absent means true.
- `project_templates.status_line_stale_days`: int null (only with decision #3).
- IndexedDB: rows are stored whole, so no new index is needed. Confirm while building that no Dexie version bump is
  needed.

## 4. Server

- `ItemsTable`: validate `statusLine` (type project, length, no control characters including U+2028/U+2029). Set
  `status_line_changed_at/by` whenever it changes: insert, patch, conflict resolution, MCP.
- Per-key conflicts as for `title`: two devices changing the line conflict on `statusLine` only.
- `EditingController`: the target pattern gets `status_line`.
- *Convert to project*: an idea or lead has no status line, so nothing is carried (decision #1).
- Trigram index: not needed. The search runs on the device.
- OpenAPI regenerated: the item row is part of the typed contract.

## 5. Client

| Where | Change |
|---|---|
| `local/rows.ts` | `ItemRow.statusLine`, `statusLineChangedAt`, `statusLineChangedBy` |
| `components/items/StatusLineBox.vue` (new) | the box: text, who and when, inline edit through `InlineField` (200 characters), presence target, the empty states of §2.1 |
| `views/items/ItemOverview.vue` | the box above the description (projects). The existing CSS class `.status-line` (the status select's row) is renamed to avoid confusion. |
| `views/maps/ItemQuickEdit.vue` | the box above the description |
| `maps/cards.ts`, `maps/elements/ItemCard.vue` | `card.statusLine`, one line below the title for expanded and compact cards, when the map's `cardStatusLine` is on; the card's accessible name ends with it |
| `maps/chrome/MapProperties.vue` | the switch *Show status lines on cards* |
| `views/items/itemList.ts` | the columns *Status line* and *Status line updated*; `searchText` adds the line |
| `components/GlobalSearch.vue` | searches the line |
| `components/sync/ConflictResolver.vue`, `views/items/ItemHistory.vue` | the label *Status line* |

The card height doesn't change: the line replaces part of the description excerpt on expanded cards. On compact cards
it is the second line (check the layout at the level-of-detail threshold, docs/07 §2.2).

## 6. MCP

- `get_item` and `search_items` return `statusLine`, `statusLineChangedAt` and `statusLineChangedBy` (the name).
- `update_item` and `create_project` take `status_line`: text, or null to clear it. The write token may set it, since
  this is not an access change.
- The tool descriptions explain the difference between status and status line.

## 7. Tests

- **Server:**
  - validation: length, line breaks, non-project types;
  - `changed_at/by` set by push, MCP and conflict resolution;
  - a conflict on the line only;
  - History entry;
  - presence target.
- **Client:**
  - `StatusLineBox` cases: add, edit, cancel, clear, read-only, empty for readers;
  - card model and card rendering, with the switch on and off;
  - list column, sort and search;
  - global search.
- **End-to-end:**
  - user A sets the line offline;
  - user B sees it on the project page and on a map card after A reconnects;
  - the axe audit of the project page covers the box.

## 8. Steps

| Step | Content | Size |
|---|---|---|
| 1 | Server: migration, validation, server-set columns, presence, MCP; tests | S |
| 2 | Client: box on page and side panel, card line and map switch, list columns, search, labels; tests | S |
| 3 | End-to-end, docs (01, 02, 03, user guide), release notes | S |

## 9. Decisions to confirm

| # | Question | Recommendation |
|---|---|---|
| 1 | Projects only, or ideas and leads too? | Projects only, as asked. The column is generic, so ideas and leads can follow by relaxing the CHECK. |
| 2 | "A project must have a status line": required, or always offered? | Always offered, not required. A required line would block creating projects offline, from templates and through MCP. |
| 3 | Stale marker after N days per template | Later. Easy to add once the date is stored. |
| 4 | May a status report (P7) update the line, so that report-only users can keep it current? | Yes: the report dialog has an optional *Update status line* field (doc 16 §2.4). |
| 5 | Name in the UI: *Status line*, *Current state*, or *Latest*? | *Status line*, the term of the wish. The help text says how it differs from the status. |
| 6 | Show on map cards by default? | Yes, with the per-map switch to hide it. |

## Deviations

Built as planned with decisions #1, #2, #4 (the report side is P7's), #5 and #6 as recommended; #3 (stale marker) is
left for later, as recommended. Differences and details the plan left open:

- **MCP argument `statusLine`**, not `status_line`: camelCase like every other item argument (`startDate`,
  `nextActionDue`, `expectedRev`) and like the `statusLine` that `get_item` and `search_items` return. `search_items`'
  `text` finds the status line too, as the global search does.
- **Clearing the line clears who and when** (`status_line_changed_at/by` are null exactly when `status_line` is), so
  neither the list's *Status line updated* nor MCP shows a date without a line. The History still records who cleared
  it.
- **History:** `status_line_changed_at/by` are not recorded (`ItemsTable.NotInHistory`): the entry's own user and time
  say who and when, so the change log has only *Status line: old → new*. The label comes from `fieldLabel`
  (`local/lookups.ts`), shared by the conflict dialog and the History; `ItemHistory.vue` itself is unchanged.
- **Database CHECK** `ck_items_status_line` also checks the length (1–200), as `ck_items_title` does. Migration
  `StatusLine`, no hand-written SQL.
- **Box:** a change waiting in the outbox shows *Not synced yet* instead of who and when (those are the server's). The
  help text (decision #5) is shown in the empty state and while editing. `InlineField` gained a `maxlength` prop, an
  `editing` event (for *… is editing*) and an exposed `begin` (for *Add*).
- **Map side panel:** the box sits in the quick edit right after title, status and colour, so above the summary's
  description, which is a separate component further down the panel.
- **Map setting** *Show status lines on cards* is a checkbox, like *Grid* and *Snap to grid* beside it.
- **Card tooltip names the author** through a lookup the map page provides (`maps/names.ts`, injected by the cards):
  the map's data source loads only the assigned persons.
- **Global search** shows the status line as a result's subtitle when the words are found in it.
- **Saved views** in configuration packages may name the new columns (`PackageChecker`, `tools/check-packages.py`).
- **No Dexie version step:** rows are stored whole and nothing is indexed by the new members (confirmed). The OpenAPI
  document was regenerated without changes: sync rows are untyped JSON in the contract.
- **Not done here:** the documentation of step 3 (01, 02, 03, user guide, release notes), left to the final
  documentation pass of all packages.
