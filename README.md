<p align="center">
  <img src="PGPM.WebUI/public/favicon.svg" width="88" alt="PGPM logo">
</p>

<h1 align="center">PGPM</h1>

<p align="center">
  <b>Philipp's Global Project Manager</b><br>
  From a raw idea to a running use case – on maps, shared with your teams, live and offline.
</p>

<p align="center">
  <img alt="Version 1.1.11" src="https://img.shields.io/badge/version-1.1.11-3b59a5">
  <img alt=".NET 10" src="https://img.shields.io/badge/.NET-10-512bd4">
  <img alt="Vue 3 + PrimeVue" src="https://img.shields.io/badge/Vue_3-PrimeVue-42b883">
  <img alt="PostgreSQL 18" src="https://img.shields.io/badge/PostgreSQL-18-336791">
  <img alt="Offline-first PWA" src="https://img.shields.io/badge/PWA-offline--first-5a0fc8">
  <img alt="MCP server" src="https://img.shields.io/badge/MCP-31_tools-0f172a">
  <a href="LICENSE.md"><img alt="Licence: PolyForm Strict 1.0.0" src="https://img.shields.io/badge/licence-PolyForm_Strict_1.0.0-64748b"></a>
</p>

<p align="center">
  <a href="#screenshots">Screenshots</a> ·
  <a href="#features">Features</a> ·
  <a href="#quick-start-development">Quick start</a> ·
  <a href="docs/user-guide.md">User guide</a> ·
  <a href="docs/admin-guide.md">Admin guide</a> ·
  <a href="deploy/README.md">Deployment</a>
</p>

<p align="center">
  <img src="docs/images/map-funnel.png" alt="A workshop board: the AI use-case funnel with a column per idea status, idea cards with their impact score and feasibility index, and a sticky note for the review board" width="100%">
  <br>
  <sub>A workshop board: every idea card sits in the column of its status and shows its impact score and feasibility index.</sub>
</p>

PGPM is an offline-first web app (PWA) for innovation work. It takes an idea through assessment, prioritization,
prototype and MVP to operation. Notes, ideas, leads and projects are laid out on **maps**, shared with **groups**, and
synced **live** between everyone connected. Everything a user may see also works offline. The innovation method of the
digitalswitzerland AI playbook comes built in. One-page overview: [docs/00-summary.md](docs/00-summary.md).

## Screenshots

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/matrix.png" alt="A matrix map: ideas and a project placed by ease of implementation and business impact, in the quadrants star initiatives, quick wins, difficult but impactful and limited interest, with a tray of ideas not yet assessed">
      <p><b>Prioritization matrix.</b> Items place themselves by two scores. Card size follows the business value;
      ideas without a score wait in the tray.</p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/images/idea.png" alt="An idea's page: Markdown description, the structured use case profile, status, sharing and the assigned persons with their roles">
      <p><b>An idea.</b> A Markdown description, the structured use-case profile, sharing, and persons with
      their roles. Every value can be edited in place.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/ideas-list.png" alt="The ideas list with key, title, status, persons, owner, business unit, impact score and feasibility index columns">
      <p><b>Lists.</b> Search, filters, sort, bulk actions and saved views. Any field or score can be a
      column.</p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/images/project-gates.png" alt="A project's milestones: a timeline and the gate Ready for test with its Definition of Done complete and the decision Go">
      <p><b>Projects with gates.</b> A template sets the milestones and gates, each with a Definition of Done and
      a go / no-go / iterate / pivot / park decision that moves the project on.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/idea-feasibility.png" alt="The Feasibility section: twelve statements in four areas rated 0 to 5 or n/a, the time to a proof of value and the feasibility index 56 of 65">
      <p><b>The playbook's assessment.</b> Twelve statements in four areas, each rated with one click, give the
      feasibility index live.</p>
    </td>
    <td width="50%" valign="top" align="center">
      <img src="docs/images/phone-idea.png" alt="An idea on a phone" width="45%">
      &nbsp;
      <img src="docs/images/phone-ideas.png" alt="The ideas list on a phone" width="45%">
      <p align="left"><b>On the phone.</b> The same app, installed to the home screen. It works offline and
      syncs when the network is back.</p>
    </td>
  </tr>
