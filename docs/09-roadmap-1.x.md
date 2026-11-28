# PGPM – Roadmap 1.x: project owners, confidentiality, reporting (overview)

> Status: proposed (2026-11-28) · nothing of it built yet · source: the wish list of 2026-11-28 (§1)
> Plans: [10 Status line](10-status-line.md) · [11 Readable history](11-readable-history.md) ·
> [12 Groups at scale](12-groups-at-scale.md) · [13 Persons and videos on maps](13-map-persons-videos.md) ·
> [14 Confidentiality](14-confidentiality.md) · [15 Project owners](15-project-owners.md) ·
> [16 Status reports](16-status-reports.md) · [17 Form requests](17-form-requests.md)
> Already planned for 1.1: [08 Field comments](08-field-comments.md)

This document analyses the wish list against the code of release 1.0, cuts it into packages, orders them, and collects
the questions that block the design. Each package has a plan of its own in the style of doc 08: behaviour, data model,
server, client, MCP, tests, steps, and decisions to confirm with a recommendation each.

## 1. The wish list

As written on 2026-11-28, grouped. The German line is translated.

| # | Wish |
|---|---|
| W1 | A project has a **status line**: one editable line, shown in a box above the description and on the project's card on maps. |
| W2 | There will be **many groups**. Assigning them the way the UI does now will not work with many groups. |
| W3 | The person executing a project (**project owner**) can report status and can be asked to fill out forms. |
| W4 | Adding a person to a project with a **role** must mean something: depending on the role, the person gets access. |
| W5 | Some users see **only their own projects, and only parts of them**. They can't edit anything (what they see is set by groups), but they can submit **status reports**: title, short description, long description (full Markdown editor with document upload), and a type such as *Milestone reached* or *Delay*, covering the typical events of a project, especially unplanned ones. Every item type except notes has reports, in a tab of its own on the detail page. |
| W6 | **Form requests**: in a project, a section's ⋯ menu offers *Request from project owner*, which asks the project owner to fill the section out. |
| W7 | Every section has one of **three confidentiality levels**; every group is set to the level it may see. Users below a level don't see *that* something is hidden. |
| W8 | "History can only …" – the sentence breaks off (question Q2). |
| W9 | Therefore some information must **not be stored in the browser**. |
| W10 | Insert **videos and persons** on maps ("Videos & Personen auf Map einfügen"). |
| W11 | The **History is too technical**: too many ids, not enough time information. |

## 2. Where 1.0 stands

