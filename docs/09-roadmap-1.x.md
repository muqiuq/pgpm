# PGPM – Roadmap 1.x: project owners, confidentiality, reporting (overview)

> Status: built (2026-11-28) · every package P0–P9 and the field comments are on main, each plan ending with its
> *Deviations* (what was built differently) · described in [01](01-functional-overview.md), [02](02-data-model.md),
> [03](03-implementation-reference.md) · source: the wish list of 2026-11-28 (§1)
> Plans: [10 Status line](10-status-line.md) · [11 Readable history](11-readable-history.md) ·
> [12 Groups at scale](12-groups-at-scale.md) · [13 Persons and videos on maps](13-map-persons-videos.md) ·
> [14 Confidentiality](14-confidentiality.md) · [15 Project owners](15-project-owners.md) ·
> [16 Status reports](16-status-reports.md) · [17 Form requests](17-form-requests.md) ·
> [18 Persons on the device](18-persons-on-device.md) · [19 Not-synced warning](19-offline-warning.md)
> Built with wave 1: [08 Field comments](08-field-comments.md)
> Second round (2026-11-29): [20 Report on, menus by access, initiatives](20-initiatives-reporting-roles.md) – P10–P12
> built, P13 not built (§8)
> Third round (2026-11-29): [21 Dashboard, branding, report reviews, files and icons on maps, saving in place](21-dashboard-reviews-map-files.md)
> – P14–P19 built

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

Added the same day, after the first version of these plans:

| # | Wish |
|---|---|
| W8 (answered) | It is about access rights: **not everyone may see the History**. A right for it. |
| W9 (answered) | Level 3 **may be stored in the browser**, but only for users who have access to it. |
| W10 (more) | A map with videos must **open without lag offline**. Only the video doesn't play. |
| W12 | **Only the persons assigned to some object** are stored on the device, not the whole person database. |
| W13 | Something saved or submitted while offline: a **big red note where *Live* usually is**, so that it is clear that nothing is synced. |

## 2. Where 1.0 stands