</table>

<p align="center">
  <img src="docs/images/idea-dark.png" alt="The idea's page in the dark theme" width="80%">
  <br>
  <sub>Light and dark theme, following the system or chosen in the app.</sub>
</p>

<sub>The screenshots show demo data and are taken by a script: `tools/screenshots.sh`
([PGPM.WebUI/e2e/screenshots.spec.ts](PGPM.WebUI/e2e/screenshots.spec.ts)).</sub>

## Features

- **Items:** notes, ideas, leads, projects and initiatives. Each has:
  - a key (`I-42`) and a configurable status with overdue markers; projects also a one-line **status line**;
  - an owner, sharing, and assigned persons with roles – a role such as *Project owner* can grant access;
  - attachments and a cover image;
  - typed links, a readable **History** (a diary by day, in words, with filters; a right of its own), and trash with
    full restore.
- **Status reports** on ideas, leads and projects: configurable types (*Delay*, *Blocker*, *Decision needed* …), a
  Markdown text with documents, a *Reports* tab, a cross-item list and badges on map cards. A report can complete a
  project's milestones and tick their criteria (*Report on this milestone*).
- **Project owners:** a *report* access level (read, report, fill out the milestones and what is asked), **form
  requests** that ask a person to fill out a section – with revisions in the History – and the **Dashboard** with what is
  yours and asked of you. Menus and buttons show only what a user can use.
- **Initiatives:** anyone submits a proposal with a configurable form (the AI use case proposal comes built in); a
  triage team sets its status, gives feedback and converts it into an idea, a project or a note.
- **Lists:** search, filters, sort, columns, bulk actions and saved views (personal and shared). Detail pages edit
  inline. The Markdown editor has a visual and a source mode, and handles pasted images, Mermaid diagrams and item links.
- **Configuration:** sections and fields per item type. Field types:
  - text, number, date, select, person, URL;
  - rating 0–5;
  - computed scores.

  A field can take a one-line comment beside its value. Sections can be restricted to groups and have a
  **confidentiality level** (*Normal*, *Confidential*, *Strictly confidential*): users below it see no trace, and
  their devices never store it. Project templates add milestones and **gates** with a Definition of Done
  and a go / no-go / iterate / pivot / park decision. Everything ships as importable **configuration packages**.
- **Maps:**
  - an infinite canvas: item cards (with status lines), person cards, videos, shapes, connected lines, text, images,
    milestones and timelines, with layers, snap, a minimap, undo and live co-editing;
  - **matrix maps**, which place items by two scores;
  - map templates for workshops.
- **Innovation method:** the digitalswitzerland AI playbook comes as a built-in package
  ([doc 04](docs/04-innovation-methodology.md)):
  - ambition and idea funnel;
  - assessment with a feasibility index;
  - prioritization matrix and review board;
  - AI use-case projects with gates G0–G3.
- **Access:**
  - local accounts with TOTP, and Microsoft Entra SSO (app roles → groups);
  - a persons directory synced from Entra, searched online; devices keep only the persons their user works with;
  - rights as capabilities;
  - sharing per item and map at *read*, *report*, *edit* or *manage*, with a searchable group picker for thousands of
    groups and default sharing by template, personal choice or preselected groups.
- **Offline and sync:** an installable PWA with a local IndexedDB copy and a live WebSocket feed (< 1 s) that falls
  back to polling. Offline changes are queued, a red note shows when they don't get through, and the user resolves
  field conflicts.
- **MCP server** for AI assistants: personal read and write tokens, capped rights, every call logged.

## Architecture

