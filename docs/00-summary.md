# PGPM – Summary

> Status: v0.4 (2026-11-29) · one-page overview of structure and features, release 1.0, the 1.x roadmap and its second round as built.
> Details: [01 Functional overview](01-functional-overview.md) · [02 Data model](02-data-model.md) · [03 Implementation](03-implementation-reference.md) · [04 Innovation method](04-innovation-methodology.md) · [05 Build plan](05-build-plan.md) · [06 Security review](06-security-review.md) · [07 Performance](07-performance.md) · [08 Field comments (plan)](08-field-comments.md) · [09 Roadmap 1.x (plans 10–19)](09-roadmap-1.x.md) · [20 Report on, menus by access, initiatives (plan)](20-initiatives-reporting-roles.md)

## What it is

An offline-first web app (PWA) to capture and drive innovation work – from a
raw idea through assessment, prioritization, prototype and MVP to operation.
Everything is laid out on **maps**, shared with **groups**, and synced **live**
between all connected users.

## Building blocks

| Object | Purpose | Key features |
|---|---|---|
| **Note** | quick capture, learnings | content, pinned; linkable as *learning of* a project/idea |
| **Idea** | candidate use case | configurable status, assessment sections (ratings, scores), review-board decision, convert → project |
| **Lead** | external opportunity | configurable status (New → Won/Lost), organisation, value, probability, next action, convert → project |
| **Project** | the actual work | template, configurable status (per template), **status line**, sections & fields, milestones and **gates** with Definition of Done |
| **Initiative** | a proposal from anyone | submitted with a configurable **form** (fields of *Normal* sections only, routed to a triage group); *Submitted → In review → Accepted / Declined / Duplicate*; triaged and converted → idea, project or note |
| **Map** | visual workspace | *canvas* (free infinite board) or *matrix* (items placed by two scores) |
| **Person** | people directory | synced from Microsoft Entra (whole tenant) + manual externals; assigned to anything with a role (a configured role can grant access); a device holds only the persons of its user's data |
| **App** | own views and tools | a small JavaScript program the AI writes in a chat (or a user by hand): KPIs, charts, tables, inputs, buttons on the viewer's own data; runs sandboxed in the browser, offline too; personal until shared with groups or users; proposes changes only with its *Write* flag |
| **Status report** | what happened | on ideas, leads and projects: configurable type (*Delay*, *Milestone reached* …), title, short and long description, date, level; can update the status line and complete milestones (*Report on*) |

Common to all items: title, description, color, cover image, key (`I-42`,
`IN-12`), owner, sharing, assigned persons, attachments, typed links, history,
trash; status reports on ideas, leads and projects; an origin chain for
converted items.

## Screens

```
Sidebar                       Each item type                 Map
├─ Work                       ├─ List: search · filter ·     ├─ Canvas: toolbar · layers ·
│  ├─ Dashboard                     │   sort · columns · saved     │   filter bar · minimap ·
│  ├─ Initiatives             │   views · bulk actions       │   library panel
│  ├─ Maps (+ Templates)      └─ Detail: header (key,        ├─ Matrix: axes · quadrants ·
│  ├─ Apps                        status, owner, Share) +    │   "not yet assessed" tray
│  ├─ Projects                    tabs Overview · Reports ·  └─ Side panel (right, non-modal)
│  ├─ Leads                       Milestones · Links · Maps     opens on click
│  ├─ Ideas                       · History
│  ├─ Notes
│  ├─ Reports                 App: the app or its code · the AI chat on the right
│  └─ Trash                   (work entries only where the user may create or the
├─ Directory: Persons          device holds something for them)
└─ Administration: Users · Groups & Rights · MCP · AI · Statuses (roles, report types) ·
   Sections & Fields · Templates · Initiative forms · Configuration packages ·
   Microsoft integration · Audit log · System
Top bar: global search (Ctrl/⌘K) · Submit an initiative · sync indicator (live / offline /
pending / conflicts; red "not synced" note) · theme · user menu
```

## Features

**Items and configuration**
- Inline editing everywhere; Markdown texts with PNMTD's editor – *Visual*
  (WYSIWYG) or *Markdown* (source with preview) – pasted images and files,
  Mermaid diagrams, item links, crash-safe drafts.
- Configurable **statuses** per type (open / active / closed, max. days → *overdue*).
- Configurable **sections and fields** for ideas and projects: text, number,
  date (timebox), select (with points), person, URL, **rating 0–5 / n/a**,
  computed **score** (sum/avg/… e.g. feasibility index 58/65), optional
  one-line **field comments**. Sections can be visible/editable for specific
  groups only and have a **confidentiality level** (*Normal*, *Confidential*,
  *Strictly confidential*), seen only by users whose groups are cleared for it.
- **Project templates**: allowed statuses, sections, defaults, default shares,
  milestones and gates relative to the start date; switched on and off, and
  duplicated – as are initiative forms, fields, report types, map templates,
  milestones and items (notes, ideas, leads, projects).
- **Milestones and gates**: DoD checklist (done / n/a + evidence), gate decision
  go / no-go / iterate / pivot / park → suggested status change.
- **Links** between items: contributes to · learning of · depends on · related.
- Attachments with offline upload queue and cache; cover images.
- **Status reports** (configurable types, *needs attention*), written offline
  too; *Work → Reports* across all items. **Report on** a project, idea or lead
  from its Overview, on a project's milestones from the Milestones tab: a report
  can complete plain milestones and meet their criteria (never a gate's
  decision).
- **Initiatives**: anyone submits a proposal with a form an administrator set
  up (fields, labels, where it goes, who may use it); the triage team sets its
  status and converts it into an idea, a project or a note, which keeps its
  origin; the submitter follows it as *Submitter*.
