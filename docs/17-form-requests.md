# PGPM – Form requests (plan)

> Status: built (2026-11-28) · package **P8** of [09](09-roadmap-1.x.md) · wish W6 · needs the *report* level and
> *My work* of P6 ([15](15-project-owners.md) steps 1 and 4)
> Changes: [01](01-functional-overview.md) §6.5 *Form requests*, §4.8 · [02](02-data-model.md) §7.10, §7.12, §14 ·
> [03](03-implementation-reference.md) §3.3, §6.4 (field-value rule), §7.3–§7.4 (MCP), §9, §11.14 (sync tables), §11.15, §12.13 (client) ·
> decisions to confirm: §10

## 1. Goal

From a section of a project or idea, ask the project owner (or another person on the item) to **fill the section
out**. The person sees the request in *My work*. They may edit that section's fields, even with only *report* access,
until they **submit** it. The requester sees the state, every value, and each submission as a revision in the History.

```
Value                                     Requested from Clara Roth · due 5 Dec 2026 · open   ⋯
┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│ ✉ Anna Muster asked you to fill out this section by 5 Dec 2026:                              │
│   "Please add the expected savings for 2027 before the review board on 9 Dec."               │
│   3 of 5 required fields filled                                                  [ Submit ]  │
└──────────────────────────────────────────────────────────────────────────────────────────────┘
  Expected annual savings (CHF)    120,000
  Affected FTE                     [ … ]
```

## 2. Behaviour

### 2.1 Requesting

- A section's ⋯ menu on an idea or project gets **Request from project owner…** when the item has a person whose role
  receives requests (§3, seeded: *Project owner*). Otherwise it reads **Request from…**. Leads have no sections, so no
  requests.
- Needs *edit* on the item, and the section editable for the requester: one can only delegate what one could do
  oneself.
- The dialog:
  - **From:** the persons on the item whose user has at least *report* access and sees the section (groups and level,
    P5), with the request role preselected. Persons who don't qualify are listed greyed out with the reason (*no
    account*, *can't see this section*).
  - **Message:** optional, plain text, up to 1,000 characters.
  - **Due on:** optional.
- One open request per section, item and person. Asking again while one is open edits it.
- Works offline: queued and checked at push. Offline the dialog can't tell whether another person's user has access or
  sees the section, because a device doesn't know other users' groups. So offline it greys out only persons without an
  account. The server checks the rest at push, and a refused request is rolled back with the usual notice.

### 2.2 For the requested person

- **My work → Requests for me:** item, section, from whom, due date (*overdue* when passed), message. A click opens the
  item at the section.
- On the item page (and in the map's side panel), the section shows the **banner** above: message, due date, progress
  over the required fields, and **Submit**.
- **While the request is open, the section's fields are editable for them**, saved as they go like any field (offline
  too), field comments (08) included. Nothing else on the item becomes editable.
- **Submit** checks that the section's required fields have values; it names any that are missing. After submitting,
  the section is read-only for them again.
- Coming back later is fine: values are saved field by field, and *Submit* only marks it done.

### 2.3 For the requester and others

- The section header shows the state to everyone who sees the section:
  - *Requested from Clara Roth · due 5 Dec · open*;
  - after submitting, *Submitted by Clara Roth on 2 Dec*, for 14 days.
- The ⋯ menu: *Edit request…* (message, due date), *Cancel request*, and after submission *Request again…*.
- **My work → Requests I sent:** open and recently submitted ones.
- What she enters applies **directly** (doc 09 Q6, confirmed 2026-11-28). There is no approval step. Instead, the
  existing History keeps a **revision history** of the section (§2.4).

### 2.4 Revision history

Everything is in the item's History (P2), for users with *History: View*:

```
Wednesday, 2 December 2026
  16:40  Clara Roth   Submitted Value · revision 2 for Anna Muster's request        Show revision · Compare with 1
  16:38  Clara Roth   Value › Expected annual savings (CHF)   90,000 → 120,000      Restore this value
  16:35  Clara Roth   Value › Affected FTE                    – → 4                  Restore this value
Monday, 30 November 2026
  09:12  Anna Muster  Requested Value from Clara Roth (due 5 Dec)
```