| Wish | Today (release 1.0) | Gap |
|---|---|---|
| W1 | Projects have a lifecycle *status* (e.g. *Prototype / PoC*), a description, and fields in sections. | No free-text "where do we stand" line, and nothing like it on map cards. |
| W2 | Every group picker lists **all** groups: the share editor (create dialogs, *Share* dialog, new map, place dialog, template default shares), the section dialog's group list, and the user drawer's multi-select. The group admin list has no search or paging. The group page loads up to 500 users to add members from. New items preselect **all** of the creator's groups at *edit*. | Pickers, lists and the default sharing all grow with the number of groups. |
| W3–W5 | Access comes only from the **owner**, **group shares** (*read* / *edit* / *manage*) and the **admin** flag (docs/02 §4.1). An assignment's role is free text with suggestions and **has no effect**. Parts of an item can be hidden only through a section's *visible for groups*. That is an allow-list, so hiding a section from one group means listing all the others. | Roles that grant access, an access level between *read* and *edit* for reporting, reports themselves, a home page for people who only report. |
| W6 | A section's ⋯ menu has only *Remove section*. There is no notion of a task or request. | Requests, an inbox, and a temporary right to edit one section. |
| W7 | Sections can be restricted per group (view/edit, docs/02 §7.3). Hidden sections and their values never reach the device, and History filters them (finding S-01 of doc 06). A score with an input from a hidden section becomes empty, which shows that something is hidden. | Levels and clearances; hiding without traces (scores, matrix maps, templates, files). |
| W8 | Everyone who can read an item sees its History, filtered by the sections they see. | A right for the History (P2, doc 11 §2.5). |
| W9 | Everything a user may see is stored **unencrypted** in IndexedDB, by design (docs/01 §18.1 #9): rows, the outbox, unsaved drafts, cached files. | None beyond P5, since W9 was answered: what is above a user's clearance must never reach their device. P5 guarantees that, and an end-to-end check proves it (doc 14 §7). |
| W10 | A map has 8 element kinds: item card, milestone, timeline, rectangle, ellipse, line, text, image. Images are limited to 2 MB. The content security policy allows no frames from other sites. | Person cards and video elements. |
| W11 | The History stores each changed database row with its column names and raw values. It shows ids for statuses, persons, options and sections, one line per row, and only relative times ("3 days ago"). | Resolved names, one entry per operation, dates and times. |
| W12 | **Every device receives every person** of the tenant, with e-mail, phones and department (`PersonsTable.Visible` returns all rows). Names of owners and editors come from these rows. Pickers search them offline. | A rule for which persons reach a device, an online directory search, and names that still resolve. |
| W13 | The sync indicator is a small grey pill with a grey number. It can show green *Live* for up to a minute while changes don't get through (doc 19 §2). | A red, unmissable state whenever changes are stuck. |

Three gaps found while analysing, independent of the wishes, are fixed in [14](14-confidentiality.md) §2.6:
- A project created from a template **lacks the template's sections its creator can't see**. The device applies the
  template, and it only knows the visible sections.
- **Files embedded** in a Markdown field of a hidden section reach every reader of the item, both the file row and the
  bytes, because files are scoped by item, not by section.
- **"… is editing"** on a field of a hidden section is sent to every reader of the item, with the field's key.

A fourth, found with W13, is fixed by P0 ([19](19-offline-warning.md) §2). After a silent network loss, the indicator
keeps saying *Live* until the live channel misses two heartbeats, about 50 s. A server error doesn't change it at all.

## 3. Packages

| Package | Plan | Wishes | Size | Depends on | State (2026-11-28) |
|---|---|---|---|---|---|
| **P0** Not-synced warning | [19](19-offline-warning.md) | W13 | S | – | built · [01](01-functional-overview.md) §14.3 |
| Field comments | [08](08-field-comments.md) | – | M | – | built · 01 §6.4 |
| **P1** Status line | [10](10-status-line.md) | W1 | S | – | built (decision #3, the stale marker, left for later) · 01 §10.1 |
| **P2** Readable history, and a right to see it | [11](11-readable-history.md) | W11, W8 | M | – | built · 01 §4.8, §15.3 |
| **P3** Groups at scale | [12](12-groups-at-scale.md) | W2 | M | – | built · 01 §4.2, §15.2 |
| **P4** Persons and videos on maps | [13](13-map-persons-videos.md) | W10 | M | – | built · 01 §12.3–§12.5 |
| **P5** Confidentiality levels | [14](14-confidentiality.md) | W7, W8, W9 | L | – | built · 01 §6.3 |
| **P6** Project owners: roles that grant access, *report* access, *My work* | [15](15-project-owners.md) | W3, W4, W5 (access) | L | P5 (to hide parts) | built · 01 §4.2, §4.6, §4.12 |
| **P7** Status reports | [16](16-status-reports.md) | W5 (reports) | M | P6 (*report* access) | built · 01 §4.11 |
| **P8** Form requests | [17](17-form-requests.md) | W6 | M | P6, *My work* | built · 01 §6.5 |
| **P9** Persons on the device | [18](18-persons-on-device.md) | W12 (Q1) | L | – | built · 01 §16 |

Each plan's *Deviations* section records what the build did differently from the plan. The built-in packages followed:
`core` 1.3.0 (*History: View* and *Preselect for new items* for *Members*, the role *Project owner* granting *report*
and receiving requests, 15 report types), `innovation-ai` 1.2.0 (*History: View* and *Preselect for new items* for the
*Innovation team*, the report type *Experiment result*). Measurements: [07](07-performance.md) §1.1 and §1.2.

Sizes as in doc 08: S about a day, M a few days, L a week or more, each including tests and docs.

The first version of this roadmap had a different P9, *online-only data*: level 3 never stored in any browser, with a
read and write path of its own. It was dropped when W9 was answered (above). The number now belongs to *Persons on the
device*.

```mermaid
flowchart LR
  P1[P1 Status line] --> P7
  P5[P5 Confidentiality levels] --> P6[P6 Project owners]
  P6 --> P7[P7 Status reports]
  P6 --> P8[P8 Form requests]
  P9[P9 Persons on the device]
  P0[P0 Not-synced warning]
  P2[P2 Readable history]
  P3[P3 Groups at scale]
  P4[P4 Persons and videos on maps]
```

P1 → P7 is a soft dependency: a report can update the status line (doc 16 §2.4).

## 4. Order

**First, as 1.0.1:** P0. It is small, independent and touches no data, and it fixes a real risk of 1.0: changes that
seem synced but aren't. P2's first step, the *History: View* right (doc 11 §8, step 0), is small too and can ship with
it.

**Wave 1 – no change to the access model** (parallel, each releasable alone): field comments (08), P1, P2, P3, P4.
These are low risk. They touch no sync visibility rule, and they make later work easier. P2 gives the History the shape
that reports, requests and levels later add to. P3's pickers are reused in P5 (clearance per group) and P6 (roles).

**Wave 2 – what reaches a device**: P5 and P9, in parallel. Both change a sync visibility rule:
- P5 comes before project owners, because without levels the only way to show a project owner "only parts" is the
  section allow-list, which does not scale with many groups (W2);
- P9 takes the whole directory off every device (W12). It doesn't block anything, so it can also move later.

**Wave 3 – project owners**: P6 → P7 and P8.
- P6 changes who may read an item: the pull filter, re-stamps, evictions and resets (docs/02 §11.5). It is the riskiest
  step of the roadmap.
- P7 and P8 can be built in parallel once P6's access level exists.

Suggested releases: **1.0.1** = P0, **1.1** = wave 1, **1.2** = wave 2, **1.3** = wave 3.

## 5. Concerns shared by all packages

| Concern | Rule for every plan |
|---|---|
| Sync visibility | Every new or changed visibility rule is written once on the server (`AccessService`, a table's `Visible`), used by pull, live feed, History, MCP and downloads alike, and covered by `SyncSecurityTests`. Gaining access re-stamps; losing it evicts or resets (docs/02 §11.5). |
| Offline | Each plan says what works offline. Default: yes, through the outbox, except the administration (online only, as today). Every confidentiality level works offline on cleared devices. P9 limits offline picking to the persons on the device (Q11). Changes that don't get through are always shown in red (P0). |
| History | Each new change is recorded, and shown by P2's renderer with names, not ids. |
| MCP | Each plan names the tools that change. Write tokens never change access: no sharing, no access-granting roles. |
| Configuration packages | New configuration (report types, role access, levels, clearances) travels in packages, appears in the importer's diff and is checked by `check-packages.py`. The built-in `core` and `innovation-ai` packages get sensible seeds. |
| Security | Each plan of wave 2 and 3 gets a section in [06](06-security-review.md) and adversarial tests, as S-01 did. |
| Performance | The pull predicate gains terms in P5 and P6. Measure them with [07](07-performance.md)'s set-ups: the live feed under load (§1) and the first sync of 10,000 items (§2.3). |
| Documentation | 01/02/03, the user and admin guides, and release notes, as in doc 08 §8. |
| Notifications | There is no e-mail and no push yet (docs/01 §17). P7 and P8 show what is new in the app (*My work*, a badge). E-mail would be a separate package **P10** (not planned yet, Q7) – a number doc 20 has since given to *Report on* (§8). |

## 6. Questions

### 6.1 Answered on 2026-11-28

| # | Question | Answer | Where |
|---|---|---|---|
| Q1 | Who are the project owners? | **Internal staff**, signing in with Microsoft. No external users, no local logins for them. | doc 15 §1, doc 18 §3.3 |
| Q2 | "History can only …" | It is about access rights: **not everyone may see the History**. A new right, *History: View*. | doc 11 §2.5 |
| Q3 | How many levels, and their names? | **Three in total:** *Normal*, *Confidential*, *Strictly confidential*. | doc 14 §2.1 |
| Q4 | Which level is never stored in the browser? | **None.** Every level is stored and works offline, but only on the devices of users cleared for it. | doc 14 §1 |
| Q5 | Do admins see every level? | **Yes.** | doc 14 §2.2 |
| Q6 | Form entries: directly, or after approval? | **Directly**, with a **revision history** in the existing History: each submission a revision, comparable, old values restorable. | doc 17 §2.4 |
| Q10 | May AI assistants (MCP) read confidential levels? | **The same as their user**, every level included. | doc 14 §2.2 |
| Q11 | Offline, only persons on the device can be assigned? | **Yes, with a warning** in the picker. | doc 18 §3.6 |
| – | Roles that grant access, and who may assign them | **As proposed:** *Project owner* gives *report*; *edit* assigns read/report roles, *manage* edit/manage roles. | doc 15 §2.2 |
| – | Default sharing of new items | **As proposed:** template → personal default → preselected groups → private. | doc 12 §3.3 |
| – | When the not-synced warning is red | **Only when changes are waiting.** | doc 19 §3.1 |

### 6.2 Still open

Each plan ends with its own decisions, each with a recommendation; those can be taken as proposed. These are the ones
that still change scope. **As built (2026-11-28):** Q9, Q12 and Q13 as recommended (docs/01 §18.3); Q7 in the app only
(*My work*, badges), e-mail stays P10; Q8 stays open – the pickers are built and tested for 2,000 groups (docs/01
§18.2):

| # | Question | Why it matters | Recommendation |
|---|---|---|---|
| Q7 | **Notifications: in the app only, or e-mail too?** | E-mail needs SMTP or Microsoft Graph `Mail.Send`, templates, opt-outs: a package of its own. | In the app for 1.3 (*My work*, badges). E-mail as P10 afterwards. |
| Q8 | **Where do the many groups come from, and how many?** Manual, Entra app roles, or Entra security groups (synced)? 50, 500, 5,000? | It decides P3's scope: pickers only, or a group directory sync. | Pickers and search for up to ~2,000 groups. Entra security groups as a later package, if that is the source. |
| Q9 | **Videos: uploaded, linked (YouTube, Vimeo, Microsoft Stream), or both?** | Uploads need storage and limits. Links need the content security policy opened to other sites, and only play online. | Both. Uploads up to 500 MB, links to a configured list of sites (doc 13 §2.2). |
| Q12 | **Who gets *History: View*?** | Today everyone sees the History. The upgrade decides who keeps it. | `core` seeds it for *Members*; the upgrade grants it to every group with a *Create* right, not to *Viewers* or groups without rights (doc 11 decision #7). |
| Q13 | **Restore an old value from the History?** | Entries of form requests apply directly; restoring makes a wrong entry easy to undo. | Yes, *Restore this value* on every field line, for users who may edit the field (doc 17 decision #10). |

## 7. Not part of this roadmap

- E-mail or push notifications (P10, Q7), reminders for reports on a schedule ("monthly report due"), and an approval
  workflow for form entries (Q6: entries apply directly).
- Item-level confidentiality: a whole item hidden by level. Sharing stays the way to hide whole items.
- Encrypting the browser's database. W9 and W12 are met by not delivering what a user doesn't need: data above their
  clearance (P5), persons outside their data (P9).
- Syncing Entra security groups (Q8), and photos of persons from Microsoft Graph (doc 13 decision #3).

## 8. The second round (doc 20)

A second wish list (W14–W18, 2026-11-28) became [20](20-initiatives-reporting-roles.md), which numbers its packages on
from P9. So **P10** there is *Report on*, not the e-mail notifications this roadmap called P10 (§5, Q7); those stay
unplanned.

| Package | Plan | Wishes | Size | State (2026-11-29) |
|---|---|---|---|---|
| **P10** Report on | 20 §4 | W14 | M | built · [01](01-functional-overview.md) §4.4, §4.11, §11 |
| **P11** Menus by access | 20 §5 | W15 | S | built · 01 §3 |
| **P12** Initiatives | 20 §6 | W16, W17 | L | built · 01 §19 |
| **P13** Roles that are easy to use | 20 §7 | W18 | M | not built: doc 20 §2's explanation of assignment roles was enough (decided 2026-11-29) |

Each built package ends with its *Deviations* in doc 20. Decisions: doc 20 §11, all as recommended (docs/01 §18.4). The
built-in packages followed: `core` 1.4.0 (the initiative statuses, the role *Submitter*, the rights *Initiatives:
Create* and *Manage*, *Set on conversion*, *Suggested for milestone reports*, the form *General initiative*),
`innovation-ai` 1.3.0 (the form *AI use case proposal*, the section *Triage*, the view *Initiatives to triage*).
