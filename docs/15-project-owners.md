# PGPM – Project owners: roles that grant access (plan)

> Status: built (2026-11-28) · package **P6** of [09](09-roadmap-1.x.md) · wishes W3, W4, W5 (access) · needs P5
> ([14](14-confidentiality.md)) to show "only parts"
> Changes: [01](01-functional-overview.md) §2, §4.1–§4.2, §4.6, §4.12 · [02](02-data-model.md) §1.2, §4.1, §5, §6
> `assignments`, §7.10, §11.5 · [03](03-implementation-reference.md) §6.4 (`AccessService`, pull), §7.3–§7.4 (MCP), §11.6, §12.13, §17 ·
> [06](06-security-review.md) · decisions to confirm: §10

## 1. Goal

- **Roles mean something.** Assigning a person to an item with a configured role can give that person access to the
  item. For example, *Project owner* gives *report* access.
- **A new access level, *report*:** read everything one may see, submit status reports (P7), and fill out sections
  requested from one (P8). Nothing else can be changed.
- **People who only report** see only the items they are assigned to, and only the parts their clearance allows (P5).
  They get a home page, **My work**, listing what is theirs and what is asked of them.
- Project owners are **internal staff** (doc 09 Q1, answered 2026-11-28). They sign in with Microsoft like everyone.

```
Persons                                                          + Assign person
  Anna Muster      Project owner   → report access     ⋯
  Ben Keller       Responsible                          ⋯
  Clara Roth       Sponsor          → read access       ⋯   (no account yet: access at her first sign-in)
```

## 2. Behaviour

### 2.1 Access levels

```
none < read < report < edit < manage
```

| Level | Allows |
|---|---|
| read | see the item and everything below it that the user's clearance and groups allow |
| **report** | + submit status reports (P7), + fill out requested sections (P8) |
| edit | + everything else, as today (*report* included) |
| manage | + sharing, ownership, delete, as today |

- Shares can grant *report* to a group too, e.g. a business unit reporting on its own projects. The share level list
  becomes *No access / Read / Report / Edit / Manage*.
- *Report* is shown on the item header like *read-only*: *You can read this item and report on it.*

### 2.2 Roles that grant access

- *Administration → Statuses → Assignment roles* (exists) gets **Grants access**: *None* (default), *Read*, *Report*,
  *Edit*, *Manage*.
