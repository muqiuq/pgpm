# PGPM – Report on, menus by access, initiatives, assignment roles (plan)

> Status: built (2026-11-29) · packages **P10–P12** built, each with its *Deviations* at the end; **P13 not built** (W18
> answered by §2, nothing to change, decided 2026-11-29) · wishes W14–W18 (§1) · builds on P5 ([14](14-confidentiality.md)),
> P6 ([15](15-project-owners.md)), P7 ([16](16-status-reports.md)), P8 ([17](17-form-requests.md)) and the innovation method of
> [04](04-innovation-methodology.md)
> Changes: [01](01-functional-overview.md) §2, §3, §4.1–§4.4, §4.6, §4.8, §4.11, §4.12, §5, §6.1–§6.5, §7–§11, §12.1–§12.7,
> §13, §14.1–§14.3, §15.3–§15.4, §17, §18.4, §19 *Initiatives* (new) · [02](02-data-model.md) §2, §3 `group_rights`, §4.1,
> §6 `items`, `status_reports`, §7 (the migrations), §7.1 `statuses`, §7.2 `sections`, §7.5–§7.6, §7.8, §7.10–§7.12, §7.13
> (the form tables, new), §8 `milestones`, §11.5, §14 · [03](03-implementation-reference.md) §3.3 (endpoints), §3.5 (tests),
> §6.2, §6.6 (initiatives, new), §7.2–§7.4 (MCP), §11.2–§11.3, §11.14 (sync tables), §12.2 (navigation), §12.14 (client,
> new), §14, §17 (packages) · [06](06-security-review.md) · decisions: §11 (all as recommended, 2026-11-29)

## 1. The wishes

As written on 2026-11-28 (second round), numbered on from doc 09:

| # | Wish | Package |
|---|---|---|
| W14 | On the **Overview** and the **Milestones** tab, a user who may only report sees a button **Report on**, which lets them report on the item. On milestones they can also **select the milestones they completed**. | **P10** Report on |
| W15 | A user without edit rights sees **only the menu entries they have access to**. | **P11** Menus by access |
| W16 | A normal user sees a button to **submit an initiative**. It is configurable which sections and fields a user sees when submitting one, with a **preset after doc 04**. Submitters see only fields of the **lowest confidentiality level**. | **P12** Initiatives |
| W17 | Initiatives get **their own menu entry**. They have a status and everything else items have, and can be **converted into an idea, a note or a project**. | **P12** Initiatives |
| W18 | "How exactly do assignment roles work? I would expect I can assign them to persons on a project." | §2 (the answer). **P13** Roles that are easy to use: not built – the answer was enough (2026-11-29) |

| Package | Size | Depends on |
|---|---|---|
| P10 Report on | M | – |
| P11 Menus by access | S | – (P12 adds its entry) |
| P12 Initiatives | L | P11's menu rule |
| P13 Roles that are easy to use | M | – · **not built** (2026-11-29) |

P10, P11 and P13 are independent and can be built in parallel. P12 is the largest; its first step (the item type) can run
alongside them too (§10). P13 stays a proposal: the product owner found §2's answer enough (2026-11-29).

---

## 2. How assignment roles work today (W18)

Your expectation is how it works: you assign a person to a project, and give the assignment a role. What gets in the
way is that this is hard to find and gives little feedback.

### 2.1 Step by step

1. **Roles are defined** under *Administration → Statuses → tab Assignment roles* (right *Configuration: Manage*;
   `views/admin/RolesView.vue`). There is no sidebar entry of its own. A role has a name, a description, **Grants
   access** (*None*, *Read*, *Report*, *Edit*, *Manage*), **Receives requests** and an order.
   - Seeded by `core`: *Responsible*, *Contact*, *Contributor* (granting nothing) and **Project owner** (grants
     *report*, receives requests).
   - Seeded by `innovation-ai`: *Innovation team*, *Review board*, *Domain expert*, *Delivery team*, *Sponsor*, *Data
     owner*, *AI champion*. All grant nothing.
2. **Persons are assigned on the item**:
   - *Overview* tab → the **Persons** panel, the last panel of the right column (below *Details* and *Cover image*).
     On screens narrower than 1200 px it comes after the description, every section and the attachments.
   - **Assign person** (needs *edit*) opens an inline form with two unlabelled inputs, *Person…* and *Role
     (optional)*, then **Assign**.
   - The person comes from the device, or (online) from the whole directory. The picker cannot create a person.
   - The role is a configured role, or free text (*Other: …*). Typed text that matches a role's name is that role.
   - The pencil changes the role, ✕ removes the assignment. A person is on an item once.
3. **What a role does:**
   - **Grants access** to the item for the person's user, if the role grants something: the highest of owner, shares
     and roles wins. The panel shows it after the role: *Project owner → report access*.
   - Assigning, changing or removing a role that grants *read* or *report* needs *edit*. One that grants *edit* or
     *manage* needs *manage*. MCP never assigns granting roles.
   - **Receives requests**: the section menu then says *Request from project owner…* (P8).
   - **My work → My items** groups the user's items by role. The History says *Anna Muster assigned as Project owner
     → report access*.
   - Free text and roles granting *None* are labels only.
4. **Elsewhere:**
   - **Milestones** have *Responsible* persons (*Deciders* on gates), with a role but no access.
   - Item lists have a bulk action **Assign person…**.
   - The person page lists all their assignments, read-only.

### 2.2 What gets in the way

| # | Problem |
|---|---|
| G1 | **Hard to find.** The panel is at the bottom of a side column, and below everything on smaller screens. Roles are configured under *Statuses*. |
| G2 | **The inline form has no labels and no help.** The picker never shows a role's description or explains what a role does. |
| G3 | **Free text is accepted silently.** A typo (*Project-owner*) becomes a role that grants nothing; the only clue is the missing *→ report access*. |
| G4 | **Roles the user may not assign are just missing**, and the change and remove buttons vanish without a reason. The bulk dialog, by contrast, offers every role and skips items afterwards. |
| G5 | **Renaming a role leaves the old name** on existing assignments. *My work* can then show two groups for the same role. |
| G6 | **Roles can't be archived**, only deleted. Deleting one silently takes away the access it granted. |
| G7 | **"No account yet: access at first sign-in" is wrong for manual persons.** Only Microsoft directory persons are linked at sign-in. A manual person is never linked to a user, so their role never grants anything. |
| G8 | **One global list of roles.** *Contact* is offered on projects and *Project owner* on leads. A template can't say which roles a project needs. |
| G9 | **On milestones the role can't be changed**, only removed and re-added. |
| G10 | **Lists can't filter or show by role** ("all projects without a project owner", "the project owner" as a column). |

P13 (§7) would fix these; it is not built (2026-11-29).

---

## 3. Who sees what, at a glance

