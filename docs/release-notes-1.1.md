# PGPM 1.1 – Release Notes

> Release 1.1.11 · image `ghcr.io/muqiuq/pgpm:v1.1.11` · [admin guide](admin-guide.md) · [user guide](user-guide.md) ·
> [security review](06-security-review.md) · previous: [release notes 1.0](release-notes-1.0.md)

The 1.x roadmap ([doc 09](09-roadmap-1.x.md)) in one release: a Dashboard everyone lands on, with the installation's
own logo and welcome text; project owners who see only their projects and report on them – their milestones too –,
status reports that someone reviews, confidentiality levels, form requests, a History that reads like a diary, many
groups, persons, videos, files with their PDF pages and icons on maps, a warning nobody can miss when changes don't get
through, menus that show only what holds something for the user, initiatives anyone can submit and a triage team turns
into ideas, projects or notes, and editors that save without closing. The packages P0–P12, P14–P19 and field comments
ship together (P13 of doc 20 was not built: its §2 explains assignment roles as they are); each has its plan with what
was built differently in its *Deviations* ([08](08-field-comments.md), [10](10-status-line.md)–[19](19-offline-warning.md),
[20](20-initiatives-reporting-roles.md), [21](21-dashboard-reviews-map-files.md)).

**1.1.11** changes, against 1.1.10 – comments, a traffic light, tasks, boards, meeting notes and flags
([doc 32](32-comments-tasks-boards-traffic-light-meeting-notes.md), with what was built differently in its *Deviations*):
- **Comments** on every item: a *Comments* tab, and the latest ones with a box to write under *Details*. A comment's
  level is the writer's highest clearance unless lowered, and can be changed later; its author or a manager of the item
  deletes it. Who may not see a comment's level doesn't learn it exists: no count, no History or *Recent changes* line,
  no author among the item's persons. The authors of confidential status reports are now hidden alike.
- **A traffic light** (green, yellow, red) on projects, ideas, leads and initiatives: one click in the item's header,
  in a list (a column and a filter), in bulk, on a map; a status report can set it. Map cards show it. It can be
  switched off per item, and per type under *Administration → Settings*. *Evaluate from milestones* suggests a colour
  with its reason (MCP `evaluate_health`).
- **Tasks**, switched on per item (*Details*, off by default): a *Tasks* tab with subtasks up to three levels, done,
  due and an assignee, a *Tasks* entry in the menu and *My tasks* on the Dashboard. A task is read and edited with the
  access of the item it belongs to; it has no shares of its own. MCP `create_task`.
- **Boards**: *List / Board* on every list with statuses and on *Tasks* – drag a card, use the keyboard or *Move to*.
  An item's *Tasks* tab has its own board, whose columns its editors add, rename, colour, order and remove.
- **Meeting notes**, a new type: date, time, place, attendees, the note, attachments and comments, below an item (its
  *Meetings* tab) or on their own, with a *Meeting notes* entry in the menu; tasks switched on give the action items.
  On a map, the card shows the note. MCP `create_meeting`.
- **Flags on maps**: every country, the EU and the UN, from the toolbar – offline too; the flags (about 500 KB) load the
  first time one is needed.
- **Rights**: *Tasks: Create* and *Meeting notes: Create* go to every group that may create notes, ideas, leads or
  projects. The roles *Assignee* and *Attendee* (`core` 1.5.0) grant nothing; give them grants before people use them
  widely – changing a role's grants later resets the devices of everyone who holds it.
- Six migrations (`Comments`, `TrafficLight`, `MapFlags`, `ItemParents`, `Tasks`, `MeetingNotes`); the browsers
  upgrade their local database (IndexedDB 11); no reset.
