# PGPM – Functional Overview

> Status: v0.4 (2026-11-29) – includes the decisions of 2026-11-26, 2026-11-28 and 2026-11-29 (§18), the
> innovation-method recommendations R1–R8 of [04-innovation-methodology.md](04-innovation-methodology.md), the
> packages of the 1.x roadmap as built ([09-roadmap-1.x.md](09-roadmap-1.x.md), plans 08 and 10–19), and its second
> round as built ([20](20-initiatives-reporting-roles.md): *Report on*, menus by access, initiatives – §4.11, §3, §19),
> and apps with the AI under them as built ([25](25-apps.md): §20, §21)
> Related: [02-data-model.md](02-data-model.md) · [03-implementation-reference.md](03-implementation-reference.md) · [05-build-plan.md](05-build-plan.md)

## 1. Purpose

PGPM (Philipp Global Project Manager) is a single place to capture everything that
might become or already is work: **Notes**, **Ideas**, **Leads** and **Projects**,
and the **Initiatives** anyone in the organisation submits with a form (§19).
Its main use is tracking **innovation projects** – from the first idea through
assessment, prioritization, prototype and MVP to operation (doc 04). All items
can be laid out and connected on infinite-canvas **Maps**, which are the heart of
the application. The app is an offline-first PWA: everything except a few
explicitly online features works without a network connection; while online,
changes reach all other connected users live.

### Design principles

1. **Maps first.** Maps are the primary way to look at and arrange work. Tables
   and detail pages are the precise way to edit it.
2. **One object, many views.** A project placed three times on two maps is the
   same project. Changing its color, title or status anywhere changes it
   everywhere.
3. **Offline by default, live when online.** The UI reads from and writes to a
   local database. Online, a live connection spreads changes within about a
   second; offline, changes are queued and synced later, and a red note says so
   while they wait (§14.3). A device stores only what its user may see: every
   confidentiality level, but only on the devices of users cleared for it
   (offline there too, §6.3), and of the people directory only the persons of
   the user's data (§16).
4. **Shared by groups.** Every item and map is shared with groups (read, edit or
   manage; items also *report*). A person assigned to an item with a role can
   get access through that role (§4.2). Admins see everything.
5. **Method built in, not hard-wired.** The innovation method (statuses, assessment
   fields, scores, gates, checklists, matrix) is delivered as a configuration
   package on top of generic features – it can be changed or replaced.
6. **Configurable, not programmable.** Statuses, fields, scores, sections and
   templates are configured in the admin UI. There is no scripting of the
   items themselves; **apps** (§20) are small programs that show the user's
   data, run in a sandbox and only propose changes.
7. **Proven building blocks.** UI, auth, rights, MCP tokens come from PNMTD,
   Microsoft SSO from GGITSV, offline sync from PLM (doc 03).

## 2. Glossary

| Term | Meaning |
|---|---|
| **Item** | Collective term for Note, Idea, Lead, Project and Initiative. |
| **Initiative** | A proposal anyone may submit with an initiative form – a problem worth solving, an idea for a use case. A triage team gives it a status and converts the promising ones into an idea, a project or a note (§19). |
| **Initiative form** | What a submitter fills in, set up by an administrator: an intro, the labels of title and description, the fields it asks, requires or presets (only of *Normal* sections without groups), the groups it goes to and is available to, the status it starts with (§19.3). |
| **Submitter** | The role of the person who submitted an initiative: it grants *report* and receives requests, and a conversion carries it along (§19.4). |
| **Set on conversion** | The status a converted idea, lead or initiative moves to, one per type (seeded *Selected*, *Won*, *Accepted*; §5). |
| **Owner** | The user who created an item or map (transferable). Always has *manage* access. |
| **Share** | Grants a group *read*, *report*, *edit* or *manage* access to an item, or *read*, *edit* or *manage* to a map. |
| **Report access** | The access level between *read* and *edit*: read, write status reports – *Report on*, which can also complete a project's milestones and meet their criteria (§4.11) –, fill out a project's milestones (§11), fill out sections requested from one (§4.2). |
| **Person** | An entry in the people directory (full name, e-mail). Synced from Microsoft Entra ID (whole tenant) or created manually. Every user has a person. A device holds only the persons of its user's data (§16). |
| **Role** | The role of a person assigned to an item: a configured role (*Project owner*, *Submitter*, *Sponsor* …) or free text. A configured role can grant access to the item (§4.6). |
| **User** | Someone who can log in. |
| **Group** | A set of users. Shares, rights and section visibility are granted to groups; a group's **clearance** says which confidentiality levels its members see. |
| **Status** | Configurable lifecycle state of an idea, lead, project or initiative (e.g. *Assessed*, *Won*, *Prototype / PoC*, *Submitted*). |
| **Status line** | One line of free text on a project saying where it stands, with who wrote it when (§10.1). |
| **Section / Field** | A configurable attribute (field) of ideas, projects and/or initiatives, grouped in a section. |
| **Confidentiality level** | *Normal*, *Confidential* or *Strictly confidential*: every section has one; a user sees the section only if one of their groups is cleared for it (§6.3). |
| **Field comment** | One line of text beside a field's value, where an administrator switched comments on for the field (§6.4). |
| **Form request** | A request to a person on an item to fill out one section; each submission is a revision in the History (§6.5). |
| **Status report** | A report on an idea, lead or project: a type (e.g. *Delay*), title, short and long description, and when it happened (§4.11). |
| the **Dashboard** | Everyone's page of their requests, items and recent reports; the landing page of users who create nothing – submitting initiatives doesn't count (§4.12). |
| **Rating** | A field type: score 0–5 (or *n/a*). |
| **Score** | A computed, read-only field (sum, average, product … of other fields), e.g. the feasibility index. |
| **Template** | A blueprint for new projects: allowed statuses, sections, default values, default shares, milestones and gates. |
| **Milestone** | A dated goal within a project with a *Definition of Done* (DoD) checklist; a status report can complete it (§11). |
| **Gate** | A milestone that ends with a recorded decision: go, no-go, iterate, pivot or park. |
| **Link** | A typed relation between two items: *contributes to*, *is learning of*, *depends on*, *related*. |
| **Ambition** | A project (template *AI ambition*) that ideas and projects contribute to. |
| **Map** | An infinite canvas (kind *canvas*) or a value-driven portfolio chart (kind *matrix*). |
| **Map element** | Anything on a canvas: item card, milestone/gate, timeline, person card, shape, line, text, image, video. |
| **Layer** | A named, orderable level of a map; elements live on a layer and are z-ordered within it. |
| **Saved view** | A stored search/filter/sort/column setup of a list; personal or shared. |
| **App** | A small program in JavaScript, written by hand or by the AI in a chat, that shows the viewer's own data as KPIs, charts, tables and inputs; personal until shared; runs in a sandbox in the browser (§20). |
| **Sync conflict** | A local change that couldn't be applied because someone else changed the same field meanwhile; the user decides. |
| **Trash** | Deleted items and maps; they can be restored. |

## 3. Navigation

Left sidebar (layout and look copied from PNMTD: collapsible groups, folds to an
icon rail, overlay on phones). A *Work* entry is shown when the user may create
there or when it holds something for them; the *Administration* entries by
right; empty groups disappear.

- **Work**
  1. **Dashboard** – everyone's landing page: the welcome box, submitting an
     initiative, the user's requests, items, milestones due and recent reports
     (§4.12); a badge counts the open requests for them – always
  2. **Initiatives** – the initiatives the user can read (§19) – with
     *Initiatives: Create*, or an initiative on the device
  3. **Maps** – maps the user can see (tabs: Maps · Templates) → map – with
     *Maps: Create*, or a map that is not a template
  4. **Apps** – one's apps and those shared with one (§20) – with *Apps:
     Create*, or an app on the device
  5. **Projects**
  6. **Leads**
  7. **Ideas**
  8. **Notes** – 5–8: each with its type's *Create* right, or one of its items on
     the device
  9. **Reports** – status reports on all items the user can read (§4.11) – with
     an idea, lead or project on the device
  10. **Trash** – with any *Create* right, or *manage* on an item or map
- **Directory**
  11. **Persons** – with *Persons: View* (§16)
- **Administration** (folded by default; admins / users with the respective rights)
  - Users · Groups & Rights · MCP · AI (*AI: View*, §21)
  - Settings (the Dashboard's welcome box and initiative box, the logo and its
    second line, §4.12)
  - Statuses (tabs: Statuses · Assignment roles · Report types) · Sections & Fields ·
    Project Templates · Initiative forms (§19.3) · Configuration packages
  - Microsoft integration (SSO + directory sync settings, last sync result, *Run now*)
  - Audit log · System (sync clients, live connections, storage, version)

**Entries by access**: what the device holds decides, from the local data, live
and offline – an entry appears with the first readable item of its kind and goes
with the last. During the very first sync the rights decide alone, and the
other entries fill in as the rows arrive. The pages stay reachable (bookmarks,
links in reports): a list whose entry is hidden says *Nothing of this kind is
shared with you.* A project owner who only reports sees *Dashboard, Projects,
Reports, Persons*; a user who may only submit initiatives *the Dashboard,
Initiatives, Persons* – and the *Trash* once they own one, which they may
delete.

Controls that would lead nowhere are **hidden, not disabled**: the item's and
the map's *Share* below *manage* (§4.4), *Add to map…* without *Maps: Create*
or a canvas the user may edit, the maps' *Templates* tab without *Maps:
Create* (§12.1), a list's selection and bulk actions without *edit* on one of
its items (§4.3).

The landing page is the *Dashboard*, for everyone (doc 21 decision #1; before,
users with a *Create* right landed on *Maps*). `/dashboard` is gone without a
redirect.

