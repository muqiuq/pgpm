# PGPM – Status reports (plan)

> Status: built (2026-11-28) · package **P7** of [09](09-roadmap-1.x.md) · wish W5 (reports) ·
> needs the *report* level of P6 ([15](15-project-owners.md) step 1); uses P1 (status line) and P5 (levels) where built
> Changes: [01](01-functional-overview.md) §4.4, §4.11 *Status reports* · [02](02-data-model.md) §6 `files`, `status_reports`, §7.11, §11.4, §14 ·
> [03](03-implementation-reference.md) §3.3, §7.3–§7.4 (MCP), §10.4, §11.14 (sync tables), §12.13, §13.9 (client), §17 · decisions to confirm: §10

## 1. Goal

Whoever runs an idea, lead or project, including people who may only report (P6), tells the others what happened, in
particular the unplanned things: a delay, a blocker, a scope change, a decision needed. A report has a **type**, a
**title**, a **short description** and a **long description** (full Markdown editor, with pasted images and documents).
Reports live in a tab of their own on the detail page, newest first. Notes have none.

```
Reports (12)                                     [ All types ⌄ ]  ☐ Needs attention only   + New report
┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│ ⚠ Delay · 27 Nov 2026 · Anna Muster                                         Confidential    │
│ Vendor contract signed two weeks late                                                         │
│ The PoC start moves from 19 Nov to 3 Dec. Gate G1 follows by two weeks.          📎 2  ⌄     │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ ◆ Milestone reached · 12 Nov 2026 · Ben Keller                                               │
│ Data access approved by the data owner                                                    ⌄  │
└──────────────────────────────────────────────────────────────────────────────────────────────┘
```

## 2. Behaviour

### 2.1 The Reports tab

- On ideas, leads and projects. Tab order: *Overview · Reports · Milestones · Links · Maps · History*. The tab shows
  the number of reports.
- Newest first, by *occurred on*, then by creation. Each report shows:
  - type (icon, colour, name), date, author, the level tag (P5, for cleared users);
  - title and short description;
  - the number of attachments, and an *edited* marker with the last change.
- Expanding a report shows the long description, rendered, and its attachments (preview and download as for
  attachments).
- Filters: type, *Needs attention only*. A deep link opens one report (`…/reports/<id>`).
- The **Overview** shows the latest report in one line below the status line box (P1): type, title, date, linking to
  the tab.

### 2.2 Writing a report

*New report* (needs *report* access, so editors and managers too) opens a full-window page like the description's
editing page (docs/01 §4.10):

| Field | Rule |
|---|---|
| Type | required; only types that apply to the item's type. Picking one fills an empty long description with the type's template. |
| Title | required, 1–200 characters, one line |
| Short description | required, plain text, 1–500 characters, line breaks allowed |
| Long description | optional, Markdown, *Visual* or *Markdown* mode, with pasted images, documents, Mermaid diagrams and item links |
| Occurred on | date, default today; when it happened, not when it was written |
| Confidentiality | P5: *Normal* by default, at most the author's clearance |
| Update status line | projects only (P1): optional, prefilled with the current line; saved with the report (§2.4) |

