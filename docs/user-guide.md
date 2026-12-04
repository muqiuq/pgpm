# PGPM – User Guide

> For end users of PGPM 1.1. Administrators: see the [admin guide](admin-guide.md). What's new:
> [release notes 1.1](release-notes-1.1.md).
> Background: [summary](00-summary.md) · [innovation method](04-innovation-methodology.md)

PGPM is a web app for innovation work. You capture **notes**, **ideas**, **leads** and **projects**, lay them out on
**maps**, assign **persons** and share everything with **groups**. Anyone can submit an **initiative**, which a triage
team turns into an idea, a project or a note. PGPM keeps a copy of everything you may see on
your device. That means it works offline, and while you are online, other people's changes appear within about a
second. This guide is a set of short "how do I…" steps. Section 18 walks through the innovation funnel of the
digitalswitzerland AI playbook, which PGPM ships as the configuration package *Innovation – AI use cases*. Your
installation may have changed or renamed parts of that configuration.

## Contents

1. [Signing in](#1-signing-in)
2. [Installing PGPM as an app](#2-installing-pgpm-as-an-app)
3. [Finding your way around](#3-finding-your-way-around)
4. [Items and lists](#4-items-and-lists)
5. [Saved views](#5-saved-views)
6. [Detail pages](#6-detail-pages)
7. [The Markdown editor](#7-the-markdown-editor)
8. [Attachments and cover images](#8-attachments-and-cover-images)
9. [Sharing](#9-sharing)
10. [Maps](#10-maps)
11. [Working offline](#11-working-offline)
12. [Dashboard](#12-dashboard)
13. [The History](#13-the-history)
14. [Status reports](#14-status-reports)
15. [Form requests](#15-form-requests)
16. [Initiatives](#16-initiatives)
17. [Finding persons](#17-finding-persons)
18. [Walkthrough: the innovation funnel](#18-walkthrough-the-innovation-funnel)
19. [Using PGPM with an AI assistant (MCP)](#19-using-pgpm-with-an-ai-assistant-mcp)
20. [Apps](#20-apps)

---

## 1. Signing in

Signing in always needs a connection. After you sign in, PGPM opens the **Dashboard** (section 12).

- **Microsoft account:** click **Sign in with Microsoft**; Microsoft's own multi-factor authentication applies. If
  PGPM has no account for you (*There is no PGPM account for your Microsoft account*), ask an administrator.
- **Username and password** (local account): unfold **Sign in with username and password** if the Microsoft button
  is shown, enter **Username** and **Password**, click **Sign in**. Repeated failures lock the account for a few
  minutes.

**First sign-in: choosing your own password.** A password an administrator set for you must be replaced before you
can continue. On **Choose a new password**, enter the **Password you signed in with**, then a **New password**
(10 to 256 characters; a passphrase works well) twice, and click **Save and continue**.

**Two-factor authentication (TOTP, local accounts only)**
- *Setting it up:* after signing in, PGPM may suggest it (*Protect your account…* → **Set up now** or **Later**).
  You can also set it up any time under user menu → **Security** → *Two-factor authentication* → **Set up**. Scan the
  QR code with an authenticator app (or type the setup key), enter the 6-digit code and click **Turn on**. If your
  installation requires 2FA, you can't skip this step.
- *Signing in:* after the password, PGPM asks for the 6-digit code (**Verify**).
- *The daily code:* PGPM asks for a code **once a day** in the dialog *Your 2FA code for today*. The page under the
  dialog stays as it is, so nothing you typed is lost.
- *Lost phone:* there are no recovery codes. An administrator turns 2FA off for you.
- *Turning it off:* **Security** → **Turn off…**, then confirm with your password and a current code.
- With a Microsoft account, the second factor is Microsoft's, not PGPM's.

**Sessions and signing out**
- A session lasts 7 days from its last use; after 30 days you sign in again. **Security** → **Sign out everywhere
  else** ends your other sessions.
- **Sign out** (user menu) **removes all PGPM data from this device**; with unsent changes or open conflicts PGPM
  asks first. It does not sign you out of Microsoft. A different user signing in on the same browser also wipes the
  previous user's data. Data on the device is unencrypted: sign out on shared devices.

## 2. Installing PGPM as an app

PGPM is a Progressive Web App: installed, it opens in its own window and starts without a network.

| Device | How |
|---|---|
| Desktop Chrome or Edge | User menu → **Install app**, or the browser's menu → *Install PGPM* |
| Safari on macOS | *File* → *Add to Dock* |
| iPhone / iPad (Safari) | **Share** → **Add to Home Screen** (the user menu's **Install app** shows these steps) |
| Android (Chrome) | User menu → **Install app**, or the browser's menu → *Install app* / *Add to Home screen* |

- **Install app** disappears from the user menu once you use PGPM as an installed app.
- **Shortcuts** of the installed app (right-click or long-press its icon): the *Dashboard*, *Submit an initiative* (section
  16) and *Maps*.
- **Persistent storage:** after each sign-in PGPM asks the browser to keep its data; otherwise the browser may delete
  it (with unsent changes) when space runs low.
- **Updates** download in the background: on *New version available* click **Reload**. On *PGPM is open in another
  tab with an older version*, close the other tab. If PGPM still misbehaves after an update, use **Flush local cache**
  in the *Synchronisation* dialog (section 11).

## 3. Finding your way around

- **Sidebar:** *Work* (the Dashboard, Initiatives, Maps, Apps, Projects, Leads, Ideas, Notes, Reports, Trash), *Directory*
  (Persons, with the right *Persons: View*) and, folded, *Administration* (visible only with the matching rights). A number on the **Dashboard** counts the
  form requests waiting for you (section 15). The ☰ button folds the sidebar to an icon rail; on phones it opens the
  menu as an overlay. Each browser remembers which groups are folded.
- **Only what holds something for you:** the *Dashboard* is always there, *Persons* with *Persons: View*. A list such as *Projects* or
  *Initiatives* shows when you may create there or when at least one of its items is shared with you; *Maps* likewise;
  *Apps* when you may create apps or one is shared with you (section 20); *Reports* when you can read an idea, a lead or
  a project; *Trash* when you may create notes, ideas, leads, projects or maps, or manage an item or a map. PGPM decides it from the data on your device, offline too: an entry appears with
  the first item of its kind and goes with the last. A project owner who only reports sees *Dashboard, Projects,
  Reports* (and *Initiatives* if they may submit, *Persons* with *Persons: View*). A link to a hidden list still opens it and says *Nothing of
  this kind is shared with you.*
- **Submit an initiative** in the top bar (on phones its icon only) is there when you may submit initiatives (section
  16).
- **Global search:** press **Ctrl K** (Windows, Linux) or **⌘K** (macOS), or click *Search* in the top bar. Every word
  you type must occur. Results are grouped into *Items*, *Reports* and *Persons*; items are also found by a project's
  status line, reports by their title and short description. Use ↑ / ↓ to move, **Enter** to open and **Esc** to
  close. Search works offline over what is on your device. Online, the last entry *Search the directory for "…"*
  opens the Persons page with the whole directory (section 17). Persons and that entry need *Persons: View*. On phones the top bar has no search field; use the
  search of each list.
- **Theme:** the sun/moon button switches between light and dark. Until you use it, PGPM follows your system setting.
- **User menu** (your initial, top right): your name, **Account**, **Security**, **Install app**, **Sign out**.
  **Account** shows your profile (username, name, e-mail, how you signed in, two-factor state), changes a local
  password and holds your **Default sharing** (section 9); **Security** has two-factor authentication, sessions,
  *Your access* (groups and rights) and the MCP tokens (section 19).
- **The sync indicator** in the top bar says whether your changes reach the server. When they don't, it turns into a
  big red note (section 11).
- **Persons** is the people directory (Microsoft accounts and externals), with the right *Persons: View*. Everybody can
  search all of it while online when picking a person; your device keeps only the persons you work with (section 17). With *Persons: Edit* you can add externals with
  **New person**.

## 4. Items and lists

| Type | Key | What it has |
|---|---|---|
| Note | `N-12` | *Content*, **Pinned** (pinned notes sort first); no status |
| Idea | `I-42` | status, assessment sections and fields, status reports |
| Lead | `L-7` | status, Organisation, Estimated value and currency, Probability, Expected decision date, Next action and its due date, Source, status reports |
| Project | `P-0042` | status, status line, template, Start and End date, sections, milestones and gates, status reports |
| Initiative | `IN-12` | status, the form it was submitted with, sections (those of its form, and e.g. *Triage*); no status reports, no milestones (section 16) |

All five types also have a title, a description, a colour, a cover image, an owner, sharing, assigned persons,
attachments, links and a history. The server assigns the key. An item created offline shows `I-…` until it has synced.

**Create an item:** in the list (e.g. **Ideas**) click **New idea**, enter a **Title**, check **Status** and
**Share with** (section 9) – for projects also **Template** (or *Blank project*) and **Start date** – and click
**Create idea**. The item's page opens. This works offline too. Initiatives are submitted with a form instead
(section 16).

**Work with a list**
- **Search** (*Search ideas…*) looks in the key, title, description, field values and their comments, and a project's
  status line.
- **Quick filters:** the status picker (*Any status*), **Assigned to me**, **Overdue**, **Pinned** (notes), **Mine**
  (items you own; on initiatives **Submitted by me**), **Open** (initiatives: closed ones hidden).
- **Filters** opens more: *Owner*, *Assigned person*, *Shared with* (search groups by name), *Colour*, *Created* and
  *Modified* date ranges, **Hide closed**, filters on fields (ideas, projects and initiatives) and on a matrix map's
  quadrant. **Clear** resets them all.
- **Sort:** click a column header. **Ctrl-click** (⌘-click on macOS) another header to add a second sort column.
- **Columns:** show, hide and reorder columns. Key and title always show. Ideas and projects can show any field or
  score as a column, plus *Days in status* and a *Quadrant · map name* column per matrix map. Also available, hidden
  by default: *\<field\> – comment* for each field with comments (section 6), *Status line* and *Status line updated*
  (projects), and *Last report* and *Attention reports (30 days)* (ideas, leads, projects; section 14).
- **Bulk actions:** tick rows, then **Assign person…**, **Status…**, **Colour…**, **Add to map…**, **Delete…** or
  **Clear selection**. Rows you may not change are skipped and counted in a notice. The tick boxes are there only when
  you may edit at least one item of the type; **Add to map…** only with *Maps: Create* or a canvas map you can edit;
  **Status…** on initiatives only with *Initiatives: Triage*.
- Each list remembers its state for you. A cloud icon means *Not synced yet*, a triangle *Sync conflict*.
- **Work → Reports** lists status reports across items (section 14).
- A list with nothing for you, which you can't create in either, says *Nothing of this kind is shared with you.*

**Statuses and "Overdue".** Each status of an idea, lead or project is *open*, *active* or *closed* (**Hide
closed** uses this). The clock badge **Overdue** appears when an item stays in a status longer than allowed (e.g.
*Prototype / PoC*: 84 days), a lead's next action is past due, or a timebox date field has passed – never in a
closed status. Hover over the badge to see why.

**Delete and restore:** on the item's page **⋯** → **Delete idea…** (needs *manage*) moves it with everything
that belongs to it, including its map cards and status reports, to the **Trash**. **Work → Trash** (online only) lists
deleted items and maps you may manage; **Restore** brings one back complete. Only administrators can **Delete
permanently**.

## 5. Saved views

A saved view stores a list's search, filters, sort and columns under a name.

- The **view menu** sits at the right of the filter bar, next to **Columns**. It lists *All ideas* (no view) and the
  saved views. Shared views are marked *(shared)*. When you change the current view, its name shows *(modified)*.
- **Save as new view…**: name it and, if you have *Configuration: Manage*, tick **Shared with everybody**.
- **Update "…"**, **Rename…** and **Delete…** work on your own personal views. Shared views can be changed only by
  users with *Configuration: Manage*.

Views that come with the built-in packages:

| List | View | Shows |
|---|---|---|
| Notes | *Learnings* | notes linked as *is learning of* a project or idea |
| Ideas | *Review board agenda* | ideas in *Ready for review*, highest impact score first |
| Projects | *AI system inventory* | projects with *AI system* = yes, with EU AI Act risk class, data classification, personal data |
| Projects | *Running experiments* | projects in *Prototype / PoC*, longest in that status first, with end of timebox |
| Gate decisions | *Gate decisions* | decided gates of all projects, newest first |
| Initiatives | *Initiatives to triage* | initiatives *Submitted* or *In review*, oldest first, with form, submitted by, submitted on and days in status |

## 6. Detail pages

**Header:** type icon, key, title and status badge (with *Overdue*). Tags may follow: an initiative's form (*AI use
case proposal*), *Pinned*, *Converted to P-…*, *Read only*, *Read and report* (you may read the item and write status
reports on it, section 9), *Conflict* (click to resolve it), *Not synced yet*, and *"Name" is editing* when someone
else is editing the text. On the right are the actions: the pin (notes), **Convert to project** (ideas and leads),
**Convert…** (initiatives, section 16), **Share · groups** (or *Share · No group shares*; only with *manage*) and **⋯** with
**Duplicate…** and **Delete…**. The owner is shown under *Details* and in the Share dialog.

**Duplicate…** (notes, ideas, leads and projects; with *edit* and the right to create the type) makes a copy on your
device, offline too, and opens it. You choose the **Title** (*Copy of …*), **Share with** (the original's sharing),
for a project the **Start date** – another one moves the end date and every due date by as many days – and what comes
along: **Milestones and gates, starting over** (planned, undecided, every criterion open again), **Assigned persons and
their roles** (off by default: a role may give them access to the copy) and **Links to other items**. The copy always
gets the description with its images, the colour, the cover and attachments, the sections with the values you see, and
starts in the default status with you as its owner. Reports, requests, map cards and the History stay with the
original.

**Tabs** (each has its own link, e.g. `/projects/<id>/milestones`):

| Tab | Notes | Ideas | Leads | Projects | Initiatives |
|---|---|---|---|---|---|
| Overview | yes | yes | yes | yes | yes |
| Reports (with their number) | – | yes | yes | yes | – |
| Milestones | – | – | – | yes | – |
| Links | yes | yes | yes | yes | yes |
| Maps | yes | yes | yes | yes | yes |
| History (with the right *History: View*) | yes | yes | yes | yes | yes |

**Overview.** On top: a project's **status line** (below) and, on ideas, leads and projects, the *Latest report* in
one line (type, title, date; a click opens it on the Reports tab) with **Report on this project** (*idea*, *lead*)
beside it when you may write reports (section 14): the main button if you may only report, a plain text button for
editors. On the left: the *Description* (*Content* for notes) with **Edit**, the sections (ideas, projects and
initiatives) and the *Attachments*. On the right: *Details* (Title, Status, Colour, the type's own fields, Template,
Origin, Converted to, Key, Owner, Shared with, Created, Modified – on initiatives *Submitted by* and *Submitted on*),
the *Cover image* and the *Persons*. *Origin* shows the whole chain: a project made of an idea that came from an
initiative says *idea I-43 …, from initiative IN-12 …*; an origin you can't read shows as *Restricted*.

**Inline editing.** Click a value (or its pencil) to edit it, then click **Save** or **Discard**. **Enter** saves
(**Ctrl+Enter** in multi-line fields) and **Esc** discards. A saved value is stored on the device at once and synced.
- **Colour:** **Change** offers 12 preset colours or a custom hex value.
- **Ratings:** click a value from 0 to 5, or **n/a**. Clicking the chosen value again clears it.
- **Scores** are calculated and read-only, e.g. *58 / 65*. They show *incomplete* while an input is missing.
- **Sections:** **Add section** adds one; a section's **⋯** → **Remove *name*…** hides it (values are kept). A lock
  means only some groups may edit it – and only they may remove it. A tag *Confidential* or *Strictly confidential* marks a section of a higher
  confidentiality level (section 9). Fields you may not see never reach your device. A section's **⋯** also asks
  someone to fill it out (section 15).
- With *read* access everything is read-only and the header shows *Read only*. With *report* access too, except
  writing status reports and sections someone asked you to fill out.

**The status line** (projects). One line of free text that says where the project stands, e.g. *Waiting for the
vendor's contract, PoC starts on 3 Dec*. It is not the status: the status is the lifecycle state (*Prototype / PoC*).
- It sits in a box at the top of the Overview, with who wrote it and when below it. Without one, editors see *No
  status line yet* and **Add**; if you may only report, you see *No status line yet* with **Report on this project**,
  since a report can set it; readers see nothing.
- Click it (or **Add**) to edit, **Enter** saves, **Esc** cancels; up to 200 characters, no line breaks. Saving an
  empty text removes it. While your change waits to be sent, the box says *Not synced yet* instead of who and when.
- It needs *edit* access. With *report* access you set it with a status report (section 14).
- It also shows in the map's side panel and on map cards (section 10), as list columns, and the searches find it.
  Others see *… is editing* while you edit it.

**Field comments.** An administrator can allow a one-line comment beside a field's value, e.g. *Only via a CSV export,
API planned for Q2* beside a rating.
- Where comments are allowed, an editable field shows a small comment button (*Add comment*). Click it, type, **Enter**
  saves, **Esc** cancels. The empty input may show a hint such as *Why this rating?*
- A comment shows as one muted line beside or below the value; a long one is cut with "…" and shown whole in its
  tooltip. Click it to edit; saving an empty text removes it. Up to 500 characters, one line.
- A comment can exist without a value (e.g. *Waiting for the data team*), and clearing the value keeps the comment.
  Comments never change scores or matrix positions.
- Who may see or edit the field may see or edit its comment. Read-only, you see the text only. Comments sync and
  conflict on their own: you changing a rating while someone else changes its comment is no conflict. Lists can show
  them as columns (*\<field\> – comment*), the list search finds them, and they appear in the History and the map's
  quick edit.

**Persons:** **Assign person** → type a name or e-mail in *Person…* (online, people from the whole directory are
offered too, section 17) → optionally a **Role** → **Assign**. Pick one of the configured roles (*Responsible*,
*Contact*, *Contributor*, *Project owner*, *Submitter*; with the innovation package also *Innovation team*, *Review
board*, *Domain expert*, *Delivery team*, *Sponsor*, *Data owner*, *AI champion*), or type your own text and pick
*Other: …*. A person is assigned once per item; assigning again changes the role. **Assigned to me** uses the person
linked to your account.
- Some roles **grant access** to the item: the persons panel shows it after the role, e.g. *Project owner → report
  access*. A person without a PGPM account yet shows *No account yet: access at first sign-in*.
- Roles that grant *read* or *report* need *edit* on the item to assign, change or remove; roles that grant *edit* or
  *manage* need *manage*. Roles you may not assign aren't offered. Free text never grants access, and neither do
  assignments on milestones.
- On a map's side panel, **Place on map** puts a card of the person on the map (section 10).

**Links:** on the **Links** tab choose a relation (e.g. *This idea contributes to …*), click **Add link…** and pick
the item. Links show on both sides as pairs: *contributes to* / *contributed to by*, *is learning of* / *has
learning*, *depends on* / *is needed by*, *related to*. Items not shared with you show as *Restricted*. On an
ambition (section 18) the contributing items are sorted by status – a simple funnel.

**Maps tab:** the canvas maps the item is on (with the number of cards) and the matrix maps that show it, with its
quadrant or *Not yet assessed*. Each entry opens the map centred on the item. **Add to map…** puts a card in the middle
of a canvas map you can edit; it is there with *Maps: Create* or when you can edit a canvas map.

**History tab:** what happened to the item, as a diary (section 13). It needs the right *History: View*; without it
the tab isn't there.

**Convert to project** (ideas and leads; needs *edit* and the right to create projects): enter **Project title**,
**Template**, **Start date** and **Status**. The dialog lists what the project gets – title, description, colour,
cover, attachments, sharing, persons, links, the field values (with their comments) that apply to projects, the
template's sections, milestones and gates, and a link back. Values of sections you can't see are carried over too.
**Convert** keeps the idea, moves it to *Selected* (a lead to *Won*; the statuses marked *Set on conversion*) and shows
*Converted to P-…* in its header. Works offline. Initiatives are converted with **Convert…** (section 16).

**Milestones tab** (projects)
- **New milestone**: choose **Kind** (milestone or gate), **Title** and **Due date**. Templates bring milestones
  along, due relative to the project's start date.
- A mini timeline shows milestones as dots and gates as diamonds. Each card has a title, a status (*Planned*,
  *In progress*, *Done*, *Cancelled*), a due date (overdue in red), a colour, responsible persons, a description
  and the **Definition of Done**.
- *Definition of Done:* tick a criterion when it's done, or mark it **n/a** (PGPM then asks *Why doesn't it apply?*).
  Add evidence with the note icon (*a link or short text*). Progress counts done ÷ (all − n/a).
- A card's **⋯** → **Duplicate** puts *Copy of …* right after it, with its criteria (open again) and persons; edit its
  title and due date on the card.
- *Gates* also have a **Decision**: *Pending*, *Go*, *No-go*, *Iterate*, *Pivot* or *Park*, a **Decision note** and
  **Record decision**. After *Go* or *No-go*, PGPM may offer **Move project to …** (the template's suggestion) or
  **Keep the status**.
- Setting *Done* while the DoD is incomplete (or a gate has no decision) asks first (**Mark done anyway**). The
  override is recorded in the History.
- **As project owner** (*report* access) you fill out the milestones without planning them: set a milestone's
  **status**, tick the **Definition of Done** of milestones and gates, mark criteria **n/a** and add their **notes**.
  Titles, due dates, colours, descriptions, persons, the criteria themselves and a gate's status and decision stay
  with the editors. The same works in a map's milestone panel.
- **Report on milestones** (the tab's header) and **Report on this milestone** (each card that isn't *Done* or
  *Cancelled*) open a new status report with its *Milestones* block (section 14): a report that says what was reached
  and completes the milestones and criteria with it. If you may only report, they are buttons; editors find *Report on
  this milestone* in the card's **⋯** menu.
- A milestone a report completed says *by report* with the report's title (a link) and date; one completed by a
  report still waiting on your device shows *Reported done – not synced yet*.
- **Gate decisions** (button on the Projects list, link on this tab) lists the gates of all projects you can read.

## 7. The Markdown editor

Descriptions, note content, milestone descriptions and the long description of status reports are Markdown. Click
**Edit** to open them on a full-window editing page. Under its header the page scrolls as one: the **Details** (when
open), then the editor. The visual editor grows with the text and keeps its toolbar at the top; the Markdown editor
takes the whole window once you scroll to it or click into it.

- **Modes:** the switch **Visual | Markdown** at the top. *Visual* is a WYSIWYG editor with a toolbar (bold, italic,
  strikethrough, code, lists, task list, link, image, table, **Attach file**, **Link to an item…**, code block,
  quote, horizontal rule), a toolbar on selected text, `/` commands and a drag handle for blocks. *Markdown* is a
  source editor with **Preview** beside it. PGPM remembers the last mode per browser.
- **Switching** never changes your text by itself. If the visual editor would rewrite lines (e.g. `*` lists become
  `-`), PGPM asks: **Show** the difference, **Stay**, or **Switch anyway**.
- On phones, the Markdown mode is a plain text area with **Preview**.
- **Saving:** **Save** or **Ctrl+S** / **⌘S** saves and keeps the page open (*Saved 10:42* in the header);
  **Save & close** saves and goes back. **Cancel** (or **Close** once everything is saved) or back leaves; with unsaved
  changes PGPM asks first. On pages that submit something new – a new report, *Submit an initiative* – Ctrl+S / ⌘S
  never submits: it keeps your draft on this device.
- **Images and files:** paste or drop an image and it appears at the cursor. Paste or drop any other file and it
  becomes an attachment of the item with a chip in the text. Large images are shrunk (see section 8);
  **Attach the original instead** keeps the original as an attachment. Offline, the file shows at once and uploads
  later. An image pasted into a field of a section is seen only by those who see the section; an attached file is
  the item's and seen by every reader of the item.
- **Diagrams:** a code block that starts with ` ```mermaid ` is drawn as a diagram (flowcharts, Gantt charts,
  timelines, quadrant charts, pie charts, mind maps and more). In the rendered text, the diagram's menu has **Show
  source**, **Copy source** and **Download SVG**.
- **Link to an item…** searches your items and inserts a link such as `[P-0042 Website relaunch](/projects/…)`,
  which opens inside PGPM. External links open in a new tab.
- **Drafts** survive reloads and crashes: *You have unsaved changes from 10:42* – **Restore** or **Discard**.
- **Someone else editing** (online): *Name is editing this (since 10:42)* in the header; nothing is blocked.
- **Changed in between:** if someone saved the same text while you were editing, saving opens a comparison
  (**Their changes** / **My changes**) with **Keep editing**, **Take theirs** and **Save mine anyway**. Their
  version stays in the History.

## 8. Attachments and cover images

- **Attachments** (Overview tab): **Add files**, drop files on the panel or paste them, several at once. Click a
  name to rename it; the icons **Preview** (images, PDF), **Download** or **Delete** it. Files of status reports are
  listed with their report, not here.
- **Cover image:** **Add cover image** (or drop an image), **Replace**, **Remove**. It shows on the page and on map
  cards.

**Limits**
- Attachments: up to **25 MB** each. Images (covers, map images, pasted images) must be PNG, JPEG, GIF or WebP and are
  prepared to at most **2 MB**: photo metadata is removed, and larger images are recompressed and scaled down. Map
  videos: section 10.
- Executable types are blocked, also when hidden in a double extension like `invoice.exe.pdf` (`exe`, `msi`, `dll`,
  `scr`, `com`, `bat`, `cmd`, `ps1`, `vbs`, `js`, `jar`, `hta`, `lnk`). Your installation may have other limits.

**Offline and upload states**
- Uploads work offline: the file stays on the device as **Pending upload** until sent; interrupted uploads resume.
- **Failed** with **Retry**: the server refused the file (e.g. type or size); the reason is shown.
- **Server storage full**: the server's disk can't take the file now. It stays on the device and is tried again every
  few minutes (or with **Retry**); ask an administrator.
- **Not uploaded yet**: added on another device that hasn't uploaded it yet.
- **Not available offline**: not cached on this device. Files you download are kept for offline use (up to 200 MB,
  oldest removed first); covers and map images are always downloaded.

## 9. Sharing

Access is decided per item and per map:

| Access | Allows |
|---|---|
| **Read** | see the item and everything below it; place it on maps you can edit |
| **Report** (items only) | also write status reports (section 14) – which may complete a project's milestones and tick their criteria –, fill out a project's milestones (their status, the Definition of Done and its notes; section 6) and fill out sections someone asked you to (section 15); nothing else changes |
| **Edit** | also change fields and status, assign persons, attach files, edit milestones, gates and DoD, add links |
| **Manage** | also change sharing, transfer ownership, delete and restore |

- The **owner** (who created it) and administrators always have *manage*.
- A user can receive access from a direct share, a group share, a group's **Default Share**, an assigned role, or **Manage All** for the type. The highest level applies. For example, a user with Report from a role and Edit from a direct share has Edit. Removing the direct share leaves Report.
- Sections and their fields can be hidden further: by groups, and by a confidentiality level (below).

**Choosing groups.** Explicit group shares have a level and a remove button. Groups listed under **Default Share** inherit access to every object of this type. A manager can give one of those groups a higher level on a single object. To add one, type in *Add group… (search)*: your own groups come first (*Your group*), then those you shared
with recently (*Recent*), then the rest by name; a *Microsoft* tag marks groups whose members come from Microsoft.
Arrow keys and **Enter** pick one. An added group starts at the level used most in the list, otherwise *Read*. This
works offline too. The same picker filters lists by *Shared with*.

**Default sharing of new items.** The *Share with* list of a create dialog is preselected, and says where from while
you leave it unchanged:
1. a project from a template takes the template's default shares (*The template's default sharing.*);
2. otherwise **your default sharing** (*Your default sharing (Account).*);
3. otherwise the groups an administrator marked as suggestions for new items, among your groups, at *Edit* (*Preselected
   for your groups by an administrator.*);
4. otherwise the explicit group list starts empty.

An initiative is shared as its form says, with the groups named under *Goes to* (section 16).

With the built-in packages, *Members* and *Innovation team* are preselected, and the templates share: *General
project* → Members (edit); *AI use case* → Innovation team, Review board, Compliance (edit); *AI ambition* →
Innovation team, Review board (edit), Members (read). Change the list in the dialog before you create (works
offline).

**Your default sharing:** user menu → **Account** → *Default sharing*: add groups with their levels and **Save**. It
applies to new notes, ideas, leads, projects and maps (a map gets *Read* where you chose *Report*) and is synced to
your other devices. An empty list means the administrator's preselection applies.

**Change sharing later.** Open **Share** on the item or map when you have Manage access. Online, **People with access** lists each active account once, with its effective level and the sources that grant it. Search for a name to see why someone has access. To give a person access directly, find their account under *Share with a person…*, choose the level and select **Add**; the × on their row removes it again. You can also change explicit group shares or transfer ownership. A role on the item shows as a source (*Project owner (role)*); change assignments under **Persons** on the item.

**Access through roles.** Assigning a person with a role that grants access gives that person's account this access
to the item – for example *Project owner* gives *report*. A person without an account gets it at their first
sign-in. Removing the assignment, or giving it a role that grants less, takes the access away again. This is how
project owners see "only their own projects": they are in no group that the projects are shared with, but assigned to
their projects.

**Confidential sections.** Every section has a confidentiality level: *Normal*, *Confidential* or *Strictly
confidential*. You see a section only if one of your groups is cleared for its level; administrators are cleared for
all.
- If you see a section above *Normal*, its header carries the tag *Confidential* or *Strictly confidential*, so you
  know what you are looking at.
- If you aren't cleared, PGPM shows no trace of it: no section, no field, no empty score, no History line, no tag, and
  none of it is stored on your device. Where you are cleared, it works offline like everything else.
- Images pasted into the section's texts follow the section. A level doesn't cover the rest of the item: title,
  status, status line, description, milestones, persons and attachments are seen by every reader of the item.
- Status reports have a level too (section 14). Your AI assistant sees exactly what you see (section 19).
- When your clearance or a section's level changes, your device starts over: it sends your pending changes, wipes
  its copy and loads everything again. A change of yours to a field that became hidden is undone with a notice.

**Sections** can also be restricted by groups. In the innovation package, only the group *Review board* edits *Review
board decision*, and only *Compliance* edits *Compliance approval*.

**When access is removed**, the item (or map) and everything below it leaves your device: immediately while live,
otherwise at the next sync. A notice *Access removed* tells you. On maps, a card of an item you can't read shows as a
grey placeholder without a title.

## 10. Maps

**Maps** (home page) has two tabs: **Maps** and **Templates** (the latter with *Maps: Create*; without it the page
lists the maps only). Each map shows a preview, its kind, owner and the last change.

**Create a map** (needs *Maps: Create*): **New map** → **Canvas map** (a free, infinite board), **Matrix map**
(items placed by two values: **From a preset** such as *Prioritization matrix*, or **Own axes**) or **From
template…** (copies a template's layers and drawings, not its item or person cards). Give it a **Name**, check
**Share with**, click **Create map**. Each map's menu offers **Open**, **Rename…**, **Duplicate…**, **Share…** (with
*manage*), **Delete…** (to the Trash) and, on templates, **New map from this template**; with *Configuration: Manage*
also **Mark as template**, and **Duplicate…** on a template copies it as a template. Built-in workshop templates: *Impact field canvas* (the playbook's 2×2), *Crazy 8s*,
*Customer journey*, *Use-case funnel*.

**The canvas.** There is no save button: PGPM saves every operation at once. Others see the change live.
- **Toolbar** (left): *Select*, *Hand (pan)*, *Note*, *Idea*, *Lead*, *Project*, *Milestone or gate*,
  *Milestone timeline*, *Rectangle*, *Ellipse*, *Line / arrow*, *Text*, *Image*, *Person*, *Video*, *Icon*, *File*, then
  **Undo**,
  **Redo**, **Layers** and **Map properties** (cog).
- **Add items:** pick an item tool and click on the canvas. **Create new** asks for a title, status and sharing.
  **Add existing** searches your items and marks those already *on the map · n×*. An item can be on a map any number
  of times: every card is the same item. Or open **Library** (top bar), search and filter by type and status, and
  drag an item onto the map (or click **+**). Initiatives have no tool: add them from the Library or with *Add to
  map…* on their page.
- **Milestones and timelines:** *Milestone or gate* asks for a project, then one of its milestones or gates.
  *Milestone timeline* asks for a project and draws all its milestones (gates as diamonds). The timeline updates by
  itself; its panel sets orientation, spacing, titles and dates.
- **Shapes and text:** drag with *Rectangle* or *Ellipse* (or click for a default size). With *Text*, click and type;
  **Ctrl+Enter** or a click elsewhere keeps the text, **Esc** drops it. Double-click a text or shape to edit its text.
- **Lines and arrows:** drag with *Line / arrow*. Start and end on elements to connect them; connected lines follow
  their elements. Drag a line's end onto an element to connect it, or anywhere to free it. The style panel sets
  *Straight* or *Elbow*, arrow heads, colour, width and dash.
- **Images:** the *Image* tool opens a file chooser. You can also paste an image.
- **Select:** click; Shift-, Ctrl- or ⌘-click adds to the selection. Shift/Ctrl/⌘ + drag on the background draws a
  selection box. A drag on the background pans.
- **Pan and zoom:** drag the background, hold Space and drag, use the middle mouse button, or two fingers. The mouse
  wheel or a pinch zooms. Bottom right: **Grid**, **Snap to grid**, **Minimap**, zoom out / in, the zoom level (click
  for 100 %), **Zoom to fit** and **Zoom to selection**.
- **Remove from the map** (side panel, or Delete) removes only the card. The item itself stays.
- **Show links** (filter bar) draws the item links between cards as dashed lines.

**Status lines and reports on cards.** Expanded and compact project cards show the project's status line as one muted
line below the title; its tooltip has the whole text, who wrote it and when. *Map properties* → **Show status lines on
cards** turns this off for the map (e.g. a workshop board). Under *Badges on cards*, **Last report** adds the newest
status report's type icon and age to item cards; reports of a type that needs attention from the last 14 days show
in the warning colour.

**Persons on maps.** Use person cards for stakeholder maps, team set-ups or who is behind which idea.
- **Add one:** the *Person* tool, click on the canvas, pick the person in *Add a person* (name or e-mail; online also
  from the whole directory) and **Add to the map**. Or drag one from the **Library**'s *Persons* tab (the persons on
  your device). Or, in an item card's side panel, **Place on map** next to an assigned person.
- **The card:** initials in a colour from the name, the name, job title, department and company; *Guest* for guests
  from other organisations, *Inactive* (faded) for persons who left. New cards are expanded; **Compact card** shows the
  name only. A person may be on a map any number of times; lines connect to person cards like to any element.
- **Side panel:** the directory details (job title, e-mail, phones, department, company, notes), **Assigned on** (the
  items you can read where the person is assigned, with the role; a click opens the item), *On this map* with
  **Select all**, and **Open in directory** (with *Persons: View*).
- **Show assignments** (filter bar, next to *Show links*) draws dashed connectors from person cards to the cards of the
  items the person is assigned to, labelled with the role. The filter's *Persons* type hides or shows person cards; the
  *Persons* filter rings the chosen persons' cards.
- Everyone who can read the map sees the persons on it, also persons they don't otherwise work with. Map templates
  don't copy person cards.

**Videos on maps.** A recorded demo, a pitch or a workshop recording.
- **Add one:** the *Video* tool, click on the canvas, then in *Add a video* either **Choose a video file…** (MP4 or
  WebM, up to 500 MB unless your installation says otherwise) or paste a link and **Add link**. You can also drop or
  paste a video file on the map, or paste a link. Links come from the sites your installation allows: YouTube and
  Vimeo by default, maybe also Microsoft Stream / SharePoint.
- **On the canvas** a video looks like an image: a poster frame (for uploads, made by your browser from the file), the
  title and the duration, or for a link a neutral tile with the site's name. A video never plays on the canvas, and a
  map with videos opens as fast as one without, offline too.
- **Play it:** select it; the side panel has the player with **Play**, **Stop** and **Full screen**. A double-click
  starts it full screen. In the panel you can change the **Title**, and for a link choose a **Poster image…** (or
  paste an image while the link is selected).
- **Offline:** the poster and title show with *Plays when online*. Videos are not stored on the device. An upload
  made offline shows *Uploads when online*, then *Waiting to upload* until it is sent; videos upload after every other
  file. *Upload failed* and *Not uploaded yet* (added on another device) say why it doesn't play yet.
- Map templates copy videos like images.

**Keyboard shortcuts** (Ctrl on Windows and Linux, ⌘ on macOS)

| Keys | Action |
|---|---|
| Delete / Backspace | remove the selection from the map |
| Ctrl Z · Ctrl Shift Z (or Ctrl Y) | undo · redo (this session's operations) |
| Ctrl C · Ctrl X · Ctrl V · Ctrl D | copy · cut · paste · duplicate (also across maps; a pasted card is another card of the same item) |
| Ctrl A | select all |
| Ctrl ] · Ctrl Shift ] | bring forward · bring to front |
| Ctrl [ · Ctrl Shift [ | send backward · send to back |
| Arrow keys (Shift: larger step) | nudge the selection |
| Space + drag | pan |
| F · + · − | zoom to fit · zoom in · zoom out |
| Esc | cancel the drag or drawing, back to *Select*, or close the side panel |
| Shift while resizing | keep the aspect ratio |

**Layers.** **Layers** in the toolbar opens the panel, top layer first. With **+** you add a layer. A click on a
layer makes it the one new elements go to; a double-click renames it. The panel also moves layers up and down,
**shows or hides** them, **locks** them and deletes them. When you delete a layer, PGPM asks whether its elements
**Move them down** or **Delete them**. Visibility and lock apply to everybody, on every device. With read access, the
eye hides a layer only for you. In the side panel, **Move to layer…** moves selected elements, and the order buttons sort
them within their layer.

**Locking a layer.** The lock button of a layer opens three choices:
- **Unlocked**: its elements can be selected and changed.
- **Locked**: its elements can't be selected or changed; a click goes through them, to what is below or to the
  background (it pans, and closes the side panel). Right for backgrounds, frames and grids – the workshop templates
  lock theirs.
- **Locked, selectable**: its elements can't be changed, but a click shows them in the side panel (read-only; an item
  card's item stays editable). Right for cards that should stay in place.

Nothing of a locked layer is moved, resized, deleted, cut or restyled, also not with the keyboard. If you keep clicking
an element of a locked layer (ten times within a few seconds), a hint next to **Layers** says *This layer is locked*,
with **Show layers** and **Unlock …** (unlocks it for everyone); with every layer locked, a drawing tool says *The map
is locked* at once.

**Shapes without fill.** A rectangle or ellipse with *Fill: None* is only its outline: a click inside it reaches what
is below (a card in a frame, say). Click its edge or its text to select it.

**Side panel.** Click an element and a panel opens on the right. The map stays usable, and clicking another element
swaps the content.
- *Item card:* **Open details**, **Expand card** / **Compact card**, order buttons, **Duplicate**,
  **Remove from the map**; a *Quick edit* of title, status, colour, the project's status line, image, persons and key
  values (ratings, numbers, selects, with their comments; scores read-only); below it a summary with description,
  milestones and links, and *This item appears n× on this map* with **Select all**. A section someone asked you to
  fill out shows its request here too (section 15). To edit the description or attachments, use **Open details**.
  If you may write reports on the item, **Report on this project** (*idea*, *lead*) opens a new report and comes back
  to the map.
- *Milestone or gate:* status, Definition of Done and gate decision.
- *Person* and *Video:* see above.
- *File:* the file's name, its pages (a PDF), and **Open**: the viewer – **Previous**/**Next page**, zoom, **Open in new
  tab**, **Download** and, if you may edit the map, **Show this page on the map**. Double-clicking a file opens it too.
  To add one, use the *File* tool and click on the canvas, or drop or paste a file (images and videos become images and
  videos). A PDF shows a picture of its first page, made by your browser once when you add it – so the map stays as fast
  as with an image, offline too; other files show their type and size. Up to 25 MB; the types attachments refuse are
  refused here too. Opening a file needs its bytes: once opened, it stays on your device (within the cache).
- *Icon:* **Icon** shows the eleven (*Good*, *Bad*, *To review*, *Accepted*, *Declined*, *Check*, *Pending*, *Happy*,
  *Funny*, *Heart*, *Laughter*) – click one to change it –, a **Caption** under it, and its colour and opacity. To place
  one, click the *Icon* tool, pick an icon in its palette, then click on the canvas. An icon stays square.
- *Shapes, lines, text, images:* style (fill, stroke, text, alignment).
- *Nothing selected* (or the cog): map properties – name, description, background, grid, snap, grid size,
  *Badges on cards*, *Show status lines on cards* – and the map's sharing, with **Share…** if you have *manage* (as
  the map page's **Share · …**).

**Filter bar** (top): element *Types* (Notes, Ideas, Leads, Projects, Initiatives, Milestones, Persons, Drawings),
*Status*, *Persons*, *Colour*, *Quadrant*, a *Score* range, **Show links**, **Show assignments**, **Reset**. This filter
is your own view setting. Managers can **Save as default** for everybody.

**Deep links.** A link of the form `…/maps/<map id>?focus=item:<item id>` centres the map on that item's cards and
selects them. The Maps tab of an item uses such links.

**Matrix maps**
- Cards are placed automatically by two values (number, rating or score). You can't drag them. Change a value in the
  side panel and the card moves, live for everybody.
- Axes, split lines and four quadrant labels form the background, by default *Star initiatives*, *Quick wins*,
  *Difficult but impactful*, *Limited interest*. Managers change axes, ranges, labels, bubble size and which items
  appear with **Matrix settings**. Axes and bubble size use fields of *Normal* sections only, so a matrix never
  depends on something some readers can't see.
- Items that lack a value wait in the tray **Not yet assessed**. Click one to fill in its values.
- You can add rectangles, ellipses, lines, text, images and person cards on top, e.g. notes from a review meeting.

**Read-only maps** show *Read only*: pan, zoom, select and the side panel work, changes don't. Not available yet:
exporting a map as an image, and a template filter in the map's filter bar.

## 11. Working offline

PGPM keeps all data you may see in the browser, so most things work without a connection:

| Works offline | Needs a connection |
|---|---|
| Browsing, searching and filtering items, the persons on your device and maps (also matrix maps) | Signing in, changing password or 2FA |
| Creating, editing and deleting items, milestones, gates, DoD and links | Changing the sharing of existing items and maps |
| Projects from templates, converting ideas, leads and initiatives | Trash (restore, permanent delete) |
| Assigning persons on your device, editing fields, comments, ratings (scores update) and the status line | The History tab |
| Editing maps, all element types and layers | Searching the whole directory; playing videos |
| Sharing new items in the create dialog; Markdown editing with files and diagrams | Downloading files not cached yet (uploads are queued) |
| Writing and submitting status reports; asking for, filling out and submitting form requests; submitting initiatives | *… is editing* notice; MCP token settings |

**The sync indicator** (top bar) shows the connection: **Live** (changes arrive within about a second), **Syncing**,
**Online** (connected but without the live channel; PGPM checks for changes regularly), **Offline**, **Connecting**
or **Signed out**. Next to it you see the number of changes not sent yet and, in orange, the number of conflicts.

**The red "not synced" note.** When changes wait on this device and don't get through, the indicator turns into a big
red note:

| Note | Why |
|---|---|
| **Offline · 3 changes not synced** | the browser is offline, or the server can't be reached |
| **Sign in to sync · 3 changes not synced** | your session ended or you were signed out |
| **Not syncing · 3 changes not synced** | the server answered with an error, or hasn't answered for 5 seconds |

- On phones it shortens to *3 not synced*, but never folds away. It pulses once with each further change you save,
  and screen readers announce it once when it turns red.
- Without waiting changes, *Offline* stays grey: browsing offline is normal.
- **What to do:** keep working if you like – the changes are safe on this device and are sent by themselves when the
  connection is back. Until then nobody else sees them. **Don't sign out, don't use *Flush local cache* and don't clear
  the browser's data** on this device: that would lose them. Reconnect (or, on *Sign in to sync*, sign in again), then
  click the note and **Sync now**. When everything is through, the note turns blue (*Syncing*), then green (*Live*),
  and a message confirms *3 changes synced*. Changes the server refuses are undone with a notice (*Change undone: …*).
- Messages of actions such as *Added to …*, creating, converting, reporting or requesting add a second line *Saved on
  this device – sent when online* while changes don't get through.

Click the indicator to open **Synchronisation**:
- A red block on top while changes are stuck explains the note.
- **Status** tab: the connection, *Last sync*, whether this tab runs the sync, and the *Pending* changes
  (*Everything is sent.* when there are none). **Sync now** syncs immediately.
- **Flush local cache** (at the bottom of the Status tab), for when PGPM misbehaves on this device, for example after
  an update. It removes PGPM from this browser: its data, the stored copy of the app and settings such as the theme.
  Then it signs you out, and PGPM loads again from the server in its current version. It asks first and names any
  changes not sent yet and open conflicts, because they are lost. It needs a connection.
- **Conflicts** tab: the conflicts to resolve.

**Conflicts.** Live sync prevents most conflicts. A conflict happens when someone else changed the same field before
your change reached the server, typically after you worked offline. Other fields are applied normally; a field's value
and its comment, and the status line, count as fields of their own. PGPM shows *1 sync conflict* once, and marks the
item in lists, on its page and at the field. For each object the **Conflicts** tab shows *Field*, *Yours* and
*Theirs*:
- **Keep mine**, **Keep theirs**, or **Edit** (start from both versions, then **Save edit**);
- for everything at once: **Keep mine for all** or **Keep theirs for all**;
- if someone else deleted the object: **Discard my changes** or **Restore with my changes** (needs *manage* and a
  connection); if you deleted something another person changed: **Keep it** or **Delete anyway**.

Conflicts survive reloads until you decide. Duplicate additions (the same person, section or link added twice) are
merged without a conflict. If the server refuses a change (for example because your access was removed meanwhile),
PGPM undoes it on your device and tells you why (*Change undone*).

**Good to know**
- Offline changes survive reloads and browser restarts. If your session expires offline, keep working and sign in
  again once online; then PGPM sends them.
- Offline, person pickers offer only the persons already on your device and say so (section 17).
- Safari on iPhone and iPad may delete a website's data after a while without use. Install PGPM on the Home Screen
  (section 2) and go online regularly.
- **Sign out** wipes the device's data; PGPM warns about unsent changes and open conflicts first.

## 12. Dashboard

The **Dashboard** (first entry of the sidebar, `/dashboard`) collects what is yours and what is asked of you. Everyone
lands here after signing in. It is built from the data on your device, so it works offline – all but *Recent changes*,
which needs a connection. From the top:

- a greeting and today's date;
- the **welcome box** your administrators wrote (if they did): fold it with ˄; it opens again when its text changes;
- the **initiative box** if you may submit initiatives (section 16): one form – a large **Submit an initiative**;
  several – a tile per form. Under it **Your initiatives**, the newest three with their status;
- **tiles** with counts – requests for you, reports to review, milestones due in 14 days (overdue ones in red), your
  items, new changes; a click goes to the block;
- the blocks:

| Block | Shows |
|---|---|
| **Requests for me** | sections someone asked you to fill out: section, item, *From* whom, the due date (*Overdue* when passed), the message; a click opens the item at the section (section 15) |
| **Reports to review** | status reports on items you may edit that wait for a review, oldest first (section 14) |
| **Due soon** | milestones and gates of your items that are due within 14 days or overdue; as a project owner who reports, **Report on this milestone** |
| **Recent reports** | status reports on your items from the last 30 days, at most 10, newest first; reports that need attention are highlighted |
| **Recent changes** | with the right *Recent changes: View*: which items and maps you can read others changed in the last 14 days, one sentence per object – *Ben Keller updated project P-0042 Invoice capture · 20 min ago* – never what they changed. Five lines, **Show more** up to twenty. A dot marks what is new since your last visit on this device; with *History: View* the time opens the item's History at the change. Offline it shows what it last showed, greyed, *available online* |
| **My items** | the items you are assigned to, grouped by your role: key and title, status, a project's status line, the access your role gives (on your own items *your initiative*, *your project* …), and *Last report*; your initiatives are under *Submitter* |
| **Requests I sent** | your open requests and those submitted in the last 14 days, with whom you asked and their state |

Blocks without content don't show; *My items* says *Nothing is assigned to you yet.* The number on the sidebar entry
counts the open requests for you.

**Apps on your Dashboard.** An app's ⋯ → **Show on my Dashboard** pins it (section 20). The Dashboard then has tabs:
**Overview** (all of the above) and one per pinned app, which runs there as on its own page; **Open** goes to the app.
**Remove from my Dashboard** in the app's ⋯ takes the tab away. Your pins follow you to your other devices.

## 13. The History

The **History** tab of an item reads like a diary: what changed, in words, when, and by whom. It needs the right
*History: View*; ask an administrator if your items have no History tab. It shows only what you may see: nothing of
sections hidden from you, and *a restricted item* for a link to an item you can't read.

- **Days and times:** entries are grouped by day (*Today*, *Yesterday*, then the date) with the time of each; the
  tooltip has the relative time and the full timestamp.
- **One entry per thing someone did:** creating a project from a template is one entry (*Created project P-0042 from
  template AI use case*, with counts) – **Show details** lists the rest. Edits of the same field by the same person
  within 10 minutes are shown as one line, first old and last new value.
- **Values in words:** status names (*Preparing test → Prototype / PoC (after 12 days)*), option labels, person names,
  ratings with *n/a*, dates, *Section › Field*, a gate decision that came late (*3 days late*), *assigned as Project
  owner* with the access the role gives, *Created idea I-43 from initiative IN-12 …*. Long texts show *changed* with
  **Show changes** (a comparison).
- **Where it came from:** changes made through an assistant carry the tag *MCP*; changes PGPM made itself (e.g. *Added
  by the template*, a request that ended) show *PGPM*. Work done offline says *made offline at 08:40, synced at 09:05*.
  Milestones and criteria a status report completed say *by report* (*Milestone Prototype built status: In progress
  → Done*), if you may see the report.
- **Timeline:** the strip on top shows status changes (dots), gate decisions (diamonds) and milestones done (filled
  dots) from the item's creation to today. A click jumps to the entry.
- **Filters:** *What* (*Content*, *Status*, *Fields*, *Persons*, *Milestones and gates*, *Files*, *Links*, *Sharing*,
  *Conflicts*, *Requests*, *Reports*), *Who* (the persons who changed the item), and *From* – *To* dates. **Clear
  filters** resets them. The filters are part of the page's link (`…/history?what=status`), so you can send it.
- **Form requests:** each submission is a revision: **Show revision** shows the section as submitted, **Compare
  with 1** what changed since the submission before (section 15).
- **Restore this value:** on a field's line, where you may edit the field now, puts that line's old value back. It is
  a normal change and becomes a line of its own. If the field was changed again after that entry, PGPM asks first:
  *This field was changed after this entry. Restore anyway?* Comments and cleared values aren't restored this way.
- The History is kept on the server, so the tab needs a connection. Your changes not synced yet are listed on top
  (*Not synced yet*), offline too.

## 14. Status reports

Ideas, leads and projects have **status reports**: whoever runs an item tells the others what happened – progress, a
milestone reached, a delay, a blocker, a decision needed. Notes and initiatives have none.

**Read them** on the item's **Reports** tab: first those **To review**, then those **Reviewed**, each newest first by
the day it happened. Each shows its type (icon, colour, name), the date, the author, its level tag (*Confidential*,
*Strictly confidential*) above *Normal*, the title and short description, the number of attachments and *edited* after
a change. A report to review has the tag *To review* and a tinted background; a reviewed one says *Reviewed by …*.
Click one to unfold the long description, its attachments (preview and download) and the reviewer's note. Filter by
type (*All types*), tick **Needs attention only**, or choose *To review* / *Reviewed*; a report has a link of its own
(`…/reports/<id>`). The Overview shows the *Latest report* in one line.

**Every report is reviewed** by someone who may edit the item. If you may, the Reports tab shows a number with the
reports waiting for you, the Dashboard lists them under **Reports to review**, and each has **Review**:
1. On a project, the milestones and criteria the report says are done are ticked. Untick what you don't accept, tick
   more if the report describes them without ticking. What was done or deleted meanwhile is said so.
2. Optionally write a **note** to the author.
3. **Accept and mark reviewed** (or **Mark reviewed** with nothing ticked).

Reviewed, the report is **done**: its author can no longer change or delete it. A manager can, and only a manager can
**Reopen review** (the milestones stay as the review left them). If you may review and write a report yourself,
**Submit and mark reviewed** does both at once.

**Write one** (needs *report* access – editors and managers have it too): **New report** on the Reports tab, or
**Report on this project** (*idea*, *lead*) on the Overview – also in the status line box while a project has none,
and in the map's side panel – or **Report on milestones** and **Report on this milestone** on the Milestones tab
(section 6). If you may only report, these are the main buttons. A full-window page opens; **Back** returns to where
you came from, and a submitted report opens on the Reports tab:
1. **Type** (*Pick a type*): only types that apply to the item. Picking one fills an empty long description with the
   type's headings, e.g. *What is late · Why · New expected date · Impact · What we need* for *Delay*.
2. **Title** (one line, up to 200 characters) and **Short description** (plain text, up to 500: what lists and cards
   show).
3. The **long description** below: the Markdown editor (section 7) with pasted images, attached documents, diagrams
   and item links. It is optional.
4. **Occurred on**: when it happened, not when you wrote it (default today).
5. **Confidentiality** (only if you are cleared above *Normal*): at most your own clearance. Only readers cleared for
   it see the report.
6. Projects: **Update the project's status line** and type the new line. It is set when the report arrives, with you as
   its author, also if you have only *report* access. Everyone who reads the project sees the status line, whatever the
   report's level.
7. Projects, new reports: **Milestones** – folded, unfolded when you came from the Milestones tab. It lists the
   project's milestones and gates that aren't *Done* or *Cancelled*: yours first, marked *(yours)*, then by due date.
   - Tick **completed** on a plain milestone you reached. Its open criteria unfold (*Definition of Done – the criteria
     met*): tick those met. If some stay open, PGPM warns as it warns editors: *1 criterion still open – the milestone
     is marked done anyway; this is recorded.*
   - A gate can't be completed by a report: *criteria only – the deciders record the decision*. Tick its criteria met
     to say it is ready for the decision. The criteria of any open milestone can be ticked to report progress (the
     *n open* button unfolds them).
   - Ticking *completed* while the type is empty picks the type *Suggested for milestone reports* (in the core package
     *Milestone reached*), and an empty title becomes *Prototype built reached*. **Report on this milestone**
     highlights that milestone, shows its open criteria and suggests the type at once; *completed* is yours to tick.
   - Above *Normal* PGPM reminds you: *Everyone who reads the project sees its milestones, whatever the report's
     confidentiality.*
8. **Submit report**.

**What a report does to milestones – at its review.** Until then the report says *Reports done: Prototype built ·
Reports met: Test data – awaiting review*, and the milestone card *Reported done – awaiting review*. The review marks
the accepted milestones *Done*, completed on the report's *Occurred on* date, and the accepted criteria done, with the
reviewer as who ticked them. What a colleague did meanwhile (a milestone done or cancelled, a criterion done or *n/a*)
is skipped. The report then shows *Completed: Prototype built · Criteria met: Test data · Declined: MVP live*, each a
link to the milestone; the milestone card says *by report*, and so does the History. Editing the report later doesn't
change milestones (the edit page shows them, read-only), and deleting it reopens nothing; editors can.

Reports are written and submitted offline too: *Report submitted* with *It is sent when the connection is back.* A
draft survives reloads (*Your draft from … is back.*, **Start over**); unfinished drafts are listed on the Reports tab
under *Drafts on this device* (**Continue**, **Discard**). If the server refuses a report you submitted offline (for
example because your access went meanwhile), it becomes a draft again and says why.

**Change or delete:** unfold the report, then **Edit** (the author, as long as they have *report* access and it isn't
reviewed, or anyone with *manage*; the status line isn't changed afterwards) or **Delete** (the author within 24 hours
and before the review, or anyone with *manage*). A deleted report leaves the tab; the History keeps it. Deleting the item takes its reports to the Trash,
and restoring brings them back.

**Reports elsewhere**
- **Work → Reports:** the reports on every item you can read, searchable, with filters by type, **Needs attention
  only**, item type, period (*Last 7 days* … *Last 12 months*), author and review, and columns item, type, title,
  review, date, author and level. A row opens the report.
- the **Dashboard** (section 12), list columns *Last report* and *Attention reports (30 days)* (section 4), the *Last report*
  badge on map cards (section 10), the global search (titles and short descriptions) and the History.

The core package brings these types (your installation may have others): *Progress update*, *Milestone reached*,
*Delay*, *Risk identified*, *Blocker – help needed*, *Scope change*, *Budget or cost change*, *Staffing change*,
*Decision needed*, *External change*, *Quality problem or incident*, *Stakeholder feedback*, *Customer contact*
(leads), *Lessons learned*, *Closing report*; the innovation package adds *Experiment result*. Types that need attention
(delays, risks, blockers, scope and budget changes, decisions, quality problems) are highlighted and counted.

## 15. Form requests

A section of an idea, project or initiative can be **requested** from a person on the item – typically its project
owner, or an initiative's submitter – who then fills it out, even with only *report* access.

**Ask for a section** (needs *edit* on the item and the right to edit the section: you can only delegate what you
could fill out yourself):
1. The section's **⋯** → **Request from project owner…** (when someone on the item has a role that receives requests;
   on initiatives **Request from submitter…**; otherwise **Request from…**).
2. **From:** pick the person. Persons who can't be asked are greyed out with the reason: *no account*, *no report
   access*, *can't see this section*. Offline, PGPM can't tell who may see the section; the server checks it when the
   request is sent, and a refused request is undone with a notice.
3. Optionally a **Message** (up to 1,000 characters) and **Due on**, then **Send request**.

The section's header then shows the state to everyone who sees the section: *Requested from Clara Roth · due 5 Dec ·
open* (or *overdue*), and for 14 days after a submission *Revision 2 submitted by Clara Roth on 2 Dec · History* (with
*History: View*, the link opens the History filtered to requests). The **⋯** menu has **Edit request…** (message and due date), **Cancel
request** and, after a submission, **Request again…**. *Dashboard → Requests I sent* lists your requests.

**Answer a request** (as the person asked):
1. *Dashboard → Requests for me* lists it (with *Overdue* when the due date has passed); a click opens the item at the
   section. The section shows a banner: who asked, by when, the message, the progress (*3 of 5 required fields
   filled*) and **Submit**. The banner is in the map's side panel too.
2. Fill in the section's fields and their comments. While the request is open you may edit them, even with only
   *report* access; nothing else of the item becomes editable. Each value is saved as you go, offline too, so you can
   come back later.
3. **Submit** when you're done. Required fields must have a value; PGPM names the ones that don't. Afterwards the
   section is read-only for you again (*\<Section\> submitted*). A request created by someone else can be submitted
   offline once it is on your device.

What you enter applies at once; there is no approval step. Instead the History keeps every value with its request
(*for Anna Muster's request*), and each submission as a numbered revision that the requester can show, compare with
the previous one, and restore old values from (section 13).

A request ends by itself, with a line in the History, when you lose access to the item or are no longer assigned to
it, when the section is removed from the item, or when you can no longer see the section.

## 16. Initiatives

Anyone in your organisation can **submit an initiative**: a proposal, a problem worth solving, an idea for a use case.
You fill in a short form an administrator set up; a triage team looks at it, gives it a status and turns the promising
ones into an idea, a project or a note. Initiatives have keys like `IN-12` and their own list, **Work → Initiatives**.

**Submit one** (needs the right *Initiatives: Create*, which most groups have; without the button, ask an
administrator):
1. Click **Submit an initiative**: in the top bar (on phones its paper-plane icon), at the top of the **Dashboard**, on the
   **Initiatives** list, or the installed app's shortcut (section 2). With several forms offered to you, a chooser asks
   *Which form fits what you want to propose?* and shows each form's name with the first line of its intro.
2. The form opens on a full-window page, *Submit an initiative · AI use case proposal*: the form's intro, the title and
   the description under the form's own labels (e.g. *Name of the use case*, *What should AI do? (in your words)*;
   the description in the Markdown editor, section 7), then the form's fields under their sections' names, with their
   help texts below them. Fields marked * are required.
3. **Attachments**, if the form takes them: **Attach a file** lists each file with its size and **Remove**. The files
   stay on this device until you submit, offline too. A form without attachments refuses files (*… takes no
   attachments.*); images pasted into the texts are allowed anyway.
4. **Goes to:** at the end names the groups that receive it, e.g. *Innovation team, Review board*.
5. **Submit** (or **Ctrl+S** / **⌘S**). Required fields left empty are marked and named: *Not submitted. Missing: …*

- **Drafts:** what you type is kept on this device for each form, across reloads and crashes. Opening the form again
  offers it: *Your draft from … is back.* (**Discard** starts over). **Cancel** or **Back** with changes asks first and
  drops the draft; submitting drops it too.
- **Offline:** submitting works offline (*Initiative submitted* – *It is sent when the connection is back.*); until it
  gets through, the red note shows (section 11), and its key reads `IN-…` with *Not synced yet*.
- **Refused:** if the server refuses it when it arrives – the form was archived or is no longer offered to you, or you
  submitted the most initiatives a day allows (20 unless your installation says otherwise) – it comes back as a draft
  of its form with the reason: *Initiative not submitted: … It is kept as a draft on this device.* The form shows the
  reason on top (*Not submitted: … It was kept as a draft.*).
- Afterwards the initiative's page opens with *Submitted. Innovation team will look at it.*

**After submitting**
- You are its owner – *Submitted by* in its *Details* – and assigned to it as *Submitter*. You find it under
  **Initiatives** (**Submitted by me**) and in **Dashboard → My items** under *Submitter* (*your initiative*).
- You may change its title, description and fields, and withdraw it (**⋯** → **Delete initiative…**). Its status is
  the triage team's: you see it, but can't change it.
- **Statuses:** *Submitted* (marked *Overdue* after 14 days: every initiative gets an answer within two weeks),
  *In review*, *Accepted* (set when it is converted), *Declined* and *Duplicate* (linked to the original).
- With the innovation package, the section **Triage** says what becomes of it (*Triage outcome*) and holds the
  *Triage feedback* for you. Only the innovation team edits it.
- The triage team may ask you for more information with *Request from submitter…*: the request reaches you in
  **Dashboard → Requests for me** (section 15).
- Once converted, its header says *Converted to I-43* (a link). The *Submitter* role comes along to the new idea or
  project and gives you *report* access there: you see it, can write status reports on it and can be asked to fill out
  sections. Its editors may remove you.
- Initiatives have no status reports and no milestones: work and reporting start once it is an idea or a project.

**For triage teams**
- **Work → Initiatives** lists the initiatives shared with you: *Key*, *Title*, *Status*, *Form*, *Submitted by*,
  *Submitted on*, *Days in status*, *Converted to*, with the quick filters **Submitted by me** and **Open**. With the
  innovation package, the shared view **Initiatives to triage** shows those *Submitted* or *In review*, oldest first.
  Search, filters, columns, saved views, the global search and maps work as for ideas.
- An initiative's header shows the form it was submitted with as a tag (*Submitted with this form*).
- **The status** needs the right *Initiatives: Triage* besides *edit* on the initiative (with the built-in packages:
  *Members* and *Innovation team*); then the Overview's *Status* and the bulk action **Status…** change it. For
  everyone else it is read-only.
- **Triage** (innovation package): set *Triage outcome* – *Becomes an idea*, *Becomes a project*, *Kept as a note*,
  *Declined*, *Duplicate* or *Needs information* – and write the *Triage feedback* the submitter reads; a declined
  initiative gets short feedback too. A duplicate: status *Duplicate* and a *related to* link to the original
  (**Links**).
- **Convert…** in the header (needs *Initiatives: Triage*, *edit* on the initiative and the right to create the
  target) opens *Convert initiative*: **Convert into** *Idea*, *Project* or *Note* (only the types you may create), the
  new item's title, for a project **Template** and **Start date**, and its **Status** (not for notes). The dialog lists
  what comes along:

| Into | Takes along |
|---|---|
| Idea | title, description (with its images), colour, cover image, attachments, sharing, assigned persons with their roles (the *Submitter* too) and links; the sections and field values (with their comments) that apply to ideas, and the sections every new idea gets; a link back |
| Project | the same, for the sections that apply to projects, plus the template's sections, defaults, milestones and gates |
| Note | title, colour, cover image, attachments, sharing, persons with their roles and links; as content the description, then a heading *From initiative IN-12* and the submitted values as a list (*Label: value*) – the form's fields only, not *Triage*; a link back |

- **Convert** keeps the initiative, moves it to *Accepted* (the status marked *Set on conversion*) and shows
  *Converted to I-43* in its header; the list's *Converted to* column follows after the sync. An initiative is
  converted once. Values of sections you can't see are carried too. Works offline.
- With the *AI use case proposal*, the values land in the idea's *Use case profile*, *Value* and *Risk &
  responsibility*: the same fields, ready for the assessment (section 18).
- The new item's *Origin* (*Details*) names the initiative, and further conversions keep the chain: *idea I-43 …,
  from initiative IN-12 …*.

## 17. Finding persons

Your device keeps only the persons you work with: yourself, persons assigned to items you can read (or to their
milestones), named in person fields of sections you see, placed on maps you can read, the owners of your items and
maps, the people who changed them, and the manual persons you created. Their names show offline too. The rest of the
directory stays on the server and is searched online.

- **Person pickers** (assigning persons, milestones, person fields, the bulk action, the map's *Person* tool) show the
  persons on your device first. Online, a second block **From the directory** searches the whole directory by name,
  e-mail and department once you have typed two characters (at most 30 hits), whatever your rights; picking someone there stores the person on your device at once, so the name shows right
  away, offline too. Inactive persons aren't offered.
- **Offline**, every picker says so as soon as it opens: *Offline: only people already on this device can be picked.
  The whole directory is searchable when you're online.* A search without results says *Not on this device. Connect
  to search the whole directory.*
- **Directory → Persons** (with *Persons: View*): online it searches the whole directory (name, e-mail, job title, department, company) with
  the filters *Any source* (Microsoft, Manual), *Members and guests* and *Any department*, page by page. Offline it lists
  the persons on your device and shows the same offline line. A person's page opens online for anyone in the directory,
  offline for persons on your device; it lists where the person is assigned on items you can read.
- **Global search:** the persons on your device; online, the last entry *Search the directory for "…"* opens the
  Persons page with that search. Both need *Persons: View*.
- **Owner transfer** in the Share dialog searches the users on the server once you have typed two characters (it needs
  a connection anyway).
- **Without *Persons: View*** you have no *Persons* in the sidebar and no person pages: the persons on your items,
  milestones and maps show as plain names. You can still assign anyone through *From the directory*. Ask an
  administrator for the right if you need to browse the directory.
- With *Persons: Edit* you can add externals (**New person**) and change persons, also one opened from the directory.
- **Create user** (online) on a Microsoft colleague without a user account: you can share with them right away, before
  they first sign in, and they sign in with Microsoft. Administrators can always do this; others with *Persons: View*
  only while the installation lets colleagues create their account by signing in with Microsoft.

When nothing you may see refers to a person any more (an assignment removed, an item no longer shared), the person
leaves your device at the next sync. After the update to release 1.1, your device drops the persons you don't work
with at its first sync online.

## 18. Walkthrough: the innovation funnel

This walkthrough follows the use-case method of the digitalswitzerland AI playbook as configured by the package
*Innovation – AI use cases* ([method in detail](04-innovation-methodology.md)). Names below are those of the package.
Your installation may have adapted them. The package adds the groups *Innovation team*, *Review board* and
*Compliance*.

**Step 1 – Set the ambition.** **Projects** → **New project** → Template **AI ambition**. Fill in the section
*Ambition*: *Period from / to*, *Qualitative goals*, *Guiding principles* (prefilled with the playbook's five),
*Constraints from the strategy*, *Quantitative targets*. Work through the milestones *Ambition defined*, *Ideation
round* and *Portfolio review*; adapt or delete the four example targets (e.g. *5 use cases tested*).

**Step 2 – Collect at least 30 ideas.** In a workshop, **Maps** → **New map** → **From template…** → *Impact field
canvas*, *Crazy 8s* or *Customer journey*; the *Idea* tool → **Create new** creates ideas where you click. Or
**Ideas** → **New idea**. Ideas start in *New*. Describe each in *Use case profile*: *Addressed problem*, *Required
data basis*, *Expected output*, *Impact field*, *Transformation level*, *Source of the idea*, *Business unit*. Link
each to the ambition (**Links** → *This idea contributes to …*); the ambition's Links tab then shows the funnel.
The *Ideation round* DoD includes *At least 30 ideas generated*.

Ideas also come from the whole organisation: anyone submits an **AI use case proposal** (section 16). The innovation
team works through **Initiatives** → view **Initiatives to triage**, answers within two weeks in the section *Triage*,
and converts the promising ones with **Convert…** → *Idea*: the idea starts with the proposal's *Use case profile*,
*Value* and *Risk & responsibility*, *Source of the idea* = *Initiative form*.

**Step 3 – Assess** (statuses *Elaborating* → *Assessed*)
- *Value*: *Contribution to the AI ambition*, *Strategic advantages*, *Estimated business value*, *Assumptions
  behind the value*, the ratings *Reach* and *Strategic fit*, and *Value band* → **Impact score** (0–100).
- *Feasibility*: 12 ratings from 0 to 5, or *n/a*, in four groups:
  - *Data & infrastructure:* access to the data, infrastructure, data quality.
  - *Algorithms & solution:* we know how to solve it, a similar solution was built, suitable technologies.
  - *Processes & systems:* no new processes, processes easy to adapt, no substantial changes.
  - *Know-how:* technical, domain, general AI understanding.

  Add *Time to a verified proof of value* (< 3 months = 5 … > 12 months = 1). Together they give the
  **Feasibility index**, e.g. **58 / 65**. Answers marked *n/a* are left out and the result is scaled to 65. The
  score shows *incomplete* until every input is answered. If your administrator allowed comments on these fields, note
  beside a rating why it got its value.
- *Risk & responsibility*: *Exceptional risks* (Ethical, Cyber security, Legal, Human in the loop), *Risk analysis*,
  **EU AI Act risk class** (*Minimal*, *Limited*, *High*, *Unacceptable*, *Not assessed*), *AI system*, *Data
  classification*, *Personal data*, *External models allowed*, *Human oversight*.
- *Compliance approval*: *Compliance approved*. Only the group Compliance can edit it.

To get the business view from the idea's owner, request a section from them (section 15).

**Step 4 – Prioritize.** **Maps** → **New map** → **Matrix map** → **From a preset** → **Prioritization matrix**.
Horizontal: *Ease of implementation* = feasibility index (0–65, split at 32.5); vertical: *Business impact* = impact
score (0–100, split at 50); bubble size = estimated business value. Quadrants: *Star initiatives* (top right),
*Quick wins* (bottom right), *Difficult but impactful* (top left), *Limited interest* (bottom left); ideas missing
values wait under *Not yet assessed*. Adjust ratings in the side panel and the cards move; the Ideas list can show
and filter by quadrant. The playbook starts with quick wins, then star initiatives, and keeps the difficult but
impactful ones in the pipeline.

**Step 5 – Review board.** Set mature ideas to *Ready for review*; the board works from the view **Review board
agenda**. Board members fill *Review board decision* – *Decision* (*Go*, *No-go*, *Park*, *Rework*), *Decided on*,
*Feedback to the submitter*, *Approved funding*, *Conditions* – which only the group Review board can edit. Then
set the idea to *Selected*, *Watch* or *Rejected*.

**Step 6 – Convert to an AI use case.** On a selected idea: **Convert to project** → Template **AI use case** →
start date → **Convert**. The project starts in *Preparing test*, keeps the assessment and adds *Data & platform*,
*Make or buy*, *Charter* and *Adoption & impact* (*AI system* = yes, *Make or buy* = *Undecided*). Assign the key
persons with roles such as *Sponsor*, *Domain expert*, *Delivery team*, *Data owner*, *AI champion*, and the business
owner as *Project owner*: they see the project, report on it and can be asked to fill out sections, without editing
it.

**Step 7 – Through the gates.** The template adds milestones and gates relative to the start date. PGPM shows the
gate titles; the playbook numbers them G0–G3:

| Gate | Due | On *Go* PGPM offers | On *No-go* |
|---|---|---|---|
| G0 *Ready for test* | start | *Prototype / PoC* | *Stopped* |
| G1 *PoC decision* (after *Prototype built*, +4 weeks) | +8 weeks | *MVP / pilot* | *Stopped* |
| G2 *Scale decision* (after *MVP live with pilot group*, +16 weeks) | +20 weeks | *Rollout & scaling* | *Stopped* |
| G3 *Impact review* (after *Rolled out*, +28 weeks) | +40 weeks | *In operation* | *Retired* |

For each gate:
1. Work through its **Definition of Done**, the playbook checklist (e.g. charter written, make or buy decided,
   EU AI Act risk class set, responsible-AI and security checks). Mark each criterion done or *n/a* with a reason,
   and add evidence.
2. Record the **Decision** (*Go*, *No-go*, *Iterate*, *Pivot* or *Park*) with a note → **Record decision**. After *Go* or
   *No-go*, confirm **Move project to …**.
3. Set the gate to *Done*. Keep experiments short: *Prototype / PoC* turns *Overdue* after 84 days, and so does a passed
   *End of timebox* (section *Charter*). The view **Running experiments** lists them, and **Gate decisions** keeps
   the stop / go / scale record.

Along the way, keep the project's status line current, and report each experiment's outcome as a status report of the
type *Experiment result* (hypothesis, set-up, result, the decision proposed for the gate).

**Step 8 – Operation.** After *Impact review* the project is *In operation*. In *Adoption & impact*, *Expected
productivity gain* × *Adoption* gives *Effective gain (%)* (30 % × 50 % = 15 %). Switched off: *Retired*.

**Learnings and inventory**
- Record a lesson as a note: **Links** → *This note is learning of …* → pick the project or idea. **Notes** → view
  **Learnings** collects them. A *Lessons learned* status report keeps one on the item itself.
- **Projects** → view **AI system inventory** lists every project with *AI system* = yes, sorted by EU AI Act risk
  class. This list is step 1 of the EU AI Act.

## 19. Using PGPM with an AI assistant (MCP)

PGPM has an MCP server, so an AI assistant (e.g. in a desktop chat app or a code editor) can work with your data. The
assistant uses a personal token and sees and changes only what you may, with fewer rights.

**Switch a token on**
1. User menu → **Security** → card **MCP tokens** *for AI assistants*.
2. Switch on the **Read token** or **Write token**. *Your new token* shows the value **once**: store it in your
   assistant, then **I've stored it**. Lost it? **Regenerate…** (the old value stops working at once).
3. **How to connect an assistant** shows the address, `<your PGPM address>/mcp`, and a configuration example; the
   token goes in `Authorization: Bearer pgpm_…`. The token dialog also has a ready-made command for Claude Code.
   More client examples: [admin guide](admin-guide.md).

**The two tokens**

| | Read token | Write token |
|---|---|---|
| Can | read | read, create and edit; never delete, share or administer |
| Lasts (by default) | 7 days after you were last online in PGPM | 12 hours after switching it on (**Extend to 12 hours**) |
| Needs | the right *MCP: Use* | *MCP: Use* and two-factor authentication or a linked Microsoft account |

Changing your password or 2FA, or **Sign out everywhere else**, switches both tokens off. A token is blocked after
3 refused calls within 24 hours. The card shows each token's state, expiry and last use. Every call is logged.

**What an assistant can do.** Your assistant lists the tools your token may use, each with a description; admins see
the whole catalogue under *Administration → MCP → Tools*. With the read token an assistant searches and reads items
(with their status line, field comments and latest reports), persons (the whole directory; without *Persons: View* a search needs a text and returns at most 30) and maps (a matrix with
its quadrants), lists the configuration (groups by search, at most 100; the initiative forms offered to you), status
reports and form requests, and – if you have *History: View* – reads an item's History. With the write token it also
creates notes, ideas, leads and projects (a project from its template, with milestones and gates), submits
initiatives with a form, updates items (the status line and field comments included; an initiative's status with
*Initiatives: Triage*), places items and persons on maps, adds and updates milestones, ticks Definition-of-Done items,
records gate decisions, links items, assigns persons, converts an idea or a lead to a project and an initiative to an
idea, a project or a note, writes status reports (on a project also completing milestones and ticking criteria, as
the *Milestones* block does), asks for a section and fills out and submits a request made to you – all within your
rights. The write token is capped: it never
deletes, shares, changes owners or administers, and it never assigns a role that grants access. The assistant reads
every confidentiality level you are cleared for, and nothing above. Fields you may not see are neither returned nor
accepted. Ask the assistant for things like "find my notes about the customer workshop", "what happened on P-42 this
week" or "write a progress report on P-42 with what we decided today".

Changes made by an assistant reach everybody live, like your own, and the item's **History** shows them with the source
*MCP*.

**Apps.** An assistant can also list and read the apps you may use (section 20) – the code with line numbers, the
version, the datasets and the flags – and, with the write token, change the code of the apps you may edit: a few
replacements, or the whole code. Each change becomes a version of the app (with the assistant's summary), which you can
restore. An assistant never creates an app, never switches a flag, and never changes an app that writes.

## 20. Apps

An **app** shows your data the way you want it: KPIs, charts, tables, item cards, inputs and buttons. You describe it in
a sentence and the AI writes it; you change it by asking in the chat, or in its code. An app runs in your browser, on
the data on your device, so it works offline and always shows each person **their own** data – share an app, and your
colleagues see what they may see, not what you see. Apps live under **Apps** in the sidebar. Building one needs the
right *Apps: Create*, the chat *AI: Use*; ask an administrator.

**Make an app**
1. **Apps** → **New app**.
2. Give it a **Name** and, under *What should it do?*, describe it: "Show our projects by phase, the late milestones per
   owner, and the reports still to review."
3. **Make it**. The app opens with the chat already at work; the app appears on the left as soon as the first version
   is there. Without a description (or without *AI: Use*) **Create** makes an empty app you can write by hand.

**The page.** The app is on the left, the **chat** on the right. **App | Code** above the app switches to its code;
on a wide screen **Split** shows both. The chat folds to a strip with » (✦ opens it again) and is made wider or
narrower by dragging its edge. When the AI changes the app, the change shows on the left at once.

**The chat**
- Write what you want changed – "add a chart of ideas by status", "make the table sortable" – and press **Send**.
  *Model* and *Thinking* above choose who answers and how long it thinks; the defaults are fine.
- The answer shows each **step**: what the AI read, what it changed and how its checks went. A change says how many
  lines it added and removed and its **version** (v15); **Diff** shows the change, **Undo** goes back to the version
  before (as a new version). After each change the AI runs the app in your browser and reads what it shows; it repairs
  what fails by itself.
- When your request can be read several ways, the AI **asks back**: pick a choice or write your own answer, then
  **Answer**.
- While it works: **Stop** ends it (what it changed stays), a clock shows how long it takes. You may leave the page: the
  work goes on and the chat picks it up when you come back. If the connection breaks, the chat says *Connection lost:
  picking the answer up again…*.
- Each answer shows its time and cost. Your administrators set a day's limit per person; *Security* → **AI usage**
  shows yours.
- **Past chats** lists your earlier chats about this app; **New** starts another; the bin deletes the chat open (the
  app and its versions stay). Chats are yours alone.
- Offline the chat says *The AI needs a connection. The app works as usual.*

**What the AI sees.** The app's code, the names of your types, statuses and fields, a few rows of your data when it
asks for them, and what the app shows when it runs – both without the fields of confidential sections. Everything is logged; see your
administrators for which provider answers.

**Using an app.** An app runs when you open it, when you change one of its inputs, and when the data changes (*Updated
14:32*). Buttons run what they say; only a button (or **Run**) may propose changes, download files or ask the AI. A run
that fails keeps the last good screen under a red strip with the error; **Fix with AI** hands it to the chat, **Show in
code** opens the line. Charts have *Show as table* and downloads (PNG, SVG, CSV); a card's ⋯ has **Full screen** and,
beside the chat, **Ask AI about this card**, which starts your message to the AI with that card. What you
type into an app's inputs is kept for you, on all your devices.

**Live apps.** Some apps are **live** (a *Live* tag in *Apps*): they stay open while you look at them and change by
themselves – a clock, a countdown, a figure that refreshes –, show the AI's answer as it is written, and may ask you to
confirm before they propose anything. The line above such an app says *Live* and what it is doing; **Stop** ends it,
**Restart** starts it again. A live app only changes data when you press one of its buttons, as every app. With *Keep
running in the background* (⋯ → *Settings*), it goes on while you work elsewhere in PGPM and may show you a notice; a dot
in *Apps* marks a notice you haven't seen. Ask the AI for one (“a clock that ticks”), or choose **Live** under ⋯ →
*Settings* → *How it runs*. On older browsers a live app runs more slowly (*compatibility engine*).

**An app's own data.** An app can keep data of its own: **shared** entries everyone who uses it sees – the votes of a
poll, a team's checklist – and entries only **you** have in it, such as the filter you chose or your notes. They work
offline and follow you to your other devices. Opening an app never changes what others see: shared entries are written
only when you press something. If someone else changed the same entry a moment before you, yours isn't saved and the app
says so (*1 change to shared storage wasn't saved … Run again*). An app that reads PGPM's data shares entries only when
it has the **Write** flag and you have *Apps that write: Use*; otherwise it tells you why at that line. **⋯ → Storage**
shows what the app keeps: *Shared* and *Mine*, how full each is, the entries with who wrote them and when, and *Export
JSON*. You may delete your own entries; deleting shared ones needs *manage* on the app.

**The code.** **Code** shows the app's JavaScript in the same editor as PGPM's texts, with suggestions for the app's
functions and your field keys, and problems underlined as you type. **Run** (Ctrl/⌘ Enter) tries your text without
saving, **Save** (Ctrl/⌘ S) saves it as a new version, offline too. The chips above the editor are the data the app
reads (items, milestones, reports …). The code is read-only while the AI changes the app (*The AI is changing the
code…*), and when you may only use the app.

**Apps that change data.** An app with the **Write** flag doesn't change anything by itself: when you press its
button, it **proposes** changes, shown below the app as *Proposed changes (n)* – *New*, *Changed*, *Linked*, *Deleted and
unlinked*, field by field (*Status: Idea → Prototype*). Untick what you don't want (what takes something away is never
ticked for you), then **Apply n changes** and confirm; **Dismiss** drops them. They are saved with your own access, offline
too; a proposal you may not make, or one whose object changed since the app ran, is refused and says why. The History
of each item says the change came *via the app …*. An app with **Save new objects without asking** saves the new
objects of a press at once: *Saved 38 new objects without asking.* – **Undo** moves them to the Trash.
Some apps show a **form** for one item – its fields with the same controls as the item's page, read-only where you may
not change them. **Save** (or the app's word for it) doesn't save: it proposes the change like any other, and you
confirm it.
Using an app that writes needs the right *Apps that write: Use*; without it the app shows a lock and doesn't run.
Switching *Write* on, and changing the code of such an app, needs *Apps that write: Create*.

**An app's settings** (⋯ → **Settings**, with *Manage*): name and description, **Open with** (below), the time limit of
a run, and its flags – **Write**, **Save new objects without asking**, **Delete** (propose deletions, to the Trash) and
**AI** (the app may ask the AI when a button is pressed; only for people with *AI: Use*, and it counts against their
day's limit). The AI never sets a flag.

**Sharing.** A new app is yours alone. **Share** (online, with *Manage*) shares it with **groups** and with **single
persons** who have an account, each with:
- **Use**: open and run it, see its code;
- **Edit**: also change it and chat with the AI about it;
- **Manage**: also share it, change its settings and flags, delete it.

The dialog says how many people may use it, and also hands the app to a new owner. **Duplicate** (⋯) makes your own
*Copy of …*; **Delete** (⋯) moves it to the Trash for everyone.

**Versions.** Every change of the code is a version: ⋯ → **Versions** lists them with who made them, how (*Saved*,
*AI*, *Assistant (MCP)*, *Restored*) and a summary. Pick one to see it against the current code; **Restore** brings it
back as a new version.

**On your Dashboard.** ⋯ → **Show on my Dashboard** adds the app as a tab of your Dashboard (section 12).

**Open with an item.** In an app's settings, **Open with** names item types (projects, ideas …). Such an item's ⋯ then
lists the app under **Apps**; it opens with that item, so the app can show what belongs to it.