The drawer's corner shows PGPM's mark and name, or the **own logo** an admin
uploaded (*Administration → Settings → Branding*), with an optional **second
line** under it (at most 40 characters, made smaller to fit one line, then cut
with … and shown whole in a tooltip). The sign-in page shows the same, before
the sign-in. The drawer's foot names the version, links the repository
(*GitHub*, https://github.com/muqiuq/pgpm) and says *Created by Philipp
Albrecht* (https://uisa.ch); both open a new tab. In the rail an ⓘ button
shows them.

Top bar: global search (`Ctrl/Cmd + K`, searches all item types, status reports
and the persons on the device offline; online a last entry *Search the directory
for "…"*; persons and that entry only with *Persons: View*), **Submit an initiative** (§19.2; for users who may submit and have a
form; the icon alone on phones), **sync indicator** (live / syncing / offline /
pending changes / conflicts, and a big red note while changes don't get through,
§14.3), theme toggle (light/dark/system), user menu (account incl. *Default
sharing*, security incl. own MCP tokens, install app, logout).

The installed app's shortcuts are the same for everyone: the *Dashboard*, *Submit an
initiative*, *Maps* (§14.1).

## 4. Common behaviour of all items

### 4.1 Common attributes

| Attribute | Notes |
|---|---|
| Title | Required. The only required attribute for every type. |
| Description | Rich text (Markdown, WYSIWYG editor); labelled *Content* for notes. |
| Color | Palette (12 preset colors + custom hex). Card color on maps, accent in tables. |
| Image | Optional cover image (upload or paste). Shown on map cards and in the detail header. |
| Key | Running number per type assigned by the server (`N-12`, `I-42`, `L-7`, `P-0042`, `IN-12`: a prefix of one or two letters); "pending" for items created offline until the first sync. |
| Owner | User who created the item; can be transferred by someone with *manage* access. |
| Sharing | Groups with *read* / *report* / *edit* / *manage* access (§4.2). |
| Status | Ideas, leads, projects and initiatives (§5). Notes have no status. |
| Assigned persons | Zero or more persons, each with an optional role: a configured role (*Responsible*, *Contact*, *Contributor*, *Project owner*, *Submitter*, and with the innovation package *Innovation team*, *Review board*, *Domain expert*, *Delivery team*, *Sponsor*, *Data owner*, *AI champion*) or free text. A configured role can grant access (§4.6). |
| Attachments | Zero or more documents. |
| Links | Typed relations to other items (§4.7). |
| Status reports | Ideas, leads and projects (§4.11); not notes and initiatives. |
| Origin | What the item was converted from: a project's idea, lead or initiative, an idea's or a note's initiative (§8, §9, §19.6). The Overview shows the chain (§4.4). |
| Created / modified | Who and when; maintained automatically. |

### 4.2 Sharing and access

Access to an item is decided **per item**:

| Access | Allows |
|---|---|
| **Read** | see the item and everything below it that the user's groups and clearance allow (fields, milestones, attachments, links, reports); place it on maps one can edit |
| **Report** | + write status reports (§4.11), fill out a project's milestones – their status, the DoD criteria and notes (§11) –, fill out sections requested from one (§6.5); nothing else can be changed |
| **Edit** | + change fields, status and status line, assign persons, attach files, edit milestones, gates and DoD, add links, request sections |
| **Manage** | + change sharing, transfer ownership, delete and restore |

- **Admins** have *manage* access to everything.
- The **owner** has *manage* access.
- Everybody else gets access through **shares** and **roles**:
  - an item is shared with one or more groups, each with *read*, *report*,
    *edit* or *manage*;
  - a person assigned to the item with a configured role that **grants access**
    gives their user that role's level (seeded: *Project owner* and *Submitter*
    → *report*; §4.6);
  - a user's access is the highest level of their groups' shares and their
    roles on the item.
- An item without shares and without granting roles is **private** (owner and
  admins only).
- Users with *read* or *report* access see the item read-only; with *report*
  the header says *You can read this item and report on it*.
- **Groups are picked by searching** (name and description, accents ignored;
  offline over the groups on the device): the user's own groups first, then
  the groups they shared with recently, then by name. Access lists show only
  the groups that have access, each with its level and a remove button – the
  same in the create dialogs, the *Share* dialog, template default shares, new
  maps and the section dialog.
- **New items**: the *Share with* field of the create dialog is preselected and
  can be changed before saving (works offline). The preselection is the first of:
  1. for projects from a template, the template's default shares;
  2. the user's **default sharing** (*Account → Default sharing*);
  3. the creator's groups an admin marked **Preselect for new items**, at
     *edit* (seeded: *Members*, *Innovation team*);
  4. nothing: the item is private, and the dialog says *Only you and admins will
     see it* before saving.

  The dialog names where its preselection comes from. A new initiative has no
  dialog: it gets exactly the shares of its form (*Goes to*, §19.2).
- **Changing sharing** later needs *manage* access and a connection. The *Share*
  dialog says how many people have access now (*About 140 people have access*)
  and lists **Access through roles** (person, role, level) read-only; the
  persons panel changes those.
- Losing access removes the item (and everything below it) from the user's device
  immediately when live, otherwise at the next sync.
- **Sections** can restrict visibility and editability of their fields further
  (§6.1), and have a confidentiality level (§6.3). Hidden fields never reach the
  device of users who may not see them.
- Maps are shared the same way (§12.1), with *read*, *edit* or *manage* (maps
  have nothing to report). Map access and item access are independent: a card
  of an item the user may not read is shown as a grey *restricted* placeholder
  without title.

### 4.3 List page (table)

One list page per item type with:

- **Search**: full-text over key, title, description, text fields, field
  comments and (projects) the status line.
- **Filter**: per column; at least status, assigned person, owner, color,
  created/modified date ranges, "assigned to me", "shared with group …" (groups
  picked by searching, §4.2), overdue (status aging, §5). Ideas, projects and
  initiatives additionally filter on dynamic fields (text contains,
  number/rating/score range, date range, select in, boolean).
- **Sort**: click on column header, multi-column with Shift.
- **Column chooser**: show/hide/reorder columns; every visible dynamic field and
  score can be a column, and so can the comment of a field with comments
  (*\<field\> – comment*, §6.4); *days in status* column; projects: *Status line*
  and *Status line updated*; ideas, leads and projects: *Last report* (date and
  type) and *Attention reports (30 days)* (§4.11).
- **Saved views**: the current search/filter/sort/columns can be saved as a named
  view – personal, or shared with everybody (needs *Configuration: Manage*). A view
  selector sits next to the search box. Seeded examples: *Review board agenda*,
  *AI system inventory*, *Running experiments*, *Learnings*, *Initiatives to
  triage* (doc 04 §4.2; §19.7).
- The last used state per list is remembered per user.
- **Actions**: *New* (on initiatives *Submit an initiative*, §19.2), open detail
  (click row), bulk actions (assign person, change status, change color, add to
  map, delete). The selection column and the bulk actions show only when the
  user may edit at least one item of the type on the device.

All data is local, so search/filter/sort run client-side, instantly and offline.

### 4.4 Detail page

- Header line (PNMTD style): breadcrumbs, type icon, key, title, status badge
  (with *overdue* marker), owner, **Share** button (with *manage* only; below it
  the Overview's *Shared with* line says who has access); actions on the right –
  **Convert to project** on ideas and leads (§8, §9), **Convert…** on initiatives
  (§19.6) –, destructive actions in the ⋯ menu. An initiative's header names its
  form as a tag; a converted item's says *Converted to I-43*.
- Tabs (linkable, e.g. `/projects/:id/milestones`): **Overview** (a project's
  status line box (§10.1), the latest report (§4.11), fields by section,
  description, color, image, persons, attachments), **Reports** (ideas, leads,
  projects, §4.11), **Milestones** (projects), **Links**, **Maps** (where the
  item is placed; "add to map…"), **History** (only with the right *History:
  View*, §4.8).
- **Report on this project** (*idea*, *lead*) on the Overview, beside the latest
  report, for everyone who may write reports: the primary button for users with
  *report* access only, a text button for editors and managers. It opens the
  report editor; *Back* returns to the Overview (§4.11). On a project without a
  status line a report-only user sees *No status line yet* with this button, as
  a report can set the line. The map's side panel has the button too.
- **Origin**: an item converted from another shows the chain among its facts,
  nearest first – *idea I-43 …, from initiative IN-12 …* (at most five steps; one
  not on the device reads *Restricted* and ends the chain) – and the source
  shows *Converted to*.
- **Inline editing** (PNMTD pattern): a field shows its value; click → editor with
  Save/Discard, Enter saves, Esc discards. A saved field is written to the local
  database immediately (works offline) and synced.
- Ratings are edited with one click on 0–5 (or *n/a*); scores update live.
- The description is Markdown and shown rendered; *Edit* opens the full-window
  **Markdown editor** with a *Visual* (WYSIWYG) and a *Markdown* (source) mode
  (§4.10).
- *New …* opens a small dialog (title, *Share with*; template for projects) and
  then lands on the detail page.
- Users with *read* or *report* access see everything read-only; a section
  requested from them is editable until they submit it (§6.5).

### 4.5 Attachments

- Upload via file picker, drag & drop, or paste; multiple files at once.
- Name, size, type, uploader, date; image and PDF preview in the browser.
- Download, rename, delete.
- Offline: metadata syncs like any other data. File contents are uploaded when
  online (queued while offline, shown as "pending upload") and downloaded on
  demand; downloaded files are cached for offline use (up to 200 MB, oldest first
  evicted). Cover images and images placed on maps are always downloaded, so
  cards and maps look complete offline.
- Max file size 25 MB for attachments and 2 MB for images (configurable);
  executable file types are blocked. Images are prepared in the browser before
  upload (as in PNMTD): photos lose their metadata, images over 2 MB are
  recompressed and scaled to max. 3,840 px – the user is told and can attach the
  original instead.
- The files of a status report belong to the report: they are listed with it,
  not among the item's attachments (§4.11). Images pasted into a Markdown field
  are visible only with the field's section (§6.3).

### 4.6 Person assignment

- Pick persons with type-ahead search (name, e-mail, department): the persons on
  the device first; online a second block **From the directory** searches the
  whole directory on the server (§16) – for every user, from two characters, at
  most 30 hits. A person picked from there is stored on
  the device at once, so the name shows offline too.
- **Offline** only persons already on the device can be picked. The picker says
  so as soon as it opens (*Offline: only people already on this device can be
  picked. The whole directory is searchable when you're online.*), and a search
  without results says *Not on this device. Connect to search the whole
  directory.*
- Each assignment can carry a role: a **configured role** (*Administration →
  Statuses → Assignment roles*) or free text (*Other: …*). Typed text that is a
  configured role's name is that role. A person can be assigned once per item.
- **Roles that grant access**: a configured role can grant *read*, *report*,
  *edit* or *manage* on the item (*Grants access*, default *None*; seeded:
  *Project owner* → *report*, and *Submitter* → *report*, which the submission
  of an initiative assigns to the submitter's person, §19.4). The persons panel
  shows the level after the role.
  - Assigning, changing or removing a role that grants *read* or *report* needs
    *edit* on the item; one that grants *edit* or *manage* needs *manage*. The
    device checks this before offering a role, the server again at the push; a
    refused change is rolled back with the usual notice.
  - The access goes to the person's user. A directory person without an account
    gets it at their first Microsoft sign-in; until then the panel says *No
    account yet: access at first sign-in*.
  - Only assignments on the item grant access, not those on its milestones.
  - Changing what a role grants, or a person's link to a user, resets the
    devices of the users concerned.
- "Assigned to me" works via person linked to the current user.

### 4.7 Links between items

| Relation | Typical use |
|---|---|
| **contributes to** | idea or project → ambition (doc 04 R7) |
| **is learning of** | note → project or idea ("lessons learned", shared systematically) |
| **depends on** | project → project |
| **related** | anything ↔ anything |

- Added on the *Links* tab (needs *edit* on the source item and *read* on the
  target). Shown on both sides; a link to an item the user can't read is shown
  as *restricted*.
- The *Links* tab of an ambition lists all contributing items grouped by status –
  a simple funnel.
- The seeded saved view *Learnings* lists notes with an *is learning of* link.
- On canvas maps, *Show links* draws links between placed cards as dashed
  connectors (§12.3).

### 4.8 History

Every change (field and comment old → new, status, status line, sharing,
assignment, attachment, milestone, gate decision, DoD, link, report, request) is
recorded on the server with user, source (UI, MCP, directory sync, restore,
system) and timestamp. Sync conflicts and how they were resolved are recorded
too. The **History** tab shows it as a diary of the item:

- **Who sees it**: users with the right **History: View** (§15.3), for the items
  they can read, filtered by their groups and clearance like everything else;
  the right never shows more. Without it the item has no *History* tab. The
  overview's *Created … by* and *Changed … by* lines, a report's *edited* mark
  and a request's state stay: they are states, not the History.
- **One entry per operation**: everything one action did – a create dialog with
  its shares, sections and milestones, a conversion, a restore, a conflict
  resolution – is one entry with a headline (*Created project P-0042 from
  template AI use case*, with counts) and *Show details*. Edits of the same field
  by the same person within 10 minutes are shown as one line (*3 changes*).
- **Words, not ids**: *Feasibility › We have access to the data 2 → 4*, *Status
  Preparing test → Prototype / PoC (after 12 days)*, option labels, person and
  group names, *a restricted item* for a link target the user can't read. Names
  are the current ones, marked *archived* or *deleted*. Markdown and long texts
  show *changed* with *Show changes* (a diff). A milestone completed or a
  criterion met by a status report says *(by report)* (§4.11); a conversion's
  headline names its origin (*Created idea I-43 from initiative IN-12 …*).
- **Time**: entries are grouped by day (*Today*, *Yesterday*, *Thursday, 26
  November 2026*), each with its time (the relative time and the full timestamp
  in the tooltip); changes made offline add *made offline at 08:40, synced at
  09:05*; a gate decision after its due date says *3 days late*.
- **Filters** by what (content, status, fields, persons, milestones and gates,
  files, links, sharing, conflicts, requests, reports), by who and by period
  (*From*, *To*); a deep link keeps them (`…/history?what=status`).
- A **timeline strip** above the list shows status changes, gate decisions and
  milestones done, from the item's creation to today; a click jumps to the entry.
- **Restore this value** on a field value's line writes the old value back as a
  normal change (itself a line in the History), for users who may edit the
  field; when the field changed after the entry, it asks first. Form requests
  add their revisions: *Show revision*, *Compare with …* (§6.5).

The History tab needs a connection; offline it shows only the local changes not
yet synced, in the same words. AI assistants read it through MCP's
`get_history`, with the same right (§15.4).

### 4.9 Delete, trash and restore

- Deleting an item (needs *manage*) moves it to the **Trash** together with
  everything that belongs to it (fields, milestones, attachments, assignments,
  links, reports, requests, its cards on all maps).
- *Work → Trash* lists deleted items and maps the user may manage (admins: all;
  a role granting *manage* on the item counts, as its share would), with who
  deleted them and when.
- **Restore** brings the item back with everything that was deleted with it,
  including its cards on maps that still exist. Restoring needs a connection.
- Admins can **delete permanently** (single entries, or everything deleted before
  a chosen date). There is no automatic purge.

### 4.10 Rich text (Markdown)

Descriptions, note content, milestone descriptions, fields of type *Markdown*
and the long description of status reports use PNMTD's Markdown editor and
renderer:

- **Dialect**: GitHub Flavored Markdown (tables, task lists, strikethrough,
  autolinks), fenced code blocks with highlighting, and **Mermaid diagrams**
  (` ```mermaid ` → flowcharts, Gantt charts, timelines, quadrant charts, pie,
  bar and line charts, mind maps …). Raw HTML is shown as text, never rendered
  (a bare `<br>` is a line break).
- **Two modes, one switch** above the editor:
  - **Visual** (WYSIWYG): top toolbar (headings, bold, italic, strikethrough,
    code, link, lists, task list, quote, code block, table, image, rule,
    *Attach file*, *Link to an item…*), toolbar on a selection, `/` commands,
    drag handle for blocks, table tools, diagrams drawn under their code while
    typing.
  - **Markdown** (source, as in VS Code): highlighting, folding by headings,
    find and replace, multiple cursors, command palette; an optional
    **preview** beside the code (diagrams included) that scrolls with it.
  - Switching never rewrites the text by itself. If the visual editor would
    reformat lines (e.g. `*` lists become `-`), it says so first: *Show*,
    *Switch anyway*, *Stay*. The last mode is remembered per browser, separately
    for descriptions and for fields.
  - On phones, or where an editor can't start, a plain text area with a
    *Preview* button takes over, keeping files, drafts and Ctrl/⌘S.
- **Editing page**: editing happens on a full-window page (the sidebar folds to
  its rail): header with back, key, title, status, the mode switch, *Preview*,
  who else is editing, *Cancel* (*Close* with nothing unsaved), *Save* (Ctrl/⌘S)
  and *Save & close* (doc 21 §6). *Save* and Ctrl/⌘S save and keep the page
  open – the header says *Saved 10:42* –, *Save & close* saves and goes back.
  Pages that submit something new (a new report, *Submit an initiative*) have
  *Cancel* and their submit button; there Ctrl/⌘S never submits, it keeps the
  draft on the device (*Draft saved on this device*). Under the header the page
  scrolls as one: the details, then the editor – the visual one grows with the
  text (its toolbar stays at the top), the Markdown one has the window once
  scrolled to or clicked into. From a map's side panel, *Edit* opens this page
  and returns to the map afterwards.
- **Files**: pasting or dropping an image inserts it at the cursor; any other
  file becomes an attachment of the item (in a report: of the report) and a chip
  in the text (icon, name, size). Works offline: the file shows at once and
  uploads when online. An image in a Markdown field belongs to the field's
  section: who can't see the section never receives it (§6.3).
- **Links**: *Link to an item…* searches items and inserts a link
  (`[P-0042 Website relaunch](/projects/…)`) that opens inside the app; external
  links open in a new tab.
- **Drafts**: unsaved text survives reloads and crashes (*You have unsaved
  changes from 10:42* – *Restore* / *Discard*); leaving with unsaved text asks.
- **Concurrent editing** (online): *Anna Muster is editing this description
  (since 10:42)* – it blocks nothing. If someone else saved the same text in the
  meantime, the editor shows *Their changes* and *My changes* as diffs and offers
  *Save mine anyway* or taking theirs – the same decision as any sync conflict
  (§14.4).
- **Reading**: rendered safely (sanitised, images only from PGPM, external images
  shown as links), code blocks with a copy button, wide tables scroll, diagrams
  with *Show source*, *Copy source*, *Download SVG*; print-friendly. Note cards
  on maps show the beginning of the content, rendered.

### 4.11 Status reports

Whoever runs an idea, lead or project – including people with *report* access
only – tells the others what happened, in particular the unplanned things: a
delay, a blocker, a scope change, a decision needed – and, on projects, which
milestones were reached. Notes have no reports, and neither have initiatives:
reporting starts once one has become an idea or a project (§19.1).

- **Reports tab** (with the number of reports; for reviewers a badge with those
  to review): two groups (doc 21 §4.3) – **To review** first, then **Reviewed** –,
  each newest first by *occurred on*. Each report shows its type (icon, colour,
  name), date, author, the level tag for cleared users (§6.3), title and short
  description, the number of files, and *edited* when it was changed; expanding
  it shows the long description, rendered, and its files. A report to review
  has the tag *To review* (an eye and the word) and a tinted background; a
  reviewed one says *✓ Reviewed by Marc Keller, 24 Nov* and, expanded, the
  reviewer's note. Filters: type, *Needs attention only*, review; a deep link
  opens one report (`…/reports/<id>`).
- **Every report is reviewed** (doc 21 §4): by someone who may *edit* the item
  – a report-only user writes reports and sees *Waiting for review*. *Review* in
  the card opens the review: on a project the milestones and criteria the
  report says are done come ticked – untick what you don't accept, tick more –,
  claims meanwhile done or deleted are said so, an optional note to the author;
  *Accept and mark reviewed* (*Mark reviewed* with nothing ticked). Offline
  too. **Reviewed, the report is done**: its author can no longer change or
  delete it, a manager can, and only a manager **reopens** the review (what it
  applied stays). A reviewer writing a report may **Submit and mark reviewed**
  at once. Reports written before reviews existed count as reviewed.
- **New report** needs *report* access (so editors and managers too) and opens a
  full-window page like the description's (§4.10):

  | Field | Rule |
  |---|---|
  | Type | required; only types that apply to the item's type; picking one fills an empty long description with the type's template |
  | Title | required, one line, up to 200 characters |
  | Short description | required, plain text, up to 500 characters, line breaks allowed |
  | Long description | optional, Markdown, with pasted images and documents, diagrams and item links |
  | Occurred on | when it happened, not when it was written; default today |
  | Confidentiality | *Normal* by default, at most the author's clearance (§6.3) |
  | Update the project's status line | projects, new reports only: optional, prefilled with the current line |
  | Milestones | projects, new reports only: the milestones it completes and the criteria it meets (below) |

- **Report on**: besides the tab's *New report*, the Overview (and the map's
  side panel) offers *Report on this project* (*idea*, *lead*, §4.4), and a
  project's Milestones tab *Report on milestones* in its header and *Report on
  this milestone* on every card not *done* or *cancelled* – a button for users
  with *report* access only, in the card's ⋯ menu for editors, who can tick
  milestones themselves. *Back* returns to the page it was opened from; after
  submitting, the report opens in the Reports tab.
- **The block *Milestones*** (folded unless opened by *Report on milestones* or
  *… this milestone*) lists the project's milestones and gates that are not
  *done* or *cancelled*, by due date; those the user's person is responsible for
  come first, marked *yours*:
  - a plain milestone can be ticked **completed**; that shows its open criteria
    to tick, and criteria left open give the override warning editors get
    (§11) – the milestone is marked done anyway, and this is recorded;
  - a **gate** is never completed by a report: its decision belongs to its
    deciders. Its open criteria can be ticked, so a report can say *ready for the
    decision*;
  - the criteria of any open milestone can be ticked without completing it, to
    report progress;
  - ticking a milestone fills an empty type with the type **Suggested for
    milestone reports** (seeded *Milestone reached*) and an empty title with
    *Prototype built reached*; *Report on this milestone* highlights that
    milestone, shows its open criteria and suggests the type – *completed* is
    left to tick;
  - above *Normal* the editor warns that every reader of the project sees the
    milestones change.
- **What the report does to milestones** – at its **review**, not at its
  submission (doc 21 §4.5): until then it only reports them (*Reports done:
  Prototype built · Reports met: Test data – awaiting review*) and the card
  says *Reported done – awaiting review* (*not synced yet* while it waits on
  the device). The review applies what it accepts (the reporter can also tick
  milestones on the Milestones tab, §11): each milestone becomes *done*,
  completed on the report's *occurred on* date (a report dated ahead completes
  it now); each criterion becomes *done*, with the reviewer as who checked it.
  What a colleague was faster with is **skipped, not refused**, so a review
  made offline doesn't bounce: a milestone meanwhile done, cancelled or
  deleted, a gate, a criterion already done or *n/a*. The report keeps what was
  applied and shows it: *Completed: Prototype built · Criteria met: Test data ·
  Declined: MVP live*, each linking to its milestone. A milestone of another
  project is refused. In the History the milestone's and the criteria's lines
  say *(by report)* to those who see the report; the card says *by report*.
  Changing the report later doesn't touch the milestones; deleting it reopens
  nothing (editors can).

- Unsubmitted reports are kept as crash-safe **drafts** on the device; a report
  exists for others once it is submitted, and then they see it live. It works
  **offline**: the report and its files wait on the device and are sent
  together. If the server refuses it (e.g. the author lost access meanwhile), it
  becomes a draft again, with a notice; the tab lists the drafts on the device
  (*Continue*, *Discard*).
- **The status line from a report**: when it is filled, the server sets the
  project's status line (§10.1) as part of accepting the report, with the
  author as its writer – so users with *report* access keep the line current.
  Every reader of the project sees it, whatever the report's level; the editor
  says so.
- **Changing and deleting**: the author edits their report (all but the status
  line) as long as they have *report* access and it isn't reviewed. The author
  deletes it within 24 hours and before its review, anyone with *manage* at any
  time. Deleting the item takes its reports
  to the Trash with it. The History keeps every change.
- **Report types** (*Administration → Statuses → Report types*, *Configuration:
  Manage*): name, description (help in the picker), icon, colour, applies to
  (ideas, leads, projects), **needs attention** (highlighted, counted,
  filterable), **Suggested for milestone reports** (one type at most, for
  projects; setting it takes it from the other; seeded on *Milestone reached*),
  a template for the long description (Markdown), order, archived.
  A type in use can only be archived. *Duplicate…* opens the dialog with a
  copy: *Copy of …* and everything but *Suggested for milestone reports* (doc
  23 §8). Seeded: *Progress update*, *Milestone
  reached*, *Delay*, *Risk identified*, *Blocker – help needed*, *Scope change*,
  *Budget or cost change*, *Staffing change*, *Decision needed*, *External
  change*, *Quality problem or incident*, *Stakeholder feedback*, *Customer
  contact*, *Lessons learned*, *Closing report*; the innovation package adds
  *Experiment result*.
- **Elsewhere**:

  | Place | Shown |
  |---|---|
  | Overview | the latest report in one line (below a project's status line), linking to the tab |
  | *Work → Reports* | the reports on all items the user can read; filters by type, *needs attention*, item type, period, author; a row opens the report |
  | the *Dashboard* | recent reports on one's items (§4.12) |
  | Item lists | the columns *Last report* and *Attention reports (30 days)* (§4.3) |
  | Map cards | an optional *Last report* badge (§12.3) |
  | Global search | titles and short descriptions |
  | History | written, changed, deleted (filter *Reports*) |
  | MCP | listed and written (§15.4) |

### 4.12 Dashboard

A page for everyone (*Work → Dashboard*, `/dashboard`; called the *Dashboard* until
doc 21) and everyone's landing page. From the top:

- **Greeting** and the date: *Good afternoon, Anna.*
- **Welcome box**: the title and Markdown content an admin set in
  *Administration → Settings* (switched on, with a title or content). Each user
  may fold it; it unfolds again when its text changes.
- **Initiative box** (§19.2), for those who may submit and have a form, or have
  initiatives of their own: a heading and text an admin may set (*Have an
  idea?* by default); with one form a large *Submit an initiative*, with
  several a tile per form (from five on four tiles and *All forms…*); then
  **Your initiatives**: the newest three with their status.
- **Tiles**: counts that lead to their block – *Requests for me*, *Reports to
  review* (§4.11, for reviewers), *Milestones due in 14 days* (overdue ones
  said, in red), *My items*. A tile shows only when its count isn't 0.
- The **blocks**, two side by side from 1200 px on (the request blocks and
  the others only when they have something):
  - **Requests for me** (§6.5): item, section, from whom, due date (*overdue*
    marked), message; a click opens the item at the section.
  - **Due soon**: the milestones and gates of my items not done or cancelled,
    due within 14 days or overdue, by due date; *Report on this milestone* for
    report-only users.
  - **Recent reports** on my items: the last 30 days, at most 10, newest
    first; types that need attention highlighted.
  - **Recent changes** (doc 31, with *Recent changes: View*): which of the
    items and maps the user can read others changed in the last 14 days, one
    sentence per object – *Ben Keller updated project P-0042 Invoice capture ·
    20 min ago* –, never what changed. Five lines, *Show more* up to twenty; a
    dot on what is new since the last visit on this device, and a tile *New
    changes*. With *History: View* an item's time opens its History at the
    change. Online only: offline it keeps the last answer of the visit, greyed.
  - **My items**: the items the user's person is assigned to, grouped by role,
    with status, status line, the access the role gives and the date of the
    last report. A submitter finds their initiatives under *Submitter* (§19.4);
    on an item the user owns the line says *your initiative* (*your project*,
    …) instead of the role's access, since the owner has more than any role
    gives.
  - **Requests I sent**: open ones, and those submitted within 14 days.

A badge on the sidebar entry counts the open requests for the user. Everything
comes from the local data – the settings too, synced – and works offline, except
*Recent changes*, which the server answers.

**Pinned apps** (doc 25 §6.5): an app's ⋯ → *Show on my Dashboard* pins it.
With at least one pinned app the page has tabs: *Overview* (everything above)
and one per pinned app, in the order pinned (`/dashboard?app=<id>`). An app's
tab runs it as on its page – the last screen at once, then live – with *Open*
for its page; its proposals and its code are on its page. The pins are the
user's (synced), the same on their other devices; *Remove from my Dashboard*
takes one off.

### 4.13 Duplicating an item

An item's ⋯ menu has **Duplicate…** for notes, ideas, leads and projects (not
initiatives: a submission is its submitter's), with *edit* on the item and the
type's *Create* right (doc 23 §6). The copy is made on the device, offline too,
in one batch, and its page opens.

| Asked | |
|---|---|
| Title | *Copy of …* |
| Share with | the original's shares, preselected |
| Start date (projects) | the original's; another one moves the end date and every due date by as many days |
| Take along | *Milestones and gates, starting over* (projects, on), *Assigned persons and their roles* (off: roles may give access), *Links to other items* (on) |

- **Always copied**: description, colour, the type's own columns (a project's
  template and dates, a lead's figures, a note's pin), the sections in their
  order with the values and comments the user sees and may edit (an empty field
  stays empty), the cover, attachments and embedded images (copies sharing the
  stored bytes, the texts pointed at them).
- **Starting over**: the type's (or the template's) default status, no status
  line, the user as owner, a new number; milestones *planned*, gates *pending*,
  every criterion open without notes.
- **Not copied**: status reports, form requests, the History, the conversion
  origin, map cards. Sections the user can't see aren't on the device: a
  project's template brings its hidden sections with their defaults, as for any
  new project from it.

## 5. Statuses (ideas, leads, projects, initiatives)

Users with *Configuration: Manage* maintain one status list per item type
(*Administration → Statuses*, a tab per type: Ideas, Leads, Projects,
Initiatives):

- Name, color, icon (optional), sort order.
- Category: **Open**, **Active**, **Closed** – drives default filters ("hide
  closed") and map styling (closed items are shown faded unless filtered
  otherwise).
- Exactly one default status per type (project templates and initiative forms
  can override).
- **Max. days** (optional): an item longer in this status gets an *overdue*
  marker in lists, on cards and in the side panel – e.g. *Prototype / PoC* 84 days
  (experiments ≤ 12 weeks, doc 04 §2.7). Lists can show *days in status*.
- **Set on conversion** (ideas, leads, initiatives; at most one per type): a
  converted item moves to this status (§8, §9, §19.6). Setting it takes it from
  the type's other status; an archived status can't get it and isn't moved to.
  The list tags it *Set on conversion*. Projects aren't converted, so their
  statuses never have it.
- A status in use can't be deleted; it can be **archived** (not selectable any
  more, still displayed).
- **Project templates** can restrict which statuses their projects may use
  (e.g. the *AI use case* template only uses *Preparing test … Retired*).
- Seeded lists:

  | Type | Statuses (category) |
  |---|---|
  | Idea | New (open) · Elaborating (open) · Assessed (open) · Ready for review (open) · Selected (closed, set on conversion) · Watch (closed) · Rejected (closed) |
  | Lead | New (open) · Qualified (active) · Proposal (active) · Won (closed, set on conversion) · Lost (closed) |
  | Project – general | Draft (open) · Active (active) · On hold (active) · Done (closed) · Cancelled (closed) |
  | Project – *AI use case* | Preparing test (open) · Prototype / PoC (active, 84 days) · MVP / pilot (active) · Rollout & scaling (active) · In operation (active) · Stopped (closed) · Retired (closed) |
  | Project – *AI ambition* | Draft (open) · Active (active) · Closed (closed) |
  | Initiative | Submitted (open, default, 14 days) · In review (open) · Accepted (closed, set on conversion) · Declined (closed) · Duplicate (closed) – §19.5 |

## 6. Sections and fields (ideas, projects, initiatives)

### 6.1 Catalogue

Users with *Configuration: Manage* maintain a catalogue of **sections** and
**fields**. A section applies to **ideas**, **projects** and/or **initiatives**
(not to notes and leads). Because the catalogue is shared, the same field means
the same thing on every item – this makes cross-item filtering, sorting, table
columns, matrix maps and conversions (idea → project, initiative → idea or
project) possible.

**Section**
- Name, description, sort order, collapsed by default (yes/no).
- Applies to: ideas, projects and/or initiatives.
- Default for: ideas, projects without template and/or initiatives – the
  section is added automatically to new items of that type.
- **Visible for groups** (empty = everyone with access to the item).
- **Editable for groups** (empty = everyone with *edit* access to the item).
  Edit implies visible.
- **Confidentiality**: *Normal* (default), *Confidential* or *Strictly
  confidential* (§6.3). Groups are picked by searching, and the list shows only
  the groups granted (§4.2).

**Field** (belongs to exactly one section)
- Label, key (stable technical name, used in scores, MCP, API, export), help
  text, sort order, required (yes/no), default value.
- **Allow a comment** (every type except score; off by default) with an optional
  comment placeholder (§6.4).
- Type:

  | Type | Options |
  |---|---|
  | Text (single line) | max length, placeholder |
  | Text (multi-line) | plain text |
  | **Markdown** | rich text; rendered on the detail page, edited in the Markdown editor (§4.10) |
  | Number | decimals, min, max, unit (e.g. "CHF", "h", "%") |
  | Date / Date-time | *timebox* flag: an item whose date has passed while it isn't in a closed status gets an *overdue* marker |
  | Boolean (checkbox) | |
  | Single select / Multi select | options with label, color and optional **points** (number used by scores) |
  | Person | single or multiple persons |
  | URL / E-mail | |
  | **Rating** | scale (default 0–5), *n/a* allowed (yes/no); edited with one click |
  | **Score** | read-only, computed: sum / average / product / count / min / max of other fields (numbers, ratings, select points, multi-select count or points, other scores); handling of *n/a* (rescale, ignore, count as 0); maximum (for "58 / 65"); optional normalisation to 0–100 |

- Scores are computed live on the device (also offline), are sortable and
  filterable, can be list columns and matrix axes. They are never typed in.
- Fields can be **archived** (hidden from forms, values kept); deleting a field
  with values requires a confirmation that lists the affected item count.
- *Duplicate…* on a field opens a new field in its section with everything of
  it – *Copy of …*, type, help text, options, scale, score inputs, required,
  default – but the key, which is new (keys are unique and immutable): the first
  free `<key>_2`, `<key>_3`, … until the label changes (doc 23 §8).
- Changing configuration needs a connection; the result reaches all devices
  through the sync.
- A section whose fields an **initiative form** asks for (§19.3) stays as forms
  need it – applying to initiatives, at *Normal*, without groups: raising its
  level, giving it groups, taking *initiative* out of *applies to* or moving
  such a field to a section that doesn't fit is refused, naming the forms.

### 6.2 How sections reach an item

- **Ideas** get the sections marked *default for ideas*.
- **Projects** get the sections of their template (or *default for projects*
  without template).
- **Initiatives** get the sections of their form's fields and those marked
  *default for initiatives* (§19.2).
- Users with *edit* access can **add** further sections (that apply to the type)
  or **remove** a section from an item (values are kept but hidden until it is
  re-added) – a section editable only by some groups only if they are in one
  (doc 20 §9, docs/06 S-40).
- **Conversion** (idea → project, initiative → idea or project) carries all
  sections that apply to the target type and their values and comments (same
  field = same value).
- The device applies a template with the sections it knows. The sections and
  default values its user can't see (§6.3) are added by the server when it
  receives the new item, as the system (History: *Added by the template*,
  *Added by default*); a conversion's values the converting user can't see are
  carried over the same way.

### 6.3 Confidentiality levels

| Level | Seen by |
|---|---|
| **Normal** | everyone the section's groups allow (the default; the behaviour before levels) |
| **Confidential** | of those, users cleared for *Confidential* or *Strictly confidential* |
| **Strictly confidential** | of those, users cleared for *Strictly confidential* |

- Every section has a level (*Administration → Sections & Fields*); every group
  has a **clearance** (*Administration → Groups*, default *Normal*, audited). A
  user's clearance is the highest of their groups'; without groups it is
  *Normal*. **Admins** are cleared for every level. AI assistants (MCP) read
  with their user's clearance, every level included.
- The level adds to the section's groups (§6.1): both must allow. The groups say
  *which* groups, the level *how sensitive*; with many groups the level is the
  practical tool – e.g. report-only users at *Normal*, staff at *Confidential*,
  the board at *Strictly confidential*.
- **Hidden without a trace**: users below a section's level don't see that
  something is hidden. The section, its fields, values, comments and the images
  in its Markdown fields never reach their device, nor their History, MCP or
  *… is editing* notices. So that nothing else gives it away:
  - a score may use only fields of its own section's level or lower; raising a
    section's level, or moving a field into a higher section, is refused while
    a score of a lower section uses its fields (the answer names the scores);
  - matrix maps place items by fields of *Normal* sections only; raising the
    level of a field a matrix map uses is refused (naming the maps);
  - initiative forms ask only for fields of *Normal* sections without groups,
    so a form never asks a submitter for, or shows them, more than any reader
    sees (§19.3);
  - templates and conversions are completed on the server (§6.2);
  - the MCP log shows the arguments and results of another user's call only to
    viewers cleared as high as that user.
- **Stored on cleared devices only**: every level is stored on the device and
  works offline, but only for users cleared for it. Nothing above a user's
  clearance reaches their device – not the local database, the file cache or
  the outbox.
- Cleared users see a tag on the section header: *Confidential* or *Strictly
  confidential*. Status reports have a level too (§4.11). Whole items,
  milestones, links and attachments have none: sharing hides whole items.
- **Changing** a section's level or a group's clearance (online, in the
  administration) resets the devices of the users whose view changes: they send
  their pending changes, clear the synced data and load it again. A pending
  change to a field that became hidden is refused and rolled back with the usual
  notice.
- *Sections & Fields* shows a configuration manager the sections within their
  clearance only (admins all).

### 6.4 Field comments

An administrator switches on **Allow a comment** for a field (§6.1); it is off
by default, also for every field of the built-in packages. Users can then write
**one line** beside the field's value: *Only via a CSV export, API planned for
Q2*, *Source: finance report 2026*, *n/a – no personal data involved*.

- The comment sits after compact values (rating, yes/no, select, number, date,
  URL, e-mail, single person, single-line text) and below wide ones (text area,
  Markdown, multi-select, several persons); on phones always below.
- Without a comment, users who may edit the field see a small *Add comment*
  button; a comment is edited inline like a field (Enter saves, Esc cancels, an
  empty text removes it). Read-only users see the text only.
- 1–500 characters, no line breaks; never required; no effect on scores, matrix
  positions or markers. A comment can exist without a value and the other way
  round.
- Access, offline use, live updates and *… is editing* are as for the value.
  Value and comment are separate: one user changing the rating while another
  changes the comment is no conflict.
- Comments appear in the map's quick edit, as optional list columns, in the list
  search, the History and the conflict dialog, through MCP and in configuration
  packages; conversions copy them.
- Switching comments off for a field keeps them, hidden; switching on again
  shows them.

### 6.5 Form requests

From a section of an idea, project or initiative, a user asks a person on the
item – typically the project owner, or an initiative's submitter – to **fill the
section out**.

- **Asking**: the section's ⋯ menu offers *Request from project owner…* when a
  person whose role receives requests is assigned (*Receives requests* on the
  role; seeded: *Project owner*, *Submitter* – on an initiative the menu says
  *Request from submitter…*, and the dialog preselects them), otherwise
  *Request from…*. It needs *edit* on
  the item and the section editable for the requester: one delegates only what
  one could do oneself. The dialog lists the persons assigned to the item and
  greys out, with the reason, those who don't qualify: *no account*, less than
  *report* access, *can't see this section* (offline it knows only who has no
  account; the server checks the rest). A message (up to 1,000 characters) and a
  due date are optional. There is one open request per section and person;
  asking again edits it. Works offline.
- **For the requested person**: *Dashboard → Requests for me* (§4.12), and on the
  item page and in the map's side panel a **banner** on the section – message,
  due date, progress over the required fields, **Submit**. While the request is
  open, the section's fields and comments are editable for them – also with
  *report* access only, and also when the section is editable only for some
  groups (it must be visible to them) – saved as they go, offline too. Nothing
  else on the item becomes editable. *Submit* checks the section's required
  fields and names those missing; afterwards the section is read-only for them
  again.
- **For everyone who sees the section**: the header shows *Requested from Clara
  Roth · due 5 Dec · open*, after a submission *Revision 2 submitted by Clara
  Roth on 2 Dec · History* for 14 days. The ⋯ menu offers *Edit request…*,
  *Cancel request* and, after a submission, *Request again…*.
- Entries **apply directly**; there is no approval. Each submission is a
  **revision** of the section, numbered per item and section, in the History
  (§4.8): *Show revision* shows the section as submitted, *Compare with …* what
  changed since the previous revision (of any person); the values entered are
  marked *for Anna Muster's request*; the filter *Requests* shows only the
  requests' lines. *Restore this value* undoes a wrong entry.
- **Ending by themselves**: the system cancels a request, with a History line,
  when the person loses *report* access to the item or their assignment, the
  section is removed from the item, or the person can no longer see the
  section.

## 7. Notes

Quick capture of information.

| Field | Type | Notes |
|---|---|---|
| Title | text | required |
| Content | rich text | the main body |
| Pinned | boolean | pinned notes sort to the top |
| + common attributes (no status, no sections) | | |

Notes linked with *is learning of* to a project or idea are **learnings** (§4.7).

A note can come from an initiative (§19.6): its content is then the
initiative's description, *From initiative IN-12* and the submitted values as a
list; it keeps the initiative as its origin.

## 8. Ideas

Lightweight by default – only a title is required – but able to carry an
assessment.

| Field | Type | Notes |
|---|---|---|
| Title | text | required |
| Description | rich text | |
| Status | idea status | default *New* |
| Sections | default idea sections | e.g. *Use case profile*, *Value*, *Feasibility*, *Risk & responsibility*, *Review board decision* (doc 04 §4.2) |
| + common attributes | | |

Action **Convert to project** (needs *edit* on the idea and *Projects: Create*):
asks for a template, creates a project with title, description, persons, color,
image, attachments, shares, links and all field values that apply to projects,
and keeps the link *"originated from idea I-42"*. The idea is kept, moves to the
idea status *Set on conversion* (§5; seeded *Selected*) and is marked as
converted, so it stays on maps and in the funnel. An idea is converted once.

An idea can itself come from an initiative (§19.6); it keeps that origin, and a
project made of it shows the chain (*idea I-43 …, from initiative IN-12 …*,
§4.4).

## 9. Leads

A potential customer engagement / opportunity. Leads have configurable statuses
but no sections.

| Field | Type | Notes |
|---|---|---|
| Title | text | required |
| Description | rich text | |
| Status | lead status | seeded *New → Qualified → Proposal → Won / Lost* |
| Organisation | text | company / organisation name |
| Contact persons | assignment with role *Contact* | externals can be created as manual persons |
| Estimated value | number + currency | optional |
| Probability | percent | optional |
| Expected decision date | date | optional |
| Next action / due | text + date | shown in the list, overdue highlighted |
| Source | text | e.g. referral, website, event |
| + common attributes | | |

Action **Convert to project**, typically when the lead is won (same as for ideas;
the lead moves to the lead status *Set on conversion*, seeded *Won*).

## 10. Projects

### 10.1 Fixed fields

| Field | Type | Notes |
|---|---|---|
| Title | text | required |
| Key | | `P-0042` |
| Description | rich text | |
| Status | project status | allowed statuses depend on the template |
| Status line | text | optional; one line, up to 200 characters, on where the project stands, with who wrote it when (below) |
| Template | reference | the template the project was created from (informational) |
| Start / end date | date | optional, planned period; start date anchors template milestones |
| Origin | link | idea, lead or initiative it was converted from (§4.4: with the origin's own) |
| + common attributes | | |
| + sections & fields | | §6 |
| + milestones and gates | | §11 |

The **status line** is not the status. The status is the configured lifecycle
state and drives filters, aging and gates; the status line is what a reader
wants to know at a glance – *Waiting for the vendor's contract, PoC starts on 3
Dec*.

- A box above the description on the *Overview* and in the map's side panel: the
  text, who wrote it and when (*Not synced yet* while the change waits on the
  device). Edited inline with *edit* access, offline too; others see *… is
  editing*. Editors see *No status line yet* with *Add*, users with *report*
  access only the same with *Report on this project* (§4.4), readers nothing.
- Clearing it clears who and when; the History keeps who cleared it.
- On map cards (expanded and compact, switchable per map, §12.3), as list
  columns *Status line* and *Status line updated* (§4.3), in the list and global
  search, in the History and the conflict dialog, and through MCP.
- A status report can set it (§4.11): that is how users with *report* access
  keep it current.

### 10.2 Project templates

Users with *Configuration: Manage* maintain templates:

- Name, description, color, icon.
- **Allowed statuses** (empty = all project statuses) and default status.
- Sections included (ordered) and default values for fields.
- **Default shares** (groups and access levels, *report* included, preselected
  in the create dialog).
- **Milestones and gates**: title, description, kind (milestone/gate), DoD items,
  due date **relative to the project start** (e.g. "+8 weeks"), order; for gates
  optionally the status to suggest on *go* and on *no-go*. A row's *Duplicate*
  puts a copy after it.
- **Enabled / disabled** (doc 23 §4.1): a switch in each row of the list and
  *Offered for new projects* in the editor. A disabled template is dimmed and
  tagged in the list and not offered in *New project*, the convert dialog or
  MCP; its projects keep it, and a project naming it is still accepted (made
  offline before it was disabled, or a copy, §4.13). A new template starts
  enabled. A package update leaves a disabled template disabled; the export
  leaves it out.
- **Duplicate** (the row's ⋯ menu, the editor's header): the server copies the
  template with everything below it – also the defaults of sections the manager
  can't see – as *Copy of …*, **disabled**, last in the order, and its editor
  opens. With unsaved changes the editor asks to save them first.

*New project* asks for a template (or "blank"). The template is applied once,
also offline (the server adds what the creator can't see, §6.2); later template
changes do not alter existing projects.

Seeded templates: **AI use case** and **AI ambition** (doc 04 §4.2), **General
project** (general statuses, no sections).

## 11. Milestones and gates

Each project has an ordered list of milestones. A milestone is either a plain
**milestone** or a **gate**.

| Field | Type | Notes |
|---|---|---|
| Title | text | required |
| Kind | milestone / gate | |
| Description | rich text | |
| Due date | date | |
| Status | planned / in progress / done / cancelled | *overdue* is derived |
| Completed on | date | set automatically; by a status report, the report's *occurred on* |
| Responsible persons | assignments | for gates: the deciders (role *Review board*) |
| Color | color | defaults to project color |
| **Definition of Done** | checklist | ordered criteria; each **open / done / n/a** with an optional **note** (evidence: link or short text; required for *n/a*), who and when |
| **Decision** (gates only) | pending / go / no-go / iterate / pivot / park | with decision note, decided by, decided on |

- Progress = done ÷ (all − n/a).
- A milestone can be marked *done* only when its DoD is complete (or the user
  confirms an override, recorded in History). A **gate** is done when its DoD is
  complete **and** a decision other than *pending* is recorded.
- **Filled out by the project owner**: users with *report* access (a project
  owner, say) don't plan milestones, but they fill them out on the Milestones tab
  and in a map's milestone panel: a plain milestone's status (*done* with the
  same override confirmation), the DoD criteria of milestones and gates – *done*,
  *n/a*, open again – and their notes. Title, due date, colour, description,
  persons, the criteria themselves, adding, moving and deleting, and a gate's
  status and decision stay with editors.
- **Done by report**: a status report can complete plain milestones and meet
  criteria of any open milestone or gate (§4.11): the server marks them *done*
  when it accepts the report, the card says *by report*, and criteria left open
  give the same override warning. A gate's decision stays with its deciders.
- **Duplicate** (a card's ⋯ menu, *edit*, offline): *Copy of …* right after
  it, with its description, due date, colour, suggestions, criteria (open again)
  and persons; *planned*, a gate *pending* (doc 23 §7). The list shows the copy.
- Recording a gate decision offers the template's suggested status change (e.g.
  *go* at "PoC decision" → *MVP / pilot*; *no-go* → *Stopped*); the user confirms.
- A list *Gate decisions* across all projects shows the stop/go/scale record.
- Milestones appear on the project page as a list and a mini timeline (gates as
  diamonds) and can be placed on maps (§12.3).

## 12. Maps

### 12.1 Map list, kinds, sharing, templates

- *Maps* tab: all maps the user can access (name, kind, description, preview,
  owner, last modified). *Templates* tab: map templates, only with *Maps:
  Create* (without it the list has no tabs). A row's *Share…* only with
  *manage* on the map.
- Create (*Maps: Create*), rename, duplicate, delete (to Trash).
- Two kinds:
  - **Canvas** – the infinite, freely arranged map (§12.2–12.7).
  - **Matrix** – items positioned automatically by two field values (§12.8).
- **Sharing**: like items (§4.2) – groups with *read*, *edit* or *manage* (no
  *report*, no roles); owner and admins have *manage*. Sharing needs a connection.
- **New map from template** copies a template's layers and drawings (not item
  cards) – §12.9.

### 12.2 Canvas interaction

- **Pan**: drag on empty background, middle mouse, or space + drag; two fingers
  on touch devices.
- **Zoom**: mouse wheel / pinch, zoom buttons, *zoom to fit*, *zoom to selection*,
  zoom level indicator.
- **Grid**: optional background grid, snap-to-grid toggle.
- **Minimap**: small overview in a corner (toggle).
- **Select**: click; Shift/Cmd-click to add; rubber-band selection. A click
  reaches the topmost element under the pointer that takes clicks (doc 24):
  - a rectangle or ellipse whose fill is *None* is only its outline and its
    label – a click inside it reaches what is below; its edge (a wide band, also
    with a thin or no stroke) and its text select it;
  - an element of a **locked** layer doesn't take clicks: they go to the element
    below, else to the background (pan, the side panel closes) – unless the lock
    is *Locked, selectable* (§12.6).
- **Move**: drag; arrow keys nudge (Shift = larger step).
- **Resize**: handles on the selected element; Shift keeps aspect ratio.
- **Edit**: double-click a text/shape to edit its text inline (a hollow shape
  on its edge or its label; Enter on the selected one).
- **Clipboard**: copy, paste, duplicate (within and across maps). Pasting an item
  card creates another card of the same item.
- **Delete**: removes the element **from the map only**; the item itself is never
  deleted from a map.
- **No save button**: every completed operation is saved immediately (locally,
  then synced live).
- **Undo / redo** for all map operations of the session (`Ctrl/Cmd+Z`,
  `Ctrl/Cmd+Shift+Z`).
- **Deep link**: `…/maps/<id>?focus=item:<item id>` centres on the item's cards and
  selects them.
- Users with *read* access can pan, zoom, select and open the side panel but not
  change anything.

### 12.3 Element types

| Element | Description |
|---|---|
| **Item card** (Note, Idea, Lead, Project, Initiative) | A reference to an item. Shows type icon, key, title, color, image, status (+ *overdue*), a project's **status line** (one muted line below the title on expanded and compact cards; the full text, who and when in the tooltip), and type-specific badges: assigned persons, milestone progress, key scores (configurable, e.g. *Feasibility 58/65*), *Last report* (the type's icon and the age; types that need attention within 14 days in the warning colour). **An item can be placed any number of times on the same and on different maps.** Card size adjustable (compact ↔ expanded). |
| **Milestone / gate** | One milestone (dot) or gate (diamond) of a project with title and due date, colored by status / decision. |
| **Milestone timeline** | A line with dots and diamonds – all milestones and gates of a project (or a subset), horizontal or vertical, evenly spaced or by date. Updates automatically. |
| **Person card** | A person of the directory: an avatar with initials and a colour from the name, the name, job title, department and company; *Guest* for Entra guests; inactive persons faded with *Inactive*. Expanded (the default) or compact (name only). For stakeholder maps and team set-ups; a person can be placed any number of times. |
| **Rectangle / rounded box** | Fill, border color/width/style, corner radius, optional text. For areas, quadrants, swimlanes. |
| **Ellipse / circle** | As rectangles. |
| **Line / arrow** | Straight or elbow, arrow heads, stroke color/width/style, optional label. Ends can be **connected** to elements (person cards included) and follow them. |
| **Text** | Font size, bold, italic, color, alignment, optional background. |
| **Image** | Uploaded or pasted; resizable, optional border. |
| **File** | Any file (doc 21 §5): the *File* tool, or drop or paste one that is no image nor video; the attachments' rules (blocked types, 25 MB), offline too. A **PDF** shows the picture of a page – drawn once by the browser when it is added (pdf.js), kept as a map image, so it costs a map what an image costs and is there offline – with its page count and the page shown; another file a tile of its type and size. Double-click or *Open* in the side panel: the **viewer** – pages, zoom, *Open in new tab*, *Download*, and for editors *Show this page on the map*. The file's bytes are read only by the viewer (once opened, kept on the device within the cache). |
| **Icon** | One of eleven symbols (doc 21 §7): *Good*, *Bad*, *To review*, *Accepted*, *Declined*, *Check*, *Pending*, *Happy*, *Funny*, *Heart*, *Laughter* – drawn as plain SVG, the same on every device and offline. Picked in the *Icon* tool's palette (the next click places it, 48 × 48), changed in the side panel; square when resized, a colour of its own or one set, opacity, an optional caption under it (≤ 60 characters). On matrix maps too; templates copy it. |
| **Video** | Uploaded (MP4 or WebM, up to 500 MB, configurable) or linked from an allowed site (YouTube, played through youtube-nocookie.com, and Vimeo by default; Microsoft Stream / SharePoint per installation). Drawn like an image: the poster frame (uploads; a link shows a neutral tile with the site's name, or a poster image chosen for it), a play icon, the title (editable) and the duration. It plays only in the side panel (§12.5). |

*Show links* (toggle) additionally draws the item links (§4.7) between placed
cards as dashed connectors, and *Show assignments* dashed connectors from person
cards to the cards of the items the person is assigned to, labelled with the
role; both are derived, not stored on the map.

**Videos never slow a map down**, online or offline: nothing is requested for
them when a map opens – no video bytes, nothing from other sites –, and offline a
map with videos opens as fast as without. The browser makes the poster (at most
640 px wide) from the file before uploading; it is an image of the map, so it is
downloaded with the map and shows offline. A missing poster shows the neutral
tile at once. Uploads are chunked, queued while offline (*Uploads when online*)
and resumable, and run after every other file; a video's bytes are not kept on
the device once uploaded. Offline the element says *Plays when online*.

Not in scope: freehand drawing, rotation, gradients, custom fonts, grouping of
elements, alignment guides.

### 12.4 Adding items to a canvas

- **Toolbar**: Select, Hand, Note, Idea, Lead, Project, Milestone, Timeline,
  Rectangle, Ellipse, Line/Arrow, Text, Image, Person, Video.
- An item tool + click on the canvas offers **Create new** (inline title; shares
  preselected as in §4.2) or **Add existing** (search dialog; items already on
  the map are marked but can be added again). Initiatives have no tool – they
  are submitted with a form (§19.2) – and are added as existing items.
- The *Person* tool + click picks a person (the persons on the device; online
  also the directory, §4.6). The *Video* tool takes a file or a link; video files
  can also be dropped or pasted.
- A collapsible **library panel** lists items (searchable, filterable by type and
  status) and, in its *Persons* tab, the persons on the device; both can be
  dragged onto the canvas.
- From any item detail page: *Add to map…* (with *Maps: Create* or a canvas the
  user may edit; also a bulk action of the lists); in an item card's side panel,
  *Place on map* next to each assigned person.

### 12.5 Side panel

Clicking an element opens a side panel sliding in from the right (PNMTD map
drawer: about 34rem wide, full width on phones). It is **non-modal** – the map
stays usable, clicking another element swaps the content, background click or
the close button closes it. Header (colored avatar with type icon, key, title,
status badge, close), a row of action buttons, then stacked sections (no tabs):

- **Item card** → quick edit of title, color, image, status, the status line box
  (projects), persons (*Place on map* each), key fields with their comments and
  scores, the banner of a section requested from the user (§6.5), description
  (rendered; *Edit* opens the Markdown editor and returns to the map),
  attachments, milestones (projects), links; *Report on this …* for those who
  may report (§4.4); *Open details*; "this item appears 3× on this map".
- **Milestone / gate / timeline** → details, DoD checklist, gate decision.
- **Person card** → the directory details (e-mail, phones, department, company,
  notes), **Assigned on** (the items the viewer can read where the person is
  assigned, with roles – a milestone's under its project –, each opening its
  item), *Open in directory* (with *Persons: View*).
- **Video** → the player (the browser's controls for an upload, the site's
  player in a frame for a link) with *Full screen* (a double-click on the map
  too); for a link *Poster image…*. Offline nothing is tried: *Plays when
  online*.
- **Shape / line / text / image** → style properties (read-only for an element
  of a locked layer, marked *(locked)*; an item card's item stays editable).
- **Multi-selection** → common style properties, layer actions.
- **Nothing selected** → map properties (name, description, background, grid,
  *Show status lines on cards*, sharing for managers).

### 12.6 Layers

- A canvas has one or more **named layers** (default *Base*), ordered; higher
  layers are drawn on top.
- Per layer: rename, reorder, **show/hide**, **lock**, delete (elements move to
  the layer below or are deleted, user chooses).
- **The lock** (doc 24 §4) is a menu of three, each one undo step:

  | | Unlocked | **Locked** (the default when locking) | Locked, selectable |
  |---|---|---|---|
  | Click | selects | goes through: to the element below, else the background | selects; the panel read-only |
  | Drag, resize, nudge, text, style, delete, cut, reorder, move to layer | yes | no | no |
  | Rubber band, Ctrl+A | yes | no | no |
  | Deep link `?focus=` | selects | selects | selects |
  | A line end dropped on it | attaches | attaches | attaches |

  *Locked* suits backgrounds, frames and grids (the seeded templates lock theirs);
  *Locked, selectable* a layer of cards that stay in place but open. A matrix
  map's cards are *Locked, selectable*. The menu says *Locks apply to everybody*.
- **The lock hint** (doc 24 §5): ten presses on the same element of a locked
  layer within 8 s that move nothing show a callout beside the toolbar's *Layers*
  button – *This layer is locked*, with *Show layers* and *Unlock …* (for
  everyone) –, once per layer while the map is open; with the layer panel open
  its row is highlighted instead. With every layer locked or hidden, the first
  press of a drawing tool shows *The map is locked*. Only for users who can edit;
  Escape, × or 15 s close it.
- Within a layer every element has a z-order: **Bring to front / forward**,
  **Send backward / to back** (context menu, `Ctrl/Cmd+]`, `Ctrl/Cmd+[`, +Shift).
- **Move to layer…** for selected elements.
- Layer visibility and lock state are shared – on every device, live, after a
  reload and after an offline change; visibility can additionally be toggled
  locally for one's own view.

### 12.7 Visibility filter

A filter bar controls what is displayed – a per-user view setting:

- By element type: Notes, Ideas, Leads, Projects, Initiatives, Milestones,
  Persons, Drawings (videos among them).
- By status, assigned person, color, template, quadrant, score range. The
  assigned-person choice also highlights those persons' cards.
- Hidden elements are not deleted; lines connected to hidden elements are hidden.
- Users with *manage* access can save the current filter as the map's **default
  view**.

### 12.8 Matrix maps

A matrix map places item cards **automatically** by two field values – the
prioritization matrix of doc 04 §2.6, but usable for any pair of fields.

- Configuration: x field and y field (number, rating or score of a *Normal*
  section, §6.3; so is the size field), axis labels,
  min/max, split lines, labels of the four quadrants (default *Star initiatives*,
  *Quick wins*, *Difficult but impactful*, *Limited interest*), optional bubble
  size field (e.g. business value), and which items appear (types, statuses,
  templates, shared-with filter).
- Cards move live when a value changes (also when changed in the side panel).
  Cards can't be dragged; overlapping cards are nudged apart.
- Items without values are listed in a side tray *Not yet assessed*.
- The quadrant of each item is available as a badge on cards and as a list
  column/filter.
- Free elements (text, shapes, lines, images, person cards, videos) and layers
  can be added on top – e.g. notes taken during a review-board meeting.

### 12.9 Map templates

- Any canvas can be marked as a **template** (needs *Configuration: Manage*);
  templates appear in the *Templates* tab.
- *New map from template* copies layers and drawing elements (videos included),
  not item cards or person cards.
- *Duplicate…* on a template (*Configuration: Manage* and *Maps: Create*) makes
  a template of the copy, without *Share with* – templates are for everybody
  (doc 23 §8).
- Seeded: **Impact field canvas** (2×2 of doc 04 §2.3), **Crazy 8s**, **Customer
  journey**, **Use-case funnel** (columns per idea status).

### 12.10 Collaboration

- Several users can edit the same map at the same time. While online, changes of
  others appear **live, within about a second** (§14.3).
- Two users moving different cards never conflict. If two users change the same
  property of the same element before seeing each other's change (mostly after
  working offline), it becomes a **sync conflict** that the user resolves (§14.4).
- A user who loses access to a map no longer sees it (immediately when live).

### 12.11 Export (later)

Export visible area or whole map as PNG or SVG (later: PDF).

## 13. Innovation method support

PGPM supports the use-case method of the digitalswitzerland AI playbook (doc 04)
through a **configuration package** that is imported at installation and can be
changed afterwards:

| Playbook phase | In PGPM |
|---|---|
| AI ambition | project from template *AI ambition*; ideas/projects linked *contributes to* |
| Identify (focus, ≥ 30 ideas) | ideas (status *New*), workshops on map templates *Impact field canvas* / *Crazy 8s* / *Customer journey*, section *Use case profile*; **initiatives** from the whole organisation with the form *AI use case proposal* – step 3's raw ideas (p. 32) –, triaged in the section *Triage* and the view *Initiatives to triage* and converted into ideas that keep their values (§19) |
| Assess & prioritize | idea sections *Value* (incl. impact score), *Feasibility* (12 ratings + time to proof of value → feasibility index max. 65), *Risk & responsibility*; matrix map; saved view *Review board agenda*; section *Review board decision* editable only by group *Review board* |
| Review-board go | idea status *Selected* → convert to project with template *AI use case* |
| Test & introduce | project statuses *Preparing test → Prototype / PoC → MVP / pilot → Rollout & scaling → In operation*; gates G0–G3 with the playbook checklists as DoD; *Make or buy*, *Data & platform*, *Charter*, *Adoption & impact* sections; PoC timebox 84 days |
| Learnings | notes linked *is learning of* |
| AI-system inventory | saved view on projects with *AI system* = yes and EU AI Act class |

The package also seeds the groups *Innovation team* (preselected for new items,
with *History: View* and *Initiatives: Manage*), *Review board* and *Compliance*
(both *Initiatives: Create*), the assignment roles, the report type *Experiment
result* (hypothesis, set-up, result, decision proposed for the gate), the saved
views, and since version 1.3.0 the initiative form *AI use case proposal* with
the section *Triage* (§19.7). Details: doc 04 §4.2.

## 14. Offline, live sync, PWA

### 14.1 PWA

- Installable on desktop and mobile (manifest, icons, standalone display).
- The installed app's shortcuts, the same for every user: the *Dashboard*, *Submit an
  initiative* (its form, or the chooser; §19.2) and *Maps*. A list's `?new=1`
  still opens its create dialog, for links people kept.
- The app shell is cached; the app starts without network.
- New versions download in the background; "New version available – Reload".

### 14.2 What works offline

| Works offline | Online only |
|---|---|
| Browse, search, filter all items, maps (incl. matrix maps) and the persons on the device (§16) | Login (local and Microsoft SSO), password/2FA changes |
| Create / edit / delete items, milestones, gates, DoD, links; the status line, field comments | Downloading attachments not yet cached; uploading (queued) |
| Create projects from templates, convert ideas, leads and initiatives | Changing sharing of existing items and maps; the *Share* dialog's count of people |
| Assign the persons on the device (the picker warns, §4.6), edit fields and ratings (scores update) | Searching the whole directory: the pickers' *From the directory*, the Persons page's search, *Search the directory* |
| Edit maps (all element types, layers); video posters show | Playing videos (*Plays when online*) |
| Share new items (create dialog) | Administration (users, groups, rights, statuses, roles, report types, sections, fields, templates, initiative forms, packages, Microsoft settings) |
| Markdown editing in both modes, pasting images and files, diagrams | Trash: restore and permanent delete |
| Write and submit status reports (files queued), drafts; complete milestones by report | History tab with revisions and *Restore this value*, audit log, MCP token management |
| Ask for, fill out and submit form requests | *… is editing* notice |
| the *Dashboard* and its badge | Checking who qualifies for a form request (offline only *no account* is known) |
| Submit initiatives (files held, drafts per form) | |

Every confidentiality level works offline on the devices of users cleared for
it (§6.3).

### 14.3 Synchronization

- **Live while online**: the app keeps a live connection to the server. Own
  changes are sent about 0.2 s after an operation completes; changes of others
  arrive within about a second, in all open tabs.
- If the live connection drops, the app reconnects automatically and in the
  meantime checks for changes every 30 s.
- **Offline**: changes are queued (survive reloads and browser restarts) and sent
  when the connection is back; then the app catches up with everything it
  missed.
- The **sync indicator** shows: live / syncing / offline, number of pending
  changes, number of conflicts, last sync time; click → sync details with *Sync
  now* and the conflict list.
- **Not synced: a big red note.** Whenever changes wait on the device and don't
  get through, the indicator becomes a red note where *Live* usually is – red
  background, a warning icon, white bold text, larger than anything else in the
  top bar:

  | Situation | Text |
  |---|---|
  | the browser is offline, or the server can't be reached | *Offline · 3 changes not synced* |
  | the session expired or the user was signed out | *Sign in to sync · 3 changes not synced* |
  | the server answered the last request with an error, or a request has waited more than 5 s for an answer | *Not syncing · 3 changes not synced* |

  - It turns red the moment a change is saved when the app already knows it is
    offline, otherwise when a request fails, after 5 s at the latest – so a
    silent network loss no longer shows *Live* for up to a minute.
  - On phones it never collapses (*3 not synced*). Each further change pulses it
    once (not with reduced motion). Screen readers hear it once as it turns red.
  - Without pending changes *Offline* stays grey: browsing offline is normal.
    While a catch-up runs and the server answers, it says *Syncing*. Conflicts
    stay orange beside it.
  - A click opens the sync details with a red explanation on top: the changes
    are saved on this device only, are sent automatically when the connection is
    back, and nobody else sees them until then; don't sign out, flush the cache
    or clear the browser's data on this device.
  - Back online it turns *Syncing*, then *Live*, and a short message confirms
    *3 changes synced*.
- The confirmations of local actions (*Added to …*, *Map deleted*, creating,
  converting and deleting items, bulk actions, gate decisions, persons, reports,
  requests, submitted initiatives) get a second line *Saved on this device – sent
  when online* while not synced. Administration pages save on the server
  directly; inline edits have no message – the red note covers them.
- A change the server refuses (e.g. access was revoked meanwhile) is rolled back
  locally and the user is told why; a refused status report or initiative
  becomes a draft on the device again (§4.11, §19.2).
- When a user loses access to data, it is removed from the device.

### 14.4 Sync conflicts

Live sync prevents most conflicts. A conflict happens when a field (or map
property) was changed by someone else **after** the user last saw it and
**before** the user's change reached the server – typically after working
offline.

- Changes to other fields of the same object are applied normally; only the
  colliding fields are held back as a **conflict**.
- The sync indicator turns orange ("3 conflicts") and a notice appears once.
- The **conflict dialog** lists the affected objects (type icon, key, title; map
  elements grouped per map). Per object it shows each colliding field: **your
  value** and **their value** (who, when). Actions:
  - per object: **Keep mine** · **Keep theirs** · **Edit** (text fields: editor
    prefilled with both versions);
  - for all: **Keep mine for all** · **Keep theirs for all**.
- Special cases:
  - the object was **deleted** by someone else → *Restore with my changes* (needs
    *manage*) or *Discard my changes*;
  - you **deleted** an object someone else changed → *Delete anyway* or *Keep it*.
- Until resolved, the object shows the server value with a *conflict* marker;
  unresolved conflicts survive reloads; logout warns about them.
- Duplicate additions (same person assigned twice, same section added twice,
  same link twice) are merged automatically – no conflict.
- Resolutions are recorded in the History.

### 14.5 Session, logout, local data

- **Session expired while offline**: local work continues; once online the user
  signs in again and pending changes are then synced.
- **Logout** wipes the local database and cached files; with pending changes or
  unresolved conflicts the user is warned first. If a different user signs in on
  the same browser, the previous user's local data is wiped.
- **Flush local cache** (sync details, for a stored version that misbehaves, e.g.
  after an update): removes PGPM from the browser – the local data, the service
  worker with the stored app, the browser's PGPM settings – and signs out; the
  app then loads again from the server. It always asks first, naming pending
  changes and unresolved conflicts, and needs a connection.
- Local data is stored **unencrypted** in the browser (decision §18.1 #9). A
  device holds only what its user may see: nothing above their clearance (§6.3),
  and of the directory only the persons of their data (§16). Logging out on
  shared devices is recommended.

## 15. Users, groups, rights, login

PNMTD model, Microsoft SSO from GGITSV (doc 03 §4–§7).

### 15.1 Login

- **Sign-in page** with *Sign in with Microsoft*; the local form is collapsed
  below it when SSO is enabled.
- **Microsoft SSO** (Entra ID, single tenant):
  - accounts are recognised by their Entra object id, never by e-mail or name;
  - first sign-in creates the user (can be switched off); a clash with an existing
    local username is refused and linked by an admin;
  - **Entra app roles → groups**: membership of bound groups is set from the
    user's roles at every sign-in;
  - users without any group after sign-in go into a configurable default group;
  - the user is linked to their directory person (same object id); from then
    on the person's roles on items grant the user access (§4.6);
  - MFA is Entra's job; logging out of PGPM doesn't log out of Microsoft.
- **Local login** (username + password, optional TOTP): initial admin, externals,
  break-glass. Lockout after 5 failures, rate limited, optionally restricted to
  configured networks.
- **Sessions**: cookie, 7 days sliding; re-authentication at least every 30 days.

### 15.2 Users and groups

- Users: username, display name, e-mail, admin flag, active flag, groups,
  Microsoft account, linked person (created automatically for local users), last
  login, 2FA state.
- Admin actions: create (temporary password, 7 days), reset password, reset 2FA,
  unlock, deactivate (ends sessions and MCP tokens), link/unlink Microsoft
  account. The last active admin can't be removed.
- **Create user on a Microsoft person** (doc 33): a person's page → *Create
  user* makes the colleague's user before their first sign-in (no password, no
  groups; signs in with Microsoft, also while `Entra:AutoProvision` is off), so
  that one can share with them. Admins; while Microsoft sign-in and
  `Entra:AutoProvision` are on, also *Persons: View*.
- Groups: name, description, members, rights, **clearance** (§6.3), **Preselect
  for new items** (§4.2), optional Entra app role.
- Built for thousands of groups: the groups list is searched, sorted (name,
  members, created, clearance) and paged on the server; a group's members are
  searched and paged; *Add members* searches users on the server and adds
  several at once; *Paste a list* takes usernames or e-mail addresses (one per
  line, also as Outlook copies them) and names those it didn't find. The user
  drawer shows a user's groups as chips, with *Add group* (the group picker);
  groups managed by an Entra app role are locked there and tagged *Microsoft* in
  the picker.
- Seeded groups: **Members** (preselected for new items), **Viewers**, and with
  the innovation package **Innovation team** (preselected), **Review board**,
  **Compliance**.

### 15.3 Rights (capabilities)

Rights say what a user may **do**; what a user may **see** is decided by sharing
(§4.2). Rights are granted to groups; a higher level includes the lower ones;
admins have every right.

| Area | Levels | Meaning |
|---|---|---|
| Notes · Ideas · Leads · Projects (each) | Create | create items of this type (and become owner); converting needs the target type's *Create* (an idea or lead: *Projects: Create*) |
| Initiatives | Create < Manage | Create: submit initiatives with the forms available to one (and become owner) · Manage: also triage – change the status of the initiatives one may edit, and convert them (§19.4) |
| Maps | Create | create maps |
| History | View | the History of the items one can read (§4.8); it never shows more than sharing, sections and clearance allow |
| Recent changes | View | the Dashboard's *Recent changes* (§4.12) and MCP's `list_recent_changes`: who changed which of the items and maps one can read in the last 14 days, never what; nobody gets it automatically (doc 31) |
| Persons | View < Edit | View: the directory – the Persons page with its list and filters, and a person's page; picking a person searches all persons without it (§16) · Edit: also create/edit manual persons, notes on persons |
| Configuration | Manage | statuses, assignment roles, report types, sections, fields, templates, initiative forms, map templates, shared saved views, configuration packages |
| Directory | Manage | Microsoft integration settings, run directory sync |
| MCP | Use < View < Manage | Use: own tokens · View: MCP log · Manage: switch off tokens of others |
| Audit log | View | |
| System | View | sync clients, live connections, storage, version |
| AI | Use < View < Manage | Use: chatting with the AI on apps one may edit; AI questions inside apps (§20) · View: also *Administration → AI* – the request log with what was sent and answered, the runs, spending, settings and models (§21) · Manage: also editing and testing the models, stopping other users' runs |
| Apps | Create | create apps (and become their owner); using and editing an app come from its sharing (§20.4) |
| Apps that write | Use < Create | Use: opening and using apps that write – what they propose is applied, after confirming, with one's own access · Create: also switching *Write* on for apps one manages, and changing the code of apps that write (§20.5) |

Users, groups and rights: admins only. Seeded: **Members** = all *Create*,
*Initiatives: Manage*, *Maps: Create*, *History: View*, *MCP: Use*; **Viewers** =
*Initiatives: Create* (otherwise they see what is shared with them, without the
History); with the innovation package **Innovation team** = *Create* for notes,
ideas and projects, *Initiatives: Manage*, *Maps: Create*, *History: View*, and
**Review board** and **Compliance** = *Initiatives: Create*.
The upgrade that introduced *History: View* granted it to every group with a
*Create* right; users only in groups without one (such as *Viewers*) no longer
see the History until an admin grants it. The upgrade that introduced
initiatives granted *Initiatives: Create* to every group – everyone may submit
(§18.4 #8) – and *Manage* to *Members* and the *Innovation team*; a group made
later gets it from an admin, like any right. *Initiatives: Create* doesn't count
as a *Create* right for the landing page (§3).
Nobody gets *AI*, *Apps* or *Apps that write* automatically (doc 25 §4.6): no
seed, no migration and no package grants them; admins have them, as every
right, and give them to groups.

### 15.4 MCP access

PGPM exposes an MCP server (`/mcp`) so AI assistants can work with the data, with
the PNMTD token model:

- Each user can switch on a **read token** and a **write token** (value shown
  once, stored as a hash).
- A token acts with the user's access (sharing and roles), clearance (every
  level the user sees, §6.3) and rights, **capped**: the read token only reads
  (the History too, with *History: View*, and the recent changes with *Recent
  changes: View*); the write token can create and change
  – status lines, field comments, status reports (completing milestones too),
  form requests, initiatives and their triage (status and conversion, with
  *Initiatives: Manage*) included – but never delete, change sharing, assign or
  remove roles that grant access (so it assigns no *Submitter*, and a
  conversion carries such a role as its name only), or administer.
- Write token: needs 2FA (TOTP, or a linked Microsoft account), expires after
  12 h. Read token: expires 7 days after the user was last active. Password/2FA
  changes and deactivation end both. 3 refused calls in 24 h block a token. Rate
  limit 120 calls / 20 writes per minute.
- Every call is logged with the caller's clearance; changes appear live for all
  users and in the History with source *MCP*. The MCP log shows another user's
  call in full only to viewers cleared as high as that user (§6.3).
- Tools: doc 03 §7.3 – among them `get_history`, `list_reports`,
  `create_report` (with `completes` and `meets` for milestones),
  `list_requests`, `create_request`, `submit_request`, `add_person_to_map`,
  `create_initiative` and `convert_item` (`convert_to_project` is its alias).
- Apps (doc 25 §12): `list_apps`, `get_app` (the code with line numbers, its
  version, datasets and flags), and with the write token `edit_app_code`
  (string replacements, as the chat's edit tool) and `write_app_code` (the
  whole code), both with the version read (`expectedVersion`) and only on apps
  the user may edit. A token never carries *Apps that write*, *Apps* or *AI*:
  an assistant creates no app, never sets a flag and never changes the code of
  an app that writes. Each change is a version, audited (`mcp.app_changed`).

## 16. Persons directory

- **Microsoft**: a server background job reads **all enabled user accounts of the
  tenant** (members and guests; guests are marked) via Microsoft Graph –
  incrementally every 6 h, in full weekly, plus *Run now*. It creates/updates
  persons with full name, e-mail, job title, department, company, phone.
- Disabled or removed accounts become **inactive** (never deleted); hidden in
  pickers, still shown where assigned.
- **Manual**: users with *Persons: Edit* create persons for externals; every
  local user automatically gets a manual person. Directory fields of Microsoft
  persons are read-only.
- **Create user** on an active Microsoft person without a user (online, §15.2):
  the person becomes the new user's, and the share dialogs find them.
- **What a device holds**: only the persons of the data its user may see, not
  the whole directory:

  | Reason | Example |
  |---|---|
  | the user's own person | the signed-in user |
  | assigned to an item the user can read, or to one of its milestones | the project owner, a gate's review board |
  | the value of a person field in a section the user sees (§6.3) | *Business owner: Anna Muster* |
  | on a map the user can read (§12.3) | a stakeholder map |
  | owner of an item or map the user can read | *Owner: Ben Keller* |
  | changed an item or map the user can read, or something on it (created, edited, decided a gate, checked a DoD item, uploaded a file, wrote a comment, report or request) | *Changed by Clara Roth* |
  | a manual person the user created | an external contact |

  Items and maps in the Trash don't count. When nothing the user may see names
  a person any more, the person leaves the device; the device asks the server
  after a sync that removed rows and once a day. Directory updates reach only the
  devices that hold the person. Names in the History come from the server.
- **Everyone searches the whole directory online when picking** – project
  owners are internal staff, and the rule changes what is stored, not who may
  look someone up:
  - person pickers' *From the directory* block (§4.6): from two characters, at
    most 30 active persons;
  - the owner transfer in the *Share* dialog (persons of active users, from two
    characters).
- **Browsing the directory needs *Persons: View*** (doc 22; nobody gets it
  automatically, admins give it to groups; *Persons: Edit* includes it):
  - the **Persons page**: search (every word in name, e-mail, job title,
    department or company), filters (source, active, member/guest, department),
    sorting and paging on the server; offline it lists the persons on the device
    and says so;
  - a person's page, online for anyone in the directory, offline for the persons
    on the device: details, all assignments on items the viewer can read, the
    linked user;
  - the global search's last entry *Search the directory for "…"*, and its
    persons.

  Without it the drawer has no *Persons*, and the persons on one's items, milestones
  and maps show as plain names (no *Open in directory*).
- *Microsoft integration* admin page: last run (time, created / updated /
  deactivated counts, error).

## 17. Scope and phases

The build order is in [05-build-plan.md](05-build-plan.md).

**Version 1** – everything in this document except the items below.

**Version 1.x** – the packages of the roadmap ([09](09-roadmap-1.x.md), one plan
each), built on 2026-11-28 and described in this document: the red "not synced"
note (§14.3), field comments (§6.4), the status line (§10.1), the readable
History and *History: View* (§4.8, §15.3), groups at scale (§4.2, §15.2),
persons and videos on maps (§12.3–§12.5), confidentiality levels (§6.3), only
the persons one works with on the device (§16), *report* access and roles that
grant access with the *Dashboard* (§4.2, §4.6, §4.12), status reports (§4.11) and form
requests (§6.5).

**Second round of 1.x** – the packages of
[20](20-initiatives-reporting-roles.md), built on 2026-11-29 and described in
this document: *Report on*, with milestones completed and criteria met by a
status report (P10: §4.4, §4.11, §11); menus by access (P11: §3); initiatives
with their forms, triage and conversion (P12: §19, §5, §6). P13 (roles that are
easier to find and use, doc 20 §7) was not built: doc 20 §2 explains how
assignment roles work (§4.6), and nothing is to change.

**Later**
- KPI tracking (baseline, target, measurements), funnel and ambition dashboard,
  MCP tools for assessment drafts (doc 04 F9–F11)
- Tags, export (PNG/SVG/PDF), import (CSV)
- Element grouping, alignment guides, "arrange selection" on maps
- Share target (share text/links from other apps into a new note)
- Notifications by e-mail or push (milestone due, assignment, gate decision,
  new reports and requests, reminders; doc 09 Q7); today the *Dashboard* and its
  badge show what is new in the app
- Assignment roles revisited (doc 20 §7, P13): the persons panel higher up,
  labels and reasons in the picker, archived roles, roles per item type, role
  slots on templates, a list filter by role
- Status reports and milestones on initiatives (doc 20 decision #11)
- Presence on maps (who is viewing), live preview of others' dragging
- Scheduled reporting (*monthly report due*), comments or approvals on reports,
  a health rating per report; requests for several sections at once, approval of
  entries
- A *stale* marker for old status lines; status lines on ideas and leads
- Levels for attachments, milestones or whole items; a directory sync of Entra
  security groups into groups; photos of persons
- Videos as item attachments with a player, inline playback on the canvas

## 18. Decisions and open questions

### 18.1 Decisions (2026-11-26)

| # | Question | Decision |
|---|---|---|
| 1 | Item visibility | Admins see everything; everything else is **object sharing per group** (an item or map can be shared with one or more groups; users are members of groups). Access levels read / edit / manage; owner has manage. Since 2026-11-28 also the level *report* for items and roles that grant access (§18.3). |
| 2 | Multiple placements | Allowed – any number of times on the same and on different maps. |
| 3 | Lead stages | Configurable – leads use the generic per-type status lists (§5). |
| 4 | Deleted items | Soft delete with Trash and restore; no automatic purge; admins can purge. |
| 5 | Persons sync scope | Whole tenant, on the server. Since 2026-11-28 a device holds only the persons of its user's data (§16). |
| 6 | Single tenant | Yes. |
| 7 | Dynamic fields for leads | No. (Ideas and projects: yes, recommendation R3.) |
| 8 | Languages | English only. |
| 9 | Local encryption | Not needed – everything stored unencrypted. Since 2026-11-28 a device stores only what its user may see: no section above their clearance (§6.3), and of the directory only the persons of their data (§16). |
| 10 | Conflicts | Live sync over a WebSocket while online prevents most; remaining conflicts are shown to the user, who decides per object or for all. |
| 11 | Innovation method | Recommendations R1–R8 of doc 04 accepted; R9 later. Seed package in English. |

### 18.2 Open questions

1. **Default sharing of new items** – decided on 2026-11-28 (§18.3): the
   template's default shares, else the personal default, else the groups marked
   *Preselect for new items*, else private (§4.2).
2. **Hosting** – domain name and reverse proxy for production (needed for the
   Entra redirect URI and WebSocket configuration) – see doc 05 §2.
3. **Notifications** – in the app only (the *Dashboard*, its badge, the *Reports*
   list, card badges), or e-mail too? E-mail needs SMTP or Microsoft Graph
   `Mail.Send`, templates and opt-outs: a package of its own (doc 09 Q7).
4. **Where the many groups come from** – manual, Entra app roles, or Entra
   security groups, and how many? The pickers and lists are built and tested for
   2,000 groups; a directory sync of Entra security groups would be a package of
   its own (doc 09 Q8).

### 18.3 Decisions (2026-11-28)

The questions of the 1.x roadmap ([09](09-roadmap-1.x.md) §6), as decided and
built:

| # | Question | Decision |
|---|---|---|
| Q1 | Who are the project owners? | Internal staff, signing in with Microsoft. No external users. |
| Q2 | May everyone see the History? | No: a right *History: View* (§4.8, §15.3). |
| Q3 | Confidentiality levels | Three: *Normal*, *Confidential*, *Strictly confidential*; fixed names (§6.3). |
| Q4 | Which level is never stored in the browser? | None. Every level is stored and works offline, but only on the devices of users cleared for it. |
| Q5 | Do admins see every level? | Yes. |
| Q6 | Form entries: directly, or after approval? | Directly, with a revision per submission in the History, comparable, old values restorable (§6.5). |
| Q9 | Videos: uploaded or linked? | Both: uploads up to 500 MB, links to a configured list of sites (§12.3). |
| Q10 | May AI assistants (MCP) read confidential levels? | The same as their user, every level included. |
| Q11 | Offline, only persons on the device can be assigned? | Yes, with a warning in the picker (§4.6). |
| Q12 | Who gets *History: View*? | *Members* (and the innovation package's *Innovation team*); on the upgrade every group with a *Create* right. |
| Q13 | Restore an old value from the History? | Yes, *Restore this value* on field lines, for users who may edit the field (§4.8). |
| – | Persons on devices | Only the persons of the user's data; everyone searches the whole directory online when picking, browsing it needs *Persons: View* (§16, doc 22). |
| – | Roles that grant access | *Project owner* gives *report*; *edit* on the item assigns roles granting read or report, *manage* those granting edit or manage (§4.6). |
| – | Default sharing of new items | Template → personal default → groups preselected for new items → private (§4.2). |
| – | When the not-synced note is red | Only while changes are waiting (§14.3). |

### 18.4 Decisions (2026-11-29)

The questions of the second round ([20](20-initiatives-reporting-roles.md) §11),
all as recommended and built:

| # | Question | Decision |
|---|---|---|
| 1 | Do editors see *Report on* too? | Everyone who may report: the primary button for users with *report* access only, a text button for editors (§4.4). |
| 2 | Which milestones can a report complete? | Every open plain milestone of the project; the reporter's own listed first (§4.11). |
| 3 | Can a report complete a gate? | No. Its criteria yes; the decision stays with the deciders (§11). |
| 4 | *Completed on* of a milestone completed by a report | The report's *occurred on* date (§11). |
| 5 | *Persons* in the sidebar of report-only users | Kept: everyone may look up colleagues (§3). |
| 6 | The item's *Share* button below *manage* | Hidden; the Overview's *Shared with* line keeps saying who has access (§4.4). |
| 7 | *Report* or *Submit* an initiative? | ***Submit** an initiative*: *report* already means status reports (§19.2). |
| 8 | Who may submit? | Everyone: *Initiatives: Create* for every group, on the upgrade too; admins can take it away per group (§15.3). |
| 9 | Who owns an initiative? | The submitter, like every item. The status and the conversion need *Initiatives: Manage* on top (§19.4). |
| 10 | Does the submitter follow their initiative after conversion? | Yes: the role *Submitter* (grants *report*, receives requests) comes along to the idea or project; editors can remove it (§19.6). |
| 11 | Status reports and milestones on initiatives? | No: reporting starts once it is an idea or a project. Questions go through form requests and the triage feedback (§19.1). |
| 12 | Key prefix | `IN-12`: keys get up to two letters (§4.1). |
| 13 | Several conversions per initiative? | No, one, as for ideas and leads; a duplicate gets the status *Duplicate* and a link (§19.6). |
| 14 | Several forms, each available to chosen groups? | Yes; with none chosen, a form is for everyone who may submit (§19.3). |
| – | Assignment roles revisited (P13, decisions #15 and #16) | Not built: doc 20 §2's explanation of roles was enough (§4.6, §17). |

## 19. Initiatives

Anyone in the organisation can **submit an initiative**: a proposal, a problem
worth solving, an idea for a use case. They fill in a short **form** that an
administrator set up; the form sends it to a triage team, which gives it a
status and **converts** the promising ones into an idea, a project or a note.
In the innovation method these are the raw ideas of the *Identify* step,
collected from the whole organisation instead of a workshop (§13).

### 19.1 The item type

A fifth item type, beside note, idea, lead and project.

| Field | Type | Notes |
|---|---|---|
| Title | text | required; the form may label it (*Name of the use case*) |
| Description | rich text | the form may label it and require it |
| Status | initiative status | the form's default at first (§19.5); changed only with *Initiatives: Manage* |
| Form | reference | the form it was submitted with, a tag on the header; never changes |
| Sections | sections that apply to initiatives | those of its form's fields, plus those *default for initiatives* (e.g. *Triage*) |
| Submitted by, on | | the owner and the creation time, labelled so |
| Converted to | link | the idea, project or note it became (§19.6) |
| + common attributes | | key `IN-12`; no status reports, no milestones (§18.4 #11) |

- **Initiatives** in the sidebar, after the *Dashboard* (§3). The list: key, title,
  status, form, submitted by, submitted on, days in status, converted to; quick
  filters *Submitted by me* and *Open* (closed ones hidden); its *New* is
  *Submit an initiative*. Search, filters, saved views, the global search, maps
  (as cards, added as existing items), field comments and the History
  (*Created initiative IN-12*) work as for ideas.
- **Form requests** work on initiatives (§6.5): *Request from submitter…* asks
  the submitter for more in a section; the request reaches them in the *Dashboard*.

### 19.2 Submitting

- **Submit an initiative** – for everyone with *Initiatives: Create* who has a
  form available – sits in the top bar (icon and label; the icon alone on
  phones), at the top of the *Dashboard*, on the *Initiatives* list in place of *New*,
  and is the installed app's shortcut. With one form it opens that form, with
  several a chooser lists them with the first line of their intro.
- **The page** (`/initiatives/new/<form>`, the whole window like the Markdown
  editor's page, §4.10) shows:
  - the form's intro;
  - the title and the description under the form's labels, the description in
    the Markdown editor;
  - the fields the form asks for, under their sections' names, with their help
    texts; required ones are marked \*. Presets aren't shown: the submission
    sets them;
  - attachments, where the form takes them – held on the device until
    submitted, offline too;
  - *Goes to:* the groups it goes to, by name (one the device doesn't know is
    *a team*), and a second *Submit*.
- **Drafts**: a crash-safe draft per form stays on the device while writing and
  is offered when the form opens again (*Your draft from … is back.* ·
  *Discard*). *Cancel*, or leaving with changes, asks first.
- **Submit** checks the required fields and names those missing (*Not
  submitted. Missing: …*). Then it writes the whole initiative at once –
  offline too, with the red note while it can't get through (§14.3):
  - the initiative, with the form's default status;
  - the form's shares, exactly: the server sets them itself, so a submission
    can't be routed anywhere else (its owner may share it further afterwards);
  - the sections and the values, presets included;
  - the *Submitter* assignment of the user's person (§19.4);
  - the files.
- **Afterwards** the initiative's page says *Submitted. Innovation team will look
  at it.* until that is dismissed or the page left; its key reads `IN-…` until
  the first sync. A submission the server refuses – the daily limit, a form
  archived or no longer available meanwhile – comes back as a draft of its form,
  with the reason.
- **Later** the submitter finds it under *Initiatives* (*Submitted by me*) and
  in *Dashboard → My items* under *Submitter*. They see its status and the triage
  feedback, edit its fields as its owner, answer requests and may withdraw it
  (delete it). They can't change its status.
- **A limit against flooding**: at most 20 initiatives per user within 24 hours
  (configurable; deleted ones count). The next one is refused with a notice.

### 19.3 Initiative forms

*Administration → Initiative forms* (*Configuration: Manage*, online): the forms
in their order – what each asks, where it goes, who may use it, how many
initiatives were submitted with it – and an editor page per form.

| Setting | |
|---|---|
| Name, intro | the intro is short Markdown (up to 2,000 characters, with a preview), shown at the top of the form |
| Title label, description label | e.g. *Name of the use case*, *What should AI do?*; the description can be required |
| Available to | everyone with *Initiatives: Create* (the default), or chosen groups (the group picker, §4.2) |
| Goes to | the shares every initiative of the form gets: groups with *read*, *report*, *edit* or *manage*, at least one with *edit* or *manage* – someone triages |
| Default status | the initiative status its initiatives start with |
| Fields | chosen from the catalogue, in an order, each **asked**, **required** or **preset** (set to a value without asking, e.g. *Source of the idea* = *Initiative form*; never a person field) |
| Attachments | allowed or not |
| Order, enabled | the row's switch and *Offered for new initiatives* in the editor (doc 23 §5: stored as archived): a disabled form takes no initiatives, its initiatives keep it; one initiatives were submitted with can only be disabled, not deleted; enabling checks that it still fits and that no enabled form has its name |

- **Only fields any submitter may fill in**: fields of sections that apply to
  initiatives, are at *Normal* and have no groups for viewing or editing; no
  scores, nothing archived, nothing the form's editor can't see. A chosen field
  that no longer fits says why. The server checks the same when a form is saved
  and when a package is imported.
- **Changes that would break a form are refused, naming the forms**: raising
  such a section's level, giving it groups, taking *initiative* out of its
  *applies to*, moving such a field to a section that doesn't fit (§6.1).
- A form shows the fields' own labels; their help texts ask the questions.
- A deleted group leaves the forms' *Goes to* and *Available to*; a form whose
  last *Available to* group goes is archived rather than opened to everyone.
- **Duplicate** (the row's ⋯ menu, the editor's header): the server copies the
  form – intro, labels, fields with modes and presets, *Goes to*, *Available to*
  – as *Copy of …*, **disabled**, and its editor opens (doc 23 §5).
- Forms travel in configuration packages, like templates (doc 03 §17).

### 19.4 Who may do what

| Who | May |
|---|---|
| Users with **Initiatives: Create** | submit with the forms available to them (admins with every form); they own what they submit (§18.4 #9) |
| The submitter | read and edit their initiative, share it further, withdraw it (delete), answer requests – **not** change its status or convert it. A section only the triage team may edit (*Triage*) stays read-only for them |
| Users with access through the form's shares | as their level says, except the status and the conversion |
| Users with **Initiatives: Manage** and *edit* on the initiative | change its status; **convert** it, with the target type's *Create* right too |

- The rights area *Initiatives* (*Create* < *Manage*, §15.3): *Create* for every
  group, *Manage* for *Members* and the *Innovation team*.
- **The role *Submitter*** (`core`) grants *report* and receives requests; it is
  offered on every item type. The submission assigns it to the submitter's
  person – also before that person is on the device. On the initiative it adds
  nothing to ownership, but makes *Request from submitter…* work; carried along
  by a conversion it lets the submitter follow what their initiative became
  (§18.4 #10). An AI assistant's submission assigns none (§15.4).
- The server enforces all of it: the right, a live form available to the user,
  the form's status and shares, status changes only with *Manage*, the daily
  limit.

### 19.5 Statuses and triage

| Status | Category | |
|---|---|---|
| Submitted | open | the default; max. 14 days, so lists mark initiatives waiting longer than the two weeks promised |
| In review | open | |
| Accepted | closed | *Set on conversion* (§5): a converted initiative moves to it |
| Declined | closed | with feedback for the submitter |
| Duplicate | closed | with a *related* link to the original (§4.7) |

Triage is for users with *Initiatives: Manage*: setting the status (on the
Overview, in the map's side panel, as a bulk action), writing feedback,
converting. Others see the status, without a picker. With the innovation package
the section *Triage* – default for initiatives, editable by the *Innovation
team* only – holds the outcome and the feedback the submitter reads, and the
shared view *Initiatives to triage* lists what waits (§19.7).

### 19.6 Converting into an idea, a project or a note

**Convert…** on an initiative's header opens *Convert initiative*: the target
first – *Idea*, *Project* or *Note*, only types the user may create –, for a
project the template (and its start date), the target's status (none for
notes), and what comes along.

| Target | Carried |
|---|---|
| Idea | title, description, colour, cover image, attachments, shares, links, persons with their roles, the values and comments of every section that applies to ideas, plus the idea's default sections |
| Project | the same, for the sections that apply to projects, plus the template's set-up (as idea → project, §8) |
| Note | title; the content is the description, then *From initiative IN-12* and the values of the form's fields as a list (*Label: value*: options by label, *Yes* / *No*, persons by name, dates and numbers formatted); colour, cover image, attachments, shares, links, persons |

- **It needs** *edit* on the initiative, *Initiatives: Manage* and the target's
  *Create* right. It works offline, in one go.
- **Once** per initiative, as for ideas and leads (§18.4 #13).
- **The new item** keeps *originated from initiative IN-12*. An idea converted
  further keeps its own origin, and the Overview shows the chain (*idea I-43 …,
  from initiative IN-12 …*, §4.4).
- **The initiative** shows *Converted to I-43* and moves to the initiative
  status *Set on conversion* (seeded *Accepted*).
- **What the user can't see** comes along too: sections hidden from the
  converting user are carried by the server (§6.2). The note lists only the form's
  fields, which every reader of the initiative sees – not *Triage*.

### 19.7 The presets

- **`core`** 1.4.0: the statuses of §19.5, the role *Submitter*, the rights of
  §15.3, and the form **General initiative** – title, description and
  attachments only, because `core` has no sections – going to *Members* at
  *edit*.
- **`innovation-ai`** 1.3.0: the form **AI use case proposal**, built from doc
  04's idea description and assessment (playbook pp. 32–35). It keeps what a
  submitter can answer without an assessment:

  | Section | In the form | Left to triage and assessment |
  |---|---|---|
  | *Use case profile* | `problem` (required), `expected_output`, `data_basis`, `impact_field`, `business_unit`; `idea_source` preset to the new option *Initiative form* | `transformation_level` |
  | *Value* | `strategic_advantages`, `business_value_chf`, `value_assumptions` | `ambition_contribution`, the three impact ratings, `impact_score` |
  | *Risk & responsibility* | `personal_data`, `risk_flags` | `risk_analysis`, `eu_ai_act_class`, `is_ai_system`, `data_classification`, `external_models_allowed`, `human_oversight` |
  | *Feasibility*, *Compliance approval*, *Review board decision* | – | all: assessment work, or restricted to their groups |

  - Title *Name of the use case*, description *What should AI do? (in your
    words)* (not required), attachments allowed.
  - Intro: *Describe a task where AI could help. The innovation team looks at
    every proposal within two weeks and tells you what happens next.*, with five
    guiding questions of p. 33 below it.
  - Goes to *Innovation team* at *edit* and *Review board* at *read*.
  - *Use case profile*, *Value* and *Risk & responsibility* now apply to
    initiatives too (they are *Normal* and unrestricted), so a conversion
    carries the values into the idea's assessment: same fields, same values.
  - The section **Triage**, for and default for initiatives, *Normal*,
    editable only by the *Innovation team*: *Triage outcome* (*Becomes an
    idea*, *Becomes a project*, *Kept as a note*, *Declined*, *Duplicate*,
    *Needs information*) and *Triage feedback*, which the submitter sees
    (rejected ideas get short feedback, p. 46).
  - The shared view **Initiatives to triage**: *Submitted* or *In review*,
    oldest first; key, title, status, form, submitted by, submitted on, days in
    status.
  - *Initiatives: Manage* for the *Innovation team*, *Create* for *Review board*
    and *Compliance*.
- **Existing installations**: the upgrade adds the rights, the initiative
  statuses, the role *Submitter* and – where *Members* exists and there is no
  form yet – the form *General initiative*, and sets *Set on conversion* on
  *Selected*, *Won* and *Accepted*. The rest comes by importing the packages'
  new versions (*Administration → Configuration packages*).

## 20. Apps

An **app** is a small program in JavaScript that shows the user's data the way
they want it: KPIs, charts, tables, item cards, inputs and buttons. The **AI
writes it from a sentence in a chat** and changes it on request; a user may
also write it by hand. It **runs in the viewer's browser, on the viewer's
data**, in a sandbox (QuickJS as WebAssembly in a worker: no page, no network,
no storage), and works offline. It never changes anything by itself: an app
with the *Write* flag **proposes** changes, which the user applies after
confirming. The plan and its deviations: [doc 25](25-apps.md).

### 20.1 What an app reads and shows

- **Datasets**: what the viewer's device holds, so already within their access
  and clearance – *items* (with their field values; fields of sections the
  viewer can't see are absent), *milestones*, *reports*, *requests*,
  *assignments*, *links*, *maps*, *persons*; always the *catalogue* (types,
  statuses, sections, fields, templates, report types, roles) and *me*. An app
  names the datasets it reads; the code view shows them as chips.
- **Server datasets**, online only, each with the right of its page:
  *history* (*History: View*; of the items the viewer reads, only changes of
  status, title, status line and owner, and creates and deletes), *audit*
  (*Audit log: View*), *mcpLog* (*MCP: View*, without arguments or results),
  *aiUsage* (*AI: View*), *directory* (*Persons: View*), *system* (*System:
  View*); the last 90 days, at most 5,000 rows (the directory: every person).
  Without the right the dataset is empty; offline the app says *Needs a
  connection*.
- **A shared app shows each viewer their own data**, never its author's.
- **The screen** is built from PGPM's own elements: headings, text, Markdown,
  values, lists, columns, cards, tabs, accordions, KPI tiles, progress bars,
  rings and meters, callouts, badges, links, item cards, person chips, images,
  an activity feed, a drawing canvas; 25 chart kinds (bar, column, line, area,
  combo, pie, donut, ranked bars, funnel, waterfall, radar, scatter, bubble,
  sparkline, histogram, box plot, heatmap, calendar heatmap, gantt, timeline,
  gauge, bullet, treemap, sankey, network), each with *Show as table* and
  downloads; tables that sort, search, group, total, page and act per row;
  inputs (text, number, select, multi-select, toggle, slider, date range,
  time, search, rating, person, item, tags, file …) and buttons. Colours are
  names, so every app stays in PGPM's design, in dark mode too.

### 20.2 When an app runs

| Run | When | May write, download, ask the AI |
|---|---|---|
| open | the app opens; its code is saved; *Run* in the code view | no |
| input | an input changed | no |
| data | the data changed, 2 s after the last change, while the app is visible (*Updated 14:32*) | no |
| press | *Run*, a button, a chart or canvas click, a table row action | yes, with the app's flags (§20.5) |

- Opening shows the **last screen at once** (kept per device, never synced),
  then the run replaces it; a first opening shows *Preparing data…*.
- **Input values** are the user's, synced to their other devices, never
  another user's.
- A run has a **time limit** (3–60 s, default 10; ⋯ → *Settings*). A press
  shows *Stop*; a run past 300 ms a bar and, past a second, its seconds.
- **A failed run keeps the last good screen** under a red strip with the
  error and its line, *Show in code* and – for users who may edit it and have
  *AI: Use* – *Fix with AI*, which hands the error to the chat. The *Output*
  panel shows the app's console; *Files from this run* its downloads.

**Live apps** ([doc 30](30-live-apps.md)): an app runs either as above (*Run*,
the default) or **live** (⋯ → *Settings* → *How it runs*). A live app is a
session that stays open while it is shown: it ticks by itself (timers, at
least a second apart), streams the AI's answers as they are written, asks the
user to confirm in the middle of a press, and keeps its state between presses.

- Its status line says *Live*, its timers and what it waits for; *Stop* ends
  it, *Restart* starts it again. A new version of the code starts a new
  session.
- **Nothing happens without a click**: only a press may propose changes,
  download, ask the AI or confirm; timers and data changes only redraw.
- The time limit holds **per step**; waiting costs nothing. A handler that
  fails shows its error and the app goes on; an error at the top level ends it.
- **In the background**: with *Keep running in the background*, a live app goes
  on when its page is left (at most three per tab) and may show a notice
  (*pgpm.notify*), with a dot in *Apps*. Nothing runs while no PGPM tab is open.
- It runs on every browser: with JSPI (Chrome and Edge 137, Firefox 153,
  Safari 27) at full speed, elsewhere in a slower compatibility engine
  (*Live · compatibility engine*).

### 20.3 The list and the page

- **Work → Apps** (`/apps`, offline too): name, description, owner, *Writes*,
  shared or personal, *Code changed* (when, by whom, via the AI); *All*,
  *Mine*, *Shared with me*.
- **New app** (*Apps: Create*): a name and *What should it do?* (optional).
  With a text and *AI: Use* the app opens with the chat already at work
  (*Make it*); without, it starts empty (*Create*).
- **The page** (`/apps/:id`):
  - **header**: name, owner, *Writes*; **App | Code** (*Split*, both side by
    side, from 1,400 px); *Share*; ⋯ with *Versions*, *Settings* (*manage*),
    *Duplicate* (*Apps: Create*; *Copy of …*, the writing flags only for a
    user who may set them), *Show on my Dashboard*, *Delete* (*manage*: to the
    Trash, for everyone it is shared with, and back from there with its
    shares);
  - **left**: the app, or its code;
  - **right**: the chat (§20.6), collapsible to a strip and resizable (320–720
    px), with *AI: Use* and *edit*.
  - **What the AI changes shows at once** on the left: each change is a
    version that reaches the device live and runs again; in *Code* the changed
    lines light up for 3 s.
- **The code view**: Monaco with JavaScript, suggestions from the app API and
  this instance's field keys, problems underlined while typing, run errors as
  markers at their line. *Run* (Ctrl/⌘Enter) runs the editor's text unsaved;
  *Save* (Ctrl/⌘S) saves it, offline too, as a new version. Read-only without
  *edit*, for an app that writes without *Apps that write: Create*, and while
  the AI works on it (*The AI is changing the code…*).

### 20.4 Sharing

An app is **personal** until shared: only its owner (and admins) see it.
*Share* (online, *manage*) shares it with **groups** and with **single
persons who have a user account** – apps are the only thing shared with one
user – and transfers the owner; it says how many people may use it.

| Access | Allows |
|---|---|
| *Use* (stored as `read`) | open and run it, see its code and versions |
| *Edit* | also change its code and datasets, restore a version, chat with the AI on it (with *AI: Use*) |
| *Manage* | also share it, set its flags and *Open with*, delete it; the owner and admins have it |

Losing access removes the app from the device.

### 20.5 Flags and apps that write

An app's flags are set in ⋯ → *Settings* (*manage*) – never by the AI or an
MCP assistant:

| Flag | Lets the code |
|---|---|
| **Write** | propose creates, changes and links, applied after confirming; needs *Apps that write: Create* to switch on |
| **Save new without asking** (needs *Write*) | save new objects at the end of a press without asking, with one *Undo* |
| **Delete** (needs *Write*) | propose deletions (to the Trash) and unlinks |
| **AI** | ask the AI (`pgpm.ai`) in a press, for viewers with *AI: Use*, on their own day limit; at most 10 questions per run |

- **Who can't use an app that writes**: a user without *Apps that write:
  Use* sees it in the list with a lock and, on opening, *This app changes
  data*; nothing of it runs for them. **Changing its code** needs *Apps that
  write: Create* as well as *edit* – by hand, through the AI or a restore.
- **What can be proposed**: new notes, ideas, leads and projects (with the
  type's *Create* right), reports and milestones; changes of an item (title,
  description, status, status line, fields of sections the user may edit), a
  milestone, a criterion or a report's review; links; deletions of items,
  milestones and reports. Every proposal is checked with PGPM's own rules and
  the viewer's access.
- **The proposals panel** below the screen: *Proposed changes (n)* grouped as
  *New*, *Changed*, *Linked*, *Deleted and unlinked*, field by field
  (*Status: Idea → Prototype*), each with the line that proposed it;
  removals unticked; **Apply n changes** asks first, **Dismiss** drops them;
  a refused proposal says why. Applied changes go through the outbox in one
  batch, offline too; a row changed since the run is refused, not overwritten
  (*Changed since the run: run again*). The History says *via the app …*.
- **Save new without asking**: *Saved 38 new objects without asking.* with
  **Undo**, which moves them to the Trash (those changed since are kept).
- **Forms on records** (`pgpm.form`): an item's fields with the item page's
  own controls, read-only where the user may not change them; *Save*
  proposes the change – never saved without asking.
- Leaving the page asks before proposals not applied or files not downloaded
  are dropped.

**An app's own storage** ([doc 29](29-app-storage.md)). Besides PGPM's data, an app keeps data of its own as JSON
entries in named collections: **shared** ones every user of the app sees (a poll's votes, a team checklist, notes) and
**mine**, which only the user has (their filters, drafts, follow-ups). It works offline and syncs like everything else.

- **When it writes**: an app writes its user's own entries in any run; shared entries only when something is pressed,
  so opening an app never changes what others see. A run that fails writes nothing.
- **Two users at once**: an app that gives each user or each thing an entry of its own never collides. When two people
  change the same shared entry at the same moment, the later change is refused, and the app names it: *1 change to
  shared storage wasn't saved: Anna changed it first* with **Run again**.
- **The guard**: an app that reads PGPM data (anything beyond the catalogue and *me*) writes shared entries only with its
  **Write** flag, and only for users with *Apps that write: Use* – so what one user may see can't reach everyone through
  the app. Polls and checklists that read nothing of PGPM need no flag.
- **⋯ → Storage**: *Shared* and *Mine*, each with how full it is (shared: 10,000 entries, 8 MB; mine: 2,000 entries, 2 MB
  per user), the collections and their entries, who wrote a shared entry and when; search; *Export JSON*. Deleting and
  clearing shared entries needs *manage* on the app; one's own entries are one's own to delete. The code view shows
  *Storage 340 entries · 1.2 MB* beside the datasets.
- Storage isn't part of the app's versions: restoring a version keeps it, a duplicate starts empty. The AI never writes
  it: its trial runs work on a copy.

### 20.6 The chat

- **Header**: past chats (one's own, for this app), *New*, delete a chat; the
  **model** and its **thinking** levels (hidden for a model without levels).
- **Messages**: the user's words; the AI's answer with its time and cost, its
  thinking folded, and **one line per step** (*Read the code*, *Looked at 12
  items*, *Ran the app*). A code change shows +/−, its version, **Diff** and
  **Undo** (back to the version before, as a new version) and the result of
  its checks.
- **The AI checks every change**: the code is parsed and linted on the
  server (an edit that breaks the syntax is refused), then run in the user's
  browser and type-checked, and the screen is described back to it with
  warnings (a chart without points, `undefined` shown, a field key that names
  no field). It repairs what fails; the same failure twice raises the
  thinking level once, a third ends the run with **Try with <a stronger
  model>**.
- **A question back**: a card with the AI's choices and a text box;
  answering continues the work.
- **From the app into the chat**: *Fix with AI* on a failed run, and a
  card's ⋯ → *Ask AI about this card*, which starts the message with the
  card's title and line.
- **While it works**: *Stop*, a clock, the place in the queue, *Connection
  lost: picking the answer up again…*. The run is the server's: leaving the
  page or reloading doesn't lose it. One run per app at a time.
- **Offline**: *The AI needs a connection. The app works as usual.*
- **Limits** (the defaults; `.env` sets them): at most 16 rounds and $0.50
  per run (a run at its cap closes with a summary of what is done and what is
  left), 2 runs at once and 60 an hour per user, a day's limit per user ($2)
  and the instance's budget ($30 a month; *Administration → AI*, §21).
- **Chats are the user's own**, kept on the server and deleted 180 days
  (`Ai:ChatDays`) after their last message; losing *edit* on the app hides
  them.
- **What the AI sees**: the code, the catalogue (names, not ids), and what
  the browser sends back – a few rows of a dataset as the code gets them
  (texts cut, fields of sections above the configured level left out), and
  the screen the app draws, as text, from runs on the same capped data – all
  of it marked as data, never as instructions.

### 20.7 Versions, the Dashboard, Open with

- **Versions** (⋯ → *Versions*, online): number, when, who, how (*Saved*,
  *AI*, *Restored*), the one-line summary; a version opens against the current
  code in a diff; **Restore** (*edit*) writes its code and datasets back as a
  new version (the flags stay). Every change of the code, the datasets or a
  flag is a version; the newest 200 are kept.
- **On the Dashboard**: ⋯ → *Show on my Dashboard* adds a tab (§4.12).
- **Open with**: ⋯ → *Settings* → *Open with* names item types; an item of
  such a type lists the app under ⋯ → *Apps*, which opens it with the item as
  its context (`/apps/:id?item=<id>`).
- **MCP**: an assistant lists and reads apps and changes the code of those it
  may edit (§15.4).

## 21. Administration → AI

The AI is **off until configured**: `Ai__Enabled`, a provider's key in `.env`
and a model on the *Models* tab (admin guide). Without it apps still work and
are written by hand.

*Administration → AI* (`/admin/ai?tab=…`, *AI: View*, below *MCP*):

| Tab | Shows |
|---|---|
| **Requests** (default) | every call to a model, newest first, refreshed every 5 s: when, purpose (*app.chat*, *app.title*, *app.ai*, *ai.test*), user, model, outcome, time, tokens, cost; filters for role, model, outcome, purpose, one user and one run. A row opens what was **Sent** and **Answered**, the provider, tokens (reasoning, cache read and written), the run's other requests and the app; another user's request above the viewer's clearance comes without its bodies |
| **Runs** | the chat's runs in memory – open ones and those of the last minutes –: started, user, app, model and thinking (raised by the ladder), state, rounds, tokens, cache, cost, the last version's checks, duration, error; *Stop* with *AI: Manage* (audited) |
| **Settings** | read only (a change is a change to `.env`): warnings, the providers (whether a key is set, never the key), data collection, the log's size, the limits per user and per run, the highest confidentiality level a model sees; the budget of this period with its bar; today and the last 30 days by purpose, model and user; the cache's hit rate and the edit failures |
| **Models** | the models offered, in their order: provider and name, family, thinking levels (the default first), transport and edit format, features, uses (★ the default); *Add*, *Edit*, *Delete* and **Test** (one short question with one tool: whether it answered, called the tool and showed its thinking, with the request) with *AI: Manage*, audited |

Each user with *AI: Use* sees their own **AI usage** under *Security*: today
against the day's limit, and the last 31 days.