- Not yet measured at doc 34's scale: *Recent changes* with 500,000 changes and the live channel with 300 readers
  ([doc 35](35-performance-easy-fixes.md)'s open points); with tasks and comments both carry more.

**1.1.10** changes, against 1.1.9 – performance with many projects ([doc 34](34-performance-at-scale.md),
[doc 35](35-performance-easy-fixes.md); numbers in [doc 07](07-performance.md) §2.4):
- **Item lists** read only the rows of their own items: a colleague ticking or editing other items no longer makes an
  open list read everything again. The *Last report* columns read the reports only while shown.
- **The global search** reads what it searches once when it opens, then answers each keystroke from memory; reports
  appear a moment after the items. Something changed while it is open shows the next time it opens.
- **Large lists** that take long to read follow a stream of changes at most about twice a second; small views stay
  instant.
- **Pickers**: *Link to an item* reads the items only while open; the map's library by type when filtered.
- **Deleted rows** leave each device 30 days after the deletion (the Trash itself is on the server and unchanged).
- **Recent changes** reads again at most once a minute (was 10 s).
- **The sync** answers compressed (Brotli or gzip; no proxy setting needed) and in pages of 1,000 rows during a first
  sync or a reset.
- New settings: `Sync:TrashDays` (0: the Trash is never emptied on its own; e.g. 180 for a large instance) and
  `Sync:Live:FeedDelayMs` (unset: the live channel waits 25 / 100 / 250 ms by the open connections).
- No migration; no reset.

**1.1.9** changes, against 1.1.8:
- **Create user on a Microsoft person** ([doc 33](33-user-from-microsoft-person.md)): a colleague the directory sync
  brought in can get their user before their first sign-in – the person's page → *Create user* – so that one can share
  with them at once. The user signs in with Microsoft (no password), also while `Entra:AutoProvision` is off; no second
  user or person is created at the sign-in. Admins always; while Microsoft sign-in and `Entra:AutoProvision` are on,
  also users with *Persons: View* (the colleague would get the user at their first sign-in anyway).
- No migration; no reset.

**1.1.8** changes, against 1.1.7:
- **Live apps** ([doc 30](30-live-apps.md)): an app can be **live** (⋯ → *Settings* → *How it runs*, or ask the AI) – it
  stays open while it is shown and changes by itself: timers (`pgpm.every`, `pgpm.after`, `pgpm.sleep`), answers of the
  AI streamed as they are written and dialogues with it (`ev.ai.stream`, `ev.ai.ask({ messages })`), confirmations
  (`ev.confirm`), notices (`pgpm.notify`), and with *Keep running in the background* up to three such apps per tab go
  on while one works elsewhere in PGPM. A line above the app says what it does, with **Stop** and **Restart**. As
  every app, it writes, downloads and asks the AI only in a press. Browsers with JSPI (Chrome and Edge 137, Firefox 153,
  Safari 27) run it at full speed, older ones in a compatibility engine (about 1.5× slower, 2.3 MB fetched once). The
  AI builder knows when to make an app live, and checks one on a virtual clock before it says it is done (prompt
  `app-5`). Every app runs faster: the engine no longer spins about a millisecond waiting on its own timer.
- **An app's own storage** ([doc 29](29-app-storage.md)): `pgpm.shared('votes')` keeps JSON entries every user of the
  app sees, `pgpm.mine('prefs')` entries only the user has – offline too, synced. Shared entries are written only in a
  press; two users who change the same entry at once don't overwrite each other (the later one is told, `pgpm.conflicts`),
  and `add()` never conflicts. **The guard**: an app that reads PGPM data writes shared entries only with its **Write**
  flag, for users with *Apps that write: Use*; polls and checklists that read nothing of PGPM need no flag. **⋯ →
  Storage** lists what an app keeps, with *Export JSON*; deleting shared entries needs *manage*. Limits: 64 KB an
  entry, 10,000 entries and 8 MB shared per app, 2,000 and 2 MB per user.
- An app's AI is there without reloading the page: a flag switched on after opening counts at once, and a live app asks
  with the connection and sign-in the page has now.
- Two migrations (`LiveApps`: an app's mode, every existing app *run*; `AppRecords`: the apps' storage, empty); no
  reset.

**1.1.7** changes, against 1.1.6:
- **Recent changes on the Dashboard** ([doc 31](31-dashboard-recent-changes.md)), with a new right, **Recent changes:
  View**: which of the items and maps one can read others changed in the last 14 days, one sentence per object – *Ben
  Keller updated project P-0042 Invoice capture · 20 min ago* –, never what they changed. Five lines, *Show more* up to
  twenty, a dot and a tile *New changes* for what is new since the last visit on the device; with *History: View* the
  time opens the item's History at the change. Only what one can read now counts – no map templates, nothing in the
  Trash, no change in a section one can't see or in a report above one's clearance – and one's own changes are left
  out. Online only. **Nobody gets the right automatically**: grant it in *Groups & Rights* to the groups that should see
  it (admins have it). MCP: `list_recent_changes`, the same lines as text; both tokens' caps include the right.
- **Offline, checked again** ([doc 28](28-offline-audit-1.1.5-1.1.6.md)): an app runs without the server datasets it
  can't have offline and again when the connection is back, its Versions say they are online only and its Share reads
  from the device; the AI chat and *Administration → AI* wait for the connection instead of failing; *Duplicate…* and
  *Convert* carry only the sections the user may edit and say when attachments still uploading were left out; Share
  shows access through roles again below *Manage* and offline. *Default Share* is saved in one request
  (`PUT /api/v1/groups/{id}/default-shares`), with one device reset per save.
- The style panel's number fields (*Width*, *Font size*, *Corner radius*) show their whole value.
- One migration (`RecentChanges`: the area *Recent changes* and an index on `change_log.at`); no reset.

**1.1.6** changes, against 1.1.5:
- **Type rights and Manage All** ([doc 26](26-rights-system-analysis.md)). Notes, ideas, leads, projects and maps offer
  *None → Create → Manage All*; initiatives *None → Create → Triage → Manage All*. **Manage All** gives *Manage* on every
  object of the type, also those shared with nobody. **The old *Initiatives: Manage* becomes *Triage*** by the migration:
  status changes and conversion on the initiatives one can edit, as before; *Manage All* is a separate choice. Packages
  that name *Manage* for initiatives are read as *Triage*.
- **Default Share** per group and type (*Groups & Rights → <group> → Default Share*): the members get the level on every
  existing and future object of the type, whoever created it. It starts *Off* everywhere. A manager can give such a group
  a stronger share on one object; the Share dialog shows the inherited level locked above the group shares. *Preselect
  for new items* is now *Suggest this group when members create items*, an editable suggestion as before.
- **People with access and direct shares**: managers see, online, everyone with access to an item, map or app once,
  with the effective level and every source (owner, admin, group, Default Share, Manage All, role, direct share), and
  can give a single person a level of their own on an item or a map. Share no longer lists assigned persons
  separately: their role shows as a source.
- **Rights matrices**: a read-only tab in *Groups & Rights*: groups against users (membership, local or Entra) or the
  objects of a type (the access each group contributes and from where). A cell explains itself and links to where it
  changes.
- **Map thumbnails show again** ([doc 27](27-map-list-preview.md)): the list built `data:` URLs, which the content
  security policy blocks; the stored previews now show through `blob:` URLs, offline too. No regeneration.
- Light mode marks selections more clearly, and the user menu has a **High Contrast** switch.
- One migration (`ObjectAccess`: `default_shares`, `direct_shares`, the levels *Triage* and *Manage All*, initiatives'
  *Manage* renamed *Triage*); no reset. Development: `./reset-password.sh` resets a user's password on the
  `./start.sh` stack.

**1.1.5** changes, against 1.1.4:
- **Duplicating** ([doc 23](23-duplicating-and-disabling-templates.md)). *Duplicate* copies a project template or an
  initiative form with everything below it – made on the server, so it keeps the defaults of sections you can't see –
  as a disabled *Copy of …* and opens it. *Duplicate…* on a note, idea, lead or project makes a copy on the device,
  offline too: its sections and values, files, for a project its milestones starting over (a new start date moves every
  due date), and as chosen its persons and links; reports and the History stay with the original. Also: a milestone or
  gate (on a project and in the template editor), a field (a new key), a report type, a map template.
- **Templates and forms are switched on and off**: an *Enabled* switch in each row of *Project Templates* and
  *Initiative forms*, and in their editors, replaces *Archive* and *Show archived*; a disabled one stays in the list,
  dimmed. **A package update no longer re-enables a template you disabled.** A project that names a disabled template is
  accepted now (one made offline before it was disabled, or a copy); *New project*, the convert dialog and MCP still
  offer only enabled templates. No migration, no reset.
- **Locked layers let clicks through** ([doc 24](24-locked-layers-and-group-projects.md)). **After the upgrade a click
  on an element of a locked layer no longer selects it**: it goes to what is below, or to the background – on maps from
  the workshop templates a click on the frames pans and closes the side panel. The lock button now offers *Unlocked*,
  *Locked* and *Locked, selectable*; the last brings back the old behaviour for a layer (cards that stay in place but
  open). Delete, Cut and the order keys no longer change elements of a locked layer (before, they did). Someone who
  keeps clicking a locked element gets a hint beside *Layers* with *Unlock*. Locks reach every device as before.
- **Shapes without fill** are only their outline: a click inside one reaches what is below; its edge and its text
  select it.
- **A group's page lists what it is shared with** (*Administration → Groups & Rights → <group> → Shared with*):
  projects first, with key, status and the group's access, searched and paged; the delete dialog says how many.
- One migration (`map_layers.locked_selectable`); no reset. A map template layer in a package may carry
  `lockedSelectable`.
- **Apps** ([doc 25](25-apps.md)). *Work → Apps*: small apps that show your data as KPIs, charts (25 kinds), tables,
  item cards, inputs and buttons. Describe one in a sentence and the AI writes it in a chat on the right of the page;
  on the left the app or its code (Monaco, with suggestions), each change a version that shows at once, with *Diff*
  and *Undo*. An app runs in each viewer's browser on their own data, in a sandbox (QuickJS as WebAssembly in a worker),
  offline too. Personal until shared with groups or single persons (*Use*, *Edit*, *Manage*); versions with *Restore*;
  pinned as tabs of the *Dashboard*; opened from an item's ⋯ → *Apps*. An app with the *Write* flag only proposes
  changes, applied after confirming with the user's own access (the History says *via the app …*); a form on an item
  (`pgpm.form`) shows its fields with the item page's controls and proposes what changed. Apps can read the
  server's History, audit log, MCP log, AI spending, directory and task health online, each with its page's right.
  MCP: `list_apps`, `get_app`, `edit_app_code`, `write_app_code` (35 tools).
- **Administration → AI** (doc 25 §4): *Requests* (every call to a model with what was sent and answered, withheld
  above the viewer's clearance), *Runs*, *Settings* (the providers, limits, the budget and the spending by purpose,
  model and user) and *Models* (provider, thinking levels, transport, edit format, uses; *Test*). Budgets for the
  instance (per month or day), per user and day and per run; each user's *AI usage* under *Security*.
- **New rights, which nobody gets automatically**: *AI* (*Use* < *View* < *Manage*), *Apps* (*Create*), *Apps that
  write* (*Use* < *Create*). Admins have them, as every right; give them per group under *Administration → Groups &
  Rights* ([admin guide §6](admin-guide.md#6-users-groups-and-rights)). Until then only admins see *Apps*.
- **The AI is off until configured**: `Ai__Enabled=true`, a provider's key (`Ai__ApiKey` for OpenRouter, or
  `Ai__Providers__0__…`) and a model under *Administration → AI → Models*
  ([admin guide §11](admin-guide.md#11-the-ai-and-apps), which also says what is sent to a provider). Apps work without
  it, written by hand.
- **The content security policy** adds `'wasm-unsafe-eval'` to `script-src`, so the browser may compile the apps'
  engine; `eval` stays blocked. A proxy that sets a policy of its own must allow it too.
- One set of migrations (`AiFoundation`: the AI's tables and the new rights' areas; `Apps`: `apps`, `app_shares`,
  `app_versions`, `change_log.app_id` and its sources `ai` and `app`; `AppVersionsFromMcp`: a version's source `mcp`); no
  reset. The browsers' local database moves to version 9 by itself.

**1.1.4** changes, against 1.1.3:
- **Browsing the directory needs a right** ([doc 22](22-persons-view-right.md)). The new level *Persons: View*
  (*Persons: Edit* includes it) gives the Persons page and a person's page. **After the upgrade only admins and holders
  of *Persons: Edit* see them**: nobody gets *View* automatically, also when upgrading from 1.0. Give it under
  *Administration → Groups & Rights* to the groups that should browse the directory, e.g. *Members*. Without it the
  drawer has no *Persons*, the global search offers no persons, and the persons on one's items, milestones and maps show
  as plain names. Assigning and the owner transfer keep working for everyone: the pickers' *From the directory* still
  searches the whole directory (from two characters, at most 30 hits), and the owner transfer now needs two typed
  characters too. MCP's `search_persons` without the right needs a text and returns at most 30 persons. No migration,
  no reset.

**1.1.3** is the first published 1.1 image, on GitHub's container registry: `ghcr.io/muqiuq/pgpm` (instead of
`uisach/pgpm` on Docker Hub). 1.1.0 to 1.1.2 were tagged, but their images weren't published (the release's checks failed
on GitHub's runners, then the push to Docker Hub). Against 1.1.0 it changes:
- The sync indicator's name contains what it shows while changes are pending, so voice control finds it by its
  visible label (WCAG 2.5.3): the counts are badges beside the label, read out in its name (*Sync: Live, 2 pending*).
- A caption or a shape's text typed right after another change of the element (an icon picked, a move) is kept and
  saved; before, the side panel emptied the field when that change arrived. The same for a video's title.
- A video on a map is clipped only with rounded corners, as an image – less to draw on maps with many videos.
- *Show revision* lists a section's fields that share a position in the same order as the item page.
- Tests that depended on the order of the others in a shared database or on the machine's speed.

## For users

**The Dashboard** (P14, P15)
- *My work* becomes the **Dashboard** (`/dashboard`), everyone's landing page, built from the device's data and so
  offline too: a greeting, the administrators' **welcome box** (fold it; it opens again when its text changes), a large
  **Submit an initiative** box (a tile per form when there are several) with *Your initiatives*, tiles with counts, and
  the blocks *Requests for me*, *Reports to review*, *Due soon* (milestones and gates due within 14 days or overdue),
  *Recent reports*, *My items* and *Requests I sent* – two side by side on wide screens.
- The installation's **own logo** with a second line under it, in the sidebar, the collapsed sidebar and on the sign-in
  page; under the sidebar the credits (the repository, the author).

**Never lose track of unsynced changes** (P0)
- When changes wait on the device and don't get through, the sync indicator turns into a big red note: *Offline · 3
  changes not synced*, *Sign in to sync · …* or *Not syncing · …* (a server error, or no answer within 5 seconds). It
  stays readable on phones, pulses with each further change and is announced to screen readers.
- The sync dialog explains what to do (don't sign out, flush or clear the browser's data); back online, *3 changes
  synced* confirms it. Confirmations of local actions add *Saved on this device – sent when online*.
- Offline without waiting changes, the indicator stays grey.

**Where a project stands** (P1, field comments)
- **Status line:** one line per project, with who wrote it when – in a box above the description, in the map's side
  panel and on expanded and compact map cards (switchable per map), as list columns and in the searches. Edited inline,
  offline too, with presence and its own conflicts.
- **Field comments:** where an administrator allows it, a one-line comment beside a field's value (*Only via a CSV
  export, API planned for Q2*), edited inline, in list columns, the list search, the History, the conflict dialog and
  the map's quick edit; copied when converting.

**Status reports** (P7)
- Ideas, leads and projects get a *Reports* tab: title, short description, a long Markdown description with images and
  documents, a type (*Progress update*, *Delay*, *Blocker – help needed*, *Decision needed* … 15 in the core package,
  *Experiment result* in the innovation package), when it happened, a confidentiality level, and optionally the
  project's new status line.
- Written in a full-window editor with crash-safe drafts, offline too, by anyone with *report* access. The author or
  a manager edits; the author deletes within 24 hours, a manager any time.
- Reports everywhere: *Work → Reports* across all items, the latest report on the Overview, a *Last report* badge on map
  cards, list columns *Last report* and *Attention reports (30 days)*, the global search, the History.

**Every status report is reviewed** (P16)
- A new report is *To review* until someone who may edit its item reviews it. The Reports tab shows those first, tagged
  and tinted, with their number; the Dashboard lists them under *Reports to review*; *Work → Reports* has a *Review*
  column and filter.
- **Review** on a project ticks the milestones and criteria the report says are done: untick what you don't accept,
  tick what it describes without ticking, add a note to the author, then **Accept and mark reviewed** (or **Mark
  reviewed**). The review – no longer the submission – marks them done.
- Reviewed, a report is done: its author can't change or delete it any more. A manager can, and may **Reopen review**
  (the milestones stay as the review left them). Who may review writes theirs with **Submit and mark reviewed**.

**Report on** (P10)
- **Report on this project** (*idea*, *lead*) on the Overview – the main button for users who may only report, a text
  button for editors –, in the status line box of a project without a line, and in the map's side panel; **Report on
  milestones** and **Report on this milestone** on the Milestones tab.
- The report editor's new block **Milestones** (new reports on projects): tick plain milestones *completed* and the
  criteria met of any open milestone or gate, with the override warning when criteria stay open; a gate takes criteria
  only, its decision stays with its deciders. The type *Suggested for milestone reports* (*Milestone reached*) and the
  title *… reached* fill in.
- Its review applies it (P16, above), for reports by users with only *report* access too: milestones done on the
  report's *occurred on* date, criteria stamped with the reviewer; what a colleague did meanwhile is skipped. Until
  then the milestone card says *Reported done – awaiting review* (*… – not synced yet* while the report is only on the
  device); then the report says *Completed: … · Criteria met: … · Declined: …*, the milestone card and the History
  *by report*.
- **Project owners fill out the milestones** on the Milestones tab and in a map's milestone panel, without a report:
  with *report* access they set a milestone's status and tick the Definition of Done of milestones and gates, with
  *n/a* and notes. Planning them – titles, dates, criteria, persons, a gate's status and decision – stays with editors.

**Menus by access** (P11)
- The sidebar shows an entry when the user may create there or when it holds something for them, live and offline: a
  project owner sees *My work, Projects, Reports, Persons*. A list opened by a link says *Nothing of this kind is shared
  with you.*
- Controls that would be refused are gone: *Share* below *manage* (the Overview's *Shared with* stays), *Add to map…*
  without a canvas to edit, the maps' *Templates* tab without *Maps: Create*, the list selection without an item to
  edit.
- The installed app's shortcuts are *Dashboard*, *Submit an initiative* and *Maps*.

**Initiatives** (P12)
- Anyone may **Submit an initiative** – in the top bar, in the Dashboard's initiative box, on the new *Initiatives*
  list, from the app's shortcut – with a form an administrator configured: its intro and labels, the fields asked under their
  sections, required ones marked, attachments, *Goes to:*. A crash-safe draft per form; offline too, with the red
  note; a submission the server refuses comes back as a draft with the reason.
- Initiatives (`IN-12`) have a status (*Submitted*, *In review*, *Accepted*, *Declined*, *Duplicate*), sections, links,
  persons, History, search, saved views and maps – no status reports, no milestones. The submitter owns theirs, finds it
  on the Dashboard under *Your initiatives* and *Submitter* and answers *Request from submitter…*; the status is the
  triage team's.
- Triage teams (*Initiatives: Manage*) set the status and **Convert…** an initiative into an idea, a project or a note:
  an idea or a project takes the sections and values that apply to it, a note the description and the submitted values
  as text; shares, persons (the *Submitter* too), links and attachments come along. The initiative says *Converted to
  I-43* and moves to *Accepted*; the new item's *Origin* shows the chain.
- The innovation package adds the form *AI use case proposal* (after the playbook's idea description), the section
  *Triage* with the outcome and feedback for the submitter, and the view *Initiatives to triage*.

**Project owners** (P6)
- A new access level **report** between *read* and *edit*: read the item, write status reports, fill out requested
  sections – nothing else. Item shares can grant it.
- **Roles that grant access:** assigning a person with a configured role such as *Project owner* gives them that access
  to the item (at their first sign-in if they have no account yet). The persons panel shows it (*Project owner → report
  access*), the Share dialog lists *Access through roles*.
- What is theirs for everyone: requests for me, my items grouped by role (with status, status line, access and last
  report), recent reports on my items, requests I sent – on the **Dashboard** (above); a badge counts open requests.

**Form requests** (P8)
- A section's ⋯ menu asks the project owner (or another person on the item who sees the section) to fill it out, with
  a message and a due date. The section shows the state to everyone; the person asked gets a banner with progress and
  **Submit**, and may edit that section even with *report* access, offline too, until they submit (required fields
  checked).
- Values apply at once. Each submission is a numbered revision in the History: *Show revision*, *Compare with* the
  previous one, and **Restore this value** on any field line.
- Requests end by themselves when the person loses access or the section.

**A readable History** (P2)
- One entry per operation, grouped by day, with times, names instead of ids, durations (*after 12 days*, *3 days
  late*), offline notes (*made offline at 08:40, synced at 09:05*), *Show details* and *Show changes*.
- Filters by what, who and when, kept in the link; a timeline strip of status changes, gate decisions and milestones.
- Seen only with the new right *History: View*.

**Confidentiality levels** (P5)
- Every section is *Normal*, *Confidential* or *Strictly confidential*; groups have a clearance. A user sees a section
  only within their clearance, and below it there is no trace: no section, no empty score, no History line, no tag –
  and nothing of it on the device. Cleared users see a level tag and work with it offline. Status reports have a level
  too; AI assistants read with their user's clearance.

**Groups at scale** (P3)
- One searchable group picker everywhere (your groups, recent ones, then by name), and access lists that show only the
  groups granted. The Share dialog says how many people have access.
- **Default sharing** of new items: the template's, else your own default (*Account → Default sharing*), else the
  groups an administrator preselects, else private.

**Persons and videos on maps** (P4)
- **Person cards** with initials, job, department and guest or inactive tags, placed by a tool, from the library or
  from an item's persons; the side panel shows directory details and *Assigned on*; *Show assignments* draws connectors
  to their items.
- **Videos**, uploaded (MP4/WebM, up to 500 MB) or linked from YouTube, Vimeo or a site the installation adds, drawn
  like images with a poster the browser makes, played in the side panel only. Maps with videos open as fast as
  without, offline too.

**Files and icons on maps** (P17, P19)
- **Any file** on a map – with the *File* tool, or dropped or pasted (images and videos stay images and videos), up to
  the attachments' 25 MB, offline too. A **PDF** shows a picture of its first page, drawn once by the browser that adds
  it, so a map with PDFs opens as fast as one with images, offline too; another file shows a tile of its type and size.
- **The viewer** (a double-click, the side panel's **Open**, a PDF attachment's preview): **Previous** and **Next
  page**, zoom, **Open in new tab**, **Download**, and on a map **Show this page on the map**. A map's files open
  offline once they were opened online.
- **Icons:** *Good*, *Bad*, *To review*, *Accepted*, *Declined*, *Check*, *Pending*, *Happy*, *Funny*, *Heart* and
  *Laughter*, from the *Icon* tool's palette, with an optional caption, coloured in the style editor – the same on
  every device.

**Saving in place** (P18)
- **Ctrl/⌘ S** and **Save** save a description, a Markdown field, a milestone's description or an edited report and
  keep the page open (*Saved 10:42*); **Save & close** saves and goes back; *Cancel* is *Close* once nothing is unsaved.
- On a new report and on *Submit an initiative*, Ctrl/⌘ S keeps the draft (*Draft saved on this device*) and never
  submits.

**Persons on the device** (P9)
- A device keeps only the persons its user works with instead of the whole directory; everybody still searches the
  whole directory online (the pickers' *From the directory* block, the Persons page, the global search). Offline,
  pickers offer the persons on the device and say so.

**MCP**
- 31 tools (21 in 1.0): `get_history`, `add_person_to_map`, `list_reports` (with `review=pending|reviewed`),
  `create_report` (on a project also reporting milestones done and criteria met), `review_report` (accepting them),
  `list_requests`, `create_request`, `submit_request`,
  `create_initiative`, `convert_item` (an initiative into an idea, a project or a note; `convert_to_project` is its
  alias); the item tools read and write the status line and field comments; `get_map` describes files and icons; group lists are searched and capped at 100.
  Write tokens never assign a role that grants access.

**Fixes**
- Searches take `_` and `%` literally everywhere (the groups list, the MCP log, MCP's item, map and person searches):
  before, a search with an underscore found nothing.
- Hidden sections leave no trace and no data where 1.0 let some through: images pasted into a restricted section
  reached every reader of the item, *… is editing* named a hidden field to everyone, and a project from a template
  lacked the sections its creator couldn't see ([security review](06-security-review.md) S-23 to S-25).
- A section requested from a user with only *report* access offered *Edit* on its Markdown fields, whose page then
  refused it: the editor now opens while the request is open.
- The installed app's shortcuts *New note* and *New idea* led most users to *You can't create…*.
- The editing pages (descriptions, reports, milestones, fields) scroll as one page: the details at their full length,
  then the editor, whose toolbar stays at the top. Before, open details got a scroll area of their own above the
  editor's, the window split in two.
- *Add group…* (sharing, sections, an initiative form's *Goes to*) emptied itself after a pick only when something
  had been typed; a group picked straight from the list left its name and description in the field.
- A double-click on a map's text or video did nothing (the canvas captures the pointer, so the clicks went to the
  canvas): it edits the text and plays the video in full screen again.
- A criterion's **n/a** button was named *Not applicable: …* for screen readers, so voice control didn't find it by
  what it shows; it is *n/a (not applicable): …* now.

## For administrators

- **Administration → Settings** (*Configuration: Manage*): the Dashboard's **welcome box** (a title and Markdown
  content, shown once *Show on the dashboard* is ticked) and the **initiative box**'s heading and text; **Branding** –
  PGPM's logo or your own (PNG, JPEG or WebP, prepared in the browser to fit 464 × 96 px, at most 64 KB) and a second
  line of at most 40 characters. The logo and the line are public: the sign-in page shows them.
- **Files on maps** follow the attachments' rules (`Files:MaxAttachmentBytes`, the blocked types) and are stored like
  them; [admin guide §9](admin-guide.md#9-backup-restore-update) says where uploaded files live and how they are backed
  up.
- **New right *History: View*** (*Groups & Rights*). Seeded for *Members* and *Innovation team*.
- **New rights area *Initiatives*:** *Create* (submit) < *Manage* (also set the status and convert). Seeded *Create*
  for *Viewers*, *Review board* and *Compliance*, *Manage* for *Members* and *Innovation team*.
- **Initiative forms** (*Administration → Initiative forms*): name, Markdown intro, title and description labels, the
  description required or not, attachments, the status of new initiatives, *Available to* (groups, or everyone who may
  submit), *Goes to* (the groups each initiative is shared with, at least one with *Edit*), the fields *Asked*,
  *Required* or *Preset*. Only fields of sections for initiatives at *Normal* without groups, no scores; *Sections &
  Fields* refuses a change that would break a form and names it. A form in use is archived, not deleted.
  `Initiatives:MaxPerUserPerDay` (20) caps submissions.
- **Statuses:** *Set on conversion* (ideas, leads, initiatives; one per type) – where a converted item moves; it
  replaces the lookup of *Selected* and *Won* by name.
- **Groups at scale:** the groups list is searched, sorted and paged on the server; a group's members are searched and
  paged, added several at once or pasted as a list of usernames or e-mail addresses (*Paste a list…*). New group flag
  **Preselect for new items**. Tested with 2,000 groups and 10,000 users.
- **Confidentiality:** a section's *Confidentiality* (*Sections & Fields*) and a group's *Clearance* (*Groups &
  Rights*). Changes reset only the devices of the users whose view changes; scores and matrix maps that would give a
  level away are refused with a list of what to change.
- **Assignment roles:** *Grants access* (*None* … *Manage*) and *Receives requests* (*Statuses → Assignment roles*).
  Setting up project owners step by step: [admin guide §7](admin-guide.md#7-sharing-model).
- **Report types** (*Statuses → Report types*): name, description, colour, icon, the item types, *Needs attention*, a
  template for the long description, *Suggested for milestone reports* (one type, for projects); archived once used.
- **Field comments:** *Allow a comment* and a *Comment placeholder* per field (*Sections & Fields*), off by default.
- **Configuration packages** carry all of it (comments, levels, clearances, the preselect flag, role grants and
  requests, report types and their milestone flag, *Set on conversion*, initiative statuses, sections and forms). Built
  in: `core` 1.4.0 (with the initiative statuses, the role *Submitter* and the form *General initiative*) and
  `innovation-ai` 1.3.0 (with the form *AI use case proposal*, the section *Triage* and the view *Initiatives to
  triage*).
- **New configuration keys:** `Maps:VideoSites` (the video players links may play in; the content security policy's
  `frame-src`), `Files:MaxVideoBytes` (500 MiB) and `Initiatives:MaxPerUserPerDay` (20). The policy adds `media-src
  'self' blob:`.
- **System page:** a new background task, *form request endings* (every ten minutes).
- **MCP log:** a call made with a higher clearance than the viewer's shows without arguments, result and changes.

## Upgrading from 1.0

With `PGPM_IMAGE=ghcr.io/muqiuq/pgpm` in `.env` (below), `deploy/update.sh --tag v1.1.11` takes a backup, pulls the image and starts it; the database is **migrated
automatically** at the start, and the browsers upgrade their local database by themselves
([admin guide §9](admin-guide.md#9-backup-restore-update) lists what each migration does). No new first sync: devices
receive the rows the migrations changed (one reset for some users, below). What changes for whom:

- **The History is no longer for everyone.** Only users with *History: View* see the History tab (and MCP's
  `get_history`). The upgrade grants the right to every group with any *Create* right; members of *Viewers* and of
  groups without a *Create* right lose the tab until you grant it. Admins keep it.
- **Default sharing is private unless preselected.** New items no longer preselect all of the creator's groups at
  *edit*. They take the template's shares, else the creator's personal default, else the creator's groups flagged
  *Preselect for new items*, else nothing. The upgrade flags no group. Import `core` 1.3.0 (it preselects *Members*) and
  `innovation-ai` 1.2.0 (*Innovation team*), or set the flags yourself, and tell users about *Account → Default
  sharing*.
- **Import the built-in packages.** An existing installation doesn't import them by itself: *Administration →
  Configuration packages* shows *1.4.0 available*; as an admin, **Dry run**, then **Apply**, `core` first. Without them
  there are no report types (nobody can write reports), no *Project owner* role and no type suggested for milestone
  reports; `innovation-ai` 1.3.0 brings the *AI use case proposal*, *Triage* and *Initiatives to triage*. If you keep
  your own version of *Use case profile*, *Value* or *Risk & responsibility*, the `innovation-ai` import fails naming
  the field (`invalid_package`): overwrite them, or let them apply to initiatives first.
- **Everyone may submit initiatives.** The upgrade grants *Initiatives: Create* to every group and *Manage* to *Members*
  and *Innovation team*, and seeds the initiative statuses, the role *Submitter* and – where *Members* exists – the form
  *General initiative* going to *Members* at *Edit*. Groups created later get no *Initiatives* right; take it away
  where submitting isn't wanted.
- **The sidebar and the pages follow access.** Users see only the entries that hold something for them or let them
  create; *Share* shows only with *manage*. The installed app's shortcuts become *My work*, *Submit an initiative* and
  *Maps* instead of *New note* and *New idea* (links with `?new=1` still open a list's create dialog).
- ***Set on conversion*** replaces the lookup by name: the upgrade sets it on *Selected*, *Won* and *Accepted* (by
  `core`'s key, else by name), so converted ideas and leads move as before.
- **Roles:** existing assignments are linked to the configured role of the same name. Every role grants *None* until
  you change it, so nobody's access changes.
- **Persons on devices:** at its first sync online, each device drops the persons its user doesn't work with. Offline,
  users can only assign persons already on their device; online, the pickers search the whole directory.
- **Embedded images** that belong to one section now follow it; users who can't see such a section get one sync reset.
- **Levels:** every section and group starts *Normal* – nothing changes until you set levels and clearances.
- **API:** `GET /api/v1/groups` returns a page (`items`, `page`, `pageSize`, `totalCount`; `search`, `sort`) instead
  of a list, and `GroupDetail.members` is a count – a group's members come from `GET /api/v1/users?groupId=…`; members
  are added with `POST …/members`, removed with `DELETE …/members/{userId}`, pasted lists resolved with `POST
  …/members/resolve`. `GET /api/v1/history` needs *History: View* and returns pages of operations (`HistoryOperation`) instead of rows.
  `GET /api/v1/info` also says `maps.videoSites`, `maps.maxVideoBytes` and `branding`. MCP's `list_config include=groups` returns at
  most 100 groups (`groupQuery`, `groupsTruncated`).
- **Videos:** for Microsoft Stream / SharePoint links, add the SharePoint origin to `Maps:VideoSites`. Behind nginx,
  turn `proxy_buffering off` for `/api/v1/files/`, and plan disk and backup space for videos.
- **API (doc 20):** `/api/v1/config/initiative-forms` (*Configuration: Manage*); statuses have `onConvert`, report types
  `forMilestones`, status reports `completesMilestones` and `meetsCriteria`, items `initiativeFormId`; MCP's
  `list_config include=initiativeForms`.
- **API (doc 21):** `/api/v1/config/settings` (with `…/logo`; *Configuration: Manage*) and the anonymous
  `/api/v1/info/logo/{sha256}`; status reports have `reviewState`, `reviewNote`, `reviewedAt`, `reviewedBy`,
  `acceptedMilestones` and `acceptedCriteria`, and what they report done applies when a report becomes `reviewed`
  (a patch, or a new report submitted reviewed); map elements have the kinds `icon` and `file`, files the purpose `map_file`. Devices
  upgrade their local database to version 8 by themselves.
- **Reports are reviewed.** The upgrade marks every existing report *reviewed*, with what it completed as accepted, so
  no project starts with a pile to review. Reports written after it wait for a review before their milestones and
  criteria apply: tell the editors of projects with reporting project owners.
- ***My work* is the *Dashboard*** at `/dashboard`, and everyone lands there after signing in (users who may create
  landed on the maps before). `/my-work` answers *Not found*: bookmarks need the new address; the installed app's old
  shortcut works again once the browser has refreshed its manifest.
- **Dark theme:** the text of error messages (e.g. the sync dialog's red block) is red 300 instead of red 500, for
  contrast.
- **The image's registry:** where `.env` names `PGPM_IMAGE=uisach/pgpm`, or `deploy/` is still 1.0's (its default is
  `uisach/pgpm`), set `PGPM_IMAGE=ghcr.io/muqiuq/pgpm` in `.env` before updating; 1.1's `deploy/` names it by default.
- **Going back** to 1.0 needs the update's backup archive: 1.0 refuses the migrated database.

## Known limitations

- **No e-mail or push notifications.** Requests and reports show in the app only (*My work*, its badge, overdue marks);
  no reminders, no scheduled reports.
- **Requests** cover one section at a time; no approval step (values apply at once, revisions and *Restore this value*
  make them undoable); title, dates and milestones can't be requested.
- **Levels** have three fixed names and cover sections (with their values, comments and pasted images) and status
  reports – not titles, status lines, descriptions, milestones, persons or attachments, including files attached from a
  field's editor. Whole items are hidden by sharing.
- **The browser's HTTP cache** may keep a file downloaded before its user lost access to it, for example an image
  before a clearance was lowered. PGPM no longer shows it ([security review](06-security-review.md) S-27).
- **Roles** grant access on items only: not through milestone assignments, not on maps. What a role grants is
  configuration (*Configuration: Manage*); an AI assistant can't assign a granting role. Roles stay one global list,
  can't be archived and have no slots on templates (doc 20's P13 was not built).
- **Initiatives** have no status reports or milestones and are converted once; a form asks only fields of *Normal*
  sections without groups and shows the fields' own labels; submitters get no notification but what *My work* and the
  initiative show.
- **Report on:** a report never completes a gate; editing or deleting a report, or reopening its review, doesn't change
  the milestones it completed.
- **Reviews** are per report (no *Mark reviewed* for several at once) and by who may edit the item – there is no
  reviewer role.
- **Files on maps:** a PDF that arrives without its picture (through MCP, from an older client) shows a tile; PDFs
  whose fonts aren't embedded are drawn with the browser's fonts; no upload progress on the element; a map's files
  open offline only once opened online. **Branding:** one logo for both themes, no SVG; the credits are fixed.
- **Videos** play online only and are never stored on devices; MP4 (H.264/AAC) or WebM, no transcoding; links only
  from `Maps:VideoSites`; no playback on the canvas itself; no videos in Markdown texts or as attachments with a player.
- **Persons:** offline, only the persons on the device can be picked; the map library's *Persons* tab lists those only;
  no photos from Microsoft.
- **History:** items only, no history of maps; names are today's (a renamed status shows its new name).
- **Status line:** projects only; no "stale" marker yet. **Field comments:** configurable fields only (not title,
  status or a lead's fixed fields, not scores), one line, not in the global search.
- **Groups:** no sync of Entra security groups, no nested groups.
- **A sync reset reloads everything**, now also after a change of a level, a clearance, a role's access or a person's
  link to a user (for the users concerned).
- Still as in 1.0: one server instance per database; no presence on maps; no export or import of data (configuration
  packages aside); the map side panel edits the main fields only; no template filter on the canvas;
  the Trash purges one entry at a time; no global search field on phones; local data unencrypted; iOS may evict the
  storage of websites that aren't installed; signing out of PGPM doesn't sign out of Microsoft; proxies must pass
  WebSockets with an idle timeout of 60 s or more; one time zone per installation.

Planned for later 1.x: e-mail notifications, *Continue where you left off* on the Dashboard, a logo for the dark theme,
*Keep this map's files offline*, a sync of Entra security groups, KPI tracking, a funnel and ambition
dashboard, MCP assessment drafts, tags, export and import, presence on maps.