```
 Browser (PWA)                                     Server (one container)                   Host
┌─────────────────────────────────┐   HTTPS   ┌───────────────────────────────────┐
│ Vue 3 + PrimeVue UI             │  ───────▶ │ ASP.NET Core (.NET 10)            │
│ Service worker (Workbox):       │  /api/v1  │  REST API · auth (cookie, TOTP,   │   ┌──────────────┐
│   app shell offline             │           │  Entra OIDC) · rights · sharing   │──▶│ PostgreSQL 18│
│ Dexie (IndexedDB): all data │  /api/v1/ │  Sync: SyncWriter · pull pages ·  │   └──────────────┘
│   user may see, outbox, blobs   │ sync/live │  evictions · live hub (WebSocket) │   ┌──────────────┐
│ Sync engine: push/pull, live    │ ◀═══════▶ │  Files (chunked uploads)          │──▶│ files/ folder│
│   channel, conflicts            │   WS      │  Config packages · Maps · Persons │   └──────────────┘
└─────────────────────────────────┘           │  MCP server (/mcp, bearer tokens) │   ┌──────────────┐
 AI assistant ── Streamable HTTP ───────────▶ │  Background tasks (directory sync,│──▶│ key ring     │
                                              │  pruners, file checks)            │   └──────────────┘
                                              └──────────────┬────────────────────┘
                                                             │ Microsoft Graph (directory), Entra ID (SSO)
```

Every write goes through one `SyncWriter`, whether it comes from the browser, MCP, the directory sync or a package
import. That gives every write the same validation and access checks, a global change sequence, the change log, and a
live push to every device that may see the row. Details: [docs/03-implementation-reference.md](docs/03-implementation-reference.md).

## Quick start (development)

Needs Podman (or Docker with `ENGINE=docker`), the .NET 10 SDK and Python 3 for the tests. Node never runs on the host.

```sh
./start.sh            # builds the image, starts PostgreSQL and PGPM: http://localhost:7330/
WEB=dev ./start.sh    # …plus Vite with hot reload: http://localhost:5173/
./stop.sh             # stops everything (./stop.sh --data also offers to delete the data)
./reset-password.sh   # a temporary password for admin (or ./reset-password.sh <username>), shown once
```

The first run writes `dev.env` (gitignored) with a generated database password and first-admin password, and prints
the sign-in.

## Development workflow

- **npm** runs only in a container:
  - `tools/npm.sh install --save-exact <pkg>@<version>`;
  - `tools/npm.sh run lint`;
  - `tools/npm.sh test`;
  - `tools/npm.sh run gen:api` (TypeScript types from `PGPM.WebUI/src/api/openapi.json`).
- **.NET:**
  - `dotnet build PGPM.slnx`. Warnings are errors. The Debug build rewrites `openapi.json`: commit it with API
    changes.
  - Migrations: `dotnet ef migrations add <Name> --project PGPM/PGPM.csproj`.
  - Lock files are committed, and the image restores in locked mode.
- **Tests:** `./run-tests.sh` runs every group, `--only` some of them, and `--list` shows them:

  | Group | What |
  |---|---|
  | `dotnet` | locked restore, build, no pending model change, PGPM.Tests on a throwaway PostgreSQL (`tools/test-db.sh`) in two time zones |
  | `web` | npm package check and signatures, API types, vue-tsc, ESLint, Prettier, Vitest, the build – in a node container |
  | `contract` | PGPM.Contract.Tests against the image (`tools/contract.sh`, port 7332) |
  | `e2e` | Playwright against the image, incl. offline and two-browser sync (`tools/e2e.sh`, port 7331) |
  | `deploy` | the `deploy/` scripts for real: init, up, users, a note and a file, backup, restore, update (`tools/deploy-test.sh`, port 7390) |
  | `shell` | `bash -n`, shellcheck, the configuration packages (`tools/check-packages.py`) |

- **Screenshots:** `tools/screenshots.sh` takes the pictures above on a stack of its own and saves them to
  `docs/images`.
