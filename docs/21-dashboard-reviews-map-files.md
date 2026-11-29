# PGPM – Dashboard, branding, report reviews, files and icons on maps, saving in place (plan)

> Status: built (2026-11-29) · packages **P14–P19** built, each with its *Deviations* at the end; decisions all as
> recommended, the PDF preview by option B (drawn once in the browser, kept as a picture) · wishes W19–W26 (§1) · builds on *My work* (doc 15 §2.4),
> status reports (doc 16), *Report on* and filling out milestones (doc 20 §4), videos on maps (doc 13), files
> (docs/03 §10), maps (docs/03 §13) and the Markdown editor (docs/03 §18)
> Changes: [01](01-functional-overview.md) §3 (navigation), *My work* → *Dashboard*, status reports, maps §12, files
> §4.5 · [02](02-data-model.md) `app_settings` (new), `status_reports`, `files`, `map_elements`, §14 (IndexedDB 7 and 8)
> · [03](03-implementation-reference.md) §3.3 (endpoints), §6.2, §7 (MCP), §10, §12.2, §13, §18 · [06](06-security-review.md)
> S-45–S-50 · decisions: §12

## 1. The wishes

As written on 2026-11-29 (third round, `docs/more-stuff.md`), numbered on from doc 20:

| # | Wish | Package |
|---|---|---|
| W19 | The landing page `/my-work` becomes **Dashboard**: a **welcome box** with title and content that admins configure in the settings, a **large box to submit an initiative**, and more to make the page useful. No redirect from `/my-work`. | **P14** Dashboard |
| W20 | The **logo** in the upper left corner is replaceable in the settings: the default or an own logo. Two lines: the logo image (scaled to fit) and a **text** (fitted too, with a length limit). | **P15** Branding and credits |
| W21 | Where the version is shown (bottom left): the **repository** https://github.com/muqiuq/pgpm and **Created by Philipp Albrecht**, linking to https://uisa.ch. | **P15** |
| W22 | **Every report is reviewed**; once reviewed it is done. On a project's Reports tab the reports **to review come first**, then the reviewed ones, and it is plain to see which is which. | **P16** Report reviews |
| W23 | When someone reported on a milestone, I can **accept their submission** and the milestone updates itself. | **P16** |
| W24 | **Files on a map**: PDFs with a **preview**, a way to **open them in a tab**, and a **mini preview of one of their pages** on the map – performance first, a picture of the page if that is what it takes. Also: *how are uploaded files stored now?* and *the technical options*. | **P17** Files on maps (§5.1 answers the question, §5.3–§5.4 the options) |
| W25 | While editing (a note's text, for example) the **save shortcut saves and stays**; a **Save & close** button closes. | **P18** Saving in place |
| W26 | **Icons on maps**: Good, Bad, To review, Accepted, Declined, Check, Pending, Happy, Funny, Heart, Laughter. | **P19** Icons on maps |

| Package | Size | Depends on |
|---|---|---|
| P14 Dashboard | M | – (it builds the `app_settings` table and *Administration → Settings*) |
| P15 Branding and credits | S–M | P14's table and Settings page; the credits alone depend on nothing |
| P16 Report reviews | L | – (its Dashboard block plugs into P14, or into *My work* if built first) |
| P17 Files on maps | L | – (a spike first, §11 step 8) |
| P18 Saving in place | S | – |
| P19 Icons on maps | S–M | – (touches the same map files as P17: build one after the other) |

---

## 2. P14 – Dashboard (W19)

### 2.1 Today

- `/my-work` (`views/home/MyWorkView.vue`): the page header *My work* with a small *Submit an initiative* in its actions,
  then the blocks of `views/home/blocks.ts` in their order: *Requests for me* (10), *My items* (20), *Recent reports*
  (30), *Requests I sent* (40). Each block is a `<section class="panel">` that reads its own local data and hides when
  empty (`views/home/myWork.ts` describes the plug-in points). All of it works offline.
- **Who lands there:** `router/guard.ts` `homeRoute` sends users without any *create* right to *My work*, everyone else
  to the maps (doc 15 decision #5). `/` is the route `home`, which the guard redirects.
- The sidebar's first *Work* entry, with a badge (`useMyWorkBadge`: the open requests for me); the installed app's
  manifest has a shortcut to `/my-work` (`vite.config.ts`).
- **No instance-wide setting reaches the devices yet.** `key_values` is server-only (task health, package state);
  `/api/v1/info` carries the name, the version and the map media limits, is anonymous, and isn't kept offline
  (`stores/session.ts` loads it online only).

### 2.2 The rename

| Where | Today | New |
|---|---|---|
| route | `/my-work`, name `my-work` | `/dashboard`, name `dashboard`; `/my-work` is *Not found* (no redirect, as wished – decision #2) |
| sidebar (`layouts/navigation.ts`) | *My work*, `pi pi-inbox` | *Dashboard*, `pi pi-home`; still the first entry, still with the badge |
| page | `MyWorkView.vue`, header *My work* | `DashboardView.vue`, header *Dashboard*, tab title *Dashboard · PGPM* |
| landing (`router/guard.ts`) | `homeRoute` → `maps` or `my-work` | → `dashboard` for everyone (decision #1) |
| manifest shortcut | *My work* → `/my-work` | *Dashboard* → `/dashboard` |
| code | `myWork.ts`, `useMyWorkBadge`, test ids `my-work-badge`, `submit-initiative-my-work` | `dashboard.ts`, `useDashboardBadge`, `dashboard-badge`, `submit-initiative-dashboard`; the folder `views/home/` stays |
| tests and docs | unit tests (guard, navigation, MyWorkView), 7 e2e specs, 01, user guide | renamed along |

### 2.3 The page

Desktop (≥ 1200 px); the blocks in two columns, a wide block across both:

```
Dashboard                                                         Sunday, 29 November 2026
Good afternoon, Anna.

┌─ Welcome to the AI Innovation Hub ─────────────────────────────────────────────────── ˄ ─┐
│ PGPM is where our AI use cases grow from an idea to a running solution.                   │
│ Read the playbook · Ask the innovation team · Office hours on Thursdays                   │
└───────────────────────────────────────────────────────────────────────────────────────────┘
┌───────────────────────────────────────────────────────────────────────────────────────────┐
│  ➤  Have an idea?                                                                         │
│     Propose it – the innovation team looks at every initiative.                           │
│                                                                                           │
│     ┌─────────────────────────────────┐  ┌─────────────────────────────────┐              │
│     │ AI use case proposal         →  │  │ Process improvement          →  │              │
│     │ Describe a task AI could take…  │  │ Something that slows you down…  │              │
│     └─────────────────────────────────┘  └─────────────────────────────────┘              │
│     Your initiatives:  IN-12 Invoice triage · In review   IN-15 Meeting notes · Submitted All →│
└───────────────────────────────────────────────────────────────────────────────────────────┘
 ┌ 2 ─────────────┐ ┌ 3 ─────────────┐ ┌ 1 ─────────────┐ ┌ 12 ────────────┐
 │ Requests for me│ │ Reports to     │ │ Milestones due │ │ My items       │
 │                │ │ review         │ │ in 14 days     │ │                │
 └────────────────┘ └────────────────┘ └────────────────┘ └────────────────┘
┌ Requests for me ───────────────────────┐ ┌ Reports to review (P16) ──────────────────────┐
└────────────────────────────────────────┘ └───────────────────────────────────────────────┘
┌ Due soon ──────────────────────────────┐ ┌ Recent reports ───────────────────────────────┐
└────────────────────────────────────────┘ └───────────────────────────────────────────────┘
┌ My items ─────────────────────────────────────────────────────────────────────────────────┐
└───────────────────────────────────────────────────────────────────────────────────────────┘
┌ Requests I sent ──────────────────────────────────────────────────────────────────────────┐
└───────────────────────────────────────────────────────────────────────────────────────────┘
```

On a phone: one column, the date under the greeting, the tiles two by two, the initiative box right after the welcome
box.

### 2.4 The welcome box

- **Shown** when an admin switched it on and gave it a title or content (§2.7). Otherwise nothing.
- **Title:** one line, at most 120 characters. **Content:** Markdown, at most 20,000 characters, rendered by the app's
  sanitising renderer (`MarkdownView`): headings, lists, bold, tables, links – links into the app open in place, others
  in a new tab. No uploaded images (decision #4).
- **Folding:** each user may fold it (˄); the device remembers that with the content's hash, so a changed text unfolds
  again for everyone.
- Live: a change reaches every open dashboard at once, and is there offline (it is synced, §2.8).

### 2.5 The initiative box

- **Shown** to those who may submit and have a form available to them – the rule of `SubmitInitiativeButton.vue`
  (`useFormsAvailableToMe`) – or who have initiatives of their own. It replaces the small button in the page header
  (the app bar's button stays).
- **Heading and text:** configurable (§2.7); by default *Have an idea?* and *Propose it – the innovation team looks at
  every initiative.*
- **One form:** a large primary button *Submit an initiative* with the form's intro's first line under it.
- **Several forms:** a tile per form – name and the first line of its intro – each opening its form (`submitRoute`).
  From five forms on, four tiles and *All forms…*, which opens today's chooser.
- **Your initiatives:** the user's own initiatives, newest first, at most three, each with its key, title and status
  badge, and *All →* to the initiatives list. This is how a submitter follows up, without looking for the *Submitter*
  role in *My items*.

### 2.6 More on the page

Recommended now (decision #5):

| What | Content | From |
|---|---|---|
| **Greeting** | *Good morning / afternoon / evening, <first name>.* and the date | the session; offline too |
| **Tiles** | counts that link to their block: *Requests for me*, *Reports to review* (P16, reviewers only), *Milestones due in 14 days* (overdue ones in red, with the word *overdue*), *My items*. A tile shows only when its block does. | the blocks' own counts |
| **Due soon** (new block, order 25) | the milestones and gates of *my items* that are not done or cancelled, due within 14 days or overdue, by due date: project, milestone, due date (*3 days overdue*), and *Report on this milestone* for report-only users (`reportOnRoute`) | `milestones` on the device |

Later: *Continue where you left off* (the last items and maps opened on this device).

`blocks.ts` gains a `width: 'half' | 'full'` per block; two halves sit side by side from 1200 px on. *My items* and
*Requests I sent* are full width.

### 2.7 Administration → Settings

A new entry **Settings** (`/admin/settings`, `pi pi-cog`) in *Administration*, with *Configuration: Manage*
(decision #3). Online only, like the other configuration pages. Two tabs:

```
Settings
[ Dashboard ]  [ Branding ]

Welcome box        [■] Show on the dashboard
Title              [ Welcome to the AI Innovation Hub                       ]   34 / 120
Content            ┌ Markdown editor (inline), with Preview ──────────────────────────┐
                   └───────────────────────────────────────────────────────────────────┘
Initiative box     Heading [ Have an idea?                 ]   (empty: the default)
                   Text    [ Propose it – the innovation …  ]
                                                                        [ Cancel ] [ Save ]
```

- *Save* writes all of the tab at once; a change made meanwhile by another admin is refused (409) and shown, as on the
  other configuration pages. Every save is in the audit log.
- *Branding* is P15's (§3.2).

### 2.8 Data model: `app_settings`

One row, created by the migration, synced read-only to every signed-in user like `report_types` (no access filter: it
is everyone's).

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | the one row |
| `welcome_shown` | boolean not null default false | |
| `welcome_title` | text null | one line, ≤ 120 |
| `welcome_body` | text null | Markdown, ≤ 20,000 |
| `initiative_title` | text null | ≤ 80; null: the default |
| `initiative_text` | text null | ≤ 300; null: the default |
| `logo` | bytea null | P15: PNG or WebP, ≤ 64 KB, ≤ 464 × 96 px; null: the PGPM mark |
| `logo_sha256` | text null | the logo's hash, its URL's version |
| `logo_width`, `logo_height` | int null | |
| `logo_text` | text null | P15: the second line, one line, ≤ 40 characters |
| + synced-row columns | | |

The logo travels in the row (base64 on the wire, as `files.thumbnail` does): the shell shows it from IndexedDB as a
`blob:` URL, offline, and updates live. `img-src 'self' blob:` allows that; no `data:` is needed.

IndexedDB: `config('app_settings', [], [], 7)` in `local/tables.ts`, **dbVersion 7**.

### 2.9 Server, client, tests

**Server**
- `Settings/AppSettingsEntity.cs`, `AppSettingsTable` (read-only sync table, delivered to everyone), migration
  `AppSettings`.
- `Api/V1/SettingsController.cs`: `GET` and `PUT /api/v1/config/settings` (*Configuration: Manage*; the `rev` it
  changes; sizes; audited `SettingsChanged`).

**Client**
- `views/home/DashboardView.vue`, `WelcomeBlock.vue`, `InitiativeBox.vue`, `DueSoonBlock.vue`, `DashboardTiles.vue`;
  `blocks.ts` widths; `dashboard.ts` (the renamed plug-in points, plus `dueSoon` and `myInitiatives`, pure).
- `local/settings.ts`: `useAppSettings()`, live from the device.
- `views/admin/SettingsView.vue`; `layouts/navigation.ts` and `router/index.ts` entries; the rename of §2.2.

**Tests**
- Server `AppSettingsTests`: the right, the sizes, the audit, delivery to every user, the conflict.
- Client: the blocks and widths; the welcome box (shown, hidden, folded until the text changes); the initiative box
  with no form, one, several, five or more, and own initiatives only; `dueSoon` (overdue, gates, done ones left out);
  the guard (everyone lands on the Dashboard; `/my-work` is not found); navigation.
- End-to-end `dashboard.spec.ts`: an admin writes the welcome text and a submitter sees it live; with one form the large
  button opens it; offline the dashboard is complete; axe audit, light and dark.

---

## 3. P15 – Logo, second line and credits (W20, W21)

### 3.1 Today

- `components/LogoMark.vue` (an inline SVG: four cards on a 2 × 2 matrix) and the wordmark *PGPM* in `.drawer-brand`
  (`layouts/AppLayout.vue`), 48 px high like the app bar; the rail (56 px) shows the mark only. The sign-in page
  (`AuthLayout.vue`) shows the same at 32 px.
- The drawer's footer: `PGPM <version>`, hidden in the rail; the sign-in page's footer the same.
- The favicon and app icons come from `tools/make-icons.py` and are not part of this change.

### 3.2 Settings → Branding

```
Logo          (•) PGPM (default)    ( ) Own logo   [ Upload image… ]   PNG, JPEG or WebP
              Preview   ┌──────────────────────────────┐   ┌──────┐
                        │ [ ACME ▬▬▬▬▬▬ ]               │   │ [A]  │  rail
                        │ Innovation Hub Zurich         │   └──────┘
                        └──────────────────────────────┘   light · dark
Second line   [ Innovation Hub Zurich               ]   21 / 40
                                                                       [ Cancel ] [ Save ]
```

- **Upload:** the browser prepares the image like every other one (`components/markdown/useUpload.ts`): metadata
  dropped, scaled down to fit 464 × 96 px (twice the room it gets), WebP – PNG where the browser can't encode WebP –,
  transparency kept, at most 64 KB. The server checks it with `ImageCheck` (format by its bytes, size). No SVG
  (decision #6).
- **Default** removes the own logo: the PGPM mark and wordmark come back.
- **Second line:** optional, one line, at most 40 characters with a counter (decision #8). It works with the default
  logo too.
- The preview shows the drawer, the rail and the sign-in page, in both themes.

### 3.3 In the drawer

```
Default, no second line (today)    Own logo and second line           Rail (56 px)
┌──────────────────────────┐       ┌──────────────────────────┐       ┌──────┐
│ ▦ PGPM                   │ 48    │ [ ACME ▬▬▬▬▬▬ ]          │ 30    │ [A]  │
├──────────────────────────┤       │ Innovation Hub Zurich    │ 14    │      │
                                   ├──────────────────────────┤ = 60
```

- **The logo** is contained (`object-fit: contain`) in the drawer's width less its padding – 232 − 2 × 16 = 200 px – and
  30 px high with a second line, 36 px without; left-aligned; never drawn larger than its prepared size allows.
- **The second line** fits in one line: the largest font size from 12 px down to 10 px at which it fits the 200 px,
  measured once per text (canvas `measureText` with the app's font). Still too long at 10 px: an ellipsis, the whole
  text in a tooltip and in the link's accessible name.
- **Height:** 60 px with a second line, 48 without; the menu starts below it. The app bar stays 48 px (the drawer's
  brand has no border, so nothing misaligns).
- **Rail:** the own logo contained in 40 × 40 px, the second line as its tooltip. **Phone overlay:** as the drawer.
- The link keeps going to `/`; its name is *<second line or PGPM> home*, the image's alternative text *Logo*.
- One logo for both themes, on the panel's colour; a dark-theme variant is later (decision #9).

### 3.4 Before the sign-in, and offline

- The sign-in page shows the same branding, 1.5 times the size (decision #7). `/api/v1/info` (anonymous) gains
  `branding: { logoText, logo: <sha256> | null }`; the bytes come from `GET /api/v1/info/logo/{sha256}` (anonymous,
  `image/webp` or `image/png`, inline, `nosniff`, cached for a year: a new logo is a new URL).
- The session store keeps the last branding in localStorage (the text, the hash and the logo's base64, about 90 KB at
  most), so the sign-in page and the first paint of the shell show it at once, offline too. Once the synced
  `app_settings` row is on the device, the shell follows it, live.

### 3.5 Credits

```
Drawer footer                              Rail
PGPM 1.0.0 · GitHub ↗                      (ⓘ) → popover with the same lines
Created by Philipp Albrecht ↗
```

- **GitHub** links to https://github.com/muqiuq/pgpm, **Philipp Albrecht** to https://uisa.ch. Both open a new tab
  (`target="_blank" rel="noopener noreferrer"`) and say so to screen readers (*opens in a new tab*). The
  `Referrer-Policy: no-referrer` already in place sends no referrer.
- The same line goes in the sign-in page's footer. Fixed, not configurable (decision #10).

### 3.6 Server, client, tests

- **Server:** the columns of §2.8; `PUT` and `DELETE /api/v1/config/settings/logo` (raw body, *Configuration: Manage*,
  `ImageCheck`, ≤ 64 KB and ≤ 464 × 96 px, audited); `AppInfo.branding`; the logo endpoint.
- **Client:** `components/BrandMark.vue` (default mark and wordmark, or the own logo, plus the second line, with the
  fitting of §3.3) used by `AppLayout.vue` and `AuthLayout.vue`; `brandFit.ts` (pure: the font size or the ellipsis for
  a text and a width); the Branding tab; the session store's branding cache; the footer and the rail's popover.
- **Tests:** server – the logo's checks (not an image 415, too large 413, GIF and SVG refused), the anonymous endpoint's
  headers, the audit. Client – `brandFit` (12 px fits, steps down, ellipsis at 10 px), `BrandMark` in the drawer, the
  rail and the sign-in page, default and own. End-to-end – an admin uploads a logo and a second line; the drawer shows
  them live; after signing out the sign-in page shows them; offline reload; the credit links' targets; axe audit, light
  and dark.

---

## 4. P16 – Every report reviewed; accepting what it says of milestones (W22, W23)

### 4.1 Today

- `status_reports` has **no review state.** The Reports tab (`views/items/ItemReports.vue`) lists the reports newest
  first (`local/reports.ts` `sortReports`: by *occurred on*, then by creation), filtered by type and *Needs attention
  only*. `components/reports/ReportCard.vue` marks types that need attention with a left border in the warning colour.
- **A report's milestones are applied when it is submitted.** The report editor's *Milestones* block (doc 20 §4.3)
  stores `completes_milestones` and `meets_criteria`; `StatusReportsTable.AfterInsertAsync` → `CompleteMilestonesAsync`
  (`PGPM/Reports/ReportTables.cs`) sets the plain milestones done (completed on the report's date) and the criteria done,
  skips stale ones, and trims the arrays to what it applied. Gates are never completed.
- So there is nothing to accept: when the reporter ticked a milestone it is done at once, without anyone agreeing; when
  they only wrote about it (*Prototype built* in a *Milestone reached* report, without the tick) an editor updates the
  milestone by hand on the Milestones tab.
- Project owners also tick milestones and criteria directly on the Milestones tab (doc 20 §4.8).
- Authors change their reports at any time and delete them within 24 hours; managers of the item always.

### 4.2 Review states and reviewers

- Every report starts **To review**. A reviewer marks it **Reviewed**: that is its end state – done (W22).
- **Reviewers** are those who may *edit* the item: its editors and managers, and admins (decision #11). A report-only
  user – a project owner – writes reports and never reviews them.
- A reviewed report shows **who reviewed it and when**, and the reviewer's optional **note** to the author.
- **Reviewed means done** (decision #15): its author can no longer change or delete it; a manager of the item still can
  (the History keeps every change). A manager may **reopen** a review (decision #16); what the review applied to the
  milestones stays, as deleting a report doesn't reopen anything today.
- A reviewer writing a report offers **Submit and mark reviewed** beside *Submit report*: one click, never automatic
  (decision #14).

### 4.3 The Reports tab

```
[ All types ▾ ]  [☐ Needs attention only]  [ Review: All ▾ ]                          [ + New report ]

To review (2)
┌──────────────────────────────────────────────────────────────────────────────────────────────────┐
│ ◉ To review   ⚑ Milestone reached · 26 Nov · Olga Roth                               [ Review ]  │  tinted
│ Prototype built reached                                                                          │
│ The prototype runs on the test data …                                                            │
│ Reports done: Prototype built · Criteria met: Test data, Evaluation criteria – awaiting review   │
├──────────────────────────────────────────────────────────────────────────────────────────────────┤
│ ◉ To review   ⚠ Delay · 25 Nov · Olga Roth                                           [ Review ]  │
│ Supplier two weeks late                                                                          │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
Reviewed (14)
┌──────────────────────────────────────────────────────────────────────────────────────────────────┐
│ ✓ Reviewed by Marc Keller, 24 Nov   ↗ Progress · 22 Nov · Olga Roth                              │
│ Sprint 3 done                                                                                    │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

- **Two groups**, each with a heading and its count: *To review* first, then *Reviewed*; within a group newest first, as
  today. The type and attention filters apply to both. *Review: To review / Reviewed* shows one group; a group with
  nothing is left out.
- **To review:** the tag *To review* (an eye icon and the word, never colour alone), a tinted background and a bold
  title. Reviewers get **Review** on the card; the author and other readers see *Waiting for review*.
- **Reviewed:** the normal background; the line starts with ✓ *Reviewed by Marc Keller, 24 Nov*; expanded, the
  reviewer's note under the long description.
- The attention border stays the type's, as today, in both groups.
- For reviewers, the tab's label carries the count: *Reports · 2*.

### 4.4 Reviewing

The *Review* panel opens inside the card:

```
Review "Prototype built reached"
  Milestones Olga reports as done
    ☑ Prototype built                     → done, completed on 26 Nov (the report's date)
        Definition of Done  ☑ Test data   ☑ Evaluation criteria   ☐ Prototype built
        ⚠ 1 criterion still open – the milestone is marked done anyway; this is recorded.
  Also mark done…   [ Pick a milestone ▾ ]
  Note to Olga (optional)  [                                                              ]
                                                             [ Cancel ]  [ Accept and mark reviewed ]
```

- **What the reporter claimed** comes pre-ticked. The reviewer may untick a claim – it is then declined, which the
  report and the History show – and add milestones and criteria the report didn't tick (**Also mark done…**: the
  project's open milestones, by due date). That covers the report that only *describes* a milestone (W23).
- The button says what happens: *Accept and mark reviewed* when something is ticked, *Mark reviewed* otherwise.
- Claims meanwhile stale – done by someone else, cancelled, deleted – show as such and can't be ticked.
- **Gates** still can't be completed by a report (doc 20 decision #3); their criteria can be accepted. The gate's
  decision stays on the Milestones tab.
- **Offline**, the review is a change like any other: queued, and applied by the server when it arrives – stale entries
  skipped then.
- On the *Reports* list (§4.6) reviewers can select several reports **without claims** and *Mark reviewed* at once.

### 4.5 Milestones are applied at the review (changes doc 20 §4.4)

- **At submission nothing changes on the milestones any more** (decision #13). The report keeps what it claims.
- **At the review** the server applies what the reviewer accepted, as `CompleteMilestonesAsync` does today: a plain
  milestone becomes done, completed on the report's *occurred on* date; a criterion becomes done, stamped with the
  reviewer and the time; stale entries skipped; the accepted lists trimmed to what was applied. One operation in the
  History: *Report reviewed: Milestone reached – "Prototype built reached"*, then *Prototype built: in progress → done
  (by report of Olga Roth)*, *Criterion "Test data" done*.
- **The milestone card** (`views/items/milestones/MilestoneCard.vue`) says *Reported done – awaiting review*, linking to
  the report, with *Review* for reviewers; today's *Reported done – not synced yet* stays for a report still on the
  device only.
- **The report editor's** block says *Reported as completed – applied when the report is reviewed*.
- **Ticking directly** on the Milestones tab (doc 20 §4.8) is unchanged (decision #17): it is the project owner's own
  change under their name in the History, not a report.

### 4.6 Elsewhere

| Where | Change |
|---|---|
| Dashboard (P14) | block **Reports to review** (order 15, reviewers only): the reports to review on items the user may edit, **oldest first**, with item, type, author and age; a source of the sidebar badge |
| *Work → Reports* (`views/reports/ReportsView.vue`) | a *Review* column (the tag) and the filter *To review / Reviewed*, in the URL; the bulk *Mark reviewed* |
| `components/reports/LatestReportLine.vue` (Overview, map side panel) | the tag *To review* on the latest report |
| `components/reports/ReportOutcome.vue` | *Reported: …* and, once reviewed, *Accepted: …* / *Declined: …* |
| MCP | `list_reports` gains the filter `review` (`to_review`, `reviewed`) and the fields `reviewedBy`, `reviewedAt`, `reviewNote`; new tool **`review_report`** (report, note, `accept`: milestone and criterion titles or ids – by default the claims), needing *edit*; `create_report`'s `completes` and `meets` become claims. 30 → 31 tools (README badge) |
| Live | every device with access sees the state change at once |

### 4.7 Data model

`status_reports`:

| Column | Type | Notes |
|---|---|---|
| `review_state` | text not null default `'pending'` | `pending` \| `reviewed` (CHECK) |
| `review_note` | text null | plain text, ≤ 2,000; written with the review |
| `reviewed_at`, `reviewed_by` | timestamptz null, uuid null | server-owned: set when the state becomes `reviewed`, cleared on reopening |
| `accepted_milestones`, `accepted_criteria` | uuid[] not null default `'{}'` | the reviewer's choice, ≤ 50 and ≤ 200; written with the review, trimmed to what was applied |
| `completes_milestones`, `meets_criteria` | unchanged | now the author's **claims**: insert-only, no longer applied on insert |

- Migration `ReportReviews`: existing reports become `reviewed` (`reviewed_at` = their last change, `reviewed_by` null:
  *reviewed before reviews existed*), their `accepted_*` = their `completes_*` / `meets_*`, which were applied
  (decision #12). Partial index `(item_id) WHERE review_state = 'pending'` for MCP and the counts.
- IndexedDB: `status_reports` gets the index `reviewState` (`revised: 8`, `before: ['itemId', 'typeId']`) for the
  Dashboard's block and badge – **dbVersion 8**. Server-owned on the device: `reviewedAt`, `reviewedBy`; defaults
  `reviewState: 'pending'`, `reviewNote: null`, `acceptedMilestones: []`, `acceptedCriteria: []`.

### 4.8 Server

`StatusReportsTable` (`PGPM/Reports/ReportTables.cs`):
- `Patchable` gains `reviewState`, `reviewNote`, `acceptedMilestones`, `acceptedCriteria`. **A review patch** holds only
  these and needs *edit* on the item (`missing_access` otherwise). `pending → reviewed` with *edit*,
  `reviewed → pending` with *manage* only.
- **After a review** a patch of the other keys needs *manage* (the author is locked out, decision #15);
  `AuthorizeDeleteAsync` the same.
- `ValidateAsync`: the accepted ids are the project's own (as for the claims today; foreign ones `invalid`); the note's
  size; the accepted lists only with `reviewed`.
- **The review** (in the patch, as `MilestonesTable` stamps a gate decision): stamps `reviewed_at` and `reviewed_by` and
  applies the accepted milestones and criteria with today's logic, moved out of `AfterInsertAsync`. Reopening clears the
  stamps and changes no milestone.
- `AfterInsertAsync`: the status line as today, milestones no more – except for an insert that arrives already
  `reviewed` (*Submit and mark reviewed*): allowed with *edit* only, it is stamped and applied at once.
- `HistoryHidden` gains the accepted lists (their changes are entries of their own); `review_note` and `review_state`
  are shown.
- MCP: `list_reports`, `review_report`.

### 4.9 Client

- `local/rows.ts`, `local/tables.ts` (§4.7). `local/reports.ts`: `mayReview(item)`, `reviewGroups(reports)` (pure),
  `reviewReport(repo, report, { note, milestones, criteria })`, `mayChangeReport` and `mayDeleteReport` with the review,
  `reportedMilestones` telling *awaiting review* from *accepted*.
- `ItemReports.vue` (groups, filter, the tab count); `ReportCard.vue` (the two looks, *Review*, *Waiting for review*);
  `components/reports/ReportReview.vue` (new: the panel of §4.4, reusing `ReportMilestones.vue`'s list);
  `ReportOutcome.vue`; `ReportEditView.vue` (the block's wording, *Submit and mark reviewed*); `MilestoneCard.vue`;
  `ReportsView.vue` (column, filter, bulk); `views/home/ReviewReportsBlock.vue` and the badge source;
  `LatestReportLine.vue`.

### 4.10 Tests

- **Server** `ReportReviewTests`: a review needs *edit* (report and read refused); claims are not applied on insert; the
  review applies them, skips stale ones and trims; foreign ids refused; a gate is never completed; declined claims stay
  undone; reopening needs *manage* and changes no milestone; after the review the author can't change or delete, a
  manager can; an insert as reviewed needs *edit* and applies at once; the migration marks old reports reviewed; the
  History's entries; MCP `review_report` and the `review` filter.
- **Client**: `reviewGroups` and the order; the tags; the panel's presets, adding and declining, stale claims disabled;
  the milestone card's line; the Dashboard block and badge; a refused review comes back as a notice.
- **End-to-end** `report-review.spec.ts`: a project owner reports a milestone done, offline; back online the milestone is
  not done and its card says *awaiting review*; the editor finds the report first under *To review* on the tab and on
  the Dashboard, accepts it with one criterion unticked and a note; the owner sees the milestone done live and the
  report under *Reviewed* with the note; axe audit.

---

## 5. P17 – Files on maps, PDF preview (W24)

### 5.1 How uploaded files are stored today

- **Two parts.** The **metadata** is a synced row of `files` in PostgreSQL: name, content type, size, SHA-256, width and
  height, a WebP **thumbnail of at most 32 KB** (bytea), the purpose (`attachment`, `cover`, `map_image`, `embedded`,
  `map_video`), and the owner – an item or a map, an item's file possibly also a section or a status report. The
  **bytes** are plain files on the server's disk.
- **On the server:** below `Files:Path` (`/var/lib/pgpm/files`; the compose file mounts the host folder
  `PGPM_FILES_DIR`, by default `./files`), as `yyyy/MM/{id}-{slug}.{ext}`, files 0640 in folders 0750. They are written
  into `.tmp/`, moved into place by an atomic rename and never changed afterwards (`PGPM/Files/FileStore.cs`). Paths
  are made from ids and slugs only; reading checks that the path stays inside the folder and that no symbolic link is on
  the way. Rows with identical bytes share one stored file (the same `storage_path`). The bytes are not in the database:
  `deploy/backup.sh` archives the folder separately (`files.tar`).
- **Uploading:** the client writes the row (`status: pending`) and the bytes into IndexedDB (`blobs`) in one
  transaction – offline too. After a sync that reached the server, the bytes go up in chunks of 4 MiB
  (`PUT /api/v1/files/{id}/chunks/{n}`); `POST …/commit` checks size and SHA-256, refuses blocked extensions (double ones
  too), checks images by their bytes and pixel limits with their metadata removed (`ImageCheck`), videos by their first
  bytes (`VideoCheck`); then the row is `available`. An interrupted upload resumes.
- **Limits** (`Files:*`): attachments 25 MB, images 2 MB (prepared in the browser first), map videos 500 MB; 200
  uploads per user and hour; uploads stop below 1 GB free on the disk.
- **Downloading:** `GET /api/v1/files/{id}/{name}` with read access to the owner. Images and videos are served inline as
  their type; **everything else – PDFs included – as an `application/octet-stream` download**. The ETag is the SHA-256,
  cached for a year (`immutable`).
- **On the device:** downloaded bytes stay in IndexedDB `blobs` under a **200 MB budget**, the oldest evicted first,
  attachments before images. Covers, map images and images in texts are **prefetched**, so maps and texts look complete
  offline. Videos are not kept.
- **Cleaning up:** hourly `FileCleanup` (uploads not committed within 24 h, stored bytes no row names, embedded images no
  text refers to for 30 days) and `FileCheck` (missing or changed files, free space), both shown in *Administration →
  System*.
- **PDFs today:** a PDF attachment of an item opens in a new tab from a `blob:` URL of its local bytes, in the browser's
  own viewer (`components/files/AttachmentsPanel.vue`). There is no preview, and maps take only images and videos.

### 5.2 Behaviour

- **Adding:** the toolbar's new tool **File** (`pi pi-paperclip`), or drop or paste a file on the canvas: an image becomes
  an image element and an MP4 or WebM a video, as today; **anything else becomes a file element**. The rules of
  attachments apply: blocked types refused, at most 25 MB (decision #21). Offline too: it is queued like every file.
- **The file element:**

  ```
  ┌──────────────────────────────┐
  │ PDF  Business case v3.pdf    │   a PDF: the chosen page fills the card
  │ ┌──────────────────────────┐ │
  │ │                          │ │   other files: a large icon of their kind
  │ │    page 1, as an image   │ │   (document, spreadsheet, slides, archive,
  │ │                          │ │   text, other) and the size
  │ └──────────────────────────┘ │
  │ 12 pages · 1.4 MB      p. 1  │
  └──────────────────────────────┘
  ```

  - The title (the file's name, editable), a type badge and the size; a PDF also its page count and the page shown.
  - A PDF's card takes its page's proportions (A4 portrait: 240 × 340 by default) and keeps them when resized.
  - While uploading: *Uploading 40 %*, *Uploads when online*, as videos do (doc 13 §2.3).
- **Selected**, the side panel shows name, type, size, who added it when, and for a PDF the **viewer** (§5.4): pages,
  zoom, **Open in new tab**, **Download**, and for editors **Show this page on the map**. Other files: *Download*.
- **Double-click** a PDF: the viewer over the whole window. Other files: download.
- **Offline:** the preview and the title always show (§5.5). Opening the PDF needs its bytes: once opened they stay on
  the device within the cache budget; otherwise *Opens when online* (decision #20).
- **Matrix maps:** allowed as free elements. **Map templates:** copy file elements like images – the stored bytes are
  shared, nothing is copied on disk. **Deleting** the element removes its file and its preview, as for a video and its
  poster.
- **Item attachments** get the same viewer: a PDF's *Preview* opens it, *Open in new tab* stays one click away
  (decision #19).

### 5.3 The page on the map: the options

| | Option | How | Cost when a map opens | Offline | Effort and risk |
|---|---|---|---|---|---|
| A | Draw the page live | pdf.js draws the page into a `<canvas>` in a `foreignObject`, per element, at each zoom | pdf.js (about 1.3 MB of script and its worker) and every PDF's bytes (up to 25 MB each) are loaded and parsed; grows with every PDF on the map; a canvas in a `foreignObject` is unreliable in Safari while zooming (doc 13 §2.2) | only PDFs whose bytes are on the device | rejected |
| **B** | **Draw once in the browser, keep a picture** (recommended) | when the PDF is added – and when the page changes – the browser draws the page with pdf.js into a canvas and keeps it as WebP: a preview **1024 px wide** (about 50–150 KB), stored as a `map_image` of the map, and the row's ≤ 32 KB thumbnail. The element draws it as an `<image>`, exactly like an image element | the same as an image: no pdf.js, no PDF bytes; the thumbnail at low zoom, the preview at full detail | always: map images are prefetched (§5.1) | M; the pattern of video posters (doc 13 §2.2); pdf.js only in a chunk loaded on demand |
| C | Draw on the server | at the commit the server rasterises the page (PDFium through a NuGet wrapper, or poppler's `pdftoppm` / MuPDF in the image) and stores the preview | as B | as B, but only after the upload: an element added offline shows the plain tile until then | a native library in the container (+20–40 MB); parsing untrusted PDFs on the server, a classic attack surface – it would need a separate process with time and memory limits; server CPU; against "the browser prepares, the server checks" (doc 13 §2.4) |
| D | The browser's own viewer in a frame | an `<iframe>` or `<object>` of the PDF on the canvas | a frame per PDF: heavy | no | blocked by today's policy – `object-src 'none'`, no `blob:` frames, PDFs served as downloads, `X-Frame-Options: DENY` – and Android's Chrome has no inline viewer; rejected |
| E | B, with C for what lacks a preview | the server draws only for files that arrive without one (MCP, an older client) | as B | as B | later, if B leaves gaps |

**Recommendation: B** (decision #18).

- **pdf.js** (`pdfjs-dist`, Apache-2.0, pinned like every package) is loaded with `import()` only when a PDF is added, a
  page changes, or the viewer opens – never when a map opens. Its worker is an asset of the app (`worker-src 'self'`
  allows it). `isEvalSupported: false` keeps `script-src 'self'` as it is. If its WebAssembly decoders would need
  `'wasm-unsafe-eval'`, their JavaScript fallback is used instead of widening the policy; the spike (§11 step 8) checks
  this, the quality and the sizes.
- **Drawn from the local file before the upload**, so the preview is there at once, offline too.
- At most 4 megapixels per page. A page that can't be drawn (encrypted, broken, too large) gives no preview – the plain
  PDF tile – and the file is added anyway.
- **Changing the page** draws it again from the local bytes (downloaded first when online) and replaces the preview in
  one transaction; the old preview file goes.
- A PDF that came without a preview (MCP) shows the tile; editors see *Make preview* in the side panel.

### 5.4 Viewing a PDF: the options

| | Option | How | Offline | Notes |
|---|---|---|---|---|
| V1 | New tab from a `blob:` URL | as attachments do today (`window.open`) | with the bytes on the device | the browser's own viewer: fine on desktops; Android's Chrome downloads instead, the installed app on iOS opens a separate viewer |
| **V2** | **The app's own viewer with pdf.js** (recommended) | in the side panel and over the whole window: only the visible pages drawn, page navigation, zoom, text selectable | with the bytes on the device | the same on every device; the chunk of §5.3, loaded on demand |
| V3 | Serve PDFs inline from the server | `GET …?inline=1`: `application/pdf`, `Content-Disposition: inline`, `Content-Security-Policy: sandbox` | no | a shareable address, but serving uploaded active content from the app's origin needs its own security review – not now |

**Recommendation: V2, with V1 as its *Open in new tab*** (decision #19).

### 5.5 Performance

What the package is accepted against:

- **Opening a map with 50 PDFs** requests neither pdf.js nor any PDF and reads nothing from `blobs` but the previews and
  thumbnails. Frame times stay those of docs/07 §2.2: the perf spec (`e2e/perf.spec.ts`) gets 50 file elements, and
  Playwright's request log proves that no pdf.js chunk is fetched.
- **Level of detail** (`maps/culling.ts`): below zoom 0.45 the element draws the thumbnail, below 0.3 a coloured
  rectangle with the type's icon. Culling applies as to images.
- **Cache:** PDFs are not prefetched; previews are (about 100 KB each), within the 200 MB budget.
- **Adding a 20-page PDF:** the element appears at once with the tile; the preview follows within about 1.5 s on a
  mid-range laptop. pdf.js parses lazily and draws one page; the document is destroyed afterwards.

### 5.6 Data model

| Table | Change |
|---|---|
| `files` | `purpose` gains `map_file`: a map's file of any type, with the limit and blocked types of attachments, served as a download like them |
| `map_elements` | `kind` gains `file`: `file_id` required (a `map_file` of this map); `config`: `{ "title": "…", "previewFileId": "…" \| null (a map_image of this map), "page": 1, "pageCount": 12 }` |

CHECKs: `file` needs `file_id`; only `image`, `video` and `file` may have one. No new index: no new IndexedDB version.

### 5.7 Server

- `Files/FilesOptions.LimitFor`: `map_file` as attachments; never served inline.
- `Maps/MapTables.cs` (`MapElementsTable`): the kind, its file (a `map_file` of the same map), the preview (a
  `map_image` of the same map), the page (1 to `pageCount`, at most 10,000); deleting the element tombstones its files
  as for videos.
- Map templates copy file elements with their files.
- MCP: `get_map` lists file elements (title, type, page) – read only.

### 5.8 Client

- `maps/types.ts` (the kind, the config); `maps/tools.ts` (`file`, `requestFile`); `maps/elements/FileElement.vue` (new,
  plain SVG like `ImageElement.vue`, with the upload notes of `VideoElement.vue`); `SceneLayer.vue`.
- `maps/MapCanvas.vue` and `views/maps/MapView.vue`: dropping and pasting route images, videos and other files.
- `local/files.ts` `attachMapFile(mapId, file)`: the file, its preview and its thumbnail in one transaction;
  `local/pdf.ts` (new): pdf.js on demand – `pageCount(blob)`, `renderPage(blob, page, width)`.
- `components/files/PdfViewer.vue` (new): the viewer of §5.4, used by `maps/chrome/MapSidePanel.vue` and
  `AttachmentsPanel.vue`.
- `maps/preview.ts` (the map's own preview), `maps/filter.ts` (element type *Files*), the style editor (border).
- `package.json`: `pdfjs-dist`.

### 5.9 Tests

- **Server:** `map_file`'s limit and blocked types; the element's checks (kind, files of the same map, page range);
  templates copy; MCP.
- **Client:** `attachMapFile` (preview and thumbnail made; a failure leaves no preview but adds the file); routing of
  drops; `FileElement` at each detail; changing the page replaces the preview; **nothing imports pdf.js while a map
  opens** (the dynamic import is spied on).
- **End-to-end** `map-files.spec.ts`: drop a three-page PDF – a card with its first page; offline reload – the preview is
  still there; open the viewer, go to page 2, *Show this page on the map*; *Open in new tab* opens a `blob:` tab; a
  `.docx` shows its tile and downloads; the perf spec with 50 PDFs.

---

## 6. P18 – Saving in place (W25)

### 6.1 Today

- `components/markdown/EditingPage.vue`: the header has *Cancel* and *Save* (tooltip *Ctrl/⌘ S*). A `keydown` listener
  on the window turns Ctrl/⌘ S into the same `save` as the button, and every view then saves **and goes back**:
  `ItemEditView.vue` (an item's description, a note's text), `FieldEditView.vue` (a Markdown field),
  `MilestoneEditView.vue` (a milestone's description), `ReportEditView.vue` (editing a report).
- **On *Submit an initiative* and on a new report the shortcut submits**: their save label is *Submit* / *Submit report*
  and the same listener calls it. One habitual Ctrl S sends the initiative or the report away.
- The inline editors (`MarkdownEditor` `layout="inline"`, `onInlineKey`) call the same save.

### 6.2 Behaviour

- **Ctrl/⌘ S saves and stays.** The cursor stays where it was. The header's status says *Saved 10:42* – offline *Saved
  on this device 10:42* – and the unsaved marker goes. No toast.
- **The buttons:** *Cancel* (*Close* once nothing is unsaved), **Save** (secondary, *Ctrl/⌘ S*: saves and stays) and
  **Save & close** (primary: saves and goes back, as *Save* does today). No shortcut for *Save & close* (decision #22).
- **Pages:** an item's description (every type), a Markdown field, a milestone's description, editing a report.
- **Pages that submit** – a new report, *Submit an initiative* – **never submit on Ctrl/⌘ S** (decision #23): it keeps the
  draft on this device now (they keep crash-safe drafts already) and says *Draft saved on this device*. Their buttons
  stay *Cancel* and *Submit*.
- A save that meets someone else's change shows the conflict in place, as today, and stays.
- The browser's own Ctrl S (*Save page as*) stays suppressed on these pages.

### 6.3 Client

- `EditingPage.vue`: `save` carries `{ close: boolean }` – the shortcut and *Save* `false`, *Save & close* `true`; a prop
  `submits` for the pages that submit, whose shortcut emits `keepDraft` instead; the *Saved hh:mm* status; *Close* when
  nothing is unsaved.
- `MarkdownEditor.vue`: `MarkdownSave.close` passed through. `saved()` already keeps text typed while the save was under
  way as unsaved. **The `baseRevision` watcher must not mark later typing as saved:** today it calls `saved()`, which
  after the first call sets the pristine text to the current one – harmless while every save closed the page, wrong once
  the page stays. After a save in place it only takes on the new revision.
- The views: `back()` only when `change.close`; otherwise they move on what they started from (`opened`, `seen`, the
  revision), so their own change coming back live isn't shown as someone else's (the `seen` check is there) and the next
  patch's `old` is the text just saved (the editor's `base()` gives it once `saved()` ran).
- `ReportEditView.vue` (new report) and `SubmitInitiativeView.vue`: the shortcut writes the draft at once
  (`appDrafts`), with *Draft saved on this device*.

### 6.4 Tests

- **Unit:** `EditingPage` (the shortcut and *Save* emit `close: false`, *Save & close* `true`, a submitting page emits
  `keepDraft`); `MarkdownEditor` (text typed during a save stays unsaved; a new revision doesn't clear it); each view
  stays or goes back.
- **End-to-end** `editing-save.spec.ts`: Ctrl S in a note's text – still on the page, *Saved*, a reload shows the text;
  more typing and *Save & close* – back on the note; Ctrl S on *Submit an initiative* – nothing submitted, the draft is
  offered after a reload; a colleague's live change during a save in place shows the conflict.

---

## 7. P19 – Icons on maps (W26)

### 7.1 The set

| Key | Label | Symbol | Colour |
|---|---|---|---|
| `good` | Good | thumb up | green |
| `bad` | Bad | thumb down | red |
| `to_review` | To review | eye | blue |
| `accepted` | Accepted | check mark in a filled circle | green |
| `declined` | Declined | cross in a filled circle | red |
| `check` | Check | check mark | teal |
| `pending` | Pending | hourglass | amber |
| `happy` | Happy | smiling face | yellow |
| `funny` | Funny | winking face with tongue | orange |
| `heart` | Heart | heart | pink |
| `laughter` | Laughter | face with tears of joy | yellow |

Each colour passes the contrast check (3:1 for graphics) on the map's light and dark backgrounds. The set is fixed in
code; one more is a release (decision #24).

### 7.2 Behaviour

- The toolbar's tool **Icon** (`pi pi-face-smile`) opens a palette of the eleven, usable by keyboard (arrows, Enter); a
  click on the canvas places the chosen one, 48 × 48 px.
- Square, resizable from 16 to 512 px, keeping its proportions. The style editor sets the opacity, overrides the colour,
  and adds an optional **caption** under it (one line, ≤ 60 characters: *Approved by the CFO*).
- *Change icon* in the side panel and the context menu. Lines connect to icons like to every element. Accessible name:
  *Icon: Accepted – Approved by the CFO*.
- The filter bar gets the element type *Icons*. Matrix maps allow them as free elements; map templates copy them.
- They stay free elements; pinning an icon to a card so they move together is later.

### 7.3 How they are drawn: the options

| | Option | For | Against |
|---|---|---|---|
| **1** | **Own SVG symbols** (recommended) | eleven paths in `maps/icons.ts`, drawn as `<path>`s in the element's `<g>` – plain SVG, no `foreignObject`, the cheapest kind of element; identical everywhere, sharp at every zoom, offline, in the map's preview | the eleven need drawing: taken from an MIT or ISC licensed set (Lucide for the symbols, Fluent-style faces), noted in the licence file |
| 2 | Emoji (👍 👎 👁 ✅ ❌ ✔ ⏳ 🙂 😜 ❤ 😂) as SVG text | no assets at all | they look different on Windows, Apple and Android, are missing on Linux without a colour emoji font (the e2e container), and can't be coloured |
| 3 | PrimeIcons glyphs in SVG text | the font is loaded already | PrimeIcons has no laughing or winking face; one colour; the font's metrics differ |

**Recommendation: 1.** At every detail level the icon is drawn (a few paths); below zoom 0.3 only its coloured circle.

### 7.4 Data model, server, client, tests

- **Data model:** `map_elements.kind` gains `icon`; `config.icon` one of the eleven keys; `text` the caption (≤ 60);
  `style.fill` and `style.opacity`. No new index: no new IndexedDB version.
- **Server:** `MapElementsTable`: the kind, the key, the caption's size; square within 16–512.
- **Client:** `maps/icons.ts` (paths, colours, labels); `maps/elements/IconElement.vue`; `SceneLayer.vue`;
  `maps/tools.ts` and `maps/chrome/MapToolbar.vue` (the tool and its palette); `StyleEditor.vue` (colour, caption);
  `MapSidePanel.vue` (*Change icon*); `maps/filter.ts`; `maps/preview.ts`.
- **Tests:** server – an unknown key refused; client – the palette places the chosen icon, detail levels, accessible
  names, the preview draws icons; end-to-end – place *Accepted* next to a card, change it to *Declined*, a colleague
  sees it live; axe audit of the palette; the contrast of each colour in both themes.

---

## 8. Data model, all packages

| Table | Change | Package | Migration |
|---|---|---|---|
| `app_settings` | new, one row, synced read-only to everyone | P14, P15 | `AppSettings` |
| `status_reports` | `review_state`, `review_note`, `reviewed_at`, `reviewed_by`, `accepted_milestones`, `accepted_criteria`; the claims no longer applied on insert | P16 | `ReportReviews` (existing reports reviewed) |
| `files` | `purpose` gains `map_file` | P17 | `MapFiles` |
| `map_elements` | `kind` gains `file` and `icon`; `file_id` also for `file` | P17, P19 | `MapFiles`, `MapIcons` |

IndexedDB: **7** adds `app_settings` (P14); **8** adds the index `reviewState` on `status_reports` (P16). Built in
another order, each package that changes the local schema takes the next version.

## 9. Security review

To add to [06](06-security-review.md):

| # | Area | Finding | Severity | Handling |
|---|---|---|---|---|
| S-45 | Reports | A report's milestone claims change the project only through a review by someone with *edit* | Info | by design (§4.2): a review patch needs *edit*, holds only review keys; an insert already `reviewed` needs *edit*; reopening needs *manage*; a reviewed report is locked for its author; the History names reporter and reviewer |
| S-46 | Branding | The logo and the second line are public: shown before the sign-in | Info | by design (decision #7): raster only (PNG, JPEG, WebP – no SVG, no script), prepared in the browser and checked by `ImageCheck` (format by bytes, pixel limits, metadata removed), ≤ 64 KB; served `nosniff` as `image/png` or `image/webp`; written with *Configuration: Manage*, audited |
| S-47 | Dashboard | The welcome text reaches every user | Info | written with *Configuration: Manage*, audited; rendered by the app's sanitising Markdown pipeline as every other text; links to other origins open in a new tab |
| S-48 | PDFs | Untrusted PDFs are parsed in the browser by pdf.js | Low | pdf.js in its worker, `isEvalSupported: false` (the mitigation of CVE-2024-4367), its scripting not loaded, no widening of the CSP; links in a PDF open in a new tab and only for `http(s)` and `mailto`; the PDF recognised by its `%PDF-` bytes, not its name; pdfjs-dist pinned and kept current |
| S-49 | Map files | Any file type up to 25 MB on maps | Info | the blocked extensions and limit of attachments; served as downloads (`application/octet-stream`), never inline from the server; read access to the map |
| S-50 | Credits | Links to other sites in the shell | Info | `rel="noopener noreferrer"`, new tab; `Referrer-Policy: no-referrer` is already set |

## 10. Documentation

01 (navigation, the Dashboard, the settings, reviews, milestones accepted by a review, files and icons on maps, saving
in place), 02 (§8's tables, IndexedDB 7 and 8), 03 (endpoints, sync tables, MCP, the editing page, maps), 06 (§9), the
user guide (Dashboard, reviewing, files and icons on maps, *Save & close*), the admin guide (*Administration →
Settings*, where files live and how they are backed up – §5.1 belongs there), the README (a Dashboard screenshot, MCP
31 tools), the next release's notes. Each package's *Deviations* go at the end of this document.

## 11. Steps

| Step | Content | Size |
|---|---|---|
| 1 | **P18** saving in place – first: it also ends the shortcut that submits (§6.1) | S |
| 2 | **P14a** `app_settings`, *Administration → Settings* (Dashboard tab), the rename, the layout, the welcome and initiative boxes | M |
| 3 | **P14b** greeting, tiles, *Due soon* | S |
| 4 | **P15** branding (needs step 2) and credits (the credits can go with step 1) | S–M |
| 5 | **P16a** server: review states, migration, applying at the review, MCP | M |
| 6 | **P16b** client: the tab, the review panel, the milestone card, the report editor, the Dashboard block, the list | M |
| 7 | **P19** icons on maps | S–M |
| 8 | **P17a** spike: pdf.js under the CSP (worker, no eval, the WebAssembly question), preview quality and sizes, timing on a slow laptop | S |
| 9 | **P17b** files on maps, the preview, the viewer (also for attachments), the perf spec | L |
| 10 | The documentation pass (§10) | S |

P18, P19 and the credits are independent of the rest. P17 and P19 change the same map files: one after the other.
P16's Dashboard block needs P14 or lands on *My work*.

## 12. Decisions

| # | Question | Recommendation |
|---|---|---|
| 1 | Who lands on the Dashboard? | **Everyone** (`/` → Dashboard), replacing doc 15 decision #5 (the maps for users with a create right): a welcome text for everyone is only read if everyone sees the page. |
| 2 | `/my-work` | As wished: no redirect, *Not found*. The installed app's old shortcut hits *Not found* until the browser refreshes the manifest; a redirect would be one line if that matters. |
| 3 | Who edits the settings? | *Configuration: Manage* – it is content, like statuses and forms; no new right. |
| 4 | What may the welcome text hold? | Markdown text and links; no uploaded images (files need an item or a map as owner). |
| 5 | Which extras on the Dashboard? | Greeting, tiles, *Your initiatives*, *Due soon* now; *Continue where you left off* later. |
| 6 | Logo formats | PNG, JPEG or WebP, kept as WebP or PNG; no SVG (script inside an image). |
| 7 | Branding before the sign-in? | Yes: the sign-in page shows it (a public logo address). |
| 8 | The second line's limit | 40 characters, 12 down to 10 px, then an ellipsis. |
| 9 | A logo per theme? | One logo now; a dark-theme variant later. |
| 10 | Credits configurable? | No: fixed, in the drawer and on the sign-in page. |
| 11 | Who reviews reports? | Who may *edit* the item. Alternatives: a role flag *Reviews reports*, or managers only. |
| 12 | Existing reports | Marked reviewed by the migration; otherwise every project starts with a pile to review. |
| 13 | When do a report's milestones apply? | At the review, no longer at submission (W23; changes doc 20 §4.4). |
| 14 | A reviewer's own report | *Submit and mark reviewed*, one click; never automatic. |
| 15 | Reviewed = done? | Yes: its author can't change or delete it any more; a manager can. |
| 16 | Reopening a review | Managers may; what it applied to milestones stays. |
| 17 | Ticking milestones directly (doc 20 §4.8) | Unchanged, not reviewed: it is the project owner's own change, in the History. |
| 18 | The page on the map | Option B: drawn once in the browser, kept as an image (§5.3). |
| 19 | Viewing PDFs | The app's own viewer (pdf.js) with *Open in new tab*; for item attachments too. |
| 20 | Map files offline | Only once opened (within the cache budget); the previews always. A *Keep this map's files offline* switch later. |
| 21 | Size limit and templates | The attachments' 25 MB; templates copy file elements (the bytes shared on disk). |
| 22 | A shortcut for *Save & close*? | No; Ctrl/⌘ S saves and stays, *Save & close* is the primary button. |
| 23 | Ctrl/⌘ S on pages that submit | Keeps the draft, never submits. |
| 24 | Icons: how and which | Own SVG symbols, the eleven of §7.1, fixed in code; an optional caption. |

## Deviations – P18 (saving in place)

- **The header** says *Saved 10:42* (*Saved on this device 10:42* while changes don't get through) as a status beside the
  buttons; *Cancel* is *Close* once nothing is unsaved, and *Back* is named without *without saving* then.
- **The editing views** keep the text they started from (`opened`) on a save in place; the revision stays the one the
  edit started from, since every patch carries its `old` and the server merges by it. The `baseRevision` watcher only
  drops a restored draft's own revision and base.
- **Inline editors** (the initiative form's) keep their own Ctrl/⌘ S, but the page's listener comes first: on
  *Submit an initiative* the draft is written, nothing submitted.

## Deviations – P14 (Dashboard)

- **Administration → Settings** is one page with two panels (*Dashboard*, *Branding*), not tabs, each saved on its own.
- **No conflict check** on saving the settings: as on the other configuration pages, the last save wins.
- **The blocks' order**: *Requests for me* (10), *Reports to review* (12, P16), *Due soon* (15), *Recent reports* (20),
  *My items* (30), *Requests I sent* (40) – halves pair up from 1200 px.
- **The welcome box's fold** is kept in localStorage (`pgpm.dashboard.welcome-folded`, the content's hash); signing out
  keeps it, as the other device preferences.
- **Saving the welcome text** reads the editor's current text (the visual editor's last keystrokes), found by the
  browser test.

## Deviations – P15 (logo, second line, credits)

- **The settings' preview** shows the drawer, the rail and the sign-in page in the current theme only.
- **The sign-in page** asks `/api/v1/info` for the branding afresh when it mounts: the session's answer from the page's
  first load would otherwise undo a newer logo after signing out (found by the browser test).
- **The brand mark's** own CSS classes are prefixed (`bm-…`): the shell's scoped `.drawer` style reached a child's root.
- **In the rail** the credits are an ⓘ button with a popover.

## Deviations – P16 (report reviews)

- **No bulk *Mark reviewed*** on *Work → Reports*: the list has no row selection; the review is per report, in its card.
- **The review panel** reuses the report editor's *Milestones* block (its labels: *completed*, the criteria).
- **Rows on a device from before the reviews** have no `reviewState` and count as reviewed, with their claims as what
  was applied; the migration needs no re-pull.
- **The *edited* mark** doesn't count the review's own patch.
- **Reopening** doesn't clear what the review accepted; a second review applies its own choice (what is done already
  is skipped and trimmed).

## Deviations – P19 (icons)

- **The filter bar** counts icons among the drawings; there is no element type *Icons* of their own.
- **The caption** shows at full detail only.

## Deviations – P17 (files on maps)

- **Deleting a file element keeps its files**, as videos' do: undo brings the element back with them. A replaced page
  picture stays too, for the undo (§5.2 said it goes).
- **No *Make preview*** for a PDF that arrived without a picture (MCP, an older client): it shows its tile.
- **No upload progress** on the file element (videos show theirs); the file uploads with the sync like an attachment.
- **The map draws the picture's thumbnail first**, as it does for images (`useFileUrls`): sharp enough on a card; the
  viewer draws the page itself.
- **pdf.js runs without its standard font data and CMaps**: text in fonts a PDF doesn't embed is drawn with the
  browser's fonts.
- **pdf.js 6 has no `isEvalSupported` any more** (no eval path at all); `useWasm: false` is the option set. Its
  optional Node-only dependency `@napi-rs/canvas` is pinned to 1.1.1 by an npm override (the newer one was younger than
  the policy's 7 days).
- **The server serves `.mjs` as `text/javascript`** and the service worker precaches `mjs`: pdf.js' worker, for
  previews and the viewer offline.

