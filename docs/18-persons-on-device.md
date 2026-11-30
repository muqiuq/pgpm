# PGPM – Only the persons one works with on the device (plan)

> Status: built (2026-11-28) · package **P9** of [09](09-roadmap-1.x.md) · wish W12 · independent
> Changes: [01](01-functional-overview.md) §4.6, §16, §14.2 · [02](02-data-model.md) §5 `persons`, `person_refs` ·
> [03](03-implementation-reference.md) §3.3, §8.4 (`person_refs`, reconcile, directory), §11.6 (pull), §12.12 (person pickers) · [06](06-security-review.md) ·
> decisions to confirm: §10

## 1. Goal

A device stores **only the persons that appear in the data the user may see**: people assigned to their items, named
in person fields, placed on their maps, owning or editing their items. It no longer stores the whole directory. Fewer
personal data sit unencrypted in browsers, and the first sync gets smaller.

The whole directory stays searchable **online**, for every user, as today all users see the directory (§3.3). Doc 22
(2026-11-30) narrows this: picking searches the whole directory for everyone, browsing it needs *Persons: View*.

## 2. Today (1.0)

- `PersonsTable.Visible` returns every row: **every device receives every person** of the tenant, with e-mail, phones,
  job title, department and notes (docs/01 §16). The directory job reads all enabled accounts, members and guests.
- Names of users come from these rows too: `useUserPersons()` (`local/lookups.ts`) resolves the owner, *created by*,
  *changed by*, gate deciders (`decidedBy`), DoD state changes (`stateChangedBy`) and file uploaders through
  `persons.user_id`.
- Every person picker (`components/items/PersonPicker.vue`: assignments, milestones, person fields) searches the local
  rows, so it works offline over the whole directory.
- There is no REST endpoint for persons. They are only synced.

## 3. Behaviour

### 3.1 Which persons are on a device

