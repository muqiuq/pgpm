# PGPM – Summary

> Status: v0.3 (2026-11-28) · one-page overview of structure and features, release 1.0 and the 1.x roadmap as built.
> Details: [01 Functional overview](01-functional-overview.md) · [02 Data model](02-data-model.md) · [03 Implementation](03-implementation-reference.md) · [04 Innovation method](04-innovation-methodology.md) · [05 Build plan](05-build-plan.md) · [06 Security review](06-security-review.md) · [07 Performance](07-performance.md) · [08 Field comments (plan)](08-field-comments.md) · [09 Roadmap 1.x (plans 10–19)](09-roadmap-1.x.md)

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
| **Map** | visual workspace | *canvas* (free infinite board) or *matrix* (items placed by two scores) |
| **Person** | people directory | synced from Microsoft Entra (whole tenant) + manual externals; assigned to anything with a role (a configured role can grant access); a device holds only the persons of its user's data |
| **Status report** | what happened | on ideas, leads and projects: configurable type (*Delay*, *Milestone reached* …), title, short and long description, date, level; can update the status line |

Common to all items: title, description, color, cover image, key (`I-42`),
owner, sharing, assigned persons, attachments, typed links, history, trash;
status reports on ideas, leads and projects.

## Screens

```
Sidebar                       Each item type                 Map
├─ Work                       ├─ List: search · filter ·     ├─ Canvas: toolbar · layers ·
│  ├─ My work                 │   sort · columns · saved     │   filter bar · minimap ·
│  ├─ Maps (+ Templates)      │   views · bulk actions       │   library panel
│  ├─ Projects                └─ Detail: header (key,        ├─ Matrix: axes · quadrants ·
│  ├─ Leads                       status, owner, Share) +    │   "not yet assessed" tray
│  ├─ Ideas                       tabs Overview · Reports ·  └─ Side panel (right, non-modal)
│  ├─ Notes                       Milestones · Links · Maps     opens on click
│  ├─ Reports                     · History
│  └─ Trash
├─ Directory: Persons
└─ Administration: Users · Groups & Rights · MCP · Statuses (roles, report types) ·
   Sections & Fields · Templates · Configuration packages · Microsoft integration ·
   Audit log · System
Top bar: global search (Ctrl/⌘K) · sync indicator (live / offline / pending / conflicts;
red "not synced" note) · theme · user menu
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
  milestones and gates relative to the start date.
- **Milestones and gates**: DoD checklist (done / n/a + evidence), gate decision
  go / no-go / iterate / pivot / park → suggested status change.
- **Links** between items: contributes to · learning of · depends on · related.
- Attachments with offline upload queue and cache; cover images.
- **Status reports** (configurable types, *needs attention*), written offline
  too; *Work → Reports* across all items.
- **Form requests**: a section's ⋯ menu asks the project owner to fill it out;
  entries apply directly, each submission a revision in the History.
- **History** as a readable diary (one entry per operation, names, dates and
  times, filters, timeline, *Restore this value*), for users with *History:
  View*; **Trash** with full restore (incl. map cards).
- **My work**: one's requests, items and recent reports; the landing page of
  users who only report.

**Maps**
- Infinite canvas: item cards (an item may appear any number of times, with
  the project's status line and a *Last report* badge), milestones/gates,
  timelines, **person cards** (with *Show assignments*), rectangles, ellipses,
  connected lines/arrows, text, images, **videos** (uploaded or linked; played in
  the side panel, never slowing a map); named layers with z-order, show/hide,
  lock; grid, snap, minimap; undo/redo; clipboard; visibility filter; deep links.
- Click → side panel with quick edit; changes saved instantly, visible live to
  co-editors.
- **Matrix maps** (e.g. business impact × ease of implementation with *Star
  initiatives / Quick wins / Difficult but impactful / Limited interest*).
- **Map templates** for workshops (impact field 2×2, Crazy 8s, customer journey,
  funnel).

**Innovation method** (digitalswitzerland AI playbook, shipped as an editable
configuration package)
- Ambition → ideas (≥ 30) → assessment (value, 12 feasibility ratings, risk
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
- **Rights** = capabilities only (create per type, maps, History, configuration,
  directory, MCP, audit, system); admins manage users/groups.
- Login: Microsoft SSO (Entra, app roles → groups) and local login with TOTP.
- **MCP server** for AI assistants: personal read/write tokens, capped rights,
  logged; search, create, update, rate, decide gates, place items and persons on
  maps, read the History, write reports, list, create and submit requests – with
  the user's access and clearance, never granting access.

**Offline and sync**
- Installable PWA; all data the user may see lives in the browser (IndexedDB),
  so everything incl. maps and scores works offline – confidential sections only
  on cleared users' devices, and of the directory only the persons of one's data
  (the whole directory is searched online).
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
requests.
Later: KPI tracking, dashboard, MCP assessment drafts, export, tags, presence, e-mail notifications.