| Wish | Today (release 1.0) | Gap |
|---|---|---|
| W1 | Projects have a lifecycle *status* (e.g. *Prototype / PoC*), a description, and fields in sections. | No free-text "where do we stand" line, and nothing like it on map cards. |
| W2 | Every group picker lists **all** groups: the share editor (create dialogs, *Share* dialog, new map, place dialog, template default shares), the section dialog's group list, and the user drawer's multi-select. The group admin list has no search or paging. The group page loads up to 500 users to add members from. New items preselect **all** of the creator's groups at *edit*. | Pickers, lists and the default sharing all grow with the number of groups. |
| W3–W5 | Access comes only from the **owner**, **group shares** (*read* / *edit* / *manage*) and the **admin** flag (docs/02 §4.1). An assignment's role is free text with suggestions and **has no effect**. Parts of an item can be hidden only through a section's *visible for groups*. That is an allow-list, so hiding a section from one group means listing all the others. | Roles that grant access, an access level between *read* and *edit* for reporting, reports themselves, a home page for people who only report. |
| W6 | A section's ⋯ menu has only *Remove section*. There is no notion of a task or request. | Requests, an inbox, and a temporary right to edit one section. |
| W7 | Sections can be restricted per group (view/edit, docs/02 §7.3). Hidden sections and their values never reach the device, and History filters them (finding S-01 of doc 06). A score with an input from a hidden section becomes empty, which shows that something is hidden. | Levels and clearances; hiding without traces (scores, matrix maps, templates, files). |
| W9 | Everything a user may see is stored **unencrypted** in IndexedDB, by design (docs/01 §18.1 #9): rows, the outbox, unsaved drafts, cached files. | A class of data that is only ever shown online and never written to browser storage. |
| W10 | A map has 8 element kinds: item card, milestone, timeline, rectangle, ellipse, line, text, image. Images are limited to 2 MB. The content security policy allows no frames from other sites. | Person cards and video elements. |
| W11 | The History stores each changed database row with its column names and raw values. It shows ids for statuses, persons, options and sections, one line per row, and only relative times ("3 days ago"). | Resolved names, one entry per operation, dates and times. |

Three gaps found while analysing, independent of the wishes, are fixed in [14](14-confidentiality.md) §2.6:
- A project created from a template **lacks the template's sections its creator can't see**. The device applies the
  template, and it only knows the visible sections.
- **Files embedded** in a Markdown field of a hidden section reach every reader of the item, both the file row and the
  bytes, because files are scoped by item, not by section.
- **"… is editing"** on a field of a hidden section is sent to every reader of the item, with the field's key.

## 3. Packages

| Package | Plan | Wishes | Size | Depends on |
|---|---|---|---|---|
| **P1** Status line | [10](10-status-line.md) | W1 | S | – |
| **P2** Readable history | [11](11-readable-history.md) | W11 (W8) | M | – |
| **P3** Groups at scale | [12](12-groups-at-scale.md) | W2 | M | – |
| **P4** Persons and videos on maps | [13](13-map-persons-videos.md) | W10 | M | – |
| **P5** Confidentiality levels | [14](14-confidentiality.md) part A | W7, W8 | L | – |
| **P6** Project owners: roles that grant access, *report* access, *My work* | [15](15-project-owners.md) | W3, W4, W5 (access) | L | P5 (to hide parts) |
| **P7** Status reports | [16](16-status-reports.md) | W5 (reports) | M | P6 (*report* access) |
| **P8** Form requests | [17](17-form-requests.md) | W6 | M | P6, *My work* |
| **P9** Online-only data | [14](14-confidentiality.md) part B | W9 | L | P5 |

Sizes as in doc 08: S about a day, M a few days, L a week or more, each including tests and docs.

```mermaid
flowchart LR
  P1[P1 Status line] --> P7
  P5[P5 Confidentiality levels] --> P6[P6 Project owners]
  P6 --> P7[P7 Status reports]
  P6 --> P8[P8 Form requests]
  P5 --> P9[P9 Online-only data]
  P2[P2 Readable history]
  P3[P3 Groups at scale]
  P4[P4 Persons and videos on maps]
```

P1 → P7 is a soft dependency: a report can update the status line (doc 16 §2.4).

## 4. Order

**Wave 1 – no change to the access model** (parallel, each releasable alone): field comments (08), P1, P2, P3, P4.
These are low risk. They touch no sync visibility rule, and they make later work easier. P2 gives the History the shape
that reports, requests and levels later add to. P3's pickers are reused in P5 (clearance per group) and P6 (roles).

**Wave 2 – project owners**: P5 → P6 → P7 and P8.
- P5 comes first. Without levels, the only way to show a project owner "only parts" is the section allow-list, which
  does not scale with many groups (W2).
- P6 changes who may read an item: the pull filter, re-stamps, evictions and resets (docs/02 §11.5). It is the riskiest
  step of the wave.
- P7 and P8 can be built in parallel once P6's access level exists.

**Wave 3 – online-only data**: P9. It breaks the design principle "offline by default" (docs/01 §1) for one class of
data. It needs its own read and write path, live notices, server-side scores, and checks that nothing reaches browser
storage. If W9 is a **must before project owners use the system**, swap the waves: P9 goes right after P5 (Q4).

Suggested releases: **1.1** = wave 1, **1.2** = wave 2, **1.3** = wave 3.

## 5. Concerns shared by all packages

| Concern | Rule for every plan |
|---|---|
| Sync visibility | Every new or changed visibility rule is written once on the server (`AccessService`, a table's `Visible`), used by pull, live feed, History, MCP and downloads alike, and covered by `SyncSecurityTests`. Gaining access re-stamps; losing it evicts or resets (docs/02 §11.5). |
| Offline | Each plan says what works offline. Default: yes, through the outbox, except configuration and P9. |
| History | Each new change is recorded, and shown by P2's renderer with names, not ids. |
| MCP | Each plan names the tools that change. Write tokens never change access: no sharing, no access-granting roles. |
| Configuration packages | New configuration (report types, role access, levels, clearances) travels in packages, appears in the importer's diff and is checked by `check-packages.py`. The built-in `core` and `innovation-ai` packages get sensible seeds. |
| Security | Each plan of wave 2 and 3 gets a section in [06](06-security-review.md) and adversarial tests, as S-01 did. |
| Performance | The pull predicate gains terms in P5 and P6. Measure them with [07](07-performance.md)'s set-ups: the live feed under load (§1) and the first sync of 10,000 items (§2.3). |
| Documentation | 01/02/03, the user and admin guides, and release notes, as in doc 08 §8. |
| Notifications | There is no e-mail and no push yet (docs/01 §17). P7 and P8 show what is new in the app (*My work*, a badge). E-mail would be a separate package **P10** (not planned yet, Q7). |

## 6. Questions that block the design

Each plan ends with its own list of decisions, each with a recommendation. These are the ones that change more than
one plan; the first four should be answered before wave 2 starts.

| # | Question | Why it matters | Recommendation |
|---|---|---|---|
| Q1 | **Who are the project owners?** Internal staff, external guests, or both? Do they sign in with Microsoft? | Externals should not receive the whole tenant's directory, which all users receive today (docs/01 §16). It also decides whether they need local logins. | Both. Microsoft sign-in, guests included. Users who only report receive only the persons of their own items (doc 15 §2.6). |
| Q2 | **"History can only …" – how does the sentence end?** | Candidates: (a) History shows only what the user's level covers; (b) only users with *edit* see the History; (c) History of confidential sections only for their level. | (a), which also covers (c). Whether report-only users see the History tab at all is doc 15 decision #6. |
| Q3 | **Three levels – including "normal", or three on top of it?** And their names? | It fixes the data model of P5. | Three in total: *Normal* (default, today's behaviour), *Confidential*, *Strictly confidential*. |
| Q4 | **Which level is never stored in the browser, and is that needed before project owners start?** | It fixes P9's scope and the order of the waves. | Only *Strictly confidential*. P9 in wave 3, unless strictly confidential data is planned from day one. |
| Q5 | **Do admins see every level?** | Today admins see everything (docs/01 §18.1 #1). Confidentiality schemes often exclude IT administrators. | Yes. An admin is cleared for every level. Exclusion would need break-glass rules of its own. |
| Q6 | **Do a project owner's form entries apply directly, or after approval?** | Approval needs proposal storage, a review UI, and conflicts between proposals and live values. | Directly. The requester sees each change in the History and can request again. |
| Q7 | **Notifications: in the app only, or e-mail too?** | E-mail needs SMTP or Microsoft Graph `Mail.Send`, templates, opt-outs: a package of its own. | In the app for 1.2 (*My work*, badges). E-mail as P10 afterwards. |
| Q8 | **Where do the many groups come from, and how many?** Manual, Entra app roles, or Entra security groups (synced)? 50, 500, 5,000? | It decides P3's scope: pickers only, or a group directory sync. | Pickers and search for up to ~2,000 groups. Entra security groups as a later package, if that is the source. |
| Q9 | **Videos: uploaded, linked (YouTube, Vimeo, Microsoft Stream), or both?** | Uploads need storage and limits. Links need the content security policy opened to other sites, and only play online. | Both. Uploads up to 500 MB, links to a configured list of sites (doc 13 §2.2). |
| Q10 | **Are AI assistants (MCP) allowed to read confidential levels?** | MCP data leaves for an external AI service. | *Confidential*: by the user's clearance. *Strictly confidential*: never through MCP (doc 14 decision #8). |

## 7. Not part of this roadmap

- E-mail or push notifications (P10, Q7), reminders for reports on a schedule ("monthly report due"), and an approval
  workflow for form entries (Q6).
- Item-level confidentiality: a whole item hidden by level. Sharing stays the way to hide whole items.
- Encrypting the browser's database. W9 is met by not storing the data (P9), not by encrypting it.
- Syncing Entra security groups (Q8), and photos of persons from Microsoft Graph (doc 13 decision #3).