- An assignment refers to a configured role (`role_id`). Free text stays possible for roles that mean nothing (*Other:
  …*), but only a configured role can grant access (decision #3). On upgrade, assignments whose text matches a
  configured role's name get that role.
- A user's access to an item is the highest of:
  - admin or owner (*manage*);
  - the shares of their groups;
  - **the roles of their person's assignments on the item**.

  MCP tokens are capped as before.
- The person ↔ user link is `persons.user_id` (docs/02 §5). A directory person gets it at their first Microsoft
  sign-in. Until then the role grants nothing, and the persons panel says *No account yet: access at first sign-in*.
- Only assignments **on the item** grant access. Assignments on milestones don't (decision #8).
- **Who may assign:** a role granting *read* or *report* needs *edit* on the item; a role granting *edit* or *manage*
  needs *manage* (decision #2). The same rule applies to changing the role and to removing the assignment.
- **Offline:** assigning works offline, as today. The server checks at push. A refusal (e.g. the user lacks *manage*)
  rolls the assignment back with the usual notice.
- The **Share** dialog lists *Access through roles*: persons, role, level. It is read-only there; the persons panel
  changes it.

### 2.3 People who only report

A typical set-up:
- a group **Project owners** with no rights (so no History either) and clearance *Normal*;
- staff groups with clearance *Confidential*;
- the sections only staff should see at level *Confidential* (P5);
- each project owner assigned to their projects as *Project owner* (*report*).

What a report-only user then has:

| Part | |
|---|---|
| Item lists, global search, maps | only what they may read: their items, and maps shared with their groups |
| Item page | title, status, status line, description, persons, sections within their clearance, attachments, milestones: all read-only |
| Tabs | *Overview*, *Reports* (P7, with *New report*), *Milestones*, *Links* (unreadable targets *restricted*), *Maps*; *History* only if their group has *History: View* (P2, decision #6) |
| Requests | sections requested from them become editable until submitted (P8) |
| Create | nothing, unless their groups grant a *create* right |
| Sidebar | *My work* first; other entries as today (only by rights, empty groups disappear) |

### 2.4 My work

A page for everyone (`/my-work`), and the landing page for users without any *create* right (decision #5):
- **Requests for me** (P8): section, item, requested by, due date (*overdue* marked); a click opens the section.
- **My items**: items where my person is assigned, grouped by role, with status, status line (P1) and the date of the
  last report (P7).
- **Recent reports** on my items (P7), newest first, with types that need attention highlighted.
- **Requests I sent** (P8), open and recently submitted.

A badge on the sidebar entry counts open requests for me. Everything comes from the local data and works offline.

### 2.5 Losing and gaining access

As for shares (docs/02 §11.5):

| Change | Handling |
|---|---|
| Assignment with an access role added, or its role raised | re-stamp the item's subtree; the user's devices receive it |
| Assignment removed, or role lowered | re-stamp; evictions for users who lost access entirely |
| A role's *Grants access* changed | `access_epoch` bump for the users holding the role anywhere (reset) |
| A person linked to or unlinked from a user | `access_epoch` bump for that user |
| The assigned item deleted | as today (the trash keeps access rules for restore) |

### 2.6 The directory for report-only users (decision #7)

Nothing special: project owners are internal staff and may look up colleagues like everyone. What a device stores of
the directory is P9's rule, for everyone ([18](18-persons-on-device.md)): only the persons of the data its user may
see. Since [22](22-persons-view-right.md) browsing the directory (the Persons page, person pages) needs *Persons: View*,
for them as for everyone; picking a person searches the whole directory without it.

### 2.7 Not part of this change

- Status reports (P7) and requests (P8): their own plans, built on the *report* level.
- External project owners and inviting them by e-mail (doc 09 Q1: project owners are internal staff).
- Roles on maps.

## 3. Data model

| Table | Change |
|---|---|
| `item_shares` | `access` CHECK gains `report`; `map_shares` unchanged (decision #9) |
| `assignment_roles` | `grants` text not null default `none`, CHECK `none \| read \| report \| edit \| manage` |
| `assignments` | `role_id` uuid null → assignment_roles (restrict); `role` text stays (display, free text). Index (`person_id`) where not deleted. |
| `items.access`, `maps.access` (computed) | can be `report` |

Migration: `role_id` is set where `lower(role)` equals a live role's name. No access changes on upgrade, because every
role starts with `grants = none` except the new seeded *Project owner* (decision #4).

Configuration packages: roles carry `grants`. `core` seeds *Project owner* with `report`.

## 4. Server

- **`ItemAccess`**: `Report` between `Read` and `Edit`. Every comparison goes through the enum's order. Review the
  places that test `== Edit` instead of `>= Edit`.
- **`Viewer`** gains `PersonId` (from `SessionCache`, with the groups).
- **`AccessService.Readable`**: `… OR EXISTS (assignment a JOIN assignment_roles r WHERE a.item_id = i.id AND
  a.person_id = @person AND NOT a.deleted AND r.grants <> 'none')`. **`ItemAccessAsync`**: the roles' levels in the
  max. **`UsersWithItemAccessAsync`**: plus the users of persons with granting assignments.
- **`AssignmentsTable`**: the assign rule of §2.2 per role level; after an accepted change of a granting assignment,
  re-stamp or evict as `SharingService` does. `role_id` must be a live role.
- **Roles endpoint** (`/api/v1/config/roles`): `grants`; a change bumps the epochs of the users holding the role.
- **Person link changes** (`UserPersons`, the SSO sign-in, the admin link): epoch bump.
- **What *report* may write:** status reports (P7) and requested field values (P8). Every other table keeps requiring
  *edit*, which a test enumerates over `SyncTables.All`.
- **MCP:** write tokens may assign roles that grant nothing. Granting roles are refused (`access_change_not_allowed`),
  as sharing is. `get_item` shows `access: report` and the persons' roles with `grants`. `list_config include=roles`
  shows `grants`.
- **Audit:** role `grants` changes. Granting assignments appear in the History (P2: *Anna Muster assigned as Project
  owner → report access*).

## 5. Client

| Where | Change |
|---|---|
| `local/rows.ts` (`Access`, `allowsAccess`) | `report` in `Access`; the order |
| every `allowsAccess(…, 'edit')` call (about 20) | unchanged meaning. Checked one by one; new checks `allowsAccess(…, 'report')` for reports and requests. |
| `components/share/ShareEditor.vue` (P3's `GroupAccessList`) | the *Report* level |
| `components/share/ShareDialog.vue` | *Access through roles* |
| `components/items/RoleInput.vue`, `AssignmentsPanel.vue` | pick a configured role (with *Other: …* for free text); the level after the name; *No account yet* hint; the assign rule of §2.2 before offering a role |
| `views/admin/RolesView.vue` | *Grants access* |
| `views/items/ItemView.vue` | the *report* notice; tabs by level |
| `views/home/MyWorkView.vue` (new), router, sidebar | §2.4; landing page rule; badge |
| `local/lookups.ts` | `useMyPerson()`, `useMyAssignments()` |

## 6. Tests

- **Server:**
  - the access matrix: owner, share, role, admin, MCP caps; the highest wins;
  - *report* may write exactly the two tables, enumerated over `SyncTables.All`;
  - assign rules per role level, offline pushes refused for missing *manage*;
  - re-stamp on gain, eviction on loss, epoch on role grants and person links;
  - a person without a user grants nothing until linked;
  - MCP refusals;
  - `SyncSecurityTests`: a report-only user's pull contains their items only, and none of a *Confidential* section's
    rows.
- **Client:**
  - `allowsAccess` order;
  - the roles picker and the hints;
  - tab visibility by level;
  - *My work* blocks from fixture rows;
  - landing page rule.
- **End-to-end:**
  - an admin sets *Project owner* to grant *report* and assigns a fresh user;
  - that user signs in and lands on *My work*: one project, read-only, *Confidential* section absent, *Reports* tab
    offers *New report*;
  - removing the assignment evicts the project from their device live;
  - axe audit of *My work*.
- **Performance:** `Readable` with the extra `EXISTS` on doc 07's data sets; first sync and live-feed times within 10 %.

## 7. Security review

A new area in [06](06-security-review.md): roles as an access path.
- Escalation: an *edit* user granting *manage* through a role must be refused.
- MCP must not grant through a role.
- Stale access after a person is unlinked.

## 8. Documentation

01 §2 (glossary: *report*, granting role), §4.1–§4.2, §4.6. 02 as in §3. User guide:
*My work*, report access. Admin guide: setting up project owners, step by step (group, clearance, role, assignment).

## 9. Steps

| Step | Content | Size |
|---|---|---|
| 1 | `report` level end to end (enum, CHECKs, wire, client order, share levels); tests | M |
| 2 | Granting roles: `grants`, `role_id` with migration, `Readable`/`ItemAccess`/`UsersWith…`, assign rules, re-stamp/evict/epoch, MCP; tests | L |
| 3 | Client: roles picker, persons panel, share dialog, item page by level; tests | M |
| 4 | *My work* and landing page; tests | M |
| 5 | End-to-end, performance, security review, docs | M |

Step 1 unblocks P7 and P8: they need only the *report* level, not granting roles.

## 10. Decisions to confirm

| # | Question | Recommendation |
|---|---|---|
| 1 | *Report* as an access level between read and edit, or a separate flag? | **Confirmed 2026-11-28:** a level: one order, shares can grant it, and every existing check keeps working. |
| 2 | Who may assign a role that grants access? | **Confirmed 2026-11-28:** *edit* for roles granting read or report; *manage* for edit or manage. |
| 3 | Free-text roles | Kept for display. Access only through configured roles. |
| 4 | Seeds | *Project owner* (report) in `core`; all other roles *None*, so the upgrade changes nobody's access. |
| 5 | *My work* as landing page | For users without any *create* right; in everyone's sidebar. |
| 6 | History for report-only users (and doc 09 Q2) | **Decided 2026-11-28:** only with the right *History: View* (P2, doc 11 §2.5), filtered by level and groups. The seeded set-up gives project owners' groups no such right. |
| 7 | Directory for report-only users (doc 09 Q1) | **Settled 2026-11-28:** as for everyone. Project owners are internal staff; devices store only the persons of their data (P9, [18](18-persons-on-device.md)). Doc 22 (2026-11-30): browsing needs *Persons: View*, as for everyone. |
| 8 | Do milestone assignments grant access? | No. |
| 9 | *Report* on maps (map shares) | No: maps have nothing to report. The map share CHECK stays read / edit / manage. |
| 10 | Persons without an account | Granted at their first sign-in. The panel says so. |

## Deviations

As built, steps 1–5 with decisions #1 and #2 as confirmed and the others as recommended; the documentation of §8 (01,
02, 03, 06, the guides) is left to the final documentation pass. Where it differs from the plan, or adds to it:

| # | Plan | As built |
|---|---|---|
| 1 | §3: `role_id` → `assignment_roles` (restrict). | `ON DELETE SET NULL`. A deleted role is a tombstone of an *other* batch, which the tombstone pruner removes physically after `Sync:TombstoneDays`; restrict would make every later pruner run fail. A deleted role grants nothing already, so the set null changes nobody's access. |
| 2 | §3: index (`person_id`) where not deleted. | The existing index (`person_id`) stays as it was, unfiltered: the roles term also reads the assignments deleted with their item (#3). |
| 3 | §2.5: the assigned item deleted, "as today". | As a deleted item keeps its shares, it keeps the assignments deleted with it (same delete batch) as access rules: their holders see the tombstone, a role granting *manage* lists the item in its holder's Trash. |
| 4 | §4: `Readable` with an `EXISTS`; `ItemAccessAsync` with the roles. | `… OR id IN (the person's items through a granting role)`, a set the database reads once per query, plus an `EXISTS` for deleted items only; `ItemAccessAsync` reads the shares and the roles in one `UNION ALL`. The plain correlated `EXISTS` and a query of its own cost 9–12 %; as built the first sync of 10,000 items costs 2–3 % more, a pull's page 8 % (docs/07 §1.1). The roles also count in the Share dialog's reach (`ItemReachAsync`) and in the Trash. |
| 5 | §2.1: shares can grant *report*. | Everywhere an item is shared: the Share dialog, the create dialogs, template default shares (endpoint, editor, packages: `access` allows `report`), the personal default sharing (a map created with it gets *read*), MCP's `share_with`. Map shares never (decision #9). |
| 6 | §4: MCP refuses granting roles. | The refusal sits in `AssignmentsTable` (every write with source `mcp`): adding, changing or removing an assignment whose role grants access is `access_change_not_allowed`. `assign_person` takes a role's name for the configured role (any case); `convert_to_project` copies a granting role as its name only (the project's person grants nothing). |
| 7 | §5: a role picker with *Other: …*. | Typed text that is a configured role's name is that role, in the picker, the bulk action and the gate preset *Review board*, as in MCP. The device checks the assign rule before offering a role and before the outbox; the server again at the push. |
| 8 | §4: History *Anna Muster assigned as Project owner → report access*. | `roleId` is a key of its own (*Access*, filter *Sharing*), shown as the level its role grants – the role's level when the History is read, not when it was assigned. A role that grants nothing shows no access line. |
| 9 | §2.5: person link changes bump the epoch. | Every link change – the Microsoft sign-in, the admin's link, the directory job, a link that moves to another account – bumps the users' epochs and forgets their sessions after the commit, so the reset pulls with the new person (`SessionCache` holds it). |
| 10 | §3: `core` seeds *Project owner*. | `core` 1.2.0 has `role:project_owner` (*report*). The migration seeds nothing: an existing installation gets the role by importing `core` 1.2.0, and the name matching only finds roles that grant nothing, so the upgrade changes nobody's access (decision #4). |
| 11 | §6: the report-only pull in `SyncSecurityTests`; *report* may write exactly two tables. | Both in `ProjectOwnerTests` (to keep the parallel packages' merges apart): the pull holds the user's items only and none of a section only staff may view; every table below an item refuses *report*, enumerated over `SyncTables.All` with an empty allow-list – P7 adds `status_reports`, P8 the requested sections' values. |
| 12 | §6 end-to-end: *Confidential* section absent, *Reports* tab offers *New report*. | Without P5 the hidden section is one restricted to a staff group (section access); *New report* is P7's. |
| 13 | §2.4 *My work* with four blocks. | *My items* only; the page is a list of blocks (`views/home/blocks.ts`: P8 *Requests for me* 10, *My items* 20, P7 *Recent reports* 30, P8 *Requests I sent* 40), *My items* takes extra columns (`myItemsExtras`: P7's last report) and the badge sums sources (`myWorkBadgeSources`: P8's open requests for me) – none yet, so no badge (`views/home/myWork.ts`). `/` is a route of its own that the guard sends home (`homeRoute`). |

