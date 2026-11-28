# PGPM 1.1 – Release Notes

> Release 1.1.0 · image `uisach/pgpm:v1.1.0` · [admin guide](admin-guide.md) · [user guide](user-guide.md) ·
> [security review](06-security-review.md) · previous: [release notes 1.0](release-notes-1.0.md)

The 1.x roadmap ([doc 09](09-roadmap-1.x.md)) in one release: project owners who see only their projects and report on
them, confidentiality levels, status reports, form requests, a History that reads like a diary, many groups, persons and
videos on maps, and a warning nobody can miss when changes don't get through. The packages P0–P9 and field comments
ship together; each has its plan with what was built differently in its *Deviations* ([08](08-field-comments.md),
[10](10-status-line.md)–[19](19-offline-warning.md)).

## For users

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

**Project owners and *My work*** (P6)
- A new access level **report** between *read* and *edit*: read the item, write status reports, fill out requested
  sections – nothing else. Item shares can grant it.
- **Roles that grant access:** assigning a person with a configured role such as *Project owner* gives them that access
  to the item (at their first sign-in if they have no account yet). The persons panel shows it (*Project owner → report
  access*), the Share dialog lists *Access through roles*.
- **My work** for everyone: requests for me, my items grouped by role (with status, status line, access and last
  report), recent reports on my items, requests I sent; a badge counts open requests. It is the landing page of users
  who can't create anything.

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

**Persons on the device** (P9)
- A device keeps only the persons its user works with instead of the whole directory; everybody still searches the
  whole directory online (the pickers' *From the directory* block, the Persons page, the global search). Offline,
  pickers offer the persons on the device and say so.

**MCP**
- 28 tools (21 in 1.0): `get_history`, `add_person_to_map`, `list_reports`, `create_report`, `list_requests`,
  `create_request`, `submit_request`; the item tools read and write the status line and field comments; group lists
  are searched and capped at 100. Write tokens never assign a role that grants access.

**Fixes**
- Searches take `_` and `%` literally everywhere (the groups list, the MCP log, MCP's item, map and person searches):
  before, a search with an underscore found nothing.
- Hidden sections leave no trace and no data where 1.0 let some through: images pasted into a restricted section
  reached every reader of the item, *… is editing* named a hidden field to everyone, and a project from a template
  lacked the sections its creator couldn't see ([security review](06-security-review.md) S-23 to S-25).

## For administrators

- **New right *History: View*** (*Groups & Rights*). Seeded for *Members* and *Innovation team*.
- **Groups at scale:** the groups list is searched, sorted and paged on the server; a group's members are searched and
  paged, added several at once or pasted as a list of usernames or e-mail addresses (*Paste a list…*). New group flag
  **Preselect for new items**. Tested with 2,000 groups and 10,000 users.
- **Confidentiality:** a section's *Confidentiality* (*Sections & Fields*) and a group's *Clearance* (*Groups &
  Rights*). Changes reset only the devices of the users whose view changes; scores and matrix maps that would give a
  level away are refused with a list of what to change.
- **Assignment roles:** *Grants access* (*None* … *Manage*) and *Receives requests* (*Statuses → Assignment roles*).
  Setting up project owners step by step: [admin guide §7](admin-guide.md#7-sharing-model).
- **Report types** (*Statuses → Report types*): name, description, colour, icon, the item types, *Needs attention*, a
  template for the long description; archived once used.
- **Field comments:** *Allow a comment* and a *Comment placeholder* per field (*Sections & Fields*), off by default.
- **Configuration packages** carry all of it (comments, levels, clearances, the preselect flag, role grants and
  requests, report types). Built in: `core` 1.3.0 and `innovation-ai` 1.2.0.
- **New configuration keys:** `Maps:VideoSites` (the video players links may play in; the content security policy's
  `frame-src`) and `Files:MaxVideoBytes` (500 MiB). The policy adds `media-src 'self' blob:`.
- **System page:** a new background task, *form request endings* (every ten minutes).
- **MCP log:** a call made with a higher clearance than the viewer's shows without arguments, result and changes.

## Upgrading from 1.0

`deploy/update.sh --tag v1.1.0` takes a backup, pulls the image and starts it; the database is **migrated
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
  Configuration packages* shows *1.3.0 available*; as an admin, **Dry run**, then **Apply**, `core` first. Without them
  there are no report types (nobody can write reports) and no *Project owner* role.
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
  `GET /api/v1/info` also says `maps.videoSites` and `maps.maxVideoBytes`. MCP's `list_config include=groups` returns at
  most 100 groups (`groupQuery`, `groupsTruncated`).
- **Videos:** for Microsoft Stream / SharePoint links, add the SharePoint origin to `Maps:VideoSites`. Behind nginx,
  turn `proxy_buffering off` for `/api/v1/files/`, and plan disk and backup space for videos.
- **Dark theme:** the text of error messages (e.g. the sync dialog's red block) is red 300 instead of red 500, for
  contrast.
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
  configuration (*Configuration: Manage*); an AI assistant can't assign a granting role.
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
  packages aside); no bulk *Add to map*; the map side panel edits the main fields only; no template filter on the canvas;
  the Trash purges one entry at a time; no global search field on phones; local data unencrypted; iOS may evict the
  storage of websites that aren't installed; signing out of PGPM doesn't sign out of Microsoft; proxies must pass
  WebSockets with an idle timeout of 60 s or more; one time zone per installation.

Planned for later 1.x: e-mail notifications, a sync of Entra security groups, KPI tracking, a funnel and ambition
dashboard, MCP assessment drafts, tags, export and import, presence on maps.