- **Form requests**: a section's ⋯ menu asks the project owner to fill it out;
  entries apply directly, each submission a revision in the History.
- **History** as a readable diary (one entry per operation, names, dates and
  times, filters, timeline, *Restore this value*), for users with *History:
  View*; **Trash** with full restore (incl. map cards).
- the **Dashboard**: one's requests, items and recent reports, *Submit an
  initiative*; the landing page of users who only report.

**Apps and AI** ([25](25-apps.md))
- **Apps**: described in a sentence, written by the AI in a chat beside them,
  every change checked (parsed, run in the user's browser, the screen read
  back); the code in Monaco; versions with restore; Dashboard tabs; *Open with*
  from an item; server datasets (History, audit, logs, directory) with their
  rights; apps that write only propose, applied after confirming (rights
  *Apps*, *Apps that write*).
- **Administration → AI**: providers in `.env` (OpenRouter or any
  OpenAI-compatible server), models with thinking levels, the request log,
  runs, budgets per instance, user and run (right *AI*); off until configured.

**Maps**
- Infinite canvas: item cards (an item may appear any number of times, with
  the project's status line and a *Last report* badge), milestones/gates,
  timelines, **person cards** (with *Show assignments*), rectangles, ellipses,
  connected lines/arrows, text, images, **videos** (uploaded or linked; played in
  the side panel, never slowing a map); named layers with z-order, show/hide,
  lock (clicks go through, or *Locked, selectable*; a hint for whoever keeps
  clicking); shapes without fill let clicks through; grid, snap, minimap;
  undo/redo; clipboard; visibility filter; deep links.
- Click → side panel with quick edit; changes saved instantly, visible live to
  co-editors.
- **Matrix maps** (e.g. business impact × ease of implementation with *Star
  initiatives / Quick wins / Difficult but impactful / Limited interest*).
- **Map templates** for workshops (impact field 2×2, Crazy 8s, customer journey,
  funnel).

**Innovation method** (digitalswitzerland AI playbook, shipped as an editable
configuration package)
- Ambition → ideas (≥ 30, from workshops and from initiatives with the form
  *AI use case proposal*) → assessment (value, 12 feasibility ratings, risk
  flags, EU AI Act class) → matrix → review board → *AI use case* project →
  gates G0–G3 (PoC, MVP, rollout, impact review) with playbook checklists →
  operation; learnings as linked notes; AI-system inventory view.

**Access**
- **Sharing per item and map**: groups get *read*, *edit* or *manage* (items
  also *report*: read, write reports, fill requested sections); owner and admins
  have *manage*; private if not shared. Groups are picked by searching (built for
  thousands); new items get the template's, the personal or the preselected
  groups' sharing.
- **Roles that grant access**: assigning a person with a configured role (e.g.
  *Project owner* → *report*) gives their user access to the item.
- **Rights** = capabilities only (create per type, initiatives – submit or
  triage –, maps, History, configuration, directory, MCP, audit, system, AI,
  apps, apps that write); admins manage users/groups. The menu shows a work
  entry only where the user may create or the device holds something for them.
- Login: Microsoft SSO (Entra, app roles → groups) and local login with TOTP.
- **MCP server** for AI assistants: personal read/write tokens, capped rights,
  logged; search, create, update, rate, decide gates, place items and persons on
  maps, read the History, write reports (completing milestones), list, create and
  submit requests, submit and convert initiatives, read and edit apps' code – with
  the user's access and clearance, never granting access.

**Offline and sync**
- Installable PWA; all data user may see lives in the browser (IndexedDB),
  so everything incl. maps and scores works offline – confidential sections only
  on cleared users' devices, and of the directory only the persons of one's data
  (the whole directory is searched online when picking; browsing it needs
  *Persons: View*).
- Online: **live WebSocket feed** – others' changes appear in < 1 s; own changes
  sent ~0.2 s after an operation; polling fallback.
- Offline changes queue and sync on reconnect; while they wait, a **big red
  "not synced" note** replaces *Live*; colliding field changes become **sync
  conflicts** the user resolves (mine / theirs / edit, per object or all).
- Losing access removes data from the device; logout wipes it (stored
  unencrypted).

## Technology (one line each)

- **Backend**: .NET 10, ASP.NET Core, EF Core + PostgreSQL 18, single container
  (PNMTD stack); Microsoft SSO from GGITSV; Graph directory sync job.
- **Frontend**: Vue 3 + PrimeVue 4 (PNMTD design), Dexie (IndexedDB), Workbox
  service worker, SVG map renderer (PNMTD pan/zoom/drawer).
- **Sync**: PLM's cursor protocol without encryption + global sequence, sharing
  visibility, evictions, live WebSocket channel.

## Build order

0 Bootstrap → 1 Identity & rights → **2 Sync core** → 3 Items & lists →
4 Configuration & method → 5 Maps → 6 Directory & MCP → 7 Hardening & release.
Then the 1.x roadmap ([09](09-roadmap-1.x.md), built 2026-11-28): the red "not synced" warning; field comments,
status line, readable history with a right to see it, groups at scale, persons and videos on maps; confidentiality
levels, only the persons one works with on the device; project owners with *report* access, status reports and form
requests. Then its second round ([20](20-initiatives-reporting-roles.md), built 2026-11-29): *Report on* with milestones
completed by a report (P10), menus by access (P11), initiatives with forms, triage and conversion (P12); P13, roles
that are easier to use, was not built. Then apps and the AI under them ([25](25-apps.md), built 2026-11-30: P30–P37
and the MCP tools; apps in packages not yet).
Later: KPI tracking, dashboard, MCP assessment drafts, export, tags, presence, e-mail notifications.
