# PGPM – Administration Guide

> For PGPM 1.1. Users: see the [user guide](user-guide.md). Script reference and reverse-proxy examples:
> [deploy/README.md](../deploy/README.md). Design details: [03 Implementation reference](03-implementation-reference.md).
> What's new and how to upgrade: [release notes 1.1](release-notes-1.1.md). Security:
> [06 Security review](06-security-review.md).

PGPM is one container (ASP.NET Core with the web app) and one PostgreSQL database. Browsers keep a local copy of
everything their user may see (IndexedDB) and stay in sync over a WebSocket; attachments live in a folder on the host.
This guide covers installing and running it, Microsoft Entra, users and rights, sharing, confidentiality, project
owners and initiatives, configuration, upgrades, MCP, the AI and apps, monitoring and troubleshooting.

## Contents

1. [Installation](#1-installation)
2. [First start](#2-first-start)
3. [Microsoft Entra: single sign-on](#3-microsoft-entra-single-sign-on)
4. [Directory sync](#4-directory-sync)
5. [Configuration keys](#5-configuration-keys)
6. [Users, groups and rights](#6-users-groups-and-rights)
7. [Sharing model](#7-sharing-model)
8. [Configuration packages](#8-configuration-packages)
9. [Backup, restore, update](#9-backup-restore-update)
10. [MCP for AI assistants](#10-mcp-for-ai-assistants)
11. [The AI and apps](#11-the-ai-and-apps)
12. [Monitoring](#12-monitoring)
13. [Troubleshooting](#13-troubleshooting)

---

## 1. Installation

**Host.** Linux (amd64 or arm64) with Docker Engine and the compose plugin (v2), or Podman 4+ with `podman-docker`
(the `docker` command) and `docker-compose` against Podman's socket. 2 vCPU, 2–4 GB RAM and disk for the database, the attachments and a few
backups are plenty for a team. One PGPM container per database (see [release notes](release-notes-1.0.md)).

**Steps.**

```sh
git clone <repository> /srv/pgpm
cd /srv/pgpm/deploy
./init.sh --url https://pgpm.example.com   # .env with generated secrets; files/ and backups/
docker compose up -d
./info.sh
```

`init.sh` writes `deploy/.env` (`0600`) with a generated database password and the first admin's password (printed once),
sets `PublicUrl`, and creates the attachments' folder `files/` for the app's user (uid 1654, `0750`). The Microsoft
settings are in `.env` as comments. Every key of section 5 can be set there as `Section__Key=value`; after a change,
`docker compose up -d` recreates the container.

**The stack.** `db` (PostgreSQL 18, volume `pgpm-pgdata`) and `pgpm` (published on `127.0.0.1:7330`, volume
`pgpm-keys` for the Data Protection key ring, the bind-mounted `files/`). The app runs as a non-root user with a
read-only root filesystem, a `tmpfs` for `/tmp`, no capabilities and `no-new-privileges`; it applies its database
migrations at every start. Local changes go into `docker-compose.override.yml`.

**Reverse proxy.** PGPM must be served over HTTPS at the root of its own host name – the service worker, the PWA
installation and the secure cookies need it. The proxy must:

| Requirement | Why |
|---|---|
| Pass **WebSocket upgrades** (`Upgrade`, `Connection` headers) | the live sync channel `/api/v1/sync/live` |
| Idle timeout **≥ 60 s** | the server's heartbeat comes every 25 s; shorter timeouts make the channel reconnect constantly |
| Request bodies up to **32 MB** | sync pushes (≤ 8 MB), upload chunks (4 MB), package imports; nginx's default 1 MB answers 413 |
| Forward `Host`, `X-Forwarded-For`, `X-Forwarded-Proto`; keep `Origin` | redirect URIs, audit addresses, the live channel's and MCP's origin check |
| Forward every path unchanged | the app, `/api/`, `/mcp`, `/signin-oidc`, `/healthz` are all at the root |
| Don't buffer `/api/v1/files/` responses (nginx: `proxy_buffering off`) | map videos (up to 500 MB) stream with range requests; a buffering proxy holds them back |

Set `PublicUrl` to exactly the address users open. `.env` comes with `Proxy=docker` (a proxy on this host); for a proxy
elsewhere, set its address or network instead, so
the client addresses in the audit log and the login rate limit are the real ones. Caddy and nginx examples:
[deploy/README.md → Behind a reverse proxy](../deploy/README.md#behind-a-reverse-proxy). Caddy streams responses as
they come. For nginx, add a location for the files next to `location /`, with the same `proxy_*` lines:

```nginx
    location /api/v1/files/ {
        proxy_pass http://127.0.0.1:7330;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        # Map videos stream with range requests (Files:MaxVideoBytes).
        proxy_buffering off;
    }
```

Uploads, videos included, come in chunks of 4 MiB, so the body limit of 32 MB stays as it is.

## 2. First start

1. Open `PublicUrl`, sign in as `admin` with the password `init.sh` printed. PGPM asks for a new password at once
   (10–256 characters). The initial password in `.env` is read only while the database has no users.
2. Set up two-factor authentication (user menu → **Security**). `./info.sh` warns about admins without it;
   `Auth__TotpPolicy=RequiredForAdmins` enforces it.
3. The first start imported the built-in **configuration packages**:
   - `core` 1.5.0: statuses for ideas, leads, general projects and initiatives; the groups **Members** (create notes,
     ideas, leads, projects, tasks, meeting notes and maps; submit and triage initiatives, *Initiatives: Triage*; *History: View*; use MCP;
     *Suggest this group when members create items*) and **Viewers** (*Initiatives: Create* only); the template *General project*;
     assignment roles (*Responsible*, *Contact*, *Contributor*, *Assignee*, *Attendee*, and *Project owner* and *Submitter*, which grant
     *report* access and receive requests); 15 status report types (*Milestone reached* suggested for milestone
     reports); the view *Learnings*; the initiative form *General initiative*.
   - `innovation-ai` 1.3.0 (the digitalswitzerland AI playbook, [doc 04](04-innovation-methodology.md)): assessment
     sections, ratings and scores (feasibility index), statuses, the templates *AI use case* and *AI ambition* with
     gates and checklists, the groups **Innovation team** (*History: View*, *Suggest this group when members create items*, *Initiatives:
     Triage*), **Review board** and **Compliance** (*Initiatives: Create*), more assignment roles, the report type
     *Experiment result*, saved views, map templates, the matrix preset *Prioritization matrix*, and for initiatives
     the form *AI use case proposal*, the section *Triage* and the view *Initiatives to triage*.

   Every section and group of both is *Normal*, and no field has comments switched on. `Packages__SeedOnFirstStart`
   chooses them (empty: none); they are imported once per database. An existing installation imports newer versions
   itself (section 8).
4. Add users (section 6) or connect Microsoft Entra (section 3), and put them into groups.
5. Make the **Dashboard** and the drawer yours: *Administration → Settings* (*Configuration: Manage*).
   - **Welcome box:** a title and Markdown content (links, lists; at most 20,000 characters) everyone sees at the top
     of their Dashboard, offline too, once *Show on the dashboard* is ticked. A user may fold it; it opens again when
     you change the text.
   - **Initiative box:** its heading and text (empty: *Have an idea?* and a line about the innovation team).
   - **Branding:** PGPM's logo, or your own – PNG, JPEG or WebP, prepared in the browser to fit 464 × 96 pixels (shown at
     half that), at most 64 KB – and a **second line** under it (at most 40 characters, made smaller to fit). The
     sign-in page shows them too, so the logo and the line are public. Choose *PGPM (default)* to go back.
6. Schedule backups (section 9).

## 3. Microsoft Entra: single sign-on

One app registration serves the sign-in and the directory sync. Use the Microsoft Entra admin center
(<https://entra.microsoft.com>) with a role that may register apps and grant admin consent (Application Administrator or
Cloud Application Administrator; consent for application permissions needs Privileged Role Administrator or Global
Administrator).

1. **Register the app.** *Identity → Applications → App registrations → New registration*: name `PGPM`, *Supported
   account types*: **Accounts in this organizational directory only** (single tenant), *Redirect URI*: platform
   **Web**, `https://pgpm.example.com/signin-oidc` (`PublicUrl` + `/signin-oidc`; for a laptop test
   `http://localhost:7330/signin-oidc`). Register. *Administration → Microsoft integration* in PGPM shows the exact
   redirect URI it uses.
2. **Note the IDs.** On *Overview*: *Application (client) ID* → `Entra__ClientId`, *Directory (tenant) ID* →
   `Entra__TenantId`.
3. **Client secret.** *Certificates & secrets → Client secrets → New client secret*, a description and an expiry (put
   a reminder in the calendar before it). Copy the **Value** (not the Secret ID) at once → `Entra__ClientSecret`.
4. **Delegated permissions (sign-in).** *API permissions*: Microsoft Graph → *Delegated* → `openid`, `profile`,
   `email`, `User.Read`. `User.Read` is there by default; none of these needs admin consent. PGPM uses the
   authorization-code flow with PKCE; no implicit grant, no ID tokens from the authorization endpoint.
5. **Application permission (directory sync).** *API permissions → Add a permission → Microsoft Graph → Application
   permissions → `User.Read.All`*, then **Grant admin consent for <tenant>**. The status column must show
   *Granted*. Skip this step if you don't turn the directory sync on.
6. **App roles → PGPM groups.** *App roles → Create app role*: display name e.g. `PGPM Members`, *Allowed member
   types*: **Users/Groups**, *Value* e.g. `PGPM.MEMBERS`, a description, enabled. One role per PGPM group Entra should
   manage (e.g. `PGPM.REVIEW_BOARD`). In PGPM, open *Administration → Groups & Rights → <group>* and enter the role's
   value in **Entra app role**. From then on the group's members are whoever holds the role at their Microsoft
   sign-in (checked at every sign-in; the members can't be edited by hand). Groups without an app role are managed in
   PGPM. Entra never makes anyone an admin. A group's clearance (section 7) applies to its members however they got
   there.
7. **Who may sign in.** *Enterprise applications → PGPM → Properties*: **Assignment required? = Yes** if only assigned
   users may sign in (recommended). *Users and groups → Add user/group*: pick users or Entra groups and the app role.
8. **Configure PGPM.** In `deploy/.env`:

   ```sh
   Entra__Enabled=true
   Entra__TenantId=<directory (tenant) id>
   Entra__ClientId=<application (client) id>
   Entra__ClientSecret=<secret value>
   # Entra__AutoProvision=true      the first sign-in creates the user (default)
   # Entra__DefaultGroupId=<id>     a PGPM group for users that got none from an app role (the id is in the group's URL)
   ```

   `docker compose up -d`. The start fails with a clear message when `TenantId`, `ClientId` or `ClientSecret` is
   missing or the tenant id is no GUID.
9. **Test.** The sign-in page shows **Sign in with Microsoft**. The first sign-in creates the user (username from
   `preferred_username`), links their person and applies the app roles. A local user with the same username is
   refused (`account-conflict`): link the Microsoft account to that user under *Administration → Users → <user>*.

Notes:

- Users are matched by tenant and object id only, never by e-mail.
- Signing out of PGPM does not sign out of Microsoft.
- A Microsoft user signs in again with Microsoft at least every `Auth__LoginDays` (30).
- `Auth__LocalLoginNetworks=none` turns password sign-in off entirely, so only Microsoft is left. A list of networks
  allows it only from there, e.g. for a break-glass admin.
- **Rotating the secret:** add a new secret, put it into `.env`, `docker compose up -d`, then delete the old one in
  Entra.
- **A colleague's user before their first sign-in:** open their person (*Persons*, brought in by the directory sync,
  section 4) → *Create user*. The user signs in with Microsoft and has no password and no groups until you add some
  (or the app roles and `Entra__DefaultGroupId` give them some at the first sign-in); one can share with them at once.
  This also admits single colleagues while `Entra__AutoProvision=false`. Admins can always do it; while Microsoft
  sign-in and `AutoProvision` are on, so can users with *Persons: View* – the colleague would get the user at the first
  sign-in anyway.
- The first Microsoft sign-in links the user to their directory person. From then on the roles of that person's
  assignments can give the user access (section 7). Linking a person to another account resets the users concerned.

## 4. Directory sync

With `Directory__Enabled=true` (and `Entra__TenantId/ClientId/ClientSecret` – SSO itself may stay off) PGPM reads all
user accounts of the tenant, members and guests, into **Persons** with the application permission `User.Read.All`:
incrementally (Graph delta query) every `Directory__IntervalHours` (6), completely every `Directory__FullSyncDays` (7).
Disabled or removed accounts become inactive persons, never deleted; a person whose account signs in to PGPM is linked
to that user.

**What reaches the browsers.** A device doesn't receive the whole directory. It keeps only the persons its user works
with: their own; persons assigned to items they can read (or to milestones of them); persons named in person fields of
sections they see; persons on maps they can read; owners of their items and maps and the people who changed them; and
the manual persons they created. The server keeps these reasons in a table of its own (`person_refs`), updated with
every write; after its syncs (and at least once a day) the device asks the server which persons to add or drop. A
changed person reaches only the devices that have it. Every user can still search the whole directory online when
picking a person or a new owner: the person pickers' *From the directory* block (from two characters, at most 30 hits).
Browsing it – the Persons page, a person's page, the global search's *Search the directory for "…"* – needs
*Persons: View* (section 6). Offline, pickers offer only the persons on the device and say so.

*Administration → Microsoft integration* (right *Directory: Manage*) shows the SSO settings, the sync's state, the last
run with its counts and error, and has **Run now** and **Full run**. A failed run (e.g. missing admin consent:
`Authorization_RequestDenied`) is shown there and in the audit log; the next run continues where the last complete one
ended.

## 5. Configuration keys

ASP.NET configuration: `appsettings.json` in the image, overridden by environment variables `Section__Key`, which
`deploy/.env` provides. Secrets belong in `.env` only. Sizes are in bytes (MiB = 1,048,576).

**Hosting and database**

| Key | Default | Meaning |
|---|---|---|
| `PublicUrl` | – | the address users open: redirect URI base, the live channel's and MCP's origin, links in MCP results |
| `Proxy` | – (none trusted); `.env.example`: `docker` | trusted proxies, comma-separated: `docker` (172.16.0.0/12), addresses, networks. A bad entry stops the start |
| `TZ` (environment only) | UTC | IANA zone for wall-clock rules (`Auth:ResetHour`); an unknown zone is UTC |
| `Database:Host` / `Port` / `Name` / `Username` / `Password` | `localhost` / 5432 / `pgpm` / `pgpm` / – | the database (compose sets them) |
| `Database:ConnectionString` | – | a full Npgsql connection string instead of the parts |
| `DataProtection:KeysPath` | `/var/lib/pgpm/keys` | the key ring (sessions, 2FA secrets): a volume, in the backup |
| `BackgroundTasks:Enabled` | true | pruners, file tasks, MCP token expiry, directory sync |
| `Packages:SeedOnFirstStart` | `core,innovation-ai` | built-in packages imported on the first start (empty: none) |

**Sign-in**

| Key | Default | Meaning |
|---|---|---|
| `Auth:InitialAdmin:Username` / `Password` | `admin` / generated and logged once | the first admin, while there are no users; must change the password |
| `Auth:SessionDays` | 7 | sliding session lifetime |
| `Auth:LoginDays` | 30 (0: off) | a full sign-in again after so many days |
| `Auth:TotpDays` | 1 (0: only at sign-in) | the 2FA code again after so many days |
| `Auth:ResetHour` | 4 | the local hour (`TZ`) at which such a "day" ends |
| `Auth:TotpPolicy` | `Optional` | `Optional`, `RequiredForAdmins`, `Required` |
| `Auth:TotpIssuer` | `PGPM` | the name in authenticator apps |
| `Auth:LocalLoginNetworks` | all | `all`, `none` (needs `Entra:Enabled`), or addresses and networks (`10.0.0.0/8, 192.168.1.20`); a bad entry stops the start |
| `Auth:LoginRateLimit:PermitLimit` | 10 | sign-in attempts per minute and client address |
| `Entra:Enabled` | false | Microsoft sign-in |
| `Entra:TenantId` / `ClientId` / `ClientSecret` | – | the app registration (section 3); required when enabled |
| `Entra:AutoProvision` | true | the first Microsoft sign-in creates the user |
| `Entra:DefaultGroupId` | – | a group (id) for Microsoft users without one |

**Directory, files, sync**

| Key | Default | Meaning |
|---|---|---|
| `Directory:Enabled` | false | the directory sync (needs the Entra ids and secret, not `Entra:Enabled`) |
| `Directory:IntervalHours` / `FullSyncDays` | 6 / 7 | delta runs / full runs |
| `Files:Path` | `/var/lib/pgpm/files` | the attachments' folder (mounted from the host) |
| `Files:MaxAttachmentBytes` / `MaxImageBytes` | 26214400 (25 MiB) / 2097152 (2 MiB) | upload limits |
| `Files:MaxVideoBytes` | 524288000 (500 MiB) | the limit of a map video (MP4 or WebM, checked by its first bytes) |
| `Files:BlockedExtensions` | `exe msi dll scr com bat cmd ps1 vbs js jar hta lnk` | refused extensions, also as double extensions |
| `Files:UploadsPerHour` / `MinFreeMb` | 200 / 1024 | uploads per user and hour / the disk's reserve: an upload that would leave less is refused, the hourly check warns below it |
| `Sync:PageLimit` / `MaxMutations` / `MaxBodyBytes` | 500 / 200 / 8388608 (8 MiB) | pull page size (1–1000) / changes per push / push body |
| `Sync:TombstoneDays` | 90 | how long tombstones outside the trash are kept |
| `Sync:TrashDays` | 0 | the Trash's items, maps and apps are deleted for good after this many days, audited as the system's; 0: never (only an admin purges). 180 is a good value for a large instance |
| `Sync:Live:Enabled` | true | the live WebSocket channel (off: polling only) |
| `Sync:Live:MaxConnectionsPerUser` | 10 | open live connections per user |
| `Sync:Live:AckTimeoutSeconds` / `HeartbeatSeconds` | 30 / 25 | flow control / heartbeat |
| `Sync:Live:RevalidateSeconds` / `HelloTimeoutSeconds` | 60 / 15 | session re-check / time for the client's hello |
| `Sync:Live:FeedDelayMs` | unset | the wait after a change before the live channel delivers it; unset: 25 ms, 100 ms above 100 open connections, 250 ms above 300 – so that one delivery carries several changes |

**Maps**

| Key | Default | Meaning |
|---|---|---|
| `Maps:VideoSites` | `https://www.youtube-nocookie.com https://player.vimeo.com` | the origins of the video players links may play in, separated by spaces, commas or semicolons; empty: no video links. A bad entry (not an `https` origin) stops the start |

**Video sites and the content security policy.** The web app's policy allows `media-src 'self' blob:` (uploaded videos
and the local preview before an upload) and `frame-src 'self'` plus exactly the origins of `Maps:VideoSites`, so a
linked video plays only in a player of a listed site. The two default players take the links people paste:
`www.youtube-nocookie.com` (YouTube's privacy-enhanced player) takes `youtube.com` and `youtu.be` links,
`player.vimeo.com` takes `vimeo.com` links. Any other origin takes links of its own host, framed as they are. For
Microsoft Stream on SharePoint add the tenant's SharePoint origin, keeping the defaults you want:

```sh
Maps__VideoSites=https://www.youtube-nocookie.com,https://player.vimeo.com,https://contoso.sharepoint.com
```

Users then paste the video's embed address (in Stream: *Share* → *Embed code*, the address in `src`); viewers need
access to the video in Microsoft 365. The player's frame is made only when a user plays the video in the map's side
panel, never while a map opens. It sends PGPM's origin as referrer (`strict-origin-when-cross-origin`), because
YouTube's player refuses to play without one; everything else keeps `Referrer-Policy: no-referrer`. `GET /api/v1/info`
tells the browsers the sites and `Files:MaxVideoBytes`, so they check links and sizes before storing anything.

**Initiatives**

| Key | Default | Meaning |
|---|---|---|
| `Initiatives:MaxPerUserPerDay` | 20 | initiatives a user may submit within 24 hours (deleted ones count); the next is refused with `daily_limit` and comes back to the user as a draft |

**MCP**

| Key | Default | Meaning |
|---|---|---|
| `Mcp:Enabled` | true | the MCP server at `/mcp` |
| `Mcp:WriteHours` / `ReadDaysAfterOnline` | 12 / 7 | write token lifetime / read token lifetime after the user was last online |
| `Mcp:WriteRequiresTotp` | true | a write token needs 2FA or a linked Microsoft account |
| `Mcp:StrikesToBlock` | 3 | refused calls in 24 h that block a token |
| `Mcp:CallsPerMinute` / `WritesPerMinute` | 120 / 20 | rate limits per token |
| `Mcp:LogEntries` / `MaxResultChars` | 10000 / 40000 | MCP log size / a tool result's cut-off |

**AI** (section 11)

| Key | Default | Meaning |
|---|---|---|
| `Ai:Enabled` | false | the AI: the apps' chat and AI questions inside apps; apps themselves work without it |
| `Ai:BaseUrl` / `Ai:ApiKey` | `https://openrouter.ai/api/v1` / – | the provider `default` (any OpenAI-compatible server; `…/v1`) and its key |
| `Ai:Providers:0:Id` / `Label` / `Url` / `Key` | – | more providers (`0`, `1`, …): an id of lower-case letters, digits, `-` and `_`, a name, the base URL, the key (empty for a local server without one). A bad URL, a duplicate id, or a key over plain http to a host outside a private network stops the start |
| `Ai:TimeoutSeconds` / `IdleTimeoutSeconds` / `CallTimeoutMinutes` | 60 / 120 / 10 | a whole answer that isn't streamed / a streamed answer without a byte / any call at most |
| `Ai:Budget:Usd` / `Budget:Period` | 30 / `month` | the instance's budget in USD per calendar month (or `day`) in `TZ`; 0: none |
| `Ai:UserDailyUsd` | 2 | what one user may spend per day (0: no limit) |
| `Ai:RunsPerHour` / `RunsPerUser` | 60 / 2 | chat runs a user may start per hour / have at once |
| `Ai:MaxRounds` / `RunUsd` | 16 / 0.50 | model calls / USD per run; at either the run closes with a summary |
| `Ai:Lanes` / `QueueCapacity` | 4 / 32 | runs worked on at once / waiting for a lane (more: *The AI is busy*) |
| `Ai:ClientToolSeconds` | 60 | how long a run waits for the user's browser to answer its tools |
| `Ai:MaxClearance` | 1 | the highest confidentiality level whose fields a sample sends to a model (1 Normal, 2 Confidential, 3 Strictly confidential) |
| `Ai:DataCollection` | `deny` | OpenRouter's preference: `deny` excludes providers that store or train on prompts |
| `Ai:LogEntries` | 10000 | the request log keeps the newest |
| `Ai:ChatDays` | 180 | chats are deleted this many days after their last message |
| `Ai:MaxInputChars` | 24000 | the most characters a message to the apps' chat may have |

The compose variables of `.env` (`PGPM_DB_PASSWORD`, `PGPM_IMAGE`, `PGPM_IMAGE_TAG`, `PGPM_BIND_ADDRESS`, `PGPM_PORT`,
`PGPM_FILES_DIR`, `PGPM_BACKUP_DIR`, `PGPM_BACKUP_KEEP`, `COMPOSE_PROJECT_NAME`) are described in
[deploy/.env.example](../deploy/.env.example).

## 6. Users, groups and rights

Administrators manage users, groups and rights. A user receives the highest level granted by their groups in each area.

| Area | Levels | Allows |
|---|---|---|
| Notes, Ideas, Leads, Projects, Maps | None → Create → Manage All | Create gives ownership of new objects. Manage All also grants Manage access to every object of the selected type. |
| Initiatives | None → Create → Triage → Manage All | Create allows submission through available forms. Triage adds status changes and conversion on initiatives the user can edit. Conversion needs Create on the target type. Manage All also grants Manage access to every initiative. |
| Persons | View < Edit | the directory: the Persons page with its list and filters, and a person's page (picking a person searches all persons without it) · also manual persons, and notes on persons |
| History | View | the History tab of the items one can read (and MCP's `get_history`) |
| Recent changes | View | the Dashboard's *Recent changes*: who changed which of the items and maps one can read in the last 14 days, never what (and MCP's `list_recent_changes`) |
| Configuration | Manage | statuses, assignment roles, report types, sections and fields, templates, initiative forms, map templates, shared saved views, configuration packages |
| Directory | Manage | the Microsoft integration page, running the directory sync |
| Mcp | Use < View < Manage | own tokens · the MCP log of everyone · switching off others' tokens |
| AuditLog | View | the audit log |
| System | View | the System page |
| AI | Use < View < Manage | chatting with the AI on apps one may edit, AI questions inside apps, one's own usage · also *Administration → AI*: the request log with what was sent and answered, the runs, spending, settings and models · also editing and testing the models, stopping other users' runs |
| Apps | Create | creating apps (the creator owns them); using and editing an app come from its sharing |
| Apps that write | Use < Create | opening and using apps that write – their proposals are applied with one's own access · also switching *Write* on for apps one manages, and changing the code of apps that write |

**Who has *History: View*.** Without it a user has no History tab, `GET /api/v1/history` answers `403 missing_right`,
and MCP doesn't offer `get_history`. Reading the item is unaffected, and so are the overview's *Created / Modified*
lines. A fresh installation seeds it for *Members* and *Innovation team*. The upgrade to 1.1 granted it to every
existing group with any *Create* right (Notes, Ideas, Leads, Projects or Maps), and to no other group: members of
*Viewers* or of groups without rights no longer see the History. Admins have it, as every right. Grant or take it away
per group under *Administration → Groups & Rights*.

**Who has *Recent changes: View*.** Nobody, until an admin grants it: neither a new installation nor the upgrade gives
it to any group (admins have it, as every right). Grant it per group under *Administration → Groups & Rights* to the
people who should see on their Dashboard who changed what they can read. It never shows more than they can read now:
items and maps shared with them (or reached through Default Share, Manage All, a direct share or a role), not map
templates, nothing in the Trash, and no change they couldn't see in the item's History – a hidden section's, a report
above their clearance. It names who and when, not what; with *History: View* too, a line's time opens the item's
History at the change. Their own changes are left out.

**Who has Initiatives.** The built-in groups give Viewers, Review board and Compliance Create, and Members and Innovation team Triage. The rights upgrade translates existing initiative Manage grants to Triage, including grants in older packages. Administrators can grant Manage All separately. Section restrictions and confidentiality clearance still apply.

**Default Share.** Under **Administration → Groups & Rights**, open a group and set its Default Share for each object type below its rights, then **Save**. Each row names how many existing objects it reaches, and the rule also applies to future objects from every creator. Items support Read, Report, Edit and Manage. Maps support Read, Edit and Manage. Apps call Read **Use**. Choose Off to remove the inherited grant. Group suggestions in creation dialogs are independently editable.

**Rights matrices.** Open the **Rights matrices** tab in Groups & Rights to inspect group membership or select an object type. Search either axis; select a cell to see its sources, each with a link to where it changes (the group's members, Default Share or rights, or the object's sharing). Object cells show the access this group contributes. A manager can open the object's Share dialog to see an individual's combined access across all sources.

Everyone lands on the *Dashboard* after signing in, whatever their rights.

**Who has *Persons: View*.** Nobody gets it automatically: not on a fresh installation, not on the upgrade. Admins have
it, as every right, and *Persons: Edit* includes it. Without it a user has no *Persons* in the drawer, `/persons` and
a person's page lead to the *Dashboard*, the global search offers no persons, and the people on their items, milestones
and maps show as plain names; `GET /api/v1/persons` answers `403 missing_right`. Picking a person or a new owner still
searches the whole directory (from two characters, at most 30 hits), so everyone can assign anyone. Grant it per group
under *Administration → Groups & Rights* to the groups that should browse the directory, e.g. *Members*.

**Who has *AI*, *Apps* and *Apps that write*.** Nobody gets them automatically: not on a fresh installation, not on the
upgrade, not from a package. Admins have them, as every right. Give *Apps: Create* to the groups that should build apps
(an app shared with someone needs no right to use). *AI: Use* lets its holders spend the AI budget (section 11); *AI:
View* shows other users' requests with what was sent, so give it to those who run or audit the AI only. *Apps that
write: Use* to the users who may apply what apps propose; *Apps that write: Create* to few: it decides which apps may
propose changes and who changes their code. Without *Apps that write: Use* an app that writes is listed with a lock and
doesn't run.

**Managing users.** *Administration → Users* (admins): add local users (a temporary password is shown once, valid for
7 days, changed at the first sign-in), deactivate, reset passwords and 2FA, set the admin flag, link a Microsoft
account. A user's groups show as chips; *Add group* searches them, and groups an Entra app role manages are locked.

**Groups at scale.** *Administration → Groups & Rights* (admins) is searched (name, description, app role), sorted
(name, members, clearance, created) and paged on the server, with the columns *Members*, *Rights*, *Microsoft app
role*, *Preselect* and *Clearance*. A group's page has:
- *Name*, *Description*, *Entra app role* (section 3) and the rights (a level per area);
- **Suggest this group when members create items**: new items of the group's members are shared with it at *Edit*, unless the member set a
  default sharing of their own or a template says otherwise (section 7);
- **Clearance**: the highest confidentiality level its members see (section 7);
- *Members (n)*: searched and paged; *Add members (search)* picks several users (name, username or e-mail) and adds
  them at once; **Paste a list…** takes usernames or e-mail addresses, one per line (a list copied from Outlook,
  `Name <address>; …`, works too; at most 1,000), shows whom it found and *Not found:* for the rest, and adds them;
  each member is removed on their own. A group an app role manages can't be changed by hand;
- **Shared with**: the items the group is shared with – projects first, the other types in the choice above the list,
  each with how many –, each with its key and title (a link to it), status and the group's access (*Read*, *Report*,
  *Edit*, *Manage*); searched by key (`P-12`) or title from six on, 25 a page; items in the Trash aren't listed. Shares
  are changed on the item, with its *Share* dialog. Deleting the group says what it is shared with: those shares end.

Rights changes take effect at once, without a sync reset; membership and clearance changes reset the devices of the
users whose view changes. The pickers in the app search the groups by name, so thousands of groups stay usable (tested
with 2,000 groups and 10,000 users). On the server:

```sh
./add-user.sh ana --groups Members --display-name "Ana Example"
./list-users.sh
./reset-password.sh ana              # also lifts a lockout; --unlock-only only that
./reset-totp.sh ana                  # a lost authenticator (there are no recovery codes)
docker compose exec pgpm pgpm users set-admin ana on
docker compose exec pgpm pgpm groups list
```

The last active admin can't be removed or deactivated. Five failed sign-ins lock an account for 5 minutes (doubling up
to 60). Every change to users, groups, rights and clearances is in the audit log.

## 7. Sharing model

- Items and maps can be shared with groups or individual accounts. Both support Read, Edit and Manage. Items also support Report. Group Default Share rules and Manage All apply across the selected type.
- **Owner** and **admins** always have Manage. Manage allows sharing changes, ownership transfer, deletion and restoration. Edit allows content changes. Report allows reporting and filling requested sections. Each account receives the highest of its direct, group, role and type-wide grants. MCP tokens keep their own access ceiling.
- Milestones, attachments, assignments, links, field values, status reports and form requests follow their item; map
  layers and elements follow their map. Placing an item on a map needs *read* on the item; the card shows only what
  the viewer may see. A person card makes that person visible to the map's readers.
- **Sections** of ideas, projects and initiatives may be limited to groups (*Sections & Fields → access*: *View* or
  *Edit* per group, e.g. the review-board decision) and have a **confidentiality level** (below). Both must let a user
  in. Enforced on the server, in the History and in MCP; what a user may not see never reaches their device.
- **Creation suggestions.** The dialog uses a project template's default shares first, then the creator's personal default, then the creator's groups flagged as suggestions at Edit. The creator can change these explicit shares. Locked Default Share rules apply independently.
- **Initiatives** are shared as their form's *Goes to* says, whatever the device sends: the server adds the form's
  shares and forces the form's default status at submission. The submitter owns the initiative (*manage*): they edit
  it, may share it further afterwards and delete it. Its status and its conversion need *Initiatives: Triage* besides
  *edit*. A conversion carries the initiative's explicit group shares and persons with their roles to the new item – the *Submitter*
  too, so the submitter keeps *report* access to what their initiative became.
- Online managers can use **Share → People with access** to see the count, search for an account and inspect its grants, roles on the item among them.
- Losing access removes the data from that user's devices live (evictions); gaining access delivers it.
- Admins see everything. Manage All grants visibility across its type. *History: View* shows the History of readable
  items only. Other settings also control access, including a section's groups and level (*Configuration: Manage*), a group's
  clearance (admins) and what an assignment role grants (*Configuration: Manage*, below). Give *Configuration: Manage*
  only to people you trust with that.

**Confidentiality levels.** Every section has a level, every group a clearance:

| Level | Seen by |
|---|---|
| *Normal* (default) | everyone the section's groups let in |
| *Confidential* | members of a group cleared for *Confidential* or *Strictly confidential* |
| *Strictly confidential* | members of a group cleared for *Strictly confidential* |

- Set a section's level under *Administration → Sections & Fields → <section> → Edit → Confidentiality*
  (*Configuration: Manage*), a group's under *Groups & Rights → <group> → Clearance* (admins). A user's clearance is the
  highest of their groups' (no group: *Normal*); admins are cleared for everything; an MCP token reads with its user's
  clearance.
- A level covers the section, its fields, their values and comments, and the images pasted into its Markdown fields
  (they belong to the section). Status reports carry a level of their own. Not covered: the item's title, status,
  status line, description, milestones, persons and attachments – also files attached from a field's editor (only
  pasted images follow the section). Whole items are hidden by sharing.
- Nothing of a section above a user's clearance reaches their device (rows, file cache, outbox), and they can't tell
  it exists: no tag, no empty score, no History line, no "… is editing". Cleared users see a *Confidential* or
  *Strictly confidential* tag on the section and work with it offline as with any other.
- So that nothing gives it away, PGPM refuses: a score with inputs from a section of a higher level than its own (400;
  raising a section's level, or lowering one whose scores use higher fields, or moving such a field, is a 409
  `score_inputs_above_level` that names the scores); and matrix maps on fields above *Normal* (raising the level of a
  section a matrix uses is a 409 `used_by_matrix` that names the maps). The section dialog shows both.
- **A change resets devices.** A section's level or a group's clearance changed: the devices of the users whose view
  changes push their pending changes, wipe their copy and load everything again (with 10,000 items a few seconds). A
  pending change to a field that became hidden is refused and undone with a notice. Audited as
  `section.level_changed` and `group.clearance_changed`. The browser's own HTTP cache may still hold an image
  downloaded before (PGPM no longer shows it; [security review](06-security-review.md) S-27): lower clearances before
  confidential content is added, not after.
- A configuration manager sees in *Sections & Fields* only the sections their own clearance allows.
- The MCP log (*MCP: View*) shows a call made with a higher clearance than the viewer's without its arguments, result
  and changes.

**Assignment roles.** *Administration → Statuses → Assignment roles* (*Configuration: Manage*): *Name*,
*Description*, *Order*, and
- **Grants access** – *None* (default), *Read*, *Report*, *Edit* or *Manage*: a person assigned to an item with this
  role gets this access to it, once their person is linked to a user (a directory person at their first Microsoft
  sign-in; until then the persons panel says *No account yet: access at first sign-in*). Only assignments on the item
  count, not on its milestones; maps have no roles. Who may assign: a role granting *read* or *report* needs *edit* on
  the item, one granting *edit* or *manage* needs *manage* – also to change or remove it. MCP write tokens never add,
  change or remove an assignment whose role grants access.
- **Receives requests**: a section's ⋯ menu offers *Request from \<role\>…* when a person with this role is on the item
  (form requests, user guide section 15). The person asked needs at least *report* access, so it suits roles granting
  *report* or more, or *None* where shares give the access; configuration packages refuse it on a role granting only
  *read*.

Changing what a role grants resets the devices of everyone holding it (audited with the old and new level), and so
does deleting a granting role. A role a person holds on many items is a powerful switch: raising it gives every holder
the new access on every one of those items, without anyone who manages them agreeing. Free-text roles (*Other: …*) never
grant anything. The upgrade linked existing assignments to the configured role of the same name (ignoring case); every
role then granted *None*, so nobody's access changed.

**Setting up project owners, step by step.** Project owners are internal staff who see only their projects, and only
parts of them, report on them, fill out their milestones and what is asked of them, and edit nothing else.
1. **Group.** *Groups & Rights → New group*, e.g. *Project owners*, with no rights (no *Create*, so they land on *My
   work*; add *History: View* only if they should see the History, *MCP: Use* if they may use an assistant).
   Clearance *Normal*. Bind it to an Entra app role (e.g. `PGPM.PROJECT_OWNERS`, section 3) or add the members. Keep
   project owners out of groups that projects are shared with, such as *Members*.
2. **Clearances.** Give the staff groups (e.g. *Members*, *Innovation team*) the clearance *Confidential*, the board
   *Strictly confidential* where needed.
3. **Sections.** Set the sections only staff should see to *Confidential* (*Sections & Fields*), and those for the
   board to *Strictly confidential*. Mind the score and matrix rules above.
4. **Role.** *Statuses → Assignment roles → Project owner*: *Grants access* = *Report*, *Receives requests* on. `core`
   1.4.0 brings it so; import it on an existing installation (section 8).
5. **Assignment.** On each project: *Persons → Assign person* → the owner (the picker finds the whole directory online)
   → role *Project owner* → *Assign*. It needs *edit* on the project. A person without an account gets the access at
   their first sign-in.
6. **Check.** The project's *Share* dialog lists them under *People with access*, with the role as a source. Signed in, they land on the *Dashboard*,
   see the project read-only with *Read and report* in its header, its sections up to *Normal*, the *Reports* tab with
   *New report*, and the sections requested from them. On the Milestones tab they set a milestone's status and tick
   the Definition of Done with notes (not a gate's status or decision, nothing of the plan); *Report on this project*
   on the Overview and *Report on this milestone* do the same through a report (user guide sections 6 and 14); their
   sidebar shows *Dashboard, Projects, Reports, Persons* (and *Initiatives* if their group may
   submit).

**Setting up initiatives, step by step.** Users submit initiatives with a form; the groups the form goes to triage them,
set their status and convert them into an idea, a project or a note (user guide section 16).
1. **Rights.** Check *Initiatives* per group (section 6): *Create* for those who submit, *Triage* for the triage team.
2. **Statuses.** *Statuses* → *Initiatives*: `core` brings *Submitted* (default, max. 14 days: lists mark initiatives
   waiting longer), *In review*, *Accepted* (*Set on conversion*), *Declined* and *Duplicate*.
3. **Sections.** A form can only ask fields of sections that apply to initiatives (*Sections & Fields → \<section\> →
   Edit → Applies to: Initiatives*), are *Normal* and have no groups for viewing or editing – so a form never asks for,
   or shows, more than every submitter may see. A section *Default for new* initiatives is added to each of them, as
   `innovation-ai`'s *Triage*, which only *Innovation team* edits.
4. **The form.** *Administration → Initiative forms* (*Configuration: Manage*, online) → **New form**, or click a form:
   - *Form*: **Name**; **Intro** (Markdown, up to 2,000 characters, shown at the top of the form with a preview; the
     chooser shows its first line); **Title label** and **Description label** (empty: *Title*, *Description*); **The
     description is required**; **Attachments allowed**; **Status of new initiatives**.
   - **Available to**: no group – everyone with *Initiatives: Create* may use it; or chosen groups – only their members
     with the right see it. Admins may use every form.
   - **Goes to**: the groups every initiative of the form is shared with, each at *Read*, *Report*, *Edit* or *Manage*;
     at least one with *Edit* or *Manage* (*someone triages*). The submitter sees them as *Goes to:* and can't change
     them at submission.
   - **Fields**: **Add a field…** offers only the fields that fit (step 3; no scores, nothing your own clearance hides).
     Each is **Asked**, **Required** or **Preset** – set to its *Preset value* without asking (not for person fields),
     e.g. *Source of the idea* = *Initiative form*. The arrows order them; the form shows them under their sections'
     names, with the fields' own labels and help texts. Without fields it asks for the title and the description only.
   - **Create form** or **Save**. Changes apply to new initiatives; the editor says how many were submitted with it.
5. **Order, switch off, copy.** The list orders the forms (arrows) and counts their initiatives. Each row's **Enabled**
   switch (and *Offered for new initiatives* in the editor) takes a form out of use – its initiatives keep it, the row
   stays, dimmed and tagged *Disabled* – and offers it again after checking it once more (its fields still fit, its
   default status is live, no enabled form has its name; else 409 `initiative_form_unfit` or `duplicate_name`, and the
   switch goes back). **⋯** → **Duplicate** makes a disabled *Copy of …* with its fields, *Goes to* and *Available to*,
   and opens it: a second form for another audience without starting over. Only a form without initiatives can be
   deleted (**Delete…**).
6. **Check.** As a submitter: **Submit an initiative** in the top bar opens the form (with several, the chooser),
   *Goes to:* names the right groups. The triage team finds the initiative under *Initiatives* – with `innovation-ai`
   in the view *Initiatives to triage* – sets its status and converts it with **Convert…**.

A change that would break a form is refused, naming the forms (409 `used_by_initiative_form`): raising the level of a
section a form asks from, giving it groups (view or edit), taking *Initiatives* out of its *Applies to*, or moving a
field a form asks to a section that doesn't fit. The section and field dialogs of *Sections & Fields* show it
(*Initiative forms ask for its fields: AI use case proposal. …*); take the fields out of those forms first. Archived
forms count too. A deleted group leaves the forms' *Goes to* and *Available to*; a form whose last *Available to* group
went is archived rather than opened to everyone. Against floods, `Initiatives:MaxPerUserPerDay` caps the initiatives a
user submits within 24 hours (section 5).

## 8. Configuration packages

**Configured in the UI** (*Configuration: Manage*, online), besides statuses, sections, initiative forms (section 7)
and map templates:
- **Project templates** – *Administration → Project Templates*: **New template**, or click one, for its statuses,
  sections, field defaults, default shares and milestones and gates (a row's copy button duplicates one). Each row's
  **Enabled** switch (and *Offered for new projects* in the editor) decides whether *New project*, the convert dialog
  and MCP offer it; a disabled template stays in the list, dimmed and tagged, and its projects keep it. **⋯** →
  **Duplicate** (or *Duplicate* in the editor) copies a template with everything below it – also the defaults of
  sections you can't see – as a disabled *Copy of …* and opens it: rename it, change it, then switch it on. Templates
  aren't deleted; switch off the ones you no longer want.
- **Copies elsewhere** – *Sections & Fields → <field> → ⋯ → Duplicate…* opens a new field with everything of it but the
  key (a free `<key>_2` is suggested; keys can't change later); *Report types → ⋯ → Duplicate…* the same for a type
  (not *Suggested for milestone reports*); *Maps → Templates → ⋯ → Duplicate…* copies a map template as a template.
- **Report types** – *Administration → Statuses → Report types*: **New type** with *Name*, *Description* (the help in
  the type picker), *Colour*, *Icon* (a PrimeIcons name), the item types it applies to (*Ideas*, *Leads*,
  *Projects*), **Needs attention** (highlighted, counted and filterable: delays, risks, blockers) and a *Template for
  the long description* (Markdown headings a new report starts with). The arrows order them. A type with reports can
  only be archived (its reports keep it, new ones can't pick it); an unused one can be deleted. `core` brings 15 types
  (*Progress update*, *Milestone reached*, *Delay*, *Risk identified*, *Blocker – help needed*, *Scope change*,
  *Budget or cost change*, *Staffing change*, *Decision needed*, *External change*, *Quality problem or incident*,
  *Stakeholder feedback*, *Customer contact*, *Lessons learned*, *Closing report*), `innovation-ai` *Experiment
  result*. Without types nobody can write a report. **Suggested for milestone reports** (a type for projects, one type
  at most; ticking it on another takes it over): a new report on a project gets this type when the reporter ticks a
  milestone, or opens *Report on this milestone*. `core` sets it on *Milestone reached*; the list tags it *For milestone
  reports*.
- **Set on conversion** – *Statuses* → a status of ideas, leads or initiatives (one per type; switching it on for
  another takes it over; not on an archived one): a converted item moves to it. `core` sets it on *Selected*, *Won* and
  *Accepted*; the list tags it. It replaces 1.0's lookup by name: without one, a converted idea keeps its status.
- **Assignment roles** – *Statuses → Assignment roles*, with *Grants access* and *Receives requests* (section 7).
- **Field comments** – *Sections & Fields → <field> → Edit → Allow a comment* (any type but scores), with an optional
  *Comment placeholder* (up to 100 characters, e.g. *Why this rating?*). The field list tags such fields *Comment*.
  Comments are off for every field until you switch them on, those of the built-in packages included. Switching it off
  later keeps the comments, hidden; switching it on again shows them.
- **Section levels** – *Sections & Fields → <section> → Edit → Confidentiality* (section 7).

Statuses, sections, fields, scores, templates with milestones and gates, groups, roles, report types, saved views, map
templates and matrix presets travel as **configuration packages** (JSON, format in
[doc 03 §17](03-implementation-reference.md), schema `spec/config-package.schema.json`). Since 1.1 they also carry a
field's `allowComment` and `commentPlaceholder`, a section's `level`, a group's `clearance` and
`preselectForNewItems`, a role's `grants` and `receivesRequests`, `reportTypes`, template default shares at *report*,
saved views with the new list columns (status line, comments, last report), a report type's `forMilestones`, a
status's `onConvert`, initiative statuses and sections, and `initiativeForms` (name, intro, labels, attachments,
default status, fields with their mode and preset value, `goesTo`, `availableTo`; both checkers apply the server's
rules for a form's fields). *Administration → Configuration packages* (*Configuration: Manage*; a package that creates
or changes groups needs an admin):

1. **Upload package…** (a `.pgpm.json` file) or pick a built-in package, then **Dry run**: every entity as *create*,
   *update*, *unchanged* or *conflict* (changed here since its import), with the differences.
2. Choose which conflicts to **overwrite** (local edits win otherwise), then **Apply**: one transaction; every device
   receives the result live. An import that changes a level, a clearance or what a role grants resets the users whose
   view changes, as the administration pages do.
3. **Export** writes the current configuration – everything, or what one package brought – as a package, for another
   installation or for review.

Re-importing an unchanged package changes nothing. Entities keep their key (`status:idea.assessed`) when edited in the
UI, so a later import updates instead of duplicating. A template or form you disabled stays disabled when a package
updates it; a duplicate has no key, so imports never touch it, and the export names it after itself (disabled templates
and forms aren't exported). `tools/check-packages.py` validates a package file offline.

**The built-in packages of 1.1** are `core` 1.5.0 and `innovation-ai` 1.3.0 (section 2). A new installation imports
them at its first start. An existing one doesn't: the list shows *1.5.0 available* next to a package imported in an
older version. To take them over, as an admin (both change groups): **Dry run** of *Core*, check the differences,
**Apply**; then the same for *Innovation – AI use cases*. They bring:
- `core`: *Members* with *History: View*, *Initiatives: Triage* and *Suggest this group when members create items* (so members' new items
  are shared with Members at *Edit* again); *Viewers* with *Initiatives: Create*; the roles *Project owner* and
  *Submitter* (*report*, receive requests); the 15 report types, *Milestone reached* suggested for milestone reports;
  the initiative statuses, *Set on conversion* on *Selected*, *Won* and *Accepted*; the form *General initiative*
  (title, description and attachments, going to *Members* at *Edit*). The statuses, the role and the form the upgrade
  created are adopted by name and show as *unchanged*.
- `innovation-ai`: *Innovation team* with *History: View*, *Suggest this group when members create items* and *Initiatives: Triage*,
  *Review board* and *Compliance* with *Initiatives: Create*; the report type *Experiment result*; *Initiatives* in
  the *Applies to* of *Use case profile*, *Value* and *Risk & responsibility*; the option *Initiative form* of *Source
  of the idea*; the section *Triage* (*Triage outcome*, *Triage feedback*; default for initiatives, editable by
  *Innovation team* only); the form *AI use case proposal* (after [doc 04](04-innovation-methodology.md): eleven
  fields of the three sections, *Addressed problem* required, *Source of the idea* preset to *Initiative form*; going
  to *Innovation team* at *Edit* and *Review board* at *Read*); the shared view *Initiatives to triage*.

Entities you changed since their import are *conflicts*: keep your version unless you want the package's. If you
don't want *Members* preselected, leave the flag off afterwards. A form's fields must fit when the import writes it:
if you keep your own version of *Use case profile*, *Value* or *Risk & responsibility*, which then doesn't apply to
initiatives, the import of `innovation-ai` fails with 400 `invalid_package` naming the field and section (the dry run
can't tell beforehand). Overwrite those sections, or add *Initiatives* to their *Applies to* first.

## 9. Backup, restore, update

**Where uploaded files live** (doc 21 §5.1): each file's metadata is a row of the `files` table in PostgreSQL (name,
type, size, SHA-256, a small WebP thumbnail, whose item or map it is); its bytes are a plain file on the host below
`PGPM_FILES_DIR` (in the container `/var/lib/pgpm/files`), as `yyyy/MM/{id}-{name}.{ext}`, written once and never
changed; files with the same bytes share one. Uploads arrive in 4 MiB chunks into `.tmp/` and are checked (size,
SHA-256, blocked types; images by their bytes, without metadata) before they are moved into place. Limits: attachments
and files on maps 25 MB, images 2 MB (made smaller in the browser), map videos 500 MB. The hourly clean-up removes
stale uploads and bytes no row names; *Administration → System* shows the folder's size, free space and the file
check. Browsers keep downloaded bytes in IndexedDB (200 MB, the oldest first out). A PDF on a map also has a picture of
a page, made by the browser – a map image like any other.

All in `deploy/` ([deploy/README.md](../deploy/README.md) has the details):

- `./backup.sh [--keep 14]` writes one archive `backups/pgpm-<date>-<time>.tar`: a consistent `pg_dump` of the database,
  the Data Protection key ring, the attachments, a manifest and SHA-256 checksums. Run it from cron daily
  (`30 3 * * * /srv/pgpm/deploy/backup.sh --quiet --keep 14 >>/srv/pgpm/deploy/logs/backup.log 2>&1`) and copy the
  archives off the host. `.env` is not in it: keep a copy elsewhere.
- `./restore.sh <archive>` verifies the archive (checksums, dump, tar files), asks, stops PGPM, replaces database, key
  ring and files (`--force` when the files folder isn't empty), and starts PGPM. Into a new host: `./init.sh` first.
  Every browser then starts over: it sends its pending changes, drops its copy and loads everything again.
  `--verify-only` checks an archive without changing anything.
- `./update.sh [--tag v1.0.1]` pulls the release, takes a backup, recreates the containers, waits for `/healthz` and
  shows the old and new release. Browsers notice the new release over the live channel and offer the update. Going
  back after a migration: the old `PGPM_IMAGE_TAG` in `.env`, then `./restore.sh --force` with the update's archive.

**Videos and storage.** Map videos (up to `Files:MaxVideoBytes`, 500 MiB each) are stored in the files folder like
attachments, so they grow it – and every backup archive – quickly. Plan the disk, watch *Administration → System*
(stored file bytes, free disk), and lower `Files:MaxVideoBytes` if needed. Uploads still count against
`Files:UploadsPerHour` and keep `Files:MinFreeMb` free. Videos are never stored on the devices (only their posters).

**Upgrading from 1.0 to 1.1.** The image is published on GitHub's container registry: where `.env` names
`PGPM_IMAGE=uisach/pgpm` or `deploy/` is still 1.0's, set `PGPM_IMAGE=ghcr.io/muqiuq/pgpm` in `.env` first.
`./update.sh --tag v1.1.11` takes the backup and starts the new release, which migrates the database at its start. The
migrations:
- add field comments, the status line, person and video map elements, the group flag *Suggest this group when members create items* (off
  everywhere), `change_log.batch_id`, `person_refs`, levels and clearances (all *Normal*), the *report* level,
  `assignment_roles.grants` (*None*) and `receives_requests` (off), form requests, report types and status reports
  (with the milestones and criteria a report completes, and a report type's *Suggested for milestone reports*, off),
  initiatives (the item type, its statuses, *Initiatives* in sections' *Applies to*, the initiative forms) and a
  status's *Set on conversion*;
- grant **History: View** to every group with any *Create* right (no audit entry; deleted groups included), and to no
  other (section 6);
- link existing **assignments to the configured role** of the same name (`role_id`, ignoring case and surrounding
  spaces); every role grants *None*, so nobody's access changes;
- grant **Initiatives: Create** to every group, and **Initiatives: Triage** to *Members* and *Innovation team* (by
  their package keys), so everyone may submit (section 6);
- seed what initiatives need, as `core` 1.4.0 has it: the five initiative statuses (unless there are some), the role
  *Submitter* (unless a role of that name exists; free-text assignments named so stay text) and, when *Members*
  exists and there is no form yet, the form **General initiative** going to *Members* at *Edit* – without *Members*,
  make a form yourself (section 7);
- set **Set on conversion** on the idea status *Selected*, the lead status *Won* and the initiative status *Accepted*
  (by `core`'s key, else by name), which 1.0 looked up by name;
- **backfill `files.section_id`**: an image pasted into Markdown fields of one section only, and shown neither in the
  item's description nor in a milestone, now belongs to that section; the users who can't see such a section (by its
  groups) get a sync reset, because their devices hold the image's row;
- **backfill `person_refs`** from assignments, person fields, map cards, owners and the users who created, changed or
  decided things. Each device then drops the persons it doesn't need at its first reconcile, the first time it is
  online: no reset, no new first sync.
- re-send the groups an Entra app role manages, the assignments that got a role and the images that got a section, so
  devices receive them with the new columns;
- add the instance's settings (`app_settings`: the Dashboard's boxes, the logo and its second line – empty until you
  set them, section 2), the reviews of status reports – every existing report is marked **reviewed**, with what it
  completed as accepted, so no project starts with a pile to review – and icons and files on maps;
- rename every group's **Initiatives: Manage** to **Initiatives: Triage** and add *Manage All*, *Default Share* (off
  everywhere) and direct shares to single users (1.1.6, `ObjectAccess`): nobody's access changes;
- add the right *Recent changes: View* and an index for it (1.1.7, `RecentChanges`): no group gets the right;
- add an app's mode (*run* or *live*, every existing app *run*) to apps and their versions (1.1.8, `LiveApps`), and an
  app's own storage, `app_records` (1.1.8, `AppRecords`, empty): nothing changes for existing apps;
- add comments (1.1.11, `Comments`, with a level on `person_refs`: the authors of confidential reports get theirs), the
  traffic light (`TrafficLight`, empty, on for projects, ideas, leads and initiatives), flags on maps (`MapFlags`),
  items below items (`ItemParents`: the access views take a root's grants to the items below it), tasks (`Tasks`:
  *Tasks: Create* for every group that may create notes, ideas, leads or projects, the role *Assignee*) and meeting
  notes (`MeetingNotes`: *Meeting notes: Create* for the same groups, the role *Attendee*): nobody's access to existing
  items changes.

The browsers upgrade their local database by themselves. After the update, as an admin:
1. Import `core` 1.5.0 and `innovation-ai` 1.3.0 (section 8), or set *Suggest this group when members create items* on the groups you want –
   the creator can also choose explicit group shares. `core` flags *Milestone reached* as
   suggested for milestone reports; `innovation-ai` brings the form *AI use case proposal* and *Triage*.
2. Check who has *History: View* and *Initiatives* (section 6): every group may submit now; take it away where that
   isn't wanted.
3. Look at the form *General initiative* under *Administration → Initiative forms*: its intro, where it goes, who may
   use it (section 7).
4. If you use levels: clearances for the groups, levels for the sections, then the project owners (section 7).
5. Write the Dashboard's welcome box and set your logo (*Administration → Settings*, section 2). For video links from
   Stream/SharePoint, `Maps:VideoSites`; for nginx, `proxy_buffering off` on `/api/v1/files/`
   (section 1); room on the disk for videos.
6. Tell the users: the red "not synced" note, the History right, the new default sharing, that offline they can only
   assign persons already on their device, and what changes on their screens: the sidebar shows only the entries that
   hold something for them, the item's *Share* button only shows with *manage*, *Report on* buttons let project owners
   complete milestones, **Submit an initiative** is in the top bar, and the installed app's shortcuts are the *Dashboard*,
   *Submit an initiative* and *Maps* (instead of *New note* and *New idea*).

Going back to 1.0 needs the update's archive, as above: 1.0 refuses the migrated database.

## 10. MCP for AI assistants

PGPM is an MCP server (Streamable HTTP, stateless) at **`<PublicUrl>/mcp`**. It is on by default (`Mcp__Enabled`); each
user switches on their own tokens under user menu → **Security** → *MCP tokens* (right *Mcp: Use*, part of
*Members*):

- a **read token** (`pgpm_ro_…`): reading; lasts `Mcp:ReadDaysAfterOnline` (7) days after the user was last online;
- a **write token** (`pgpm_rw_…`): also creating and updating within the user's rights, capped at *edit* (no deletes,
  sharing, owner changes or administration); needs 2FA or a linked Microsoft account; lasts `Mcp:WriteHours` (12).

The value is shown once. A changed password or 2FA, or signing out everywhere, switches both off. The assistant sends
`Authorization: Bearer <token>`; browser cookies never authenticate `/mcp`, and a request with a foreign `Origin` is
refused. Every call is logged; three refused calls in 24 hours block the token.

**Client examples** (replace the address; keep tokens out of shared files and repositories):

Claude Code (command line, stored in the user's configuration):

```sh
claude mcp add --transport http pgpm https://pgpm.example.com/mcp --header "Authorization: Bearer pgpm_ro_…"
```

Claude Code project file `.mcp.json` (the token from an environment variable, so the file can be shared):

```json
{
  "mcpServers": {
    "pgpm": {
      "type": "http",
      "url": "https://pgpm.example.com/mcp",
      "headers": { "Authorization": "Bearer ${PGPM_MCP_TOKEN}" }
    }
  }
}
```

Clients that take remote servers with headers in their configuration (Cursor, VS Code under `servers`, and Claude
Desktop versions that support it) use the same form as above – the token card in PGPM shows it ready to copy. For a
client that only starts local (stdio) servers, such as older Claude Desktop versions (`claude_desktop_config.json`),
bridge with `mcp-remote` (needs Node.js on that computer):

```json
{
  "mcpServers": {
    "pgpm": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://pgpm.example.com/mcp", "--header", "Authorization:${PGPM_AUTH}"],
      "env": { "PGPM_AUTH": "Bearer pgpm_ro_…" }
    }
  }
}
```

**Since doc 21: `review_report`** (31 tools): marks a status report reviewed with edit access to its item and applies the
milestones and criteria it accepts – by default those the report says are done; `create_report`'s `completes` and `meets`
wait for that review, and `list_reports` filters `review` (`to_review`, `reviewed`).

**Since 1.1.7: recent changes** (36 tools): `list_recent_changes` lists the Dashboard's *Recent changes* as text – which
items and maps the user can read others changed in the last 14 days, who and when, never what. It needs *Recent changes:
View*; both tokens' caps include it.

**Since doc 25: apps** (35 tools): `list_apps` and `get_app` (the code with line numbers, the version, datasets and
flags) read the apps the user may use; with the write token `edit_app_code` (string replacements) and `write_app_code`
(the whole code) change the apps the user may edit, given the version the assistant read. Each change is a version of
the app and audited (`mcp.app_changed`). A token never carries *AI*, *Apps* or *Apps that write*: an assistant creates
no app, sets no flag and never changes the code of an app that writes.

**Administration → MCP** (*Mcp: View*): *Status* (enabled, limits, tokens on), *Tokens* (*Switch off…* with a reason,
*Revoke all…* with *Mcp: Manage*), *Log* (every call with its arguments redacted, the result, the audit entries and the
item history it caused), *Tools* (the catalogue). Changes through MCP go through the same validation and access checks
as the browser's, appear live, and carry the source *mcp* in History and the audit log.

**What 1.1 changes for MCP.** 30 tools (21 in 1.0). New: `get_history` (needs *History: View*; both tokens' caps include
it), `add_person_to_map`, `list_reports` and `create_report` (a level up to the user's clearance; on a project it also
completes milestones and meets criteria by title, as the report editor does), `list_requests` (read token too),
`create_request` and `submit_request`, `create_initiative` (needs *Initiatives: Create* and a form available to the
user; the form's fields only, its required ones given; it assigns no *Submitter*, the user owns the initiative anyway)
and `convert_item` (an idea or a lead into a project, an initiative into an idea, a project or a note, with the target's
*Create* right and, for an initiative, *Initiatives: Triage*; `convert_to_project` stays as its alias). The write
token's ceiling includes *Initiatives: Triage*, so an assistant can triage with `update_item` (an initiative's status).
`get_item`, `search_items`, `update_item` and the create tools know the status line (`statusLine`) and field comments
(`field_comments`); `get_item` also lists the latest reports and a section's open requests; `list_config include=groups`
returns at most 100 groups, searched with `groupQuery`, and says `groupsTruncated` when there are more;
`include=initiativeForms` lists the forms available to the user, and statuses show `onConvert`. A token reads with its
user's clearance, every level included. Write tokens may assign roles that grant nothing; adding, changing or removing
an assignment whose role grants access is refused (`access_change_not_allowed`), like sharing. In the log, a call made
with a higher clearance than the viewer's shows without its arguments, result and changes.

## 11. The AI and apps

**Apps** are small programs in JavaScript that show a user's data as KPIs, charts, tables and buttons; they run in each
viewer's browser, on the viewer's data, in a sandbox, and propose changes only (user guide section 20, design:
[doc 25](25-apps.md)). Apps work without the AI, written by hand. **The AI** writes and changes them in a chat, and apps
with the *AI* flag may ask it questions. PGPM calls the models of a provider you configure – OpenRouter by default, or any
OpenAI-compatible server – and logs every call.

**Live apps** ([doc 30](30-live-apps.md)) stay open while they are shown: timers, answers streamed as they are written,
confirmations. They need nothing to switch on. Browsers with JSPI – Chrome and Edge 137, Firefox 153, Safari 27 –
run them at full speed; older ones (iPads and Macs before Safari 27, Firefox ESR before 153) in a compatibility engine,
about 1.5 times slower, which they fetch once after sign-in (2.3 MB, then offline too). A live app may write, download or
ask the AI only in a press, as every app; *Apps that write* still governs writing. Up to three live apps per tab may keep
running in the background while PGPM is open; none runs when no tab is.

**An app's storage** ([doc 29](29-app-storage.md)): apps keep JSON entries of their own, shared by all users of an app
or per user, in the synced table `app_records` (migration `AppRecords`). The limits are fixed: an entry 64 KB, an app's
shared entries 10,000 and 8 MB, a user's own entries in an app 2,000 and 2 MB, 50 collections – every device of every
user holds the shared entries of the apps they can use. **What the guard means for *Apps that write***: an app that reads
PGPM data (any dataset beyond the catalogue and *me*) may write shared entries only with its *Write* flag, for users with
*Apps that write: Use* – the same trust as for proposing changes, since shared entries are a way for what one user sees
to reach every user of the app. Apps that read nothing of PGPM (polls, checklists) need no right. Entries aren't in the
History; deleting an app takes them to the Trash with it. Admins don't see other users' own entries.

**Switching it on.** The AI is off until three things are there:

1. `Ai__Enabled=true` and a provider's key in `.env`, then `docker compose up -d`:

   ```sh
   Ai__Enabled=true
   Ai__ApiKey=sk-or-…                 # the provider "default": Ai__BaseUrl, OpenRouter unless set
   ```

2. a **model** under *Administration → AI → Models* (*AI: Manage*): *Add model*, then **Test**;
3. the **rights** (section 6): *AI: Use* for those who chat, *Apps: Create* for those who build apps.

*Administration → AI → Settings* lists what is missing as warnings (no model, a model naming a provider `.env` doesn't
have, OpenRouter without a key, no default model for a use).

**Several providers.** Besides the `default` one, `.env` names more, each any OpenAI-compatible server (a local one
too):

```sh
Ai__Providers__0__Id=local
Ai__Providers__0__Label=Ollama on gpu-1
Ai__Providers__0__Url=http://gpu-1:11434/v1
Ai__Providers__0__Key=
```

A bad URL, an id used twice, or a key over plain http to a host outside a private network stops the start with one
line. Keys stay in `.env`: PGPM never stores, logs or shows them (*Settings* says only whether one is set), follows no
redirect with one, and cuts it out of a provider's error.

**Models** (*AI → Models*). Each model names:

| Setting | Meaning |
|---|---|
| *Label*, *Provider*, *Model* | what users see; a provider id of `.env`; the provider's name of the model (`anthropic/claude-sonnet-4.5`) |
| *Family* | `anthropic`, `openai`, `google`, `deepseek`, `qwen`, `other`: a few lines of the prompt, and settings per family |
| *Thinking levels offered*, *Default level* | the levels offered (`none` … `xhigh`, sent as OpenRouter's `reasoning.effort`); none: no thinking parameter; the default is used when a user doesn't choose (*medium* where offered) |
| *Max tokens*, *Context tokens* | per answer, thinking included – generous: a reasoning model that spends it all on thinking answers nothing (the request ends *length*); the context size, for keeping long chats small |
| *Temperature* | empty for reasoning models (not sent); Gemini 3: 1.0 |
| *Streams its answers*, *Calls tools*, *Sees images*, *Cache breakpoints (Anthropic)*, *Zero data retention (OpenRouter)* | opt-in, as strict servers refuse what they don't know: the chat needs tools; images for models that see pictures; ZDR asks OpenRouter for providers that keep nothing |
| *Transport* | *Chat Completions* (every OpenAI-compatible server) or *Responses (OpenRouter)* |
| *Edit format* | *edit_code* (string replacement, every model) or *apply_patch* (OpenAI's patch format, only with *Responses*) |
| *Stronger model* | what the chat offers when a change keeps failing |
| *Used for*, *The default for* | `app.chat` (the chat), `app.ai` (questions inside apps); one default per use – choosing one takes it from another model |
| *On: offered to users*, *Order* | a model switched off is offered to nobody; the order of the lists |

**Test** sends one short question with one tool over the model's own transport and says whether it answered, called
the tool and showed its thinking, with its time, cost and the request it made. Model changes and tests are in the audit
log (`ai.model_*`).

**Budgets and limits** (section 5). The instance's budget (`Ai__Budget__Usd`, 30 per month by default) is checked
before every call; at 80, 90 and 100 % a warning is logged once, and once it is spent the chat and AI questions are
refused until the period ends. Per user: `Ai__UserDailyUsd` (2), `Ai__RunsPerHour` (60), `Ai__RunsPerUser` (2) at once.
Per run: `Ai__MaxRounds` (16) and `Ai__RunUsd` (0.50); a run at its cap closes with a summary. AI questions from apps:
only when a button is pressed, at most 10 per run and 120 per user and hour, on the user's day limit. *Settings* shows
the budget of the period, today and the last 30 days by purpose, model and user; each user sees their own day under
*Security → AI usage*.

**The request log** (*AI → Requests*, *AI: View*) has every call: purpose, user, model asked and answered, outcome,
time, tokens (reasoning, cache read and written), cost, and **Sent** and **Answered** in full – the code, the user's
words and what their browser sent of their data. Another user's request with a higher clearance than the viewer's shows
without them. The newest `Ai__LogEntries` (10,000) are kept. *AI → Runs* lists the chat's open and recent runs; *Stop*
(*AI: Manage*) ends one. Chats are their users' own and deleted `Ai__ChatDays` (180) after their last message.

**What is sent to a provider.** With every chat round: PGPM's prompt (rules, the app language's reference, example
apps), the user's words, the app's code, the configuration as the user sees it (types, statuses, field keys and
labels), and what the user's browser returns: a few rows of a dataset (at most 20, texts cut, the fields of sections
above `Ai__MaxClearance` and reports above it left out) and the app's screen as text. The screen text is what the app
draws: an app that shows a confidential field's values sends them (docs/06 S-59, S-60). With an app's AI questions:
whatever the app's code puts in its prompt. OpenRouter gets `Ai__DataCollection` (`deny`: no provider that stores or
trains on prompts) and, per model, zero data retention. Choose providers and models accordingly; for data that must not
leave the house, a provider in your own network.

**Before changing models or the prompt: the evals.** `tools/app-evals.sh` asks the chat ~40 tasks on a running PGPM
with a real model and grades each result as code; it costs money. The eval user needs *Apps: Create*, *Apps that
write: Create* and *AI: Use* and no two-factor; the instance the `core` and `innovation-ai` packages and a model for
`app.chat`:

```sh
EVAL_USER=eval EVAL_PASSWORD=… tools/app-evals.sh
EVAL_TASKS='^chart-' EVAL_MODEL='Claude (OpenRouter)' EVAL_EFFORT=high tools/app-evals.sh
EVAL_REPEAT=3 tools/app-evals.sh       # pass^3
```

The report goes to `PGPM.WebUI/evals/results/<time>/report.md`: the pass rate overall and by kind, rounds, failed
steps, cost, time and the share of the input from the cache. Compare a new model, a thinking level or a changed prompt
against the last report before offering it.

## 12. Monitoring

- **`GET /healthz`**: `200 ok` while the database answers, `503` otherwise; anonymous, for load balancers and uptime
  checks. The container's health check uses it.
- **`./info.sh --quiet`**: exit code 0 when the container runs and `/healthz` answers – for cron or a monitoring agent.
  `./info.sh` shows the release, health, database and files size, sync head, Microsoft and MCP state, backups and
  warnings (no `Proxy`, plain-HTTP `PublicUrl`, no recent backup, admins without 2FA, a files folder the app can't
  write).
- **`GET /api/v1/info`**: the release and what map videos may be (`{"name":"PGPM","version":"…","maps":{"videoSites":[…],
  "maxVideoBytes":524288000}}`), anonymous – the same the content security policy of every page says.
- **Administration → System** (*System: View*): the instance as PGPM sees it – release and uptime; database size,
  stored file bytes and free disk; the sync head and the tombstone horizon; live connections; the background tasks
  (last run, result, *overdue* when a task missed its interval); the Microsoft directory and MCP state; and every
  device with its user, app, last seen, how far behind it is, pending changes, open conflicts and whether it is live.
  *Reset…* on a device makes it push what it has, wipe its local data and load everything again (at once when it is
  live, else at its next sync); the audit log records it as `system.client_reset`. Use it for a device that is stuck
  or far behind. Release 1.1 adds the task *form request endings* (every ten minutes: it ends the requests whose person
  no longer qualifies after a Microsoft sign-in's app roles or a person's link changed), listed with the others.
- **Large instances** (thousands of items, hundreds of users, docs/34): the sync's answers are compressed by the app
  (no proxy setting needed); devices drop deleted rows 30 days after the deletion; set `Sync:TrashDays` (e.g. 180) so
  that the Trash doesn't grow for ever; the live channel waits a little longer between deliveries with many open
  connections (`Sync:Live:FeedDelayMs`).
- **Logs**: `docker compose logs -f pgpm` (console, rotated by Docker: 3 × 10 MB). The **audit log**
  (*Administration → Audit log*) has sign-ins, refusals and every administrative change.

## 13. Troubleshooting

**The sync indicator never shows live / changes arrive only after seconds.** The live channel can't connect, and PGPM
falls back to polling. Check the proxy: the WebSocket upgrade on `/api/v1/sync/live`, the idle timeout of 60 s or more,
and `PublicUrl`. With `PublicUrl` set, the channel accepts only that origin. A user who opens PGPM under another name
(an IP address, an old host name) gets 403 on the upgrade. Corporate proxies that break WebSockets have the same effect.
Users keep working, only more slowly.

**A user's device "starts over" (loads everything again).** That is a **sync reset**. The server asks for one when the
user's access may have changed in ways the device can't follow:

- group membership or the admin flag changed;
- section visibility changed: a section's groups or its confidentiality level, or a group's clearance (the users whose
  view changes);
- what an assignment role grants changed, or a granting role was deleted (its holders);
- a user's person was linked or unlinked (a Microsoft sign-in, the admin's link, the directory job);
- the upgrade to 1.1 gave embedded images their section (the users who can't see it, once);
- the device was offline past the tombstone horizon (`Sync:TombstoneDays`);
- the database was restored;
- the device's record is gone.

The device sends its pending changes first, then wipes its synced data and pulls everything. With many items this takes
a moment, and it is expected.

**Sync conflicts.** Two people changed the same field while one was offline. The sync indicator shows *conflicts*; the
user resolves them in the conflict dialog: *mine*, *theirs* or *edit*, per object or for all. Admins can't resolve them
for users. Each device reports its pending changes and open conflicts with every sync (the sync clients on the System
page).

**The top bar shows a red "… not synced" note.** The user's changes wait on their device and don't get through:
*Offline*, *Sign in to sync* (session ended), or *Not syncing* (the server answered a sync with an error, or didn't
answer within 5 s while the live channel looked open – a broken proxy or a captive portal). The changes are safe on the
device as long as the user doesn't sign out, flush the cache or clear the browser's data. Check `/healthz`, the proxy
and the logs; once requests get through, the note goes and the user sees *… changes synced*.

**A user has no History tab.** None of their groups has *History: View* (section 6).

**A project owner doesn't see their project.** Check on the project's *Persons* panel and *Share → People with access*:
the role must grant access (*Statuses → Assignment roles*), the assignment must be on the project, not a milestone,
and the person must be linked to the user (*No account yet: access at first sign-in* until their first Microsoft
sign-in). Free-text roles (*Other: …*) grant nothing. Sections above their clearance stay hidden by design.

**New items have no suggested groups.** Check the template, the creator’s personal default and the suggestion setting on their groups. Use the Share dialog to inspect who has access (section 7).

**A section's level can't be raised.** The 409 names the scores (`score_inputs_above_level`) or matrix maps
(`used_by_matrix`) that would give the section away; change them first (section 7). The same for initiative forms
(`used_by_initiative_form`), also when giving the section groups or taking *Initiatives* out of its *Applies to*: take
the fields out of the forms named first.

**A user can't submit an initiative.** *Submit an initiative* shows with *Initiatives: Create* and at least one live
form available to the user (a form with *Available to* groups only for their members). A group created after the
upgrade has no *Initiatives* right until you grant it (section 6). A submission the server refused – the form archived
or no longer available, or `daily_limit` (`Initiatives:MaxPerUserPerDay`) – went back to the user's device as a draft
with the reason.

**A triage member can't set an initiative's status or convert it.** It needs *Initiatives: Triage* and *edit* on the
initiative (a share through the form's *Goes to*), and for converting the target type's *Create* right (section 7).
The submitter owns the initiative but can't do either.

**The sidebar lacks an entry.** Entries show by access (user guide section 3): a list when the user may create there
or has at least one item of its kind on the device, *Maps* likewise, *Reports* with a readable idea, lead or project,
*Trash* with a *Create* right (*Initiatives* aside) or *manage* somewhere. The page itself stays reachable by its link.

**A video link is refused, or its player stays blank.** The link must be `https` and come from a site of
`Maps:VideoSites` (section 5); otherwise the dialog says *Not a video of a site PGPM plays.* (or *Video links are
turned off on this server.* with an empty list). For Stream/SharePoint use the embed address. An uploaded video that doesn't start, or stalls behind nginx: `proxy_buffering off` for
`/api/v1/files/` (section 1). An upload over `Files:MaxVideoBytes`, or a file that isn't MP4 or WebM, is refused
(`not_a_video`).

**Users can't find a person while offline.** Offline, person pickers offer only the persons already on the device
(they say so). Online, the *From the directory* block searches the whole directory.

**Data gone on an iPhone or iPad.** Safari may delete a website's storage after some days without use. PGPM asks the
browser for persistent storage. Installing it to the home screen as an app protects the data best. Nothing synced is
lost: the next sign-in loads it again. Changes made offline and never synced are lost with the storage, though. Tell
iOS users to install the app and go online regularly. Attachments use at most 200 MB of the device's cache.

**A device keeps showing an old version or misbehaves after an update.** The user opens the sync indicator and
clicks *Flush local cache* (at the bottom of the Status tab). It removes PGPM from that browser: the local data, the
service worker with the stored app, and the browser's PGPM settings. Then it signs the user out and loads the app from
the server. Changes not synced yet are lost; the confirmation names them. Synced data comes back with the next sign-in.

**413 Request Entity Too Large.** The proxy's body limit is too small. Raise it to 32 MB (`client_max_body_size 32m;`).
An upload larger than `Files:MaxAttachmentBytes` (25 MiB) is refused by PGPM itself with a clear message.

**Uploads fail with `file_storage_unavailable`.** The files folder is missing or not writable for uid 1654. `./info.sh`
shows the fix: `sudo chown 1654:1654 files && sudo chmod 0750 files`, or `podman unshare chown …` for rootless Podman.

**Users see *Server storage full* on their attachments.** An upload would leave less than `Files:MinFreeMb` free on the
files folder's disk (507 `file_storage_full`). *Administration → System* shows the free space. Free space or grow the
disk: the files stay queued on the users' devices and are tried again every five minutes (or with *Retry*).

**Microsoft sign-in errors.**

| Error | Fix |
|---|---|
| `AADSTS50011` (redirect URI mismatch) | the app registration's Web redirect URI must be exactly `PublicUrl` + `/signin-oidc` |
| `AADSTS50105` (not assigned) | assign the user or their group in *Enterprise applications → PGPM → Users and groups* |
| `AADSTS7000215` (invalid client secret) | the secret expired or the Secret ID was copied instead of the Value |
| `account-conflict` | a local user has that username: link the Microsoft account to them (*Users → <user>*) |
| `no-account` | `Entra:AutoProvision` is off and no user is linked |

**The directory sync fails with `Authorization_RequestDenied`.** The application permission `User.Read.All` lacks
admin consent (section 3, step 5).

**"The database was migrated by a newer PGPM."** An older image was started on a newer database. Use the newer tag, or
restore the backup the update took (section 9).

**Lost admin password or authenticator.** Run `./reset-password.sh <name>` or `./reset-totp.sh <name>` on the server.

**Too many sign-in attempts (429).** `Auth:LoginRateLimit:PermitLimit` counts per client address. Behind a proxy
without `Proxy`, all users share the proxy's address, so set `Proxy`.
