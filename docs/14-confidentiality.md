# PGPM – Confidentiality levels and online-only data (plan)

> Status: proposed (2026-11-28) · packages **P5** (part A) and **P9** (part B) of [09](09-roadmap-1.x.md) · wishes
> W7, W8, W9 · not built yet
> Changes: [01](01-functional-overview.md) §1 (principle 3), §4.2, §6.1, §14, §18.1 #9 · [02](02-data-model.md) §3
> `groups`, §6 `files`, §7.2–§7.3, §11.5 · [03](03-implementation-reference.md) (`AccessService`, pull, live feed,
> History, MCP, files) · [06](06-security-review.md) (new areas) · decisions to confirm: §11

## 1. Goal

- **Part A (P5):** every section has a **confidentiality level**, and every group a **clearance**. A user sees a
  section only if one of their groups is cleared for its level. Users below the level don't see the content, and they
  can't tell that something is hidden.
- **Part B (P9):** the values of the highest level are **never stored in the browser**. They are shown only online,
  read and written directly on the server.

Part A also fixes three gaps of 1.0 (§2.6), because levels make them matter much more.

# Part A – Levels and clearances (P5)

## 2. Behaviour

### 2.1 Levels

Three levels (question Q3 of doc 09):

| Level | Name | Meaning |
|---|---|---|
| 1 | **Normal** | default; today's behaviour |
| 2 | **Confidential** | only groups cleared for 2 or 3 |
| 3 | **Strictly confidential** | only groups cleared for 3; never stored in the browser (part B) |

- *Administration → Sections & Fields* → a section → *Edit* gets **Confidentiality** (*Normal* by default). It needs
  *Configuration: Manage*, like everything there.
- A cleared user sees a tag on the section header: *Confidential* or *Strictly confidential*. Only cleared users see
  it, so it tells them what they see; it tells nobody else anything.
- The level adds to the section's group restriction (*visible / editable for groups*, docs/02 §7.3); both must allow.
  The group restriction says *which* groups, and the level says *how sensitive*. With many groups (W2), levels are the
  practical tool. Example: report-only users (P6) get clearance 1, staff 2, and the board 3.

### 2.2 Clearance

- *Administration → Groups* → a group gets **Clearance**: *Normal* (default), *Confidential* or *Strictly
  confidential*. Admins only, like everything about groups. Audited.
- A user's clearance is the **highest of their groups'**. Users without groups have *Normal*.
- **Admins are cleared for everything** (Q5). Users with *Configuration: Manage* see every section's **definition** in
  the administration (they configure them), but values only by their clearance.
- An MCP token acts with its user's clearance, capped at *Confidential*: level 3 never reaches an AI assistant (Q10,
  decision #8).

### 2.3 What a level covers

| Covered | How |
|---|---|
| the section, its fields, and their values and comments (08) | not delivered, not in History, not in MCP (as hidden sections today) |
| files embedded in the section's Markdown fields | not delivered, not downloadable (§2.6, gap 2) |
| status reports (P7) | each report has a level (doc 16 §2.2) |
| attachments of the item | not in this package (decision #4) |
| the item itself, its title, status, status line, milestones, persons | no. Whole items are hidden by sharing, not by level (doc 09 §7). |

### 2.4 Hidden without a trace

W7 asks that users below a level can't tell that something is hidden. Every channel through which a hidden section
could show, and its rule:

| Channel | Risk | Rule |
|---|---|---|
| Sections, fields, values, item sections | delivered | not delivered: `VisibleSections` gains the level, one place for pull, History, MCP |
| **Scores** | a score in a visible section with an input from a hidden one is empty or different | `ScoreConfigValidator`: a score's inputs may not come from a section of a **higher level** than the score's own. Raising a section's level is refused (409 `score_inputs_above_level`) while scores of lower sections use its fields; the answer lists them. |
| **Matrix maps** | an item whose axis value is hidden lands in *Not yet assessed* | a matrix's axes and bubble size may only use **Normal** fields. Raising the level of a field used by a matrix map is refused (409 `used_by_matrix`), listing the maps. |
| **Templates** | the device applies a template and can't add sections it doesn't know (§2.6, gap 1) | the server completes the item on insert (§4) |
| **Conversion** | hidden values of the idea are not carried | the server copies them on the project's insert (§4) |
| **History** | entries of hidden fields | filtered (as S-01), through P2's presenter; `refs` never name hidden things |
| **"… is editing"** | `field:<key>` presence goes to every reader of the item (§2.6, gap 3) | sent only to users who see the field |
| Saved views, map card badges | a shared view's or map's definition names a hidden field's key | ignored on devices that don't know the field; the key alone is accepted (like S-16 of doc 06) |
| Lists, filters, search, column chooser | – | run on the device, over delivered data only |
| MCP log (*MCP: View*) | stored results of other users' calls (S-19) can contain confidential values | each row stores the caller's clearance; results are shown only to viewers cleared as high |
| Section and field counts, empty states | – | nothing counts hidden sections |

### 2.5 Changing levels and clearances

- Changing a section's level, or a group's clearance, **resets** the devices of the users whose view changes (their
  `access_epoch`, as for a change of `section_groups` today, docs/02 §11.5). Their devices push their pending changes,
  wipe the synced data and pull again. For 10,000 items that takes a few seconds (docs/07 §2.3).
- Lowering a level or raising a clearance shows more; raising a level or lowering a clearance shows less. Both reset
  the affected users, so nothing stays on a device that shouldn't.
- A user's pending change to a field that became hidden is refused at push (`missing_access`) and rolled back, with the
  usual notice.

### 2.6 Gaps of 1.0 fixed here

1. **Templates and default sections:** the device applies a template with the sections it knows, so a project created
   by someone who can't see a template's section **never gets that section**. Fix: on an item's insert, the server
   adds the template's (or the type's default) sections, and their default values, that the creator couldn't see.