- **Crash-safe drafts** on the device, as for descriptions. There are no shared drafts: a report exists for others
  once it is submitted (decision #10).
- **Offline:** written and submitted offline, with files queued. The server checks at push; if the author lost access
  meanwhile, the report is refused and kept as a local draft, with a notice.
- **Live:** others with access see it at once.

### 2.3 Report types

*Administration → Statuses → Report types* (*Configuration: Manage*): name, description (help in the picker), icon,
colour, **applies to** (ideas, leads, projects), **needs attention** (highlighted, counted, filterable), **template**
for the long description (Markdown), order, archived. A type in use can only be archived.

Seeded by `core` (decision #1):

| Type | Applies to | Needs attention | Template headings |
|---|---|---|---|
| Progress update | all | | Done since last report · Next steps · Help needed |
| Milestone reached | projects | | What was reached · Evidence |
| Delay | projects | yes | What is late · Why · New expected date · Impact · What we need |
| Risk identified | all | yes | Risk · Likelihood and impact · Mitigation · Owner |
| Blocker – help needed | all | yes | What blocks us · Since when · Who can help |
| Scope change | projects | yes | Change · Reason · Impact on time, cost, value |
| Budget or cost change | projects | yes | Change · Reason · New forecast |
| Staffing change | projects | | Who joins or leaves · Effect |
| Decision needed | all | yes | Question · Options · Recommendation · By when |
| External change | all | | What changed outside · Effect on us |
| Quality problem or incident | projects | yes | What happened · Impact · Immediate action · Follow-up |
| Stakeholder feedback | all | | From whom · Feedback · Our response |
| Customer contact | leads | | Contact · Outcome · Next step |
| Lessons learned | all | | What we learned · What we change |
| Closing report | projects | | Outcome · Value delivered · Lessons · Hand-over |

`innovation-ai` adds **Experiment result** (projects): hypothesis, set-up, result, decision proposed for the gate.

### 2.4 Status line from a report

When *Update status line* is filled, the server sets the project's status line (P1) as part of accepting the report,
with the reporter as author. A report-only user can't patch the item, so the server applies it. History shows it
under the report.

### 2.5 Changing and deleting

- The **author** may edit their report (all fields) as long as they keep *report* access. Every change is in the
  History, and the report shows *edited*.
- **Delete**: the author within 24 hours, or anyone with *manage* at any time (decision #3). Deleted reports leave the
  tab; the History keeps them. Deleting the item takes its reports to the trash with it, and restoring brings them
  back.

### 2.6 Reports elsewhere

| Place | Shown |
|---|---|
| *Work → Reports* (new list, decision #7) | reports on all items the user can read: filter by type, *needs attention*, item type, period, author; columns item, type, title, date, author; a row opens the report |
| *My work* (P6) | recent reports on my items |
| Item lists | optional columns *Last report* (date and type) and *Attention reports (30 days)* (count) |
| Map cards | an optional card badge *Last report*: the type's icon and the age; types needing attention within 14 days in the warning colour (`maps.settings.cardBadges`: `report:last`) |
| Global search | titles and short descriptions (decision #8) |
| History | *Report: Delay – "Vendor contract signed two weeks late"*, edits and deletes |
| MCP | §6 |

### 2.7 Not part of this change

- Notifications by e-mail or push (doc 09 Q7). New reports are visible in *My work*, in the list and on cards.
- A health rating per report (on track / at risk / off track), decision #5.
- Scheduled reporting (*monthly report due*), comments or replies on a report, approvals of reports.

## 3. Data model

### `report_types` [S, ro]

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `name` | text | unique among live types, ignoring case |
| `description` | text null | max 500 |
| `icon` | text null | PrimeIcons name |
| `color` | text | `#rrggbb` |
| `applies_to` | text[] | ⊆ {`idea`, `lead`, `project`}, not empty |
| `needs_attention` | bool | |
| `body_template` | text null | Markdown, max 10,000 |
| `sort_order` | int | |
| `is_archived` | bool | |
| + synced-row columns | | |

### `status_reports` [S]

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | client-generated |
| `item_id` | uuid → items | cascade; not a note (CHECK through the server's rule) |
| `type_id` | uuid → report_types | restrict |
| `title` | text | 1–200, one line |
| `summary` | text | 1–500, plain text |
| `body` | text null | Markdown |
| `occurred_on` | date | |
| `level` | smallint | 1–3 (P5), default 1, at most the author's clearance |
| `status_line` | text null | the line set with the report (projects); copied to the item on insert |
| + synced-row columns | | `created_by` is the author |

Index (`item_id`, `occurred_on` desc). Visible with the item (read) and the level (P5). History on.

### `files`

`report_id` uuid null → status_reports: attachments and embedded files of a report. `item_id` stays set (access,
deletion, eviction). The item's attachments panel leaves them out. `FileCleanupTask` looks for references in report
bodies too.

IndexedDB: stores `status_reports` (index `item_id`) and `report_types`; `files` gets an index on `report_id`. This is a
Dexie version bump.

Configuration packages: `reportTypes` with stable keys (`report_type:delay`), seeded by `core` and `innovation-ai`.

## 4. Server

- `ReportTypesTable` (configuration, read-only for clients) and `/api/v1/config/report-types` (*Configuration:
  Manage*): create, edit, order, archive; delete only when unused.
- `StatusReportsTable`:
  - insert needs *report* on the item, a live type that applies to the item's type, and a level up to the author's
    clearance;
  - patch: the author with *report*, or *manage*; delete: §2.5;
  - lengths and one-line rules as for titles;
  - `status_line` only on projects; on insert it is copied to the item (`status_line_changed_at/by`), in the same
    transaction.
- Files: the upload takes `reportId`, which must belong to the same item; visibility as the report.
- Trash: a report belongs to its item's delete batch.
- MCP (§6). OpenAPI regenerated.

## 5. Client

| Where | Change |
|---|---|
| `local/rows.ts`, `local/tables.ts`, `local/db.ts` | rows, tables, Dexie version |
| `domain/itemTypes.ts` | the `reports` tab for ideas, leads and projects |
| `views/items/ItemReports.vue` (new) | §2.1 |
| `components/reports/ReportCard.vue` (new) | a report, folded and expanded |
| `views/items/ReportEditView.vue` (new) | §2.2, built on the description's editing page and `MarkdownEditor`, uploads bound to the report |
| `local/reports.ts` (new) | create, edit, delete in the outbox; the status line field |
| `views/items/ItemOverview.vue` | the latest report line |
| `views/admin/ReportTypesView.vue` (new) | §2.3 |
| `views/reports/ReportsView.vue` (new), router, sidebar | *Work → Reports* |
| `views/items/itemList.ts`, `maps/cards.ts` | columns and the card badge |
| `components/GlobalSearch.vue` | report titles and summaries |
| `components/files/AttachmentsPanel.vue` | leaves out report files |

## 6. MCP

- `list_config include=reportTypes`.
- `list_reports { item?, type?, since?, attentionOnly?, limit? }`: reports on readable items, newest first.
- `create_report { item, type, title, summary, body?, occurredOn?, statusLine? }`: needs a write token and *report*
  access. `level` is optional, *Normal* by default, at most the user's clearance, as in the UI (decision #9).
- `get_item`: the last three reports (type, title, date, author).
- The tool descriptions name the seeded types and when to use which.

## 7. Tests

- **Server:**
  - insert, patch, delete rules by access (read refused, report allowed, author vs others, the 24-hour delete);
  - type applies to the item type, archived types refused;
  - level up to clearance, hidden reports not delivered (P5);
  - the status line copied with author and time;
  - report files' visibility and cleanup;
  - trash and restore;
  - packages with types;
  - MCP tools and refusals;
  - `SyncSecurityTests` covers the new tables.
- **Client:**
  - the tab (sort, filters, counts, deep link);
  - the editor page (template fill, validation, draft recovery, offline submit);
  - the types admin;
  - the cross-item list;
  - card badge and list columns.
- **End-to-end:**
  - a report-only user (P6) writes a *Delay* with an attached PDF and a new status line, offline;
  - after reconnecting, a colleague sees the report live, the status line on the map card, and the badge in the
    warning colour;
  - axe audit of the tab and the editor.

## 8. Documentation

01: a section *Status reports*, the tab in §4.4, report types in configuration. 02: the two tables, `files.report_id`.
User guide: writing reports. Admin guide: report types, packages. Release notes.

## 9. Steps

| Step | Content | Size |
|---|---|---|
| 1 | Server: tables, rules, status-line copy, files, types endpoint, packages and seeds, MCP; tests | M |
| 2 | Client: types admin, Reports tab, report card, editor page with uploads, overview line, offline; tests | M |
| 3 | Elsewhere: *Work → Reports*, list columns, card badge, *My work* block, search; tests | M |
| 4 | End-to-end, docs, release notes | S |

## 10. Decisions to confirm

| # | Question | Recommendation |
|---|---|---|
| 1 | Report types: fixed or configurable? The seed list of §2.3 | Configurable, with the seed list. |
| 2 | Short description: plain text or Markdown? Length? | Plain text, 500 characters: it is what lists and cards show. |
| 3 | Editing and deleting after submission | The author edits as long as they have *report* access; delete by the author within 24 h, or by *manage*. |
| 4 | May a report set the status line? | Yes (§2.4). It is how report-only users keep the line current. |
| 5 | A health rating (green / amber / red) per report? | Not now. *Needs attention* types cover the signal. Add later if portfolio views need it. |
| 6 | Reports on ideas and leads too? | Yes, as asked: types say where they apply. |
| 7 | A cross-item *Reports* list | Yes. It is the portfolio view of what happened. |
| 8 | Reports in the global search | Titles and short descriptions, not the long text. |
| 9 | Level of reports created through MCP | As in the UI: *Normal* by default, up to the user's clearance. AI assistants act with the user's clearance (doc 14 decision #8). |
| 10 | Shared drafts before submitting | No. Local crash-safe drafts only. |

## Deviations

As built, steps 1–4 with the recommendations of §10 and decision #9 as amended (MCP takes `level` like the UI: Normal by
default, at most the user's clearance); the documentation of §8 (01, 02, 03, the guides, release notes) is left to the
final documentation pass. Where it differs from the plan, or adds to it:

| # | Plan | As built |
|---|---|---|
| 1 | §2.5: the author edits all fields. | All but the status line: it went to the project when the report was accepted, and the project's may have changed since. `statusLine` is not patchable; the editor offers *Update the status line* for new reports only. |
| 2 | §3: visible with the item and the level. | A level raised by a patch takes the report (and its files) from the devices of the item's readers no longer cleared: an eviction of the new kind `report` each (`sync_evictions.root_kind` allows `report`; `delete_batches` keeps its three kinds), not a reset. Lowered, the patch's new seq delivers it. |
| 3 | §2.2: files queued offline. | A new report's pasted images and attached documents wait on the device held for its draft (`blobs.held`, Dexie 4) and get their `files` rows when the report is submitted, in its outbox batch after the report – no upload starts before the server has the report. Files of a submitted report are added as any item's, with `reportId`. Only the files the long description still names are submitted. |
| 4 | §2.2: refused at push, kept as a draft. | The refused insert becomes the item's draft again with the server's answer (*Report not submitted … kept as a draft on this device*), its files held for it; the Reports tab lists the drafts on the device (*Continue*, *Discard*), *New report* opens the newest. |
| 5 | §2.5: the History keeps deleted reports. | It does as long as the report's tombstone exists; after `Sync:TombstoneDays` (pruned, as a deleted field value) its entries go, since nothing tells their level any more. |
| 6 | §2.3: names unique among live types. | Unique among live, not archived types (as statuses), ignoring case; *in use* (delete refused, 409 `report_type_in_use`) counts every report, deleted ones too. `GET /api/v1/config/report-types` lists the types with how many reports each has. |
| 7 | §4: files with `reportId` of the same item. | A report's file is changed (renamed, deleted, uploaded) by whoever may change the report; its other readers read it. CHECK: attachments and embedded images of an item, never a section's. |
| 8 | §2.6: *My work*, recent reports on my items. | The reports of the last 30 days, at most 10, newest first; *My items* gets the column *Last report*. |
| 9 | §2.6: list columns. | Saved views and packages know them as `last_report` and `attention_reports` (ideas, leads, projects). |
| 10 | §2.2: the status line with a confidential report. | The editor says that every reader of the project sees the status line, whatever the report's level. |
| 11 | §6: `list_reports { limit }`. | With the tools' paging (`limit`, `cursor`, `total`); `create_report` takes `level` as 1–3. |