| User | P10 | P11 | P12 |
|---|---|---|---|
| Report only (e.g. a project owner in group *Project owners*, no rights) | *Report on this project* on the Overview, *Report on milestones* and *Report on this milestone* on the Milestones tab | only *My work*, the lists that hold something for them (e.g. *Projects*, *Reports*), *Initiatives* if they may submit, *Persons* (since doc 22 with *Persons: View*) | may submit initiatives (if granted, decision #8) |
| Read only (e.g. *Viewers*) | nothing new (no report access) | only what holds something | may submit initiatives |
| Member (creates everything) | *Report on* buttons too, as secondary buttons | everything, as today | submits; triages if given *Initiatives: Manage* |
| Triage team (e.g. *Innovation team*) | – | – | sees every initiative routed to it, sets the status, converts |

---

## 4. P10 – Report on (W14)

### 4.1 On the Overview

- The Overview of ideas, leads and projects (and initiatives if they get reports, decision #11) shows a button
  **Report on this project** (*idea*, *lead*). It sits at the top of the left column, beside the latest-report line
  below the status line box.
- It is shown to everyone who may write reports (`mayWriteReports`: *report* access or more, item not deleted):
  - as the **primary** button for users with *report* access only;
  - as a **secondary** text button for editors and managers (decision #1).
- It opens the report editor (`…/reports/new`). *Back* returns to the Overview.
- For a report-only user, the status line box no longer disappears when the project has no line. It says *No status line
  yet* and offers the same button, because a report can set the line (P7 §2.4).
- The map's side panel (`ItemQuickEdit.vue`) shows the same button.

### 4.2 On the Milestones tab

```
Milestones   3 of 7 done                                   [ Report on milestones ]   + New milestone (editors)
┌────────────────────────────────────────────────────────────────────────────────────────────────┐
│ ● Prototype built · due 3 Dec · in progress · Responsible: Olga Roth (you)                     │
│   Definition of Done 2 / 4                                       [ Report on this milestone ]  │
├────────────────────────────────────────────────────────────────────────────────────────────────┤
│ ◆ PoC decision · gate · due 17 Dec · pending                                                    │
│   Definition of Done 0 / 6                                       [ Report on this milestone ]  │
└────────────────────────────────────────────────────────────────────────────────────────────────┘
```

- **Report on milestones** in the tab's header: the editor opens with the *Milestones* block (§4.3) unfolded.
- **Report on this milestone** on every card that is not *done* or *cancelled*: the same, with that milestone already
  selected.
  - It is a button for report-only users. Editors find it in the card's ⋯ menu, since they can tick milestones
    directly.
- A pending report shows on the cards it completes: *Reported done – not synced yet*.

### 4.3 The report editor's new block *Milestones*

Projects only, on new reports only (like *Update the project's status line*), for everyone writing the report:

```
Milestones                                                                     ▾
  ☑ Prototype built  (yours)                                         completed
      Definition of Done   ☑ Test concept   ☑ Test data   ☑ Evaluation criteria   ☐ Prototype built
      ⚠ 1 criterion still open – the milestone is marked done anyway; this is recorded.
  ☐ MVP live with pilot group
  ◆ PoC decision (gate)                                    criteria only – the deciders record the decision
      Definition of Done   ☐ Goals and success criteria defined   ☑ Result documented   …
```

- **The list:** the project's milestones and gates that are not *done* or *cancelled*, by due date. Those the
  user's person is responsible for come first, marked *yours* (decision #2).
- **A plain milestone** has a checkbox **completed**. Ticking it shows the milestone's open criteria:
  - the reporter ticks the ones met;
  - criteria left open give the same override warning editors get today (docs/01 §11), and the History records it.
- **A gate** can't be completed by a report, because the decision belongs to its deciders (decision #3). Its open
  criteria can be ticked, so a report can say *ready for the decision*.
- **Criteria of any open milestone** can be ticked without completing it, to report progress.
- **Report type:** when the type is still empty and a milestone is ticked, the editor picks the type marked
  **Suggested for milestone reports**. *Report on this milestone* does the same. Seeded: *Milestone reached*.
  - An empty title becomes *Prototype built reached*.
- **The report shows what it did:** *Completed: Prototype built · Criteria met: Test data, Evaluation criteria*, each
  linking to the milestone.

### 4.4 What happens at submission

The server applies it while accepting the report, as it does the status line (P7 §2.4). The reporter can't patch
milestones themselves: report access stays limited to the report rows.

- Each completed milestone becomes **done**, *completed on* the report's **occurred on** date (decision #4).
- Each criterion met becomes **done**, stamped with the reporter and the time.
- **Stale entries are skipped, not refused**, because a report written offline should not bounce because a colleague
  was faster:
  - a milestone meanwhile done, cancelled or deleted;
  - a gate;
  - a criterion already done or *n/a*.

  The server keeps in the report only what it applied.
- **Foreign ids are refused** (`invalid`): a milestone of another project, or a criterion of another milestone.
- **History:** one operation, as today's status line. *Report: Milestone reached – "…"*, then *Prototype built:
  in progress → done (by report)* and *Criterion "Test data" done*.
- **Live:** everyone with access sees the milestones change at once. An editor's concurrent offline change of the same
  milestone becomes a sync conflict, as usual.
- **Later edits** of the report don't touch milestones; the block is read-only there. **Deleting** the report doesn't
  reopen anything; editors can.

### 4.5 Data model

| Table | Change |
|---|---|
| `status_reports` | `completes_milestones uuid[] not null default '{}'`, `meets_criteria uuid[] not null default '{}'`: insert-only (left out of *Patchable*, like `status_line`), at most 50 and 200 ids |
| `report_types` | `for_milestones boolean not null default false`, at most one (unique partial index); `core` 1.4.0 sets it on *Milestone reached* |

Both are new members without indexes, so the device needs no new Dexie version.

### 4.6 Server, client, MCP

**Server: `StatusReportsTable`** (`PGPM/Reports/ReportTables.cs`)
- `Validate`: the sizes.
- `ValidateAsync`: projects only; every id is a milestone of `row.ItemId`, or a criterion of one.
- `AfterInsertAsync`, beside the status line:
  - It changes the tracked milestone and DoD rows.
  - It sets `Status = Done` and `CompletedAt` itself, because `MilestonesTable.AfterPatchAsync` doesn't run for
    server-side changes.
  - It stamps `StateChangedBy` and `StateChangedAt` on the criteria.
  - It trims the arrays to what it applied.
- `ProjectOwnerTests` stays as it is: direct writes to milestones and criteria still need *edit* (until §4.8, which
  opens a milestone's status and a criterion's state and note to *report*).

**Client**
- `ItemOverview.vue`, `StatusLineBox.vue`, `ItemMilestones.vue`, `MilestoneCard.vue`, `ItemQuickEdit.vue`: the buttons.
- `ReportEditView.vue`: the new block.
- `local/reports.ts`: the form; `reportRow`, `validateReport` and `keepRefusedReport` keep the selection.
- `views/admin/ReportTypesView.vue`: the flag.
- The milestone card: the *by report* line and the pending marker, from the local reports.

**MCP**
- `create_report` gains `completes` and `meets` (milestone and criterion titles or ids), with the same rules.
- `get_item` shows which report completed a milestone.

### 4.7 Tests

- **Server:**
  - completion and criteria applied in the report's operation;
  - stale entries skipped and trimmed;
  - foreign ids refused;
  - a gate never completed;
  - *completed on* = occurred on;
  - report-only users still refused on direct milestone writes;
  - MCP.
- **Client:**
  - which button shows at which level;
  - the block's list, order, *yours*, the override warning, the type preselection;
  - a refused report keeps its selection as a draft.
- **End-to-end:**
  - a project owner (report only) opens *Report on this milestone*, ticks two criteria and *completed*, and submits
    offline;
  - back online, a colleague's Milestones tab shows the milestone done live, *by report*;
  - axe audit of the block.

### 4.8 Filling out the milestones (added 2026-11-29)

A project owner – *report* access, through the *Project owner* role or a report share – **fills out** the project's
milestones on the Milestones tab (and in a map's milestone panel), as an editor does, without **planning** them:

| May (report and up) | Stays the editors' (edit) |
|---|---|
| a plain milestone's **status**, *done* with the override confirmation when its DoD is incomplete | title, due date, colour, description, persons; adding, moving, deleting milestones |
| a criterion's **state** – *done*, *n/a* (with its note), open again – of a milestone or a gate | a criterion's text and place; adding and removing criteria |
| a criterion's **note**, the evidence | a gate's status and decision (decision #3: the decision stays with its deciders) |

- *Report on milestones* stays: the formal way, a report saying what was reached. Ticking on the tab is the quick way,
  recorded in the History under the project owner's name like any change.
- **The server enforces it** (`MilestonesTable`, `DodItemsTable`): a patch of a plain milestone that changes only
  `status`, and of a criterion that changes only `state` and `note`, needs *report*; any other key in the same patch,
  inserts and deletes need *edit*. The device checks the same (`local/milestones.ts`, `mayFillOutMilestones`).
- **Tests:** `ProjectOwnerTests.ReportFillsOutTheMilestones` (the role and a report share; every planning change refused;
  *read* changes nothing), `local/milestones.test.ts`, `ItemMilestones.test.ts`, the browser's `report-milestones.spec.ts`
  (a project owner ticks, notes and marks done; a colleague sees it live) and `no-dead-controls.spec.ts` (the planning
  controls stay hidden from her).

---

## 5. P11 – Menus by access (W15)

### 5.1 The sidebar

Today every *Work* entry is shown to everyone (`layouts/navigation.ts`). A report-only user sees *My work, Maps,
Projects, Leads, Ideas, Notes, Reports, Trash* and *Persons*, most of them empty.

**New rule: an entry is shown when the user may create there, or when it holds something for them.**

| Entry | Shown when |
|---|---|
| My work | always |
| Initiatives (P12) | *Initiatives: Create*, or at least one initiative readable |
| Maps | *Maps: Create*, or at least one map (not a template) readable |
| Projects · Leads · Ideas · Notes | the type's *Create* right, or at least one item of the type readable |
| Reports | at least one readable idea, lead or project |
| Trash | any *Create* right, or *manage* on at least one item or map |
| Persons | always: everyone may look up colleagues (doc 15 §2.6; decision #5); since doc 22 *Persons: View* |
| Administration | by rights, as today |

- **Decided on the device, live:**
  - from the local data, offline too, through the existing `type` index of `items`;
  - an entry appears when the first readable item of its kind arrives, and goes with the last one;
  - during the very first sync the rights decide alone, and the data-based entries fill in as rows arrive.
- **The routes stay reachable** (bookmarks, links in reports). A list that holds nothing says *Nothing of this kind is
  shared with you.* The guard doesn't redirect: before the first sync it couldn't tell an empty list from one still
  loading.
- The landing page rule is unchanged: *Maps*, or *My work* for users without any *Create* right. *Initiatives:
  Create* doesn't count here (P12).

For the report-only project owner of doc 15 this leaves *My work, Projects, Reports, Persons* (plus *Initiatives*
with P12).

### 5.2 Actions on the pages

The sweep found controls that are shown although they lead nowhere. They become hidden, not disabled:

| Where | Today | Change |
|---|---|---|
| Item header **Share · …** | always; read-only dialog below *manage* | below *manage*: no button; the Overview's *Shared with* line stays (decision #6) |
| Item tab *Maps* → **Add to map…** | always; the picker then says *No canvas map you can edit.* | only with *Maps: Create* or at least one editable canvas |
| Maps list → row **Share…** | always | only with *manage* on the map |
| Maps → tab **Templates** | always | only with *Maps: Create* |
| Item lists → **selection column and bulk actions** | always | only when the user can edit at least one listed item |
| PWA shortcuts **New note**, **New idea** | for everyone (static manifest), landing on *You can't create…* | **Submit an initiative** (P12) and **My work** |

What already follows the rule stays: *New …* buttons, the item ⋯ menu (*manage*), section menus, attachments, field
comments, milestones, the Administration entries.

### 5.3 Client and tests

**Client**
- `layouts/navigation.ts`: an optional `shows(presence)` per entry beside `right`.
- `useNavPresence()` (new, `local/lookups.ts`): live counts per item type, maps, and *manage* anywhere.
- `AppLayout.vue`; the five places of §5.2; `vite.config.ts`.

No server change: the server never relied on hidden entries.

**Tests**
- `navigation.test.ts`: the matrix of rights × presence.
- **End-to-end, *no dead controls*:** a read-only and a report-only user walk every page they can reach. The spec
  fails on any visible control whose action the device or server would refuse. It guards future pages too.

---

## 6. P12 – Initiatives (W16, W17)

### 6.1 Goal

Anyone in the organisation can **submit an initiative**: a proposal, a problem worth solving, an idea for a use case.
They fill in a short **form** that an administrator configured. The form goes to a triage team, which gives the
initiative a status and **converts** the promising ones into an idea, a project or a note.

In doc 04's terms, initiatives are the raw ideas of step 3 (*collect and describe use-case ideas*, p. 32), collected
from the whole organisation instead of a workshop. Triage turns the promising ones into ideas, which are then assessed
(step 4) and prioritised (step 5).

### 6.2 The item type *initiative*

A fifth item type, beside note, idea, lead and project.

| Attribute | |
|---|---|
| Key | `IN-12` (decision #12: keys get up to two letters; `I` is the ideas') |
| Title, description, colour, image, attachments, links, persons, History | as every item |
| Status | initiative statuses (§6.6), default from the form |
| Sections | sections that apply to initiatives: those of its form, plus those *default for initiatives* (e.g. *Triage*) |
| Form | the form it was submitted with, shown as a tag on the header (*AI use case proposal*) |
| Submitted by, on | the owner and the creation time, labelled so |
| Converted to | the idea, project or note it became (§6.7) |

- Its own sidebar entry **Initiatives** (`/initiatives`, icon `pi-send`) after *My work*, shown by P11's rule.
- **The list:** key, title, status, form, submitted by, submitted on, days in status, converted to.
  - Quick filters *Submitted by me* and *Open*.
  - Global search, saved views, maps (as cards) and field comments work as for ideas.
- **Form requests (P8) work on initiatives.** *Request from submitter…* asks the submitter for more information in
  a section. The request reaches them in *My work*.
- **No status reports and no milestones** on initiatives (decision #11). Work and reporting start once an initiative
  has become an idea or a project.

### 6.3 Submitting

```
┌ Submit an initiative · AI use case proposal ──────────────────────────────────────────────────┐
│ Describe a task where AI could help. The innovation team looks at every proposal within two   │
│ weeks and tells you what happens next.                                                         │
│                                                                                                 │
│ Name of the use case *        [ Automated invoice recognition                               ]  │
│ What should AI do?            [ Visual editor …                                             ]  │
│ USE CASE PROFILE                                                                                │
│  Which problem does it solve? *  [ …                                                         ]  │
│  Expected output                 [ …                                                         ]  │
│  Data basis                      [ …                                                         ]  │
│  Impact field                    [ Process innovation & operating models ⌄ ]                    │
│  Business unit                   [ Finance                                 ]                    │
│ VALUE                                                                                           │
│  Strategic advantages            [x] Reduced complexity  [x] Efficiency  [ ] …                  │
│  Rough value per year (CHF)      [ 15,000 ]    Assumptions  [ … ]                               │
│ RISK & RESPONSIBILITY                                                                           │
│  Personal data involved          ( ) yes (•) no         Risk flags  [ ] ethical [ ] legal …    │
│ Attachments                      [ Attach a file ]                                             │
│                                                                                                 │
│ Goes to: Innovation team                                              [ Cancel ] [ Submit ]     │
└─────────────────────────────────────────────────────────────────────────────────────────────────┘
```

- **The button:** **Submit an initiative** for everyone with *Initiatives: Create* (decision #7 on the wording, #8
  on who). It appears:
  - in the **top bar**: icon and label on wide screens, the icon on phones;
  - at the top of **My work**;
  - on the **Initiatives** list;
  - as the installed app's shortcut (P11).
- **Choosing a form:** with one form available, the button opens it. With several, a chooser lists them with the first
  line of their intro.
- **The page** (`/initiatives/new/<form>`) shows:
  - the intro, title and description with the form's labels;
  - the form's fields, grouped under their sections' names;
  - attachments, if the form allows them;
  - *Goes to:* the groups the form shares with.
- **Saving:** a crash-safe **draft** is kept on the device per form, as for reports.
- **Submit:**
  - checks the required fields and names those missing;
  - creates, in one batch (offline too, with P0's red note while it can't get through):
    - the initiative, with the form's default status;
    - the form's shares;
    - the sections and values;
    - the *Submitter* assignment of the user's person (§6.5);
    - the files.
- **Afterwards:** the initiative's page with *Submitted. The Innovation team will look at it.* Its key reads *pending*
  until the first sync.
- **What the submitter sees and does later:**
  - their initiatives under *Initiatives* (*Submitted by me*), and in *My work → My items* under the role
    *Submitter*;
  - the status and the triage feedback (§6.8);
  - editing their initiative's fields, as its owner. They can't change the status (§6.5).

### 6.4 Initiative forms: what a submitter sees

*Administration → Initiative forms* (right *Configuration: Manage*), a list and an editor like the project templates:

| Setting | |
|---|---|
| Name, intro | the intro is short Markdown (≤ 2,000 characters), shown at the top of the form |
| Title label, description label | e.g. *Name of the use case*, *What should AI do?*; the description can be required |
| Available to | everyone with *Initiatives: Create* (default), or chosen groups (the group picker of P3) (decision #14) |
| Goes to | the shares every initiative of this form gets: groups with *read*, *report*, *edit* or *manage*; at least one with *edit* |
| Default status | an initiative status |
| Fields | chosen from the catalogue, in an order; each **asked**, **required**, or **preset** (set to a value without asking, e.g. `idea_source` = *Initiative form*) |
| Attachments | allowed or not |
| Order, archived | a form in use can only be archived |

- **Only fields a submitter may fill.** The editor offers only fields of sections that:
  - apply to initiatives;
  - are at level **Normal**, the lowest (W16);
  - have no group restriction for viewing or editing.

  Score fields are left out (they are computed), and so are fields hidden by the editor's own clearance. The server
  checks the same at saving and at package import.
- **Changes that would break a form are refused, naming the forms:** raising such a section's level, restricting it
  to groups, or removing *initiative* from its *applies to*. This is the rule matrix maps already follow (doc 14
  §2.4).
- **Packages** carry forms as `initiativeForms` (key `initiative_form:<slug>`), in the schema, the checker and
  `tools/check-packages.py`.

### 6.5 Who may do what

| Who | May |
|---|---|
| Users with **Initiatives: Create** | submit with the forms available to them; they become the **owner** (decision #9) |
| The submitter | read and edit their initiative; withdraw it (delete); answer requests; **not** change its status or convert it |
| Users with access through the form's shares | as their level says, except the status and conversion |
| Users with **Initiatives: Manage** and *edit* on the initiative | change the status; **convert** it (with the target type's *Create* right too) |

- **The new rights area *Initiatives*:** levels *Create* < *Manage*, granted to groups like the other rights.
  - Seeded: *Create* for every group (*Members*, *Viewers*, and on upgrade every existing group and the default group
    of new Microsoft users; decision #8).
  - *Manage*: *Members* (`core`) and *Innovation team* (`innovation-ai`).
- **The role *Submitter*** (`core`):
  - grants *report* and receives requests;
  - offered on every item type (P13's *applies to* is not built);
  - the submission assigns it to the submitter's person.

  On the initiative it adds nothing to ownership, but it makes *Request from submitter…* work. Carried along by a
  conversion, it lets the submitter follow what their initiative became (decision #10).
- **The server enforces it** (`ItemsTable`):
  - An initiative insert needs *Initiatives: Create* and a live form available to the user.
  - The status is forced to the form's default.
  - The shares in the batch must be exactly the form's: a submitter can't route it elsewhere. As its owner they can
    share it further afterwards.
  - A status patch on an initiative needs *Initiatives: Manage*.
- **A limit against flooding:** everyone may now create items. `Initiatives:MaxPerUserPerDay` (default 20) caps
  submissions per user; the next push is refused with a notice.

### 6.6 Statuses

Seeded by `core` (the *Statuses* admin page gets a tab *Initiative*):

| Status | Category | |
|---|---|---|
| Submitted | open | default; max. 14 days, so lists mark initiatives waiting longer than the two weeks promised |
| In review | open | |
| Accepted | closed | **set on conversion** (§6.7) |
| Declined | closed | with feedback (§6.8) |
| Duplicate | closed | with a *related* link to the original |

### 6.7 Converting into an idea, a project or a note

**Convert…** on an initiative's header opens a dialog with:
- the target: **Idea**, **Project** or **Note**, offering only types the user may create;
- for a project: the template, as today;
- the target's status;
- what will be carried.

| Target | Carried |
|---|---|
| Idea | title, description, colour, image, attachments, shares, links, persons with their roles, the values and comments of every section that applies to ideas, plus the idea's default sections |
| Project | the same, for sections that apply to projects, plus the template's set-up (as idea → project today) |
| Note | title; the content is the description followed by *From initiative IN-12* and the submitted values as a list (*Label: value*), because notes have no sections; attachments, shares, links, persons |

- **What it needs:** *edit* on the initiative, *Initiatives: Manage*, and the target's *Create* right.
- **One conversion per initiative** (decision #13), as for ideas and leads.
- **The new item:**
  - keeps *originated from initiative IN-12*;
  - an idea converted further keeps its own origin, and the chain shows (*from idea I-43, from initiative IN-12*).
- **The initiative:**
  - gets *Converted to I-43*;
  - moves to the status marked **Set on conversion** (seeded *Accepted*).

  This flag replaces today's lookup by name (*Selected* for ideas, *Won* for leads). The migration sets it on those
  statuses.
- **Hidden sections:** sections the converting user can't see are carried by the server, as for idea → project
  (doc 14 §2.4).
- **MCP:** `convert_item(item, to: idea | project | note, template?, status?)`. `convert_to_project` stays as its
  alias.

### 6.8 The preset after doc 04

**`innovation-ai` 1.3.0** adds a form **AI use case proposal**, built from the idea description and assessment
template of doc 04 §2.4–§2.5 (playbook pp. 32–35). It keeps only what a submitter can answer without an assessment.

| Section (doc 04 §4.2) | In the form | Not in the form, left to triage |
|---|---|---|
| *Use case profile* | `problem` (required, *Which problem does it solve?*), `expected_output`, `data_basis`, `impact_field`, `business_unit`; `idea_source` preset to a new option *Initiative form* | `transformation_level` |
| *Value* | `strategic_advantages`, `business_value_chf` (*Rough value per year*), `value_assumptions` | `ambition_contribution`, the three impact ratings, `impact_score` |
| *Risk & responsibility* | `personal_data`, `risk_flags` | `risk_analysis`, `eu_ai_act_class`, `is_ai_system`, `data_classification`, `external_models_allowed`, `human_oversight` |
| *Feasibility*, *Compliance approval*, *Review board decision* | – | all: assessment work, or restricted to their groups |

- **Labels:** the title is *Name of the use case*; the description is *What should AI do? (in your words)*;
  attachments are allowed.
- **Intro:** *Describe a task where AI could help. The innovation team looks at every proposal within two weeks and
  tells you what happens next.* (the guiding questions of p. 33 as a short list below it).
- **Goes to:** *Innovation team* at *edit*, *Review board* at *read*.
- **Sections:** *Use case profile*, *Value* and *Risk & responsibility* gain *initiative* in *applies to*. All three
  are *Normal* and unrestricted, so the form may use them. Converting then carries the values into the idea's
  assessment: same fields, same values.
- **A new section *Triage*:**
  - applies to and default for initiatives; *Normal*; editable only by *Innovation team*;
  - `triage_outcome` (select: *becomes an idea*, *becomes a project*, *kept as a note*, *declined*, *duplicate*,
    *needs information*);
  - `triage_feedback` (text area, *Visible to the submitter*: rejected ideas get short feedback, p. 46).
- **A saved view *Initiatives to triage*:** status *Submitted* or *In review*, oldest first; columns form, submitted
  by, days in status.

**`core` 1.4.0** adds:
- the form **General initiative**: title, description and attachments only, because `core` has no sections; goes to
  *Members* at *edit*;
- the statuses of §6.6, the role *Submitter* and the rights of §6.5.

### 6.9 Data model

| Table | Change |
|---|---|
| `items` | `type` gains `initiative`; `initiative_form_id uuid null` → `initiative_forms` (restrict), set exactly for initiatives (CHECK); origin allowed on ideas, projects and notes, from ideas, leads and initiatives |
| `statuses` | `item_type` gains `initiative`; `on_convert boolean not null default false`, at most one per type (migration: idea *Selected*, lead *Won*) |
| `sections` | `applies_to` / `default_for` gain `initiative` |
| `initiative_forms` [S, ro] | `id, name, intro, title_label, description_label, description_required, allow_files, default_status_id, sort_order, is_archived` + sync columns |
| `initiative_form_fields` [S, ro] | `form_id, field_id, mode (ask \| require \| preset), preset_value jsonb, sort_order`; unique (form, field) |
| `initiative_form_shares` [S, ro] | `form_id, group_id, access`, the *goes to* |
| `initiative_form_groups` [S, ro] | `form_id, group_id`, the *available to*; none = everyone with the right |
| `group_rights` | `area` gains `Initiatives` |
| `saved_views` | `item_type` gains `initiative` |
| `form_requests` | allowed on initiatives |

The device gets the four form tables: Dexie version 6.

### 6.10 Server, client, MCP

**Server**
- `ItemType.Initiative`, with prefix `IN`. `ItemKinds.KeyPattern` takes one or two letters and matches whole
  prefixes.
- `ItemEntity.Prefix` and `ItemsTable.AreaOf` throw on an unknown type instead of falling back to the project's
  values silently.
- The idea-or-project checks become *types with sections*: `ItemCompletion`, `ck_sections_applies_to`,
  `ItemKinds.HasSections`, `FormRequestsTable`.
- `ItemsTable`: the insert and status rules of §6.5 and the daily limit.
- `ConfigService`: form CRUD and the rules of §6.4, including the refusals on section changes.
- Conversion:
  - the origin rules;
  - `on_convert`;
  - `ItemCompletion` for every target with sections.
- Rights: `Rights.cs`, `McpRights.Ceiling` and `SeedGroups`.

**Client**
- `domain/itemTypes.ts`: `initiative`, convertible to idea, project and note.
- The navigation entry (P11).
- `views/initiatives/SubmitInitiativeView.vue`, the form chooser, and the buttons in the top bar and *My work*.
- `views/admin/InitiativeFormsView.vue` and its editor.
- `ConvertDialog.vue` with a target type; `local/items.ts` generalises `convertToProject` into `convertItem`.
- The binaries found in `ItemSections.vue`, `local/fields.ts` and `local/templates.ts`.
- Statuses and sections admin: the new type.
- `vite.config.ts`: the shortcut.

**MCP**
- `create_initiative(form, title, description, fields)`, which needs *Initiatives: Create*.
- `convert_item`.
- `list_config include=initiative_forms`.
- `search_items type=initiative`.

### 6.11 Tests

- **Server:**
  - the insert rules: right, form availability, forced status, exact shares, daily limit;
  - status changes only with *Manage*;
  - form rules and the refusals that name the forms;
  - conversion to all three types, with hidden sections carried and `on_convert`;
  - packages: import and checker;
  - MCP;
  - `SyncSecurityTests`: a submitter's pull holds their own initiatives, not others'.
- **Client:**
  - the form page: labels, required, preset values not shown, draft;
  - the chooser;
  - the convert dialog per target, including the note's text;
  - the navigation entry.
- **End-to-end:**
  - a *Viewer* submits the *AI use case proposal* offline and sees the red note;
  - back online, the innovation team sees it in *Initiatives to triage*, writes feedback and converts it into an
    idea: the values are in the idea's *Use case profile* and *Value*;
  - the submitter sees *Accepted*, the feedback, and the idea, through *Submitter*;
  - axe audits of the form and the admin editor.

---

## 7. Assignment roles, revisited (P13, W18)

> **Not built** (decided 2026-11-29): §2 answered W18 and nothing is to change. The fixes stay here as a proposal.

The fixes for §2.2, with the problems they solve.

| # | Change | Solves |
|---|---|---|
| R1 | The **Persons** panel moves to the top of the Overview's right column, above *Details*. On narrow screens it comes right after the status line. It is renamed *Persons and roles*. | G1 |
| R2 | *Administration → **Roles*** gets a sidebar entry of its own. The tab under *Statuses* stays as a link. | G1 |
| R3 | The assign form gets labels (*Person*, *Role*). Each role option shows its description and access (*Project owner – runs the project · report access*). Free text reads *Other: "…" – a label only, grants no access*. | G2, G3 |
| R4 | Roles the user may not assign are listed greyed out, with the reason (*gives manage access: needs manage on the item*). The pencil and ✕ of such an assignment show the same reason as a tooltip instead of disappearing. The bulk dialog filters like the panel and names the items it skipped, and why. | G4 |
| R5 | An assignment with a configured role always shows the role's **current name**; the stored text is used for free text only. | G5 |
| R6 | Roles can be **archived** (UI, API, packages): no longer offered, still shown, still granting. Delete only while unused. | G6 |
| R7 | The hint *No account yet: access at first sign-in* shows for Microsoft persons only. A manual person without a user shows *Manual person without an account: the role grants no access*. In the user drawer an admin can link a local user to a manual person (*Linked person*); this bumps the access epoch, as every link change does. | G7 |
| R8 | Roles get **Applies to** (item types; empty = all). The picker offers only the roles of the item's type. Seeds: *Project owner* → ideas, projects; *Contact* → leads; *Submitter* → initiatives, ideas, projects; the innovation roles → ideas, projects. | G8 |
| R9 | **Role slots on templates:** a project template lists the roles its projects need, each optionally *required*. The panel shows an open slot as *Project owner – nobody yet · Assign*. A required slot left open gives the item a marker in lists and on the side panel; it never blocks anything. Seeded on *AI use case*: *Project owner* (required), *Sponsor*, *Domain expert*, *Data owner*. | G8 |
| R10 | Milestone persons get the pencil to change the role, as on items. | G9 |
| R11 | Item lists get the filter **Assigned as** (role, optionally a person), with *nobody* for open slots, and a column per role (*Project owner: Anna Muster*) in the column chooser. | G10 |
| R12 | MCP: `assign_person`'s description names the configured roles instead of the unseeded *Owner*; `list_config include=roles` shows *applies to*; template slots in `get_item`. | – |

### 7.1 Data model

| Table | Change |
|---|---|
| `assignment_roles` | `applies_to text[] not null default '{}'` (CHECK ⊆ the item types); `is_archived` gets its UI, API and package path |
| `template_roles` [S, ro] (new) | `template_id, role_id, required, sort_order`; unique (template, role) |
| `users` / `persons` | no change: R7 uses the existing `persons.user_id`, with the admin action and its epoch bump |

### 7.2 Tests

- **Server:**
  - archive vs delete;
  - *applies to* enforced on assignment (a role of another type is refused) and on package import;
  - template slots in packages;
  - the person-link admin action and its epoch bump.
- **Client:**
  - panel position;
  - labels and option texts;
  - greyed roles with reasons;
  - current names;
  - slots and the *missing role* marker;
  - the list filter and column;
  - milestone role change.
- **End-to-end:**
  - an editor creates an *AI use case* project; the panel shows the four slots;
  - they assign *Project owner*; the slot fills and the marker goes;
  - axe audit of the panel.

---

## 8. Data model, all packages

| Table | P10 | P11 | P12 | P13 |
|---|---|---|---|---|
| `items` | | | `type` + initiative, `initiative_form_id`, origin rules | |
| `statuses` | | | `item_type` + initiative, `on_convert` | |
| `sections` | | | `applies_to` / `default_for` + initiative | |
| `status_reports` | `completes_milestones`, `meets_criteria` | | | |
| `report_types` | `for_milestones` | | | |
| `assignment_roles` | | | seed *Submitter* | `applies_to`, archiving |
| `group_rights` | | | area *Initiatives* | |
| new | | | `initiative_forms`, `initiative_form_fields`, `initiative_form_shares`, `initiative_form_groups` | `template_roles` |

One migration per package. The device's Dexie version 6 comes with P12 (and takes `template_roles` along if P13 lands
first or together).

---

## 9. Security review

New areas for [06](06-security-review.md):

- **Writes through a report (P10).** A report-only user changes milestone and criterion states. The checks:
  - only on the report's own project;
  - only at insert, and only towards *done*;
  - never on gates;
  - in the History under the report;
  - MCP only with a write token.
- **Everyone creates items (P12).** This is new for *Viewers*.
  - Forced status and shares, so a submission can't be routed to arbitrary groups at creation.
  - Status and conversion need *Initiatives: Manage*.
  - The daily limit.
  - Form sections only at *Normal* and unrestricted, so a form can never ask for, or reveal, more than any submitter may
    see.
  - Forms are configuration and reach every device. They contain names of *Normal* sections and of groups only.
- **The submitter as owner (P12).** They hold *manage* on their initiative: sharing, delete. They can't change the
  status or convert it, and a triage section restricted to the triage team stays read-only for them. Decision #9 asks
  whether that is acceptable.
- **Menus by access (P11)** are presentation only. Every check stays on the server, and the counts come from data the
  device already holds.
- **Roles (P13).** *Applies to* is enforced on the server too, so a role can't be smuggled onto another type through
  sync. Slots grant nothing until assigned.

---

## 10. Steps

| Step | Package | Content | Size | Can start |
|---|---|---|---|---|
| 1 | P11 | the navigation rule, `useNavPresence`, the action sweep of §5.2, the *no dead controls* end-to-end spec | S | at once |
| 2 | P10 | server: columns, validation, applying at insert, History, MCP; tests | M | at once |
| 3 | P10 | client: the buttons, the editor block, the card markers, report type flag; tests, end-to-end | M | after 2 |
| 4 | P13 | R1–R7, R10, R12: panel, labels, reasons, names, archiving, manual persons, milestone roles; tests | M | at once |
| 5 | P13 | R8, R9, R11: *applies to*, template slots, list filter and columns; packages; tests | M | after 4 |
| 6 | P12 | the item type end to end: enum, CHECKs, key prefix, statuses, sections, rights, list, item page, search, maps, MCP kind | L | at once |
| 7 | P12 | initiative forms: tables, rules, admin editor, packages | M | after 6 |
| 8 | P12 | submitting: the page, chooser, buttons, drafts, limit | M | after 7 |
| 9 | P12 | converting to idea, project and note; `on_convert`; MCP `convert_item` | M | after 6 |
| 10 | P12 | presets (`core` 1.4.0, `innovation-ai` 1.3.0), end-to-end, security review, documentation (01, 02, 03, guides, release notes) | M | after 8, 9 |

Steps 1, 2, 4 and 6 run in parallel; 7 and 9 follow 6 in parallel.

---

## 11. Decisions

All confirmed as recommended on 2026-11-29 (#15 and #16 concern P13, which is not built).

| # | Question | Recommendation |
|---|---|---|
| 1 | Do editors see *Report on* too, or only report-only users? | Everyone who may report: primary for report-only users, secondary for editors. |
| 2 | Which milestones can a report complete: every open one, or only those the reporter is responsible for? | Every open plain milestone of the project; the reporter's own listed first. |
| 3 | Can a report complete a gate? | No. Its criteria yes, the decision stays with the deciders. |
| 4 | *Completed on* of a milestone completed by a report | The report's *occurred on* date, so a milestone reached on Monday and reported on Wednesday says Monday. |
| 5 | *Persons* in the sidebar of report-only users | Keep: everyone may look up colleagues (doc 15 §2.6). **Narrowed by doc 22 (2026-11-30):** browsing needs *Persons: View*; picking stays open to everyone. |
| 6 | The item's *Share* button below *manage* | Hide it; the Overview's *Shared with* line keeps saying who has access. |
| 7 | The button's wording: *Report an initiative* or *Submit an initiative*? | ***Submit** an initiative*: *report* already means status reports. |
| 8 | Who may submit? | Everyone: *Initiatives: Create* for every group, on upgrade too; admins can take it away per group. |
| 9 | Who owns an initiative? | The submitter, like every item. The status and conversion need *Initiatives: Manage* on top. |
| 10 | Does the submitter follow their initiative after conversion? | Yes: the *Submitter* role (grants *report*, receives requests) is carried to the idea or project, so they see it and can be asked for details. Editors can remove it. |
| 11 | Status reports and milestones on initiatives? | No: reporting starts once it is an idea or project. Questions go through form requests and the triage feedback. |
| 12 | Key prefix | `IN-12`: keys get up to two letters. |
| 13 | Several conversions per initiative (e.g. a note *and* a project)? | No, one, as for ideas and leads; a duplicate gets the status *Duplicate* and a link. |
| 14 | Several forms, each available to chosen groups? | Yes; with none chosen, a form is for everyone who may submit. |
| 15 | Free-text roles | Keep them, with the clear *grants no access* text of R3. |
| 16 | Role slots on templates: may *required* block anything (e.g. a status change)? | No, a marker only. |

## Deviations – P10

Built as planned (§4, steps 2 and 3; decisions #1–#4), with these choices and additions:

- **Completed on (decision #4):** `milestones.completed_at` stays a timestamp (no client shows it yet; MCP gives it in UTC).
  A report sets it to **noon of its *occurred on* in the configured zone** (`TZ`, `ReportRules.CompletedOn`): the server's
  day of it is exactly that date (as the History's *days late* reckons), and so is every zone's within eleven hours of
  it. A single instant can't show one date in all zones (UTC−12 to UTC+14). Never after now: a report dated ahead
  completes the milestone now.
- **Stale entries:** besides §4.4's list, a criterion of a milestone no longer open (done, cancelled, deleted) is
  skipped too; duplicate ids count once. A milestone or criterion **deleted** meanwhile is stale (skipped); an id that is
  no milestone of the report's project at all (another project's, or none) is refused (`validation_failed` on
  `completesMilestones` / `meetsCriteria`). The device also drops what it knows was done or deleted meanwhile before the
  report goes out.
- **History:** the report's own entry doesn't list the two arrays (`HistoryHidden`); the milestone's and the criteria's
  entries in its operation carry `byReport`, which adds *(by report)* to today's lines – *Milestone Prototype built
  status: In progress → Done (by report)*, *Prototype built › Test data: Open → Done (by report)* (the client: the note
  *by report*) – instead of the plan's exact wording. Only a viewer who sees the report gets the mark.
- **Report type flag:** only a type for projects may have it (endpoint, admin page, both package checkers); setting it –
  in the admin or by a package import – takes it from the other type instead of refusing. Packages write `forMilestones`
  only when set, so the form and hash of every other report type stay as they were (as roles' `grants`).
- **Overview:** for a report-only user on a project without a status line the box's button is the one shown (not a
  second one beside the latest report). The map's side panel has the button only; its status line box is unchanged.
- **Back:** *Report on* passes the page it was opened from (`?back=<path>`, only paths of the app): the Overview, the
  Milestones tab, the map. After submitting, the report opens in the Reports tab, as before.
- ***Report on this milestone*:** "selected" is the milestone highlighted with its open criteria shown and the type
  suggested; *completed* is left for the user to tick. It is offered on gates too (as §4.2's sketch shows). A new-report
  draft holding only the type suggested on opening isn't kept.
- **Added:** the reports carry *Completed: … · Criteria met: …* also on the edit page (read-only) and the cards link to
  the milestone (`…/milestones?milestone=<id>` selects it); the editor warns that milestones are seen by every reader
  when the report's level is above Normal; MCP `create_report` resolves titles and texts ignoring case, prefers the open
  one among several of a name, refuses ambiguous ones, and answers what it completed and how many entries were skipped;
  `list_reports` shows `completed` and `criteriaMet`, `get_item` `completedByReport` per milestone.
- **Migration** `ReportOnMilestones`: generated only, no hand-written SQL. An existing installation gets the flag on
  *Milestone reached* by importing `core` 1.4.0.

## Deviations – P11

As built, step 1 of §10, with decisions #5 and #6 as confirmed. Where it differs from the plan, or adds to it:

| # | Plan | As built |
|---|---|---|
| 1 | §5.3: an optional `shows(presence)` per entry. | Two members of `NavItem`: `itemType` for an item type's list – shown with the type's *Create* right from `domain/itemTypes.ts` or one of its items, so a new type (P12's *Initiatives*) only declares its entry with its type – and `shows(presence, allows)` for *Maps*, *Reports* and *Trash*. *Reports* takes the types whose page has the *Reports* tab (`itemTabs`), *Trash* the *Create* rights of `router/guard.ts` (`createRights`, the landing page's). `entryShown` decides an entry, `nothingShared(name, …)` tells a list that its entry is hidden. |
| 2 | §5.3: `useNavPresence()` with live counts per item type. | It answers *whether*, not *how many*: per type the first live item through the `type` index, the first map that is not a template, and – only without any *Create* right, which shows the Trash anyway – the first item or map with *manage*. Each query ends at the first row; nothing walks every item on a change. Deleted rows don't count for the types and maps; for *manage* they do (the Trash holds them). |
| 3 | §5.1: *Reports* with a readable idea, lead or project. | So for everyone: a member on a device without such an item sees *Reports* once the first one arrives (or is created). |
| 4 | §5.1: an empty list says *Nothing of this kind is shared with you.* | Exactly when its entry is hidden (`nothingShared`: nothing of the kind on the device, no right to create it): the item lists, *Maps* and *Reports*. Their other empty states stay – the first-sync notice, a search that finds nothing on the maps and reports, the empty list of a user who may create. The *Trash* keeps *The trash is empty.* |
| 5 | §5.2: the *Templates* tab only with *Maps: Create*. | Without it the maps list has no tab bar at all (one tab left); a link with `?tab=templates` shows the maps. |
| 6 | §5.2: *Add to map…* only with *Maps: Create* or an editable canvas. | The same rule for the bulk action *Add to map…* of the item lists (`mayAddToMap`, `editableCanvases` in `views/maps/mapList.ts`, which the picker uses too). Without the button the *Maps* tab's empty text no longer names it. |
| 7 | §5.2: the selection column and bulk actions when the user can edit at least one listed item. | One of the type's items on the device (not deleted) with *edit* or *manage*, whatever the search and filters, so the column doesn't come and go while typing; a selection is cleared when the last such item goes. |
| 8 | §5.2: PWA shortcuts *Submit an initiative* (P12) and *My work*. | *My work* and *Maps* (kept; P12 adds its shortcut). A list's `?new=1` still opens its create dialog, for links people kept. |
| 9 | §5.2's sweep: further controls hidden. | Also hidden below what they need: the map page's *Share · …* and the side panel's *Share…* (manage, as the item's, decision #6 – the side panel's *Sharing* list stays); the saved views' *Shared with everybody* (*Configuration: Manage*; it was disabled with a hint); a requested section's request banner and fields once the item's access fell below *report* (until the server ends the request, doc 17 §2.5); an author's *Delete* of a report once the 24 hours are over while the page stays open (the clock is live now). |
| 10 | – | Fixed rather than hidden: a section requested from the user offered *Edit* on its Markdown fields, whose page then refused it (`FieldEditView` ignored the request, though the device and the server take the write): the page now opens the editor with *report* access while the request is open. |
| 11 | §5.2: hidden, not disabled. | Left as they are, since they show values rather than offer an action: the read-only map properties, a drawing's style and text, the card side panel's colour and key fields, the Definition-of-Done checkboxes and gate decisions (P10 changes the milestones), read-only inline fields and ratings. Also left: the layer's eye (a local view only), *Account → Default sharing* and the MCP token panel (own settings, the panel names the right it needs). |
| 12 | §5.3: the end-to-end spec. | `e2e/no-dead-controls.spec.ts`: a reader (an idea and a canvas map shared with a group without rights) and a project owner (the seeded *Project owner* role) see exactly their entries (*My work, Maps, Ideas, Reports, Persons* and *My work, Projects, Reports, Persons*), axe checks the drawer, and every page they reach – My work, the lists (the empty ones say so), the item's tabs, the maps list and its row menu, the map with its layers, library and card panel, the reports, persons and a person, the Trash, the gate decisions, the search – has none of the edit controls listed per page in `EDIT`, visible and enabled; the project owner's *New report* is checked as there. A third test walks the owner's pages and finds the controls there, so a list that no longer matches its page (a renamed label) fails instead of passing unnoticed. |
---

## Deviations – P12 part 1

As built, step 6 of §10 and the server and data side of step 7 (the item type, the rights, the statuses, the role
*Submitter*, the forms' tables, rules and endpoints, the insert and status rules, MCP), with the client's foundation
(the list, the item page, the forms on the device, `submitInitiative`). Not built yet, for the next parts: the forms
editor, forms in packages, the `innovation-ai` 1.3.0 preset, the submission page, the conversion. Where it differs from
the plan, or adds to it:

| # | Plan | As built |
|---|---|---|
| 1 | §6.5: the shares in the batch must be exactly the form's. | The server adds the form's shares itself with the initiative's insert, in its operation. A share the batch carries must be one of them, group and access, and merges into it (`mergedInto`). Any other is refused (`missing_access`). The shares are the form's whatever the batch carries, none included. |
| 2 | §6.5: the status is forced to the form's default. | Whatever the client sends. If that status was archived meanwhile, the initiatives' default is used. |
| 3 | §6.5: `Initiatives:MaxPerUserPerDay` (default 20). | A rolling 24 hours, counting what the user created, deleted initiatives too, so deleting doesn't make room. The next insert is refused with `daily_limit`, naming the limit. |
| 4 | §6.5: a live form available to the user. | Admins may submit with every live form, as they see everything. A form's *available to* is checked against the user's groups. |
| 5 | §6.4: a form in use can only be archived. | Unarchiving checks the form again: its fields must still fit and its default status must be live (409 `initiative_form_unfit`). Forms also refuse archived fields, fields of archived sections and presets of person fields (as template defaults do). At most 100 fields and 100 groups per list. |
| 6 | §6.4: refusals on section changes, naming the forms. | 409 `used_by_initiative_form` with `forms`, for a raised level, any group rows (view or edit) and *initiative* left out of *applies to*, through the endpoints and the package import (the checks sit in `SetSectionLevelAsync` and `SetSectionAccessAsync`). A form's field moved to a section that doesn't fit is refused too. Archived forms count. |
| 7 | §6.9: the form tables read-only, delivered to everyone. | `initiative_form_fields` only where the field is visible to the user, as `template_field_defaults`. By the rules of #5 that is every user. |
| 8 | – | A deleted group's form shares and *available to* rows go in its delete batch. A form whose last *available to* group was deleted is archived rather than opened to everyone. |
| 9 | §6.6, §6.8: the migration seeds for existing installations. | Rights: *Create* for every live group, *Manage* for *Members* (its fixed id or `core`'s key) and *Innovation team* (`innovation-ai`'s key only, not a group of that name). Statuses: when there are none of initiatives, with fixed ids, as `core` 1.4.0 has them. *Submitter*: unless a live role has that name, ignoring case and spaces. Free-text assignments of that name stay text, so nobody's access changes. All with seqs from the counter. These seeds also run on a new database, where the first start's `core` import adopts them by name: the importer now adopts a role by its name, as it does statuses. |
| 10 | §6.8: the form *General initiative* goes to *Members* at *edit*. | Seeded by the migration only when *Members* exists (its fixed id, `core`'s key or its name) and no form exists yet: without *Members* it would go nowhere, and only its submitter would see an initiative. So a new database has no form until `core` carries it (the packages part; it must adopt the migration's form by name), and an installation without *Members* needs an admin to make one. |
| 11 | §6.10: MCP `create_initiative(form, title, description, fields)`. | `form` may be left out when only one form is available. Only the form's fields are accepted: required ones must be given, presets are refused because the form sets them. It assigns no *Submitter*, because MCP never assigns a role that grants access (doc 15 §4); the user owns the initiative anyway. `list_config` lists the forms available to the user as `initiativeForms`, camelCase like its other parts, and `include=initiativeForms` asks for them. |
| 12 | §6.5: status changes need *Initiatives: Manage*. | The write token's ceiling includes *Initiatives: Manage*, so triage works through `update_item`. Its access stays capped at *edit*. |
| 13 | §6.2: History with key `IN-12`. | `initiativeFormId` is hidden in the History: it never changes, and the header shows the form. The create's headline reads *Created initiative IN-12*. |
| 14 | §6.2: the list's columns. | The column ids are `form` and `converted_to`; *Submitted by* and *Submitted on* are the `owner` and `created_at` columns, labelled so (both checkers know them). *Open* is the hide-closed filter (`?open=1` on initiatives), *Submitted by me* the *Mine* filter. The list's route takes no right, so it stays reachable for readers (P11's rule decides the sidebar entry). |
| 15 | §6.2: the item page. | The status picker shows only with *Initiatives: Manage* (`ItemTypeInfo.statusRight`): the Overview, the map's side panel and the bulk actions. *Converted to* is empty until the conversion exists. Maps have no placing tool for initiatives: they are added as existing items. |
| 16 | §6.3: the submission batch. | `submitInitiative` (`local/initiatives.ts`) orders the sections as the form's (in its fields' order), then those default for initiatives. Values come in this order: the asked ones, then the presets, then the fields' own defaults, through `setUpItem`. |
| 17 | §6.11: `SyncSecurityTests`, a submitter's pull. | In `InitiativeTests`, beside the other insert rules. `SyncSecurityTests` and `ProjectOwnerTests` only list the four new read-only tables. |
| 18 | – | `SeedGroups` gives *Members* *Initiatives: Manage* and *Viewers* *Initiatives: Create*, with descriptions saying so, as `core` 1.4.0 does. |

## Deviations – P12 part 2a

As built, the rest of step 7 of §10 and the presets of step 10 (the forms editor, forms in configuration packages, `core`
1.4.0's form, `innovation-ai` 1.3.0). Not built yet, for the next parts: the submission page and its buttons, the conversion.
Where it differs from the plan, or adds to it:

| # | Plan | As built |
|---|---|---|
| 1 | §6.8: the form's fields with labels of their own (*Which problem does it solve?*, *Rough value per year*). | A form has no labels per field (`initiative_form_fields`, §6.9): the form shows the fields' own labels (*Addressed problem*, *Estimated business value*), whose help texts ask the questions. The catalogue's labels stay, since ideas and projects share them. |
| 2 | §6.4: packages carry forms as `initiativeForms`. | An entry has `name`, `intro`, `titleLabel`, `descriptionLabel`, `descriptionRequired`, `allowFiles`, `defaultStatus` (required, an initiative status), `sortOrder`, `fields` (`{field, mode: ask \| require \| preset, value}`, the value for presets only and always), `goesTo` (`{group, access}`) and `availableTo` (group keys). Both checkers apply the server's rule to the package's sections (the C# one calls `InitiativeForms.Fits`, the script has its twin): no score, a section for initiatives, Normal, without groups; besides, each field once, a preset that fits its field (never of a person field), the groups known and once each, at least one with edit or manage, names unique. 18 broken variants each in the self-tests. |
| 3 | §6.4: the server checks the same at package import. | The importer writes a form through `InitiativeFormService`, with the checks of its endpoints, against the sections as they are here. A section kept as a local edit that no longer fits makes the import fail as a package problem (400 `invalid_package`: *initiative_form:…: fields: strategic_advantages: its section Value doesn't apply to initiatives.*); overwriting the section lets it through. The dry run can't tell beforehand. A field a package moves to another section must still fit the forms asking for it (409 `used_by_initiative_form`, as the endpoint). An import unarchives a form it brings, as every entity. The export carries the live forms that aren't archived, `availableTo` only when it has groups. |
| 4 | §6.8 / part 1 #10: `core` adopts the migration's *General initiative* by name. | A live form that isn't archived and has no key, by its name ignoring case. Entities adopted in a dry run now resolve within it, so the adopted form compares by the keys of the statuses and the group adopted with it: *unchanged*, not a conflict. `core`'s form is exactly the migration's (intro, attachments, order 10, *Members* at edit, *Submitted*); `core`'s description stays as it was. |
| 5 | §6.8: *Initiatives: Create* and *Manage* for the innovation team. | *Manage* (which includes *Create*) for *Innovation team*, and *Create* for *Review board* and *Compliance* too (decision #8): on an installation that had 1.2.0, the upgrade's migration granted exactly these, so the groups import unchanged. |
| 6 | §6.8: the section *Triage* and its fields. | Fields labelled *Triage outcome* and *Triage feedback*; the outcome's option ids `becomes_idea`, `becomes_project`, `kept_as_note`, `declined`, `duplicate`, `needs_information`; the section's order 120, after *Ambition*. `idea_source`'s new option `initiative` sits before *Other*. |
| 7 | §6.8: the view *Initiatives to triage* with the columns form, submitted by, days in status. | Key, title, status, form, submitted by (`owner`), submitted on (`created_at`, the order) and days in status. |
| 8 | §6.8: the intro with the guiding questions of p. 33. | Five of doc 04 §2.4's six; the sixth (balancing quick wins, strategic investments and experiments) is the portfolio's, not a submitter's. The description isn't required (the sketch of §6.3 has no asterisk); the form's order is 20, after *General initiative*. |
| 9 | §6.4: the editor, like the project templates'. | `views/admin/InitiativeFormsView.vue` (the list: synced rows, live, with the counts of `GET /api/v1/config/initiative-forms`) and `views/admin/forms/InitiativeFormEditView.vue` with its rules in `initiativeForm.ts`. The editor reads the form through `GET …/initiative-forms/{id}`, exactly as stored, and which sections groups restrict through `GET /api/v1/config/sections` (`section_groups` is the server's); offline it edits nothing. The intro is a text area with a live Markdown preview and a character count; a person field can't be preset; a chosen field that no longer fits shows why. Icon `pi-clipboard`. |
| 10 | §6.4: a refused section change names the forms. | In *Sections & Fields*, the section dialog names them for a level, groups or *applies to* the forms can't follow; the field dialog for a field moved to a section that doesn't fit. |
| 11 | – | The package page's dry run groups initiative forms (and report types, which it lacked) under their names. |
## Deviations – P12 part 2c

As built, step 9 of §10 (the conversion into an idea, a project or a note, *Set on conversion*, MCP `convert_item`), with
decisions #9, #10 and #13 as confirmed. Where it differs from the plan, or adds to it:

| # | Plan | As built |
|---|---|---|
| 1 | §6.7, §6.9: `statuses.on_convert`, at most one per type. | Not on project statuses (projects aren't converted): the endpoint (400 on `onConvert`), both package checkers. Setting it takes it from the type's other status – in the admin and by a package import – instead of refusing. An archived status can't be given it (409 `status_archived`); an archived one that has it isn't moved to. Left out of an update, it stays. The Statuses list tags it *Set on conversion*; the dialog's switch is offered on ideas, leads and initiatives. |
| 2 | §6.9: the migration sets it on *Selected*, *Won* (and *Accepted*). | Migration `OnConvert`, hand-written `FlagStatuses`: the live status with `core`'s key (`status:idea.selected`, `status:lead.won`, `status:initiative.accepted`, renamed or not), else the first live, not archived one of that name, ignoring case and spaces around it – as the lookup by name did. The changed rows get new seqs from the counter (their rev stays), so every device receives the flag. Part 1's `InitiativeUpgradeTests` now expect *Accepted* once more with a later seq. |
| 3 | §6.4: packages carry `onConvert`. | Written only where set, so every other status's form and hash stay as they were (as `forMilestones`). `core` 1.4.0 (version kept) sets it on *Selected*, *Won* and *Accepted*. |
| 4 | §6.5, §6.7: converting an initiative needs *Initiatives: Manage*. | `ItemsTable` refuses the insert with an initiative as origin without it (`missing_right`) – checked only for an origin the user can read, so an unreadable one stays `validation_failed` and the refusal tells nothing about it. Origins: `ItemsTable.ConvertsTo` (ideas and leads → projects, initiatives → ideas, projects, notes). |
| 5 | §6.7: one conversion per initiative, refused on the device and the server. | The device and MCP refuse a second one (as for ideas and leads). The sync still takes one pushed by a second device that converted offline at the same time, as for ideas and leads; `convertedToItemId` then names the later one. |
| 6 | §6.7: the note lists the submitted values. | The values of the initiative's form fields, in the form's order (presets too): fields of *Normal* sections no group restricts (§6.4), so the note, shared as the initiative, shows nothing its readers couldn't see there. Values of other sections (*Triage*) are not listed. Options by their labels (no points), *Yes* / *No*, persons by name, dates and numbers in the browser's format (MCP: `1 Dec 2026`, grouped numbers); a value of several lines is indented under its list item; Markdown images are copied and their links rewritten (the copies without a section). The note also takes the colour and the cover image, as every target. |
| 7 | §6.10: `ConvertDialog.vue` with a target type; `convertItem`. | `convertItem(repo, id, statuses, { to, title, statusId, templateId, startDate, allows })` checks the target's *Create* and *Initiatives: Manage* when given the session's `allows`; `convertToProject` stays as a wrapper (its answer keeps `project`); `convertedProject` became `convertedItem`. `itemTypes[type].convertsTo` lists the targets instead of `convertible`. The header button stays *Convert to project* on ideas and leads; on initiatives it is *Convert…* and the dialog *Convert initiative*, with the target first (only types the user may create), its status (none for notes) and what comes along. |
| 8 | §6.7: the chain *from idea I-43, from initiative IN-12*. | The Overview's *Origin* fact now shows on every item with an origin (before: projects only), as *idea I-43 …, from initiative IN-12 …*, at most five steps; an origin not on the device reads *Restricted* and ends the chain. |
| 9 | §6.2: the list's *converted to* column. | As part 1 built it, from the server's `convertedToItemId`: a conversion not synced yet shows there after its sync (the header's *Converted to* shows at once). |
| 10 | §6.7: `convert_item(item, to, template?, status?)`. | It also takes `title` and `startDate`. It is listed for a write token with one of *Ideas*, *Projects* or *Notes: Create* (`ToolSpec.RequiresOneOf`); the call checks its target's right and, for an initiative, *Initiatives: Manage* (`missing_right`). `already_converted` names the item under `item` (`convert_to_project` keeps `project`); `convert_to_project` takes initiatives too. `list_config`'s statuses show `onConvert`. As before, MCP copies the cover and attachments, not the description's embedded images. |
| 11 | §6.7: History *Created idea I-43 from initiative IN-12*. | P2's headline already names the origin's type and key (*Created idea I-43 from initiative IN-12 Invoice recognition*): no change, a test. |
## Deviations – P12 part 2b

As built, step 8 of §10 (submitting: the button, the chooser, the page, the drafts; the daily limit is part 1's). Where
it differs from the plan, or adds to it:

| # | Plan | As built |
|---|---|---|
| 1 | §6.3: the button in the top bar, at the top of *My work*, on the *Initiatives* list, as the shortcut. | `views/initiatives/SubmitInitiativeButton.vue`, shown with *Initiatives: Create* (admins: always) and at least one form available, live: the top bar's (outlined, before the sync indicator; below 600 px the icon alone, named *Submit an initiative*), *My work*'s header, the list's in place of *New*. The shortcut *Submit an initiative* (`/initiatives?new=1`) sits between *My work* and *Maps*; the list's button answers it once the forms are read (`createRequest.ts` now takes every list), and says why when the user may not submit or no form is offered. `/initiatives/new` leads there too. |
| 2 | §6.3: several forms – a chooser with the first line of their intro. | A dialog listing the forms as links: the name, then the intro's first line as plain text (Markdown's marks and link targets left out). |
| 3 | §6.3: the page. | `/initiatives/new/<form>` is built on `EditingPage` (the whole window, the drawer as a rail, *Back*/*Cancel*/*Submit* with Ctrl/⌘ S, leaving with changes asks), not on the report editor's `MarkdownEditor` page: the form scrolls in it – the intro, the title, the description in the inline Markdown editor (`MarkdownEditor` exposes `current()`, the visual editor's last keystrokes), the fields under their sections' names (the order of their first field in the form), *Attachments*, then *Goes to:* with a second *Submit*. Fields go through `FieldEditor`'s new `form` mode (texts, numbers, dates and date-times as plain inputs, yes/no as two buttons, choices, ratings and persons as on the item; every change kept, checked at the end); a Markdown field is an inline Markdown editor too. Required ones carry * (*(required)* for screen readers); help texts show under the fields. *Back* names the page the form was opened from and returns there (else the initiatives). |
| 4 | §6.3: *Goes to:* the groups the form shares with. | By the names the device knows, those with *manage* or *edit* first, then by name; a group the device doesn't know is *a team* (*another team* beside known ones, *2 teams*). |
| 5 | §6.3: *Submit* names the required fields missing. | `submissionErrors` marks each field under it; *Not submitted. Missing: …* (or the first value refused) stays at the end of the form until the next try, and a toast says it too. Texts are trimmed as their inline editors do. |
| 6 | §6.3: a crash-safe draft per form, as for reports. | `new:initiatives:<form>:<id>` (`local/initiatives.ts`: `initiativeDraftKey`, `initiativeDrafts`), written 800 ms after a change, the files held with it (`files.heldSink`); opening the form offers the newest (*Your draft from … is back.* · *Discard*). The fields' own defaults alone are no draft. As in the report editor, *Cancel* or leaving with changes asks, and confirming drops the draft; it goes with the submission too. |
| 7 | §6.3: attachments if the form allows them. | *Attach a file* adds them to a list (name, size, *Remove*), held on this device until submitted, offline too; a file the description's editor attaches is one of them. Where the form takes none, the list isn't there and the editors refuse attachments (*… takes no attachments.*); images in the texts stay allowed. |
| 8 | §6.3: afterwards *Submitted. The Innovation team will look at it.*; the key reads *pending* until the first sync. | *Submitted. Innovation team will look at it.* (the group names as in #4, without an article), a dismissible banner on the initiative's page until dismissed or left – once, not in the URL. The key is the app's pending key, `IN-…`, beside the header's *Not synced yet*. The confirmation is `useNotify().saved()`: offline it says it was saved on this device. |
| 9 | – | **A submission the server refuses at the push** (the daily limit, the form archived or no longer available meanwhile) comes back as a draft of its form, as `keepRefusedReport` does for reports (`keepRefusedInitiative`, from `applyResults`): the title, the description, the values of its fields as the device had them, its files held again, and the reason – for a refusal of `validation_failed` its first field error (*The form … is archived.*), not *One or more fields are invalid.* The toast says *Initiative not submitted: … It is kept as a draft on this device.* A draft of a form no longer offered stays on the device (swept after 30 days), but the page only says the form isn't offered. |
| 10 | §6.3: the submission assigns *Submitter* to the user's person. | Also when the person's row isn't on the device yet – a user without data has none there (the device keeps the persons its data names, docs/18); the person is the session's, which the server knows, and the reconcile brings the row once the pull names it. Part 1 assigned only a person on the device, so a first submitter never had the role. A person the device knows was deleted isn't assigned. |
| 11 | §6.3: the submitter finds it in *My work → My items* under *Submitter*. | Grouped so; on the user's own item the line says *your initiative* (*your project*, …) instead of the role's *report access*: its owner has more than any role gives (§6.5). |
| 12 | §6.2: *Request from submitter…* | Works as built (the role receives requests; the dialog preselects the submitter), checked by a test. |

## Deviations – P12 end to end

The scenario of §6.11, as built in `e2e/initiative-flow.spec.ts` with the configuration the stack seeds on its first
start (`innovation-ai` 1.3.0's form, groups, *Triage* section and view, no form or group of its own): a user whose only
right is *Initiatives: Create* submits the *AI use case proposal* offline (the preset *Source of the idea* not asked, the
red not-synced note); a member of *Innovation team*, added through the admin API, sees it arrive live in *Initiatives to
triage*, sets *In review*, writes the triage outcome and feedback, converts it into an idea – the values, the preset
too, in its *Use case profile* and *Value*; the initiative *Accepted*, *Converted to I-…*, out of the view. The submitter
sees status and feedback live, gets neither the status nor the Triage section to edit (and the server refuses both from
his device), and follows the idea through *Submitter* (report access, in *My work → My items*); a *Review board* member
reads it only; a colleague of an unrelated group never receives it. axe checks the submission page, the view, the
initiative with its Triage section (the triager's and the submitter's) and the convert dialog. The view's filter, the
Triage section's rights, the carried role and the labels were as planned. It found:

| # | Plan | As built |
|---|---|---|
| 1 | §6.3: afterwards *Submitted. The Innovation team will look at it.* | The banner named every group of the form's *Goes to*, the review board's read share too (*Innovation team and Review board will look at it.*). It names those with *edit* or *manage* now (`triageShares` in `views/initiatives/submit.ts`; every group on a form without one); *Goes to:* still lists them all. |
| 2 | §6.3, §6.8: the form's *Strategic advantages* and *Exceptional risks* (multiselects). | Submitting with one of them filled failed on the device (*Not submitted. … could not be cloned*, IndexedDB's DataCloneError): the page keeps its values – and the forms, with their presets – in Vue's state, whose lists are proxies. `submitInitiative` writes plain copies of the asked and preset values (`plainJson`, `local/outbox.ts`). |
| 3 | §6.8: the shared view *Initiatives to triage*. | Choosing it worked, but the list forgot it once left: an item list remembers its state (`user_settings` `list:<type>`), and that write failed silently whenever a filter held a list – a status filter, as this view has – for the same reason. *Save as new view…* and *Update* with such a filter failed alike (*View not saved*). The remembered state and a view's definition are written as plain copies (`useLocalTable`, `savedViews.definitionOf`). |

Unit tests for each: `views/initiatives/submit.test.ts`, `local/initiatives.test.ts`, `composables/useLocalTable.test.ts`,
`local/savedViews.test.ts`.