2. **Embedded files:** a file pasted into a Markdown field of a restricted section belongs to the item (`files.item_id`).
   Every reader of the item receives its row (with the file name) and may download it. Fix: `files.section_id`. The
   file is visible only with the section.
3. **Presence:** *… is editing* with target `field:<key>` is sent to every reader of the item. Fix: only to users who
   see the field.

### 2.7 Not part of part A

- Levels for whole items, milestones, links or attachments (decision #4).
- Labels other than the three names (decision #2).
- Marking printed or exported pages with the level. There is no export yet.

## 3. Data model (part A)

| Table | Change |
|---|---|
| `sections` | `level` smallint not null default 1, CHECK 1–3. Delivered to clients; only sections the user may see are delivered anyway. |
| `groups` | `clearance` smallint not null default 1, CHECK 1–3. **Not delivered** to clients: a user's own clearance comes with `/auth/me`. |
| `files` | `section_id` uuid null → sections: for `embedded` files of a Markdown field. Backfill: scan field values of Markdown fields for `/api/v1/files/{id}/` references. |
| `mcp_log` | `clearance` smallint: the caller's, for S-19's rule |

Configuration packages: sections carry `level`, groups carry `clearance`. Both appear in the importer's diff and are
checked by `check-packages.py`. The built-in packages stay at level 1 (decision #6).

## 4. Server

- **`Viewer`** gains `Clearance` (max of the groups'; 3 for admins; capped at 2 for MCP tokens). It comes from
  `SessionCache`, like the group ids.
- **`AccessService.VisibleSections` / `VisibleFields` / `EditableSectionsAsync`:** `s.Level <= viewer.Clearance` in
  addition to the group rule. These are the predicates of the pull, History, MCP, `ConfigTables` and the field-value
  writes, so one change covers them all.
- **`FilesTable.Visible` and downloads:** a file with `section_id` needs the section visible.
- **`ScoreConfigValidator`:** the input-level rule. The section endpoint refuses a level change that breaks it, or that
  breaks a matrix map (`MapsTable`'s matrix validation gets the Normal-only rule).
- **Item insert completion** (gap 1): after an item's insert in a push, the server adds the missing template or default
  sections and defaults, as the system (`ChangeSource.System`, History *added by the template*). A conversion copies
  the origin's values of sections the converting user can't see.
- **Presence** (gap 3): `LiveConnection` sends `editing` entries with `field:` or `comment:` targets only to
  connections whose viewer sees the field.
- **Access epoch:** section level changes and group clearance changes bump the affected users (`AccessService.
  BumpAccessEpochAsync`), then forget their sessions so that live connections reset.
- **`/auth/me`:** `clearance` (1–3), so that the device can show the level tags and knows what it may ask for.
- **MCP log:** stores the caller's clearance; the log endpoint (shown in `views/admin/mcp/McpLogTab.vue`) hides
  results above the viewer's.
- Audit: `section.level_changed`, `group.clearance_changed`.

## 5. Client (part A)

| Where | Change |
|---|---|
| `views/admin/sections/SectionDialog.vue`, `SectionsView.vue` | *Confidentiality* select; a tag in the list; the 409 answers explained (which scores, which maps) |
| `views/admin/GroupView.vue`, `GroupsView.vue` | *Clearance* select; a column |
| `components/items/SectionPanel.vue` | the level tag in the header for cleared users |
| `views/maps/MatrixConfigDialog.vue` | only Normal fields for axes and size |
| `views/admin/sections/ScoreEditor.vue` | inputs offered only from sections of the same or a lower level |
| Markdown upload from a field (`components/markdown/useUpload.ts`) | sends the field's `sectionId` with the file |
| `stores/session.ts` | `clearance` |

## 6. MCP (part A)

Nothing new to call. Every tool reads through the predicates of §4. `list_config` shows each section's `level` to
users with *Configuration: Manage*, and to nobody else (decision #7).

# Part B – Online-only data (P9)

## 7. Behaviour

### 7.1 What is never stored in the browser

For **Strictly confidential** sections (decision #1), none of the following is written to IndexedDB, Cache Storage,
localStorage, sessionStorage or the browser's HTTP cache:

| Data | Instead |
|---|---|
| field values and comments | fetched when the section is shown; kept in memory only |
| scores of these sections | computed on the server, returned with the values |
| embedded files of their Markdown fields | downloaded on demand with `Cache-Control: no-store`; never in the file cache |
| unsaved Markdown drafts of their fields | memory only: a reload loses them, and the editor says so |
| changes | sent directly; never in the outbox, never in the conflicts store |
| status reports of level 3 (P7) | fetched online with the Reports tab (decision #9) |

What **is** stored: the section's and fields' **definitions** (labels, options, help texts) and which items have the
section (`item_sections`). These are configuration, needed to show the section's frame, and only on devices of cleared
users (decision #10).

### 7.2 On the item page

```
Strategic fit                                         [Strictly confidential · online only]
  Acquisition target              Contoso Analytics AG
  Board sponsor                   Dr. B. Keller
```

- **Online:** the section loads when shown (spinner), then behaves like any section: inline edits, ratings, scores
  update after the server answers (about 0.2 s).
- **Offline:** *This section is shown online only.* No value, no score, nothing cached from before.
- **Live:** when someone else changes a value, the server sends a content-free notice and the open page reloads the
  section. A field being edited keeps the user's text and says *changed by … meanwhile* on save.
- **Conflict:** a save based on an old value gets the current one back; the field shows *Changed by Anna at 14:32:
  "…" – Keep mine / Use theirs* in place.
- **Presence:** *… is editing* works as everywhere (online anyway).

### 7.3 What doesn't work for level 3

| Feature | For level-3 fields |
|---|---|
| list columns, filters, sorting, saved views, global search | not offered |
| matrix axes, map card badges | not offered (part A already allows only Normal for matrices) |
| scores in lower sections using them | refused by part A's input rule |
| offline viewing and editing | no |
| form requests (P8) | yes, filled out online |
| MCP | never (decision #8) |
| conversion, templates | handled by the server (part A's completion) |

## 8. Server (part B)

- **Pull and live feed:** `FieldValuesTable.Visible` leaves out values of level-3 sections **for everybody**, cleared
  users included. Files with a level-3 `section_id` likewise.
- **`GET /api/v1/items/{id}/protected`**: for each level-3 section on the item the user sees: values, comments, revs,
  who and when, and computed scores (`ScoreEvaluator`, with all inputs). Also the section's files (metadata). Item
  *read* and clearance 3 needed. `Cache-Control: no-store, private`.
- **`PUT /api/v1/items/{id}/protected/{fieldId}`** `{ value, comment?, baseRev }` → `{ rev, scores }`, or 409 with the
  current value, who and when. Item *edit* (or an open request, P8) and the section editable. It runs through the
  push's rules (`FieldValueRules`, the change log, the History), as a mutation that is never delivered.
- **Files:** the upload takes `sectionId`; a level-3 file is served with `no-store`, only to cleared readers.
- **Live notice:** `protected_changed { itemId, sectionId }` on the WebSocket to the connections of cleared readers of
  the item. It carries no content.
- **Level changes:** a section raised to level 3 resets the cleared users too, so values they stored before are wiped.
  A section lowered from 3 is delivered by the pull again.
- **MCP:** tokens are capped at clearance 2, so level 3 never appears.

## 9. Client (part B)

| Where | Change |
|---|---|
| `components/items/ProtectedSection.vue` (new) | loads, shows and edits a level-3 section through the endpoints; offline and conflict states; reacts to `protected_changed` |
| `components/items/SectionPanel.vue`, `ItemSections.vue` | level 3 → `ProtectedSection` |
| `local/live.ts` (the live channel) | the `protected_changed` message, handed to open pages; never stored |
| `components/markdown/` editor, `local/drafts.ts` | a *no drafts* mode: drafts in memory only, with *Unsaved text is lost on reload* |
| file downloads (`local/files.ts`, `maps/fileUrls.ts`) | protected files fetched with `cache: 'no-store'`, never put into `blobs` |
| `views/items/itemList.ts`, `ColumnChooser.vue`, `FieldFilters.vue`, `GlobalSearch.vue`, matrix and badge pickers | level-3 fields left out |
| `pwa/flush.ts`, logout | nothing to wipe: nothing was stored |

The values live in a vue-query cache in memory, dropped when the item page closes and at logout.

# Tests, steps, decisions

## 10. Tests

- **Server, part A:**
  - `VisibleSections` with levels, combined with group rules;
  - pull, History, MCP, files and presence with a level-2 section for a clearance-1 user: nothing, in every channel
    (`SyncSecurityTests`, one test per channel of §2.4);
  - the score and matrix rules, and the 409s on raising a level;
  - template completion and conversion copying for hidden sections (gap 1);
  - embedded file visibility and backfill (gap 2);
  - presence filter (gap 3);
  - epoch bumps;
  - MCP log results by clearance;
  - packages with levels and clearances.
- **Server, part B:**
  - the pull never contains a level-3 value, even for an admin;
  - `protected` read and write, revs and 409;
  - scores computed with all inputs;
  - `no-store` headers;
  - live notice only to cleared readers;
  - MCP capped;
  - raising to 3 resets the cleared users.
- **Client:**
  - level tags;
  - score editor and matrix config offering only allowed fields;
  - `ProtectedSection` states (loading, offline, conflict, live reload);
  - *no drafts* mode;
  - lists and pickers leave level-3 fields out.
- **End-to-end:**
  - a clearance-1 user's page, History and MCP show no trace of a level-2 section (no label, no empty score, no tag);
  - **the browser-storage check** for part B: write a marker text into a level-3 Markdown field with an image, reload,
    read every IndexedDB store, Cache Storage, localStorage and sessionStorage, and find the marker nowhere;
  - offline: the section shows *online only*;
  - axe audit.

## 11. Steps

| Step | Package | Content | Size |
|---|---|---|---|
| 1 | P5 | levels, clearances, `Viewer.Clearance`, predicates, epoch bumps, admin UI, tags; tests | M |
| 2 | P5 | trace rules: scores, matrix, presence, MCP log; tests | M |
| 3 | P5 | gaps 1 and 2: insert completion, conversion copying, `files.section_id` with backfill; tests | M |
| 4 | P5 | end-to-end, security review section, docs | S |
| 5 | P9 | server: pull exclusion, `protected` endpoints, files, live notice; tests | M |
| 6 | P9 | client: `ProtectedSection`, *no drafts* mode, files, leaving level 3 out of lists and pickers; tests | M |
| 7 | P9 | the browser-storage end-to-end check, security review, docs (principle 3 and §18.1 #9 of doc 01 amended) | S |

## 12. Decisions to confirm

| # | Question | Recommendation |
|---|---|---|
| 1 | Which levels are online only? | Level 3 only. Level 2 stays offline-capable. |
| 2 | Names of the levels; configurable? | *Normal*, *Confidential*, *Strictly confidential*; fixed (English only, docs/01 §18.1 #8). |
| 3 | Admins cleared for everything? (doc 09 Q5) | Yes. |
| 4 | Levels also for attachments, milestones, whole items? | Not now. Sharing hides items; attachments could get a level later with the same `files` rule as embedded files. |
| 5 | Score inputs from higher levels: refuse, or compute on the server and deliver the result? | Refuse. A delivered result would be a trace, and server scores everywhere would cost the offline scores. |
| 6 | Seed levels in the built-in packages? | No. Everything Normal. Installations decide. |
| 7 | Who sees which section has which level? | Cleared users (the tag), and configuration managers in the administration. |
| 8 | MCP and levels (doc 09 Q10) | Up to *Confidential* by the user's clearance; *Strictly confidential* never. |
| 9 | Status reports of level 3 | Allowed, online only like sections (part B); P7 ships with levels 1–2 first. |
| 10 | Are field labels and options of level-3 sections themselves secret? | No. They are configuration and stored, but only on cleared users' devices. |
| 11 | Users of *Configuration: Manage* without clearance | They see definitions, not values (§2.2). |