- **Every value entered** is a line with old → new, as for any field. It is marked *for Anna Muster's request* and
  grouped by P2's operation rule.
- **Each submission is a revision.** The server keeps a snapshot of the section's values at the moment of *Submit*.
  - *Show revision* shows the whole section as submitted.
  - *Compare with 1* shows what changed since the previous submission, of any person, as P2's diff.
  - Revisions are numbered per item and section.
- **Restore this value**, on any field line of the History, not only request ones, for users who may edit that field:
  writes the old value back as a normal change, which is itself a line in the History. A value changed again since then
  asks first: *This field was changed after this entry. Restore anyway?*
- The section header links its revisions: *Revision 2 submitted by Clara Roth on 2 Dec · History*.
- P2's History filter *Requests* shows only the lines of requests: asked, entered, submitted, cancelled.

### 2.5 Automatic endings

A request is cancelled by the system, with a History line, when:
- the person loses *report* access to the item (assignment removed, share removed);
- the section is removed from the item;
- the person can no longer see the section (level or group change).

### 2.6 Not part of this change

- Notifications by e-mail (doc 09 Q7) and reminders. Overdue requests are marked in *My work* and on the section.
- Requests covering several sections at once, and request templates (decision #4).
- Requests for fixed fields (title, dates) or milestones.
- Approval of entries (doc 09 Q6).

## 3. Data model

### `form_requests` [S]

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | client-generated |
| `item_id` | uuid → items | cascade; an idea or project |
| `section_id` | uuid → sections | restrict |
| `person_id` | uuid → persons | the requested person |
| `message` | text null | 1–1,000, plain text |
| `due_on` | date null | |
| `state` | text | `open` \| `submitted` \| `cancelled` |
| `submitted_at` | timestamptz null | set by the server |
| `submitted_by` | uuid null | the user |
| `ended_why` | text null | `cancelled` \| `access_lost` \| `section_removed` \| `section_hidden` |
| `revision` | int null | set by the server at submit: 1, 2, … per item and section |
| `submitted_values` | jsonb null | set by the server at submit: `{ fieldId: value }` of the section; never patched; server only (not delivered), read through the History |
| + synced-row columns | | `created_by` is the requester |

Unique (`item_id`, `section_id`, `person_id`) where `state = 'open'` and not deleted. Visible like the section's field
values: item readable and section visible. History on. Belongs to the item's delete batch.

`assignment_roles.receives_requests` bool not null default false; seeded true for *Project owner* (`core`).

IndexedDB: store `form_requests` (indexes `item_id`, `person_id`). This is a Dexie version bump.

## 4. Server

- **`FormRequestsTable`:**
  - insert: the requester has *edit* and the section is editable for them. The person has a user with at least
    *report* who sees the section, and the section is on the item.
  - patch: message and due date by the requester (or *manage*) while open; `state → submitted` by the requested user
    only, with the required-field check, setting `submitted_at/by`, `revision` and `submitted_values`; `state →
    cancelled` by the requester or *manage*.
- **History** (P2's `HistoryPresenter`): request lines; field lines marked with their request; the submission line with
  its revision; `GET /api/v1/history/revisions/{requestId}` returns a revision and the previous one, for *Show revision*
  and *Compare*. Both need *History: View* and the section visible.
- **Field-value rule:** `FieldValuesTable` accepts a write from a user with *report* access when an open request names
  their person for that item and section. The section's *editable for groups* restriction doesn't apply to them while
  it is open (decision #3). Visibility always does. One helper, `AccessService.EditableSectionsAsync(viewer, item,
  sections)`, now takes the item, so that every writer (sync, MCP) asks the same question.
- **Automatic endings (§2.5):** in the services that evict, remove item sections and reset for level or group changes.
- **MCP:** `list_requests { mine?, sent?, state? }`, `create_request { item, section, person, message?, dueOn? }` and
  `submit_request { id }` (write token). `update_item` with `fields` fills a requested section under the same rule.
  `get_item` lists open requests per section.
- OpenAPI regenerated.

## 5. Client

| Where | Change |
|---|---|
| `local/rows.ts`, `local/tables.ts`, `local/db.ts` | the row, the table, Dexie version |
| `local/requests.ts` (new) | create, edit, cancel, submit through the outbox; the required check before submitting |
| `local/fields.ts` | `fieldReadOnly` and `setFieldValue`: editable with an open request for me |
| `components/items/SectionPanel.vue` | ⋯ menu entries; the state in the header; the banner for the requested person |
| `components/requests/RequestDialog.vue` (new) | §2.1, with the eligibility reasons |
| `components/requests/RequestBanner.vue` (new) | message, due date, progress, *Submit* |
| `views/maps/MapItemSections.vue` | the banner and the editability in the side panel |
| `views/home/MyWorkView.vue` (P6) | *Requests for me*, *Requests I sent*; the sidebar badge counts open requests for me |
| `views/admin/RolesView.vue` | *Receives requests* |
| `views/items/ItemHistory.vue` (P2's `historyText`) | the request lines, *Show revision*, *Compare with …* (P2's diff), and *Restore this value* on field lines (a normal field write through the outbox, with the *changed since* question) |
| `components/requests/RevisionView.vue` (new) | a submitted revision of the section, and the comparison with the previous one |

## 6. Tests

- **Server:**
  - insert rules (requester edit and section editable; person eligible by account, access, visibility);
  - one open per section, item and person;
  - a report-only user's field write accepted with an open request and refused without, refused for another section,
    refused after submission;
  - the section's edit groups bypassed but its visibility not;
  - submit with missing required fields refused;
  - submit stores `revision` and `submitted_values`; revisions numbered per item and section; the revision endpoint
    with and without *History: View*, and for a hidden section;
  - automatic endings for each case of §2.5;
  - MCP tools;
  - `SyncSecurityTests` for the table.
- **Client:**
  - the dialog's eligible and greyed persons;
  - banner progress and submit;
  - editability with and without a request;
  - *My work* blocks and badge;
  - offline fill and submit;
  - *Restore this value*: allowed only where the field is editable; the *changed since* question.
- **End-to-end:**
  - Anna requests *Value* from project owner Clara (report access);
  - Clara sees it in *My work*, fills two fields offline, reconnects and submits;
  - Anna sees *Submitted*, and the History lists Clara's values and *revision 1*;
  - Anna restores one old value from the History; a second request and submission show *Compare with 1*;
  - Clara can no longer edit the section;
  - axe audit of the banner and dialog.

## 7. Security review

In [06](06-security-review.md):
- the request as a temporary write path: scoped to one section of one item, for one person;
- ended by access loss;
- never a path to visibility.

## 8. Steps

| Step | Content | Size |
|---|---|---|
| 1 | Server: table, rules, the request-aware field-value check, automatic endings, revisions in the History, MCP; tests | M |
| 2 | Client: dialog, header state, banner, editability, *My work* blocks, badge, roles flag; tests | M |
| 2b | Client: revision view, comparison, *Restore this value*; tests | S |
| 3 | End-to-end, security review, docs (01, 02, user guide: answering requests; admin guide: the role flag) | S |

## 9. Documentation

01: a section *Form requests*, and §6 (sections) mentions the ⋯ entry. 02: the table and the role flag. 03: the
field-value rule. User and admin guides. Release notes.

## 10. Decisions to confirm

| # | Question | Recommendation |
|---|---|---|
| 1 | Entries apply directly, or after approval? (doc 09 Q6) | **Confirmed 2026-11-28:** directly, with a revision history in the existing History (§2.4). |
| 2 | May a request make a hidden section visible to the requested person? | No. Only persons who see the section can be asked. |
| 3 | Does a request override the section's *editable for groups*? | Yes, for the requested person while it is open. The requester could edit it, and delegates. |
| 4 | Several sections in one request | Later. One request per section keeps state and progress simple. |
| 5 | Ideas too, or projects only? | Both: both have sections. The menu says *project owner* only where such a role is assigned. |
| 6 | Who sees requests? | Everyone who sees the section. |
| 7 | Reminders | In the app only (overdue markers); e-mail with P10. |
| 8 | Submitting with required fields empty | Refused, naming the fields. |
| 9 | Requests through MCP | List, create and submit, so an assistant can help a project owner fill out a form. |
| 10 | *Restore this value* from the History | Yes, on every field line, for users who may edit the field. It makes "apply directly" safe to undo. |
| 11 | What is a revision? | A snapshot of the section's values at each *Submit*, numbered per item and section, compared with the previous one. |

## Deviations

As built, steps 1, 2, 2b and 3 (the end-to-end test; the security review and the documentation of §9 are left to the
final documentation pass), with decision #1 as confirmed and the others as recommended. Where it differs from the plan,
or adds to it:

| # | Plan | As built |
|---|---|---|
| 1 | §2.1: *the persons on the item*; §4: the person has an eligible user. | The server also checks that the person is assigned to the item (an item assignment, as the dialog lists them): requested persons are assigned persons, so every device that sees the request has the person (docs/18). Removing the assignment ends the request (`access_lost`), whatever access a share still gives. |
| 2 | §2.1: online the dialog knows who qualifies. | `GET /api/v1/items/{id}/sections/{sectionId}/requestable` (edit on the item, the section editable for the user) answers per person on the item `no_account`, `no_access`, `hidden` or nothing; offline the dialog greys out only who has no account. |
| 3 | §4: `EditableSectionsAsync(viewer, item, sections)` replaces the helper. | An overload: the item's question (edit, or *report* with an open request for the section) for every writer of values – sync, MCP's `update_item`, a section's embedded images (insert and upload), *… is editing* –; the item-less one stays the section's own rule (its `canEdit` in the pull). |
| 4 | §2.5: endings in the services that evict, remove sections, reset. | Checked at once by shares, assignments with a role (and any removed assignment), a removed item section, group memberships and clearances, a section's groups and level, what a role grants, a user's admin flag, groups or active state, and the package importer; a sweep every ten minutes (`FormRequestEndingsTask`) catches the rest (a Microsoft sign-in's app roles, a person's link). The field-value rule asks the same at every write, so a request not ended yet never writes. |
| 5 | §2.4: entries *marked with their request*. | Derived when the History is read: a value of the request's section changed by the requested person's user while the request was open is marked *for Anna Muster's request* (no column in `change_log`); the filter *Requests* selects the same rows in the database. |
| 6 | §3: `submitted_values` `{ fieldId: value }`. | As planned: values only, not their comments. *Restore this value* is on value lines (not on comment lines) and isn't offered for a delete (*Cleared*); a create's line restores *none*. |
| 7 | §2.3: *Submitted by Clara Roth on 2 Dec* for 14 days, and *Revision 2 submitted … · History*. | One text: *Revision 2 submitted by Clara Roth on 2 Dec · History* for 14 days (the link with *History: View*, to the filter *Requests*). |
| 8 | §4: patches of `state`. | `state` is last-writer-wins: a change refused unless the request is still open (`validation_failed`), never a field conflict. No client deletes (`not_supported`): a request is cancelled; one the server hasn't seen yet is dropped from the device with its insert. *Submit* waits on the device until the request is on the server (an unsent insert would take the state into its row). |
| 9 | §4: MCP `list_requests`. | Also for the read token (it reads). `get_item`'s sections carry `requests` and an item-aware `canEdit`. |
| 10 | §5: `MyWorkView.vue`. | Two blocks of `views/home/blocks.ts` (`RequestsForMeBlock`, `RequestsISentBlock`, orders 10 and 40, nothing shown when empty) and the badge source `requests-for-me` (`views/home/myWork.ts`), as P6 prepared them. |
| 11 | §3: `core` seeds *Project owner*. | `core` 1.3.0 sets `receivesRequests` on `role:project_owner`; the migration seeds nothing (an installation gets it with the package). Packages carry `receivesRequests` on roles; the checkers refuse it on a role granting *read*. |
