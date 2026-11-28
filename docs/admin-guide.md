# PGPM – Administration Guide

> For PGPM 1.1. Users: see the [user guide](user-guide.md). Script reference and reverse-proxy examples:
> [deploy/README.md](../deploy/README.md). Design details: [03 Implementation reference](03-implementation-reference.md).
> What's new and how to upgrade: [release notes 1.1](release-notes-1.1.md). Security:
> [06 Security review](06-security-review.md).

PGPM is one container (ASP.NET Core with the web app) and one PostgreSQL database. Browsers keep a local copy of
everything their user may see (IndexedDB) and stay in sync over a WebSocket; attachments live in a folder on the host.
This guide covers installing and running it, Microsoft Entra, users and rights, sharing, confidentiality and project
owners, configuration, upgrades, MCP, monitoring and troubleshooting.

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
11. [Monitoring](#11-monitoring)
12. [Troubleshooting](#12-troubleshooting)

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
   - `core` 1.3.0: statuses for ideas, leads and general projects; the groups **Members** (create notes, ideas, leads,
     projects and maps; *History: View*; use MCP; *Preselect for new items*) and **Viewers** (no rights); the template
     *General project*; assignment roles (*Responsible*, *Contact*, *Contributor*, and *Project owner*, which grants
     *report* access and receives requests); 15 status report types; the view *Learnings*.
   - `innovation-ai` 1.2.0 (the digitalswitzerland AI playbook, [doc 04](04-innovation-methodology.md)): assessment
     sections, ratings and scores (feasibility index), statuses, the templates *AI use case* and *AI ambition* with
     gates and checklists, the groups **Innovation team** (*History: View*, *Preselect for new items*), **Review board**
     and **Compliance**, more assignment roles, the report type *Experiment result*, saved views, map templates and the
     matrix preset *Prioritization matrix*.

   Every section and group of both is *Normal*, and no field has comments switched on. `Packages__SeedOnFirstStart`
   chooses them (empty: none); they are imported once per database. An existing installation imports newer versions
   itself (section 8).
4. Add users (section 6) or connect Microsoft Entra (section 3), and put them into groups.
5. Schedule backups (section 9).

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
changed person reaches only the devices that have it. Every user can still search the whole directory online: the
Persons page, the person pickers' *From the directory* block, the global search's *Search the directory for "…"*.
Offline, pickers offer only the persons on the device and say so.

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
| `Sync:Live:Enabled` | true | the live WebSocket channel (off: polling only) |
| `Sync:Live:MaxConnectionsPerUser` | 10 | open live connections per user |
| `Sync:Live:AckTimeoutSeconds` / `HeartbeatSeconds` | 30 / 25 | flow control / heartbeat |
| `Sync:Live:RevalidateSeconds` / `HelloTimeoutSeconds` | 60 / 15 | session re-check / time for the client's hello |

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

**MCP**

| Key | Default | Meaning |
|---|---|---|
| `Mcp:Enabled` | true | the MCP server at `/mcp` |
| `Mcp:WriteHours` / `ReadDaysAfterOnline` | 12 / 7 | write token lifetime / read token lifetime after the user was last online |
| `Mcp:WriteRequiresTotp` | true | a write token needs 2FA or a linked Microsoft account |
| `Mcp:StrikesToBlock` | 3 | refused calls in 24 h that block a token |
| `Mcp:CallsPerMinute` / `WritesPerMinute` | 120 / 20 | rate limits per token |
| `Mcp:LogEntries` / `MaxResultChars` | 10000 / 40000 | MCP log size / a tool result's cut-off |

The compose variables of `.env` (`PGPM_DB_PASSWORD`, `PGPM_IMAGE`, `PGPM_IMAGE_TAG`, `PGPM_BIND_ADDRESS`, `PGPM_PORT`,
`PGPM_FILES_DIR`, `PGPM_BACKUP_DIR`, `PGPM_BACKUP_KEEP`, `COMPOSE_PROJECT_NAME`) are described in
[deploy/.env.example](../deploy/.env.example).

## 6. Users, groups and rights

**Rights are capabilities** – what a user may *do*; what they may *see* is decided by sharing (section 7). A user is
either an **admin** (every right; alone manages users, groups and rights) or has the highest level of each area over
their groups:

| Area | Levels | Allows |
|---|---|---|
| Notes, Ideas, Leads, Projects | Create | creating items of the type (the creator owns them); converting needs Projects: Create |
| Maps | Create | creating maps |
| Persons | Edit | manual persons |
| History | View | the History tab of the items one can read (and MCP's `get_history`) |
| Configuration | Manage | statuses, assignment roles, report types, sections and fields, templates, map templates, shared saved views, configuration packages |
| Directory | Manage | the Microsoft integration page, running the directory sync |
| Mcp | Use < View < Manage | own tokens · the MCP log of everyone · switching off others' tokens |
| AuditLog | View | the audit log |
| System | View | the System page |

**Who has *History: View*.** Without it a user has no History tab, `GET /api/v1/history` answers `403 missing_right`,
and MCP doesn't offer `get_history`. Reading the item is unaffected, and so are the overview's *Created / Modified*
lines. A fresh installation seeds it for *Members* and *Innovation team*. The upgrade to 1.1 granted it to every
existing group with any *Create* right (Notes, Ideas, Leads, Projects or Maps), and to no other group: members of
*Viewers* or of groups without rights no longer see the History. Admins have it, as every right. Grant or take it away
per group under *Administration → Groups & Rights*.

**Managing users.** *Administration → Users* (admins): add local users (a temporary password is shown once, valid for
7 days, changed at the first sign-in), deactivate, reset passwords and 2FA, set the admin flag, link a Microsoft
account. A user's groups show as chips; *Add group* searches them, and groups an Entra app role manages are locked.

**Groups at scale.** *Administration → Groups & Rights* (admins) is searched (name, description, app role), sorted
(name, members, clearance, created) and paged on the server, with the columns *Members*, *Rights*, *Microsoft app
role*, *Preselect* and *Clearance*. A group's page has:
- *Name*, *Description*, *Entra app role* (section 3) and the rights (a level per area);
- **Preselect for new items**: new items of the group's members are shared with it at *Edit*, unless the member set a
  default sharing of their own or a template says otherwise (section 7);
- **Clearance**: the highest confidentiality level its members see (section 7);
- *Members (n)*: searched and paged; *Add members (search)* picks several users (name, username or e-mail) and adds
  them at once; **Paste a list…** takes usernames or e-mail addresses, one per line (a list copied from Outlook,
  `Name <address>; …`, works too; at most 1,000), shows whom it found and *Not found:* for the rest, and adds them;
  each member is removed on their own. A group an app role manages can't be changed by hand.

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

- Every **item** (note, idea, lead, project) and every **map** has an owner and is shared with **groups** at *read*,
  *report* (items only), *edit* or *manage*. Not shared means private to its owner (and admins, and persons with an
  access-granting role, below).
- **Owner** and **admins** always have *manage*. *Manage* may change sharing, transfer the owner, delete and restore.
  *Edit* changes content; *report* reads, writes status reports and fills out sections requested from the user; *read*
  only reads. A user's access is the highest of: admin or owner, their groups' shares, and the roles of their person's
  assignments on the item. MCP tokens are capped as before.
- Milestones, attachments, assignments, links, field values, status reports and form requests follow their item; map
  layers and elements follow their map. Placing an item on a map needs *read* on the item; the card shows only what
  the viewer may see. A person card makes that person visible to the map's readers.
- **Sections** of ideas and projects may be limited to groups (*Sections & Fields → access*: *View* or *Edit* per
  group, e.g. the review-board decision) and have a **confidentiality level** (below). Both must let a user in.
  Enforced on the server, in the History and in MCP; what a user may not see never reaches their device.
- **Default sharing of new items**, in this order: a project template's default shares; else the creator's personal
  default (*Account → Default sharing*); else the creator's groups flagged **Preselect for new items**, at *Edit*; else
  none – the item is private. The create dialog shows the preselection, and the creator may change it. The upgrade to
  1.1 sets no flag: until you set one (or import `core` 1.3.0, which preselects *Members*), new items are private unless
  the creator has a default sharing.
- The *Share* dialog shows how many people have access now and the *Access through roles*.
- Losing access removes the data from that user's devices live (evictions); gaining access delivers it.
- Admins see everything. Rights never widen visibility by themselves: *History: View* shows the History of readable
  items only. But some configuration decides access: a section's groups and level (*Configuration: Manage*), a group's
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
parts of them, edit nothing, report on them and fill out what is asked of them.
1. **Group.** *Groups & Rights → New group*, e.g. *Project owners*, with no rights (no *Create*, so they land on *My
   work*; add *History: View* only if they should see the History, *MCP: Use* if they may use an assistant).
   Clearance *Normal*. Bind it to an Entra app role (e.g. `PGPM.PROJECT_OWNERS`, section 3) or add the members. Keep
   project owners out of groups that projects are shared with, such as *Members*.
2. **Clearances.** Give the staff groups (e.g. *Members*, *Innovation team*) the clearance *Confidential*, the board
   *Strictly confidential* where needed.
3. **Sections.** Set the sections only staff should see to *Confidential* (*Sections & Fields*), and those for the
   board to *Strictly confidential*. Mind the score and matrix rules above.
4. **Role.** *Statuses → Assignment roles → Project owner*: *Grants access* = *Report*, *Receives requests* on. `core`
   1.3.0 brings it so; import it on an existing installation (section 8).
5. **Assignment.** On each project: *Persons → Assign person* → the owner (the picker finds the whole directory online)
   → role *Project owner* → *Assign*. It needs *edit* on the project. A person without an account gets the access at
   their first sign-in.
6. **Check.** The project's *Share* dialog lists them under *Access through roles*. Signed in, they land on *My work*,
   see the project read-only with *Read and report* in its header, its sections up to *Normal*, the *Reports* tab with
   *New report*, and the sections requested from them.

## 8. Configuration packages

**Configured in the UI** (*Configuration: Manage*, online), besides statuses, sections, templates and map templates:
- **Report types** – *Administration → Statuses → Report types*: **New type** with *Name*, *Description* (the help in
  the type picker), *Colour*, *Icon* (a PrimeIcons name), the item types it applies to (*Ideas*, *Leads*,
  *Projects*), **Needs attention** (highlighted, counted and filterable: delays, risks, blockers) and a *Template for
  the long description* (Markdown headings a new report starts with). The arrows order them. A type with reports can
  only be archived (its reports keep it, new ones can't pick it); an unused one can be deleted. `core` brings 15 types
  (*Progress update*, *Milestone reached*, *Delay*, *Risk identified*, *Blocker – help needed*, *Scope change*,
  *Budget or cost change*, *Staffing change*, *Decision needed*, *External change*, *Quality problem or incident*,
  *Stakeholder feedback*, *Customer contact*, *Lessons learned*, *Closing report*), `innovation-ai` *Experiment
  result*. Without types nobody can write a report.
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
and saved views with the new list columns (status line, comments, last report). *Administration → Configuration
packages* (*Configuration: Manage*; a package that creates or changes groups needs an admin):

1. **Upload package…** (a `.pgpm.json` file) or pick a built-in package, then **Dry run**: every entity as *create*,
   *update*, *unchanged* or *conflict* (changed here since its import), with the differences.
2. Choose which conflicts to **overwrite** (local edits win otherwise), then **Apply**: one transaction; every device
   receives the result live. An import that changes a level, a clearance or what a role grants resets the users whose
   view changes, as the administration pages do.
3. **Export** writes the current configuration – everything, or what one package brought – as a package, for another
   installation or for review.

Re-importing an unchanged package changes nothing. Entities keep their key (`status:idea.assessed`) when edited in the
UI, so a later import updates instead of duplicating. `tools/check-packages.py` validates a package file offline.

**The built-in packages of 1.1** are `core` 1.3.0 and `innovation-ai` 1.2.0 (section 2). A new installation imports
them at its first start. An existing one doesn't: the list shows *1.3.0 available* next to a package imported in an
older version. To take them over, as an admin (both change groups): **Dry run** of *Core*, check the differences,
**Apply**; then the same for *Innovation – AI use cases*. They bring:
- `core`: *Members* with *History: View* and *Preselect for new items* (so members' new items are shared with Members
  at *Edit* again); the role *Project owner* (*report*, receives requests); the 15 report types.
- `innovation-ai`: *Innovation team* with *History: View* and *Preselect for new items*; the report type *Experiment
  result*.

Entities you changed since their import are *conflicts*: keep your version unless you want the package's. If you
don't want *Members* preselected, leave the flag off afterwards.

## 9. Backup, restore, update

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

**Upgrading from 1.0 to 1.1.** `./update.sh --tag v1.1.0` takes the backup and starts the new release, which migrates
the database at its start. The migrations:
- add field comments, the status line, person and video map elements, the group flag *Preselect for new items* (off
  everywhere), `change_log.batch_id`, `person_refs`, levels and clearances (all *Normal*), the *report* level,
  `assignment_roles.grants` (*None*) and `receives_requests` (off), form requests, report types and status reports;
- grant **History: View** to every group with any *Create* right (no audit entry; deleted groups included), and to no
  other (section 6);
- link existing **assignments to the configured role** of the same name (`role_id`, ignoring case and surrounding
  spaces); every role grants *None*, so nobody's access changes;
- **backfill `files.section_id`**: an image pasted into Markdown fields of one section only, and shown neither in the
  item's description nor in a milestone, now belongs to that section; the users who can't see such a section (by its
  groups) get a sync reset, because their devices hold the image's row;
- **backfill `person_refs`** from assignments, person fields, map cards, owners and the users who created, changed or
  decided things. Each device then drops the persons it doesn't need at its first reconcile, the first time it is
  online: no reset, no new first sync.
- re-send the groups an Entra app role manages, the assignments that got a role and the images that got a section, so
  devices receive them with the new columns.

The browsers upgrade their local database by themselves. After the update, as an admin:
1. Import `core` 1.3.0 and `innovation-ai` 1.2.0 (section 8), or set *Preselect for new items* on the groups you want –
   until then, new items are private unless their creator set a default sharing.
2. Check who has *History: View* (section 6).
3. If you use levels: clearances for the groups, levels for the sections, then the project owners (section 7).
4. For video links from Stream/SharePoint, `Maps:VideoSites`; for nginx, `proxy_buffering off` on `/api/v1/files/`
   (section 1); room on the disk for videos.
5. Tell the users: the red "not synced" note, the History right, the new default sharing, and that offline they can
   only assign persons already on their device.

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

**Administration → MCP** (*Mcp: View*): *Status* (enabled, limits, tokens on), *Tokens* (*Switch off…* with a reason,
*Revoke all…* with *Mcp: Manage*), *Log* (every call with its arguments redacted, the result, the audit entries and the
item history it caused), *Tools* (the catalogue). Changes through MCP go through the same validation and access checks
as the browser's, appear live, and carry the source *mcp* in History and the audit log.

**What 1.1 changes for MCP.** 28 tools (21 in 1.0). New: `get_history` (needs *History: View*; both tokens' caps
include it), `add_person_to_map`, `list_reports` and `create_report` (a level up to the user's clearance),
`list_requests` (read token too), `create_request` and `submit_request`. `get_item`, `search_items`, `update_item` and
the create tools know the status line (`statusLine`) and field comments (`field_comments`); `get_item` also lists the
latest reports and a section's open requests; `list_config include=groups` returns at most 100 groups, searched with
`groupQuery`, and says `groupsTruncated` when there are more. A token reads with its user's clearance, every level
included. Write tokens may assign roles that grant nothing; adding, changing or removing an assignment whose role
grants access is refused (`access_change_not_allowed`), like sharing. In the log, a call made with a higher clearance
than the viewer's shows without its arguments, result and changes.

## 11. Monitoring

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
  no longer qualifies after a Microsoft sign-in's app roles or a person's link changed); the page lists it after its
  first run, without an *overdue* check.
- **Logs**: `docker compose logs -f pgpm` (console, rotated by Docker: 3 × 10 MB). The **audit log**
  (*Administration → Audit log*) has sign-ins, refusals and every administrative change.

## 12. Troubleshooting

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

**A project owner doesn't see their project.** Check on the project's *Share* dialog under *Access through roles*:
the role must grant access (*Statuses → Assignment roles*), the assignment must be on the project, not a milestone,
and the person must be linked to the user (*No account yet: access at first sign-in* until their first Microsoft
sign-in). Free-text roles (*Other: …*) grant nothing. Sections above their clearance stay hidden by design.

**New items are private.** No template shares, no personal default sharing and none of the creator's groups has
*Preselect for new items* (section 7).

**A section's level can't be raised.** The 409 names the scores (`score_inputs_above_level`) or matrix maps
(`used_by_matrix`) that would give the section away; change them first (section 7).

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