- **CI:**
  - `.github/workflows/ci.yml` runs the same groups on GitHub's runners (`deploy` nightly and before a release), the
    dotnet tests without the category `Full` (the stress tests, `./run-tests.sh` only), one job per time zone;
  - `release.yml` publishes the image for a version tag `v<Version>`. The secrets it needs are documented in the file.

```
PGPM/                 ASP.NET Core host (feature folders: Auth, Sync, Items, Maps, Files, Mcp, Packages, …)
PGPM.Lib/             password hashing, TOTP, helpers
PGPM.WebUI/           Vue app incl. service worker
PGPM.Tests/           MSTest + WebApplicationFactory     PGPM.Contract.Tests/  against a running container
deploy/               production compose stack and scripts    tools/  dev and test scripts
spec/                 package schema, shared test vectors      docs/   specification and guides
```

## Configuration, deployment, MCP

- **Deployment:** [deploy/README.md](deploy/README.md) covers `./init.sh`, `docker compose up -d`, backups, restore,
  updates and the reverse proxy (Caddy, nginx).
- **Administration:** [docs/admin-guide.md](docs/admin-guide.md) covers the configuration keys, the Microsoft Entra
  registration, users and rights, packages, monitoring and troubleshooting.
- **MCP:** the server is at `<PublicUrl>/mcp`. Personal tokens are under *Security → MCP tokens*. Client examples:
  [docs/admin-guide.md §10](docs/admin-guide.md#10-mcp-for-ai-assistants).
- **Using it:** [docs/user-guide.md](docs/user-guide.md). What's new in 1.1, and upgrading from 1.0:
  [docs/release-notes-1.1.md](docs/release-notes-1.1.md); what's in 1.0:
  [docs/release-notes-1.0.md](docs/release-notes-1.0.md).

## Documentation

| | |
|---|---|
| **Concept** | [00 Summary](docs/00-summary.md) · [01 Functional overview](docs/01-functional-overview.md) · [02 Data model](docs/02-data-model.md) · [04 Innovation method](docs/04-innovation-methodology.md) |
| **Build** | [03 Implementation reference](docs/03-implementation-reference.md) · [05 Build plan](docs/05-build-plan.md) · [06 Security review](docs/06-security-review.md) · [07 Performance](docs/07-performance.md) |
| **Roadmap 1.x** (built, release 1.1) | [09 Overview](docs/09-roadmap-1.x.md) · [08 Field comments](docs/08-field-comments.md) · [10 Status line](docs/10-status-line.md) · [11 Readable history](docs/11-readable-history.md) · [12 Groups at scale](docs/12-groups-at-scale.md) · [13 Persons and videos on maps](docs/13-map-persons-videos.md) · [14 Confidentiality](docs/14-confidentiality.md) · [15 Project owners](docs/15-project-owners.md) · [16 Status reports](docs/16-status-reports.md) · [17 Form requests](docs/17-form-requests.md) · [18 Persons on the device](docs/18-persons-on-device.md) · [19 Not-synced warning](docs/19-offline-warning.md) · [20 Report on, menus by access, initiatives](docs/20-initiatives-reporting-roles.md) (P10–P12; P13, roles made easier, not built) |
| **Guides** | [User guide](docs/user-guide.md) · [Admin guide](docs/admin-guide.md) · [Deployment](deploy/README.md) · [Release notes 1.1](docs/release-notes-1.1.md) · [Release notes 1.0](docs/release-notes-1.0.md) |

## Licence

Copyright © 2026 Philipp Albrecht.

PGPM is licensed under the [PolyForm Strict License 1.0.0](LICENSE.md)
(<https://polyformproject.org/licenses/strict/1.0.0>). It is source-available, not open source:

- **Allowed:** using it for any noncommercial purpose. That covers personal study, research, experiments and hobby
  projects, and use by charities, schools and universities, public research, public safety and health organisations,
  and government institutions.
- **Not allowed:** commercial use, redistributing it, or changing it or building on it.

For anything else, such as commercial use, ask the licensor for a separate licence.
