# PGPM – Project owners: roles that grant access (plan)

> Status: proposed (2026-11-28) · package **P6** of [09](09-roadmap-1.x.md) · wishes W3, W4, W5 (access) · not built
> yet · needs P5 ([14](14-confidentiality.md) part A) to show "only parts"
> Changes: [01](01-functional-overview.md) §2, §4.1–§4.2, §4.6, §15.3, §16 · [02](02-data-model.md) §4.1, §5, §6
> `assignments`, §7.10, §11.5 · [03](03-implementation-reference.md) (`AccessService`, pull, MCP) ·
> [06](06-security-review.md) · decisions to confirm: §10

## 1. Goal

- **Roles mean something.** Assigning a person to an item with a configured role can give that person access to the
  item. For example, *Project owner* gives *report* access.
- **A new access level, *report*:** read everything one may see, submit status reports (P7), and fill out sections
  requested from one (P8). Nothing else can be changed.
- **People who only report** see only the items they are assigned to, and only the parts their clearance allows (P5).
  They get a home page, **My work**, listing what is theirs and what is asked of them.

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
- a group **Project owners** with no rights and clearance *Normal*;
- staff groups with clearance *Confidential*;
- the sections only staff should see at level *Confidential* (P5);
- each project owner assigned to their projects as *Project owner* (*report*).

What a report-only user then has:

| Part | |
|---|---|
| Item lists, global search, maps | only what they may read: their items, and maps shared with their groups |
| Item page | title, status, status line, description, persons, sections within their clearance, attachments, milestones: all read-only |
| Tabs | *Overview*, *Reports* (P7, with *New report*), *Milestones*, *Links* (unreadable targets *restricted*), *Maps*, *History* (filtered, decision #6) |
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

Today every user receives every person: the whole tenant, with e-mail, phone and department (docs/01 §16). For external
project owners that is too much. Proposal:
- A right **Directory: View**, seeded for *Members*.
- Users without it receive only their own person and the persons assigned to items (and milestones) they can read.
- Their person picker offers only those.

### 2.7 Not part of this change

- Status reports (P7) and requests (P8): their own plans, built on the *report* level.
- Inviting externals by e-mail. Guests come through Entra (B2B) or as local users (doc 09 Q1).
- Roles on maps.

## 3. Data model

| Table | Change |
|---|---|
| `item_shares` | `access` CHECK gains `report`; `map_shares` unchanged (decision #9) |
| `assignment_roles` | `grants` text not null default `none`, CHECK `none \| read \| report \| edit \| manage` |
| `assignments` | `role_id` uuid null → assignment_roles (restrict); `role` text stays (display, free text). Index (`person_id`) where not deleted. |
| `group_rights` | area `directory` gains level `view` (decision #7) |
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
- **`PersonsTable.Visible`** (decision #7): without *Directory: View*, the person rows of §2.6.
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
  - persons visibility without *Directory: View*;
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
- The directory for report-only users.

## 8. Documentation

01 §2 (glossary: *report*, granting role), §4.1–§4.2, §4.6, §15.3 (*Directory: View*), §16. 02 as in §3. User guide:
*My work*, report access. Admin guide: setting up project owners, step by step (group, clearance, role, assignment).

## 9. Steps

| Step | Content | Size |
|---|---|---|
| 1 | `report` level end to end (enum, CHECKs, wire, client order, share levels); tests | M |
| 2 | Granting roles: `grants`, `role_id` with migration, `Readable`/`ItemAccess`/`UsersWith…`, assign rules, re-stamp/evict/epoch, MCP; tests | L |
| 3 | Client: roles picker, persons panel, share dialog, item page by level; tests | M |
| 4 | *My work* and landing page; tests | M |
| 5 | Directory visibility (if confirmed); tests | M |
| 6 | End-to-end, performance, security review, docs | M |

Step 1 unblocks P7 and P8: they need only the *report* level, not granting roles.

## 10. Decisions to confirm

| # | Question | Recommendation |
|---|---|---|
| 1 | *Report* as an access level between read and edit, or a separate flag? | A level: one order, shares can grant it, and every existing check keeps working. |
| 2 | Who may assign a role that grants access? | *Edit* for roles granting read or report; *manage* for edit or manage. |
| 3 | Free-text roles | Kept for display. Access only through configured roles. |
| 4 | Seeds | *Project owner* (report) in `core`; all other roles *None*, so the upgrade changes nobody's access. |
| 5 | *My work* as landing page | For users without any *create* right; in everyone's sidebar. |
| 6 | History for report-only users (and doc 09 Q2) | Shown, filtered by their level and groups like everything else. |
| 7 | Directory for report-only users (doc 09 Q1) | A *Directory: View* right; without it only the persons of one's own items. Needed if externals report. |
| 8 | Do milestone assignments grant access? | No. |
| 9 | *Report* on maps (map shares) | No: maps have nothing to report. The map share CHECK stays read / edit / manage. |
| 10 | Persons without an account | Granted at their first sign-in. The panel says so. |