A person is on the device when at least one of these holds (decision #1):

| Reason | Example |
|---|---|
| it is the user's own person | the signed-in user |
| **assigned** to an item the user can read, or to one of its milestones | the project owner, a gate's review board |
| the value of a **person field** in a section the user sees | *Business owner: Anna Muster* |
| on a **map** the user can read (P4's person cards) | a stakeholder map |
| **owner** of an item or map the user can read | *Owner: Ben Keller* |
| **changed** an item the user can read, or something on it: created, edited, decided a gate, checked a DoD item, uploaded a file, commented (08), reported (P7), requested (P8) | *Changed by Clara Roth* |
| a manual person the user created | an external contact entered on the Persons page |

A person field or a change inside a section counts only when the user sees that section (P5: no trace). Everything else
stays on the server, so the device has no e-mail, phone or department of people the user never meets.

### 3.2 Finding persons who are not on the device

- **Person pickers** (assign, milestones, person fields, P4's *Person* tool):
  - persons on the device first;
  - online, a second block **From the directory**: a server search over name, e-mail and department;
  - picking one stores that person on the device right away, so the assignment shows the name at once, offline too;
  - offline: only persons on the device, **with a warning** (§3.6).
- **Persons page** (*Directory → Persons*):
  - online, it searches the whole directory on the server with paging, filters and sorting, as P3 does for groups;
  - offline, it lists the persons on the device and says so;
  - a person's page opens online for anyone in the directory, and offline for persons on the device. *Assigned on*
    lists the items the viewer can read, as today.
- **Global search** (Ctrl/⌘K): persons on the device. Online, a last entry, *Search the directory for "…"*, opens the
  Persons page with the search.
- **Owner transfer** (Share dialog, online only already): searches users on the server.

### 3.3 Who may search the whole directory

Every user, online (decision #2). Project owners are internal staff (doc 09 Q1), and all users see the directory
today (docs/01 §16). The package changes what is **stored** on a device, not who may look someone up.

If external users come later, a right *Directory: View* can limit them to the persons of §3.1. The rule of §5 already
draws that line.

**Narrowed by doc 22 (2026-11-30):** browsing the directory – the Persons page and a person's page – needs
*Persons: View* (nobody gets it automatically). Picking a person or a new owner still searches the whole directory for
every user (`GET /api/v1/persons/search`: at least 2 characters, at most 30 active persons, no paging).

### 3.4 When persons leave the device

When nothing the user may see refers to a person any more, the person leaves the device. Typical causes: an assignment
removed, an item no longer shared, a map element deleted. The server decides (§5). The device asks it after a sync that
removed or evicted rows, and once a day. The History doesn't need the person rows: the server names who did what (P2).

### 3.5 Directory updates

A new job title or department from Microsoft Entra reaches only the devices that have the person.

### 3.6 Offline, with a warning

Everything on the device keeps its names offline. What changes is **picking**: offline, one can only assign persons
who are already on the device. This is the one offline feature that gets smaller in this package. It is the price of
not storing the directory (decision #4, confirmed 2026-11-28 with a warning).

The warning, in every person picker while offline:

```
 Assign person
 ┌──────────────────────────────────────────────────────────────┐
 │ ⚠ Offline: only people already on this device can be picked. │   orange, above the results,
 │   The whole directory is searchable when you're online.      │   shown as soon as the picker opens
 ├──────────────────────────────────────────────────────────────┤
 │ Anna Muster        Head of Finance Ops                       │
 │ Ben Keller         Data engineer                             │
 └──────────────────────────────────────────────────────────────┘
```

- It shows as soon as the picker opens offline, not only when a search finds nothing.
- A search without results says *Not on this device. Connect to search the whole directory.*
- The Persons page and the global search show the same line when offline.
- Screen readers hear it with the picker's label (`aria-describedby`).

## 4. Data model

### `person_refs` (server only, not synced)

Why a person is visible, kept up to date on every write, so that visibility is one indexed `EXISTS`.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `person_id` | uuid → persons | cascade |
| `kind` | text | `assigned` \| `field` \| `map` \| `owner` \| `author` \| `self` |
| `item_id` | uuid null → items | cascade; for `assigned`, `field`, `owner`, `author` |
| `map_id` | uuid null → maps | cascade; for `map`, `owner`, `author` |
| `section_id` | uuid null → sections | for a `field` ref, or an `author` ref from a section's rows: visible only with the section |
| `user_id` | uuid null → users | for `self`: the own person, and manual persons the user created |

Unique (`person_id`, `kind`, `item_id`, `map_id`, `section_id`, `user_id`) `NULLS NOT DISTINCT`. Indexes on `item_id`,
`map_id` and `user_id`.

- **Maintained** in the push pipeline:
  - assignment insert or delete;
  - person field value set or cleared;
  - P4's person element added or removed;
  - owner change;
  - any accepted change on an item's or map's rows, which adds the changer's `author` ref once;
  - a person linked to a user, which adds the `self` ref.
- `assigned`, `field`, `map` and `owner` refs are removed when their last source goes. `author` refs stay: the person
  stays in the item's History.
- **Backfill** in the migration: from assignments, person field values, owners, and the `created_by` / `updated_by` /
  `decided_by` / `state_changed_by` columns of items and their rows.

IndexedDB: no schema change.

## 5. Server

- **`PersonsTable.Visible`**: `EXISTS (person_refs r WHERE r.person_id = p.id AND (r.user_id = @user OR (r.item_id
  readable AND (r.section_id IS NULL OR section visible)) OR r.map_id readable))`, with the predicates of
  `AccessService`. Pull, live feed, MCP and the endpoints below all use it. Admins get the same rule: their devices
  hold more persons because they read more items, but not the whole directory.
- **Gaining a person:** a newly visible person's row may be older than the device's cursor, so the pull alone would not
  bring it. The device asks for it instead (below). No re-stamp of person rows is needed.
- **`POST /api/v1/persons/reconcile`** `{ have: [personIds], need: [personIds], needUsers: [userIds] }` →
  `{ gone: [ids], rows: [persons] }`:
  - `gone`: those of `have` no longer visible;
  - `rows`: the visible persons of `need` and `needUsers`.

  One request, a few hundred ids. Online only.
- **`GET /api/v1/persons`** `?search=&source=&active=&userType=&department=&sort=&page=&pageSize=` and
  **`GET /api/v1/persons/{id}`**: the whole directory, for every signed-in user. Wire rows as in the pull, at most 50
  per page. Since doc 22 they need *Persons: View*; the pickers and the owner transfer use
  **`GET /api/v1/persons/search`** `?text=&users=`, for every signed-in user (at least 2 characters, at most 30 active
  persons, no paging).
- **MCP:** person lookups by name (`ToolConfig.PersonIdAsync`, the person tools) search the whole directory, as today.
  Since doc 22, `search_persons` without *Persons: View* needs a text and stops at 30 hits.
- **Writes:** assigning any active person of the directory is allowed, as today, also one not yet on the writer's
  device. P6's assign rules are unchanged.
- OpenAPI regenerated.

## 6. Client

| Where | Change |
|---|---|
| `local/persons.ts` (new) | `reconcile()`: collects referenced person and user ids missing locally after each pull (debounced 0.2 s, online only), and after a sync with removals or evictions, once a day and after the upgrade sends `have`; applies `rows` and removes `gone` (locally, never pushed). A person with pending outbox entries is kept. |
| `local/sync.ts` (`afterRun`) | calls `reconcile()` |
| `components/items/PersonPicker.vue` | the *From the directory* block online (debounced server search), the offline line, storing a picked directory person |
| `views/persons/PersonsView.vue`, `PersonView.vue` | server search and paging online; the device's persons offline, with a note |
| `components/GlobalSearch.vue` | *Search the directory for "…"* |
| `components/share/ShareDialog.vue` | owner transfer by server user search |
| `local/lookups.ts` | `usePersons()` and `useUserPersons()` unchanged; a missing name shows *…* until reconcile brings it, never *Someone* while online |

## 7. Upgrade

The first `reconcile()` after the upgrade sends all local persons as `have`. The answer removes the directory from the
device, except the persons of §3.1. There is no device reset and no new first sync.

## 8. Tests

- **Server:**
  - `person_refs` maintained for each kind: assign, unassign, person field set and cleared, map element, owner change,
    author;
  - the backfill;
  - `Visible` for each kind, including a person field in a hidden section (not visible) and a level-2 section for a
    clearance-1 user (P5);
  - `reconcile` `gone` and `rows` follow the predicate;
  - the directory endpoints (search, paging, filters);
  - assigning a directory person who isn't on the writer's device;
  - MCP lookups;
  - `SyncSecurityTests`: a user's pull contains no person outside §3.1.
- **Client:**
  - `reconcile` triggers (missing ids after a pull, removals, daily, upgrade) and its application;
  - picker blocks online and offline, storing a picked person, and the offline warning when the picker opens;
  - Persons page online and offline;
  - no name falls back to *Someone* after a reconcile.
- **End-to-end:**
  - a seeded tenant of 5,000 persons;
  - a fresh user's device holds only the persons of their items (assert the IndexedDB count);
  - assigning a person found in the directory search: the name shows at once, and a colleague's device receives the
    person live;
  - unsharing the item: after the next sync the person is gone from the colleague's device;
  - offline: the picker shows the warning at once, and a search for someone not on the device says so.
- **Performance:** the first sync's size and time on doc 07's data sets, before and after (persons were a large part of
  it); `Visible`'s `EXISTS` within 10 % of the pull time.

## 9. Steps

| Step | Content | Size |
|---|---|---|
| 1 | Server: `person_refs` with backfill and maintenance, `Visible`, `reconcile`; tests | M |
| 2 | Server: directory endpoints, write rule, MCP lookups; tests | S |
| 3 | Client: `reconcile`, pickers with the offline warning, Persons page, global search, owner transfer; tests | M |
| 4 | End-to-end, performance, security review, docs (01 §4.6, §16, §14.2; user guide: finding persons) | S |

## 10. Decisions to confirm

| # | Question | Recommendation |
|---|---|---|
| 1 | Which persons count as "assigned to some object"? | All reasons of §3.1, including owners and editors. With assignments only, every *Owner* and *Changed by* would show an empty name. |
| 2 | Who may search the whole directory online? | **Decided 2026-11-28:** everyone. Project owners are internal staff (doc 09 Q1). No new right. **Narrowed by doc 22 (2026-11-30):** browsing needs *Persons: View*; picking stays open to everyone. |
| 3 | Admins' devices | The same rule. Admins search the directory online like everybody. (Doc 22: admins hold *Persons: View*, as every right.) |
| 4 | Assigning offline | **Confirmed 2026-11-28:** only persons already on the device, with a warning in the picker (§3.6). |
| 5 | Editors' persons with all details, or name only? | All details. They work on the same items. A name-only class of person would need a second row type. |
| 6 | Manual persons one created but hasn't assigned yet | Kept on one's own device (`self` ref). |

## Deviations

As built, steps 1–3 and the tests of §8; of step 4 the end-to-end tests and the measurement, the documentation (01, 02,
03, 06, the user guide) is left to the final documentation pass. Decisions #1–#6 as decided and recommended. Where the
build differs from the plan, or adds to it:

| # | Plan | As built |
|---|---|---|
| 1 | §4: maintained in the push pipeline. | By an EF Core save interceptor (`PersonRefsInterceptor`, between the History's and the stamp's), so every writer of synced rows keeps the refs – the sync push, the sharing and owner endpoints, restore, MCP, the directory job, a Microsoft sign-in, the package import. Before a save it notes the items and maps whose assignments, person fields, person cards and owners changed; after it, in the save's transaction, one batch of statements recomputes those refs from the rows. No table's code changed (`AssignmentsTable` included). |
| 2 | §4: an `author` ref per accepted change. | The changing user's person, per item or map and per section (a field value's and an item section's rows); the backfill takes `created_by`, `updated_by`, `decided_by`, `state_changed_by` and `status_line_changed_by` of items, maps and every row below them (not the `change_log`: names in the History come from the server). `self` refs: a person that becomes a user's, and a manual person without a user for the user who created it. |
| 3 | – | A person that becomes a user's (a Microsoft link) takes over the owner refs of the user's items and maps and the author refs of the user's earlier persons (those with a `self` ref for the user), so the names keep showing. The earlier person keeps its refs. |
| 4 | §5: `r.item_id readable`. | Readable **and live**: an item or map in the Trash is on no device, so its persons don't count; their refs stay, and a restore brings them back. |
| 5 | §5: one `EXISTS`. | Three, one per reason (own, item, map): OR-ed in one, PostgreSQL hashed every readable item first. The persons' page of the pull and the reconcile run with `SET LOCAL jit = off` (the pull's snapshot transaction keeps it for the tables after `persons`): for a directory of thousands the planner's estimate passed `jit_above_cost`, and compiling took ten times the query. |
| 6 | §5: the endpoints. | `GET /api/v1/persons` also searches job title and company (every word, any of the five), takes `users=true` (persons of active users: the owner transfer) and `sort=displayName` (the list's column); **`GET /api/v1/persons/departments`** feeds the Persons page's department filter online. The reconcile takes at most 5,000 `have` and 1,000 `need` and `needUsers` per request; the client sends 2,000 and 1,000. |
| 7 | §5: writes. | Person writes reach the whole directory too: with *Persons: Edit* one patches (or deletes) a person who isn't on one's device (`PersonsTable.FindVisibleAsync` unfiltered), e.g. *Deactivate* on a person opened from the directory, which the device stores first. |
| 8 | §6: reconcile triggers. | `have` also after a person field's new value (it may have dropped someone). The daily round (and the first one after the upgrade) also asks for the persons and owners the device's assignments, person cards, items and maps name (their indexes). Ids the server didn't give are remembered until the next daily round (meta `personsUnknown`): their names fall back as offline ones do instead of staying *…*. The reconcile runs in the leader tab, after every applied pull or live page (sync.ts `pulled`) and after every run (`afterRun`). |
| 9 | §6: pickers. | Every `PersonPicker` (assign, milestones, bulk assign, person fields, the map's *Person* tool) has the *From the directory* block. The map library's *Persons* tab still lists the device's persons only. The offline line is one component (`OfflinePersonsNote`): in the picker's dropdown above the results, on the Persons page and in the global search; the picker's field is described by it (`aria-describedby`). |
| 10 | §8: a seeded tenant of 5,000 persons. | Manual persons made by the admin (the e2e stack has no Microsoft Graph). The fresh device holds its user's own person, the note's owner, the assigned person – and the owners of the seeded map templates, which everybody reads. |

**Measured** (`PersonsPullLoadTests`, `PGPM_LOAD=1`: 5,000 directory persons, 2,000 notes shared with a team, 500 with a
person assigned; a teammate's first sync, pages of 500): 4.2 MB in 215 ms with 502 persons; the whole directory would
have added 4,504 persons and 3.1 MB. The persons' part of the pull: 11 ms for its 502 rows (a plain page-through of all
5,006 rows: 14 ms), about 5 % of the pull; with JIT it took 68 ms. In the browser (`e2e/persons-on-device.spec.ts`, 5,000 persons
in the tenant), a fresh device was *Live* after 1.7 s and stored 4 persons instead of 5,000.

