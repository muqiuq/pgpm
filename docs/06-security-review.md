# PGPM – Security Review (releases 1.0 and 1.1)

> Status: v1.0 (2026-11-27) · phase 7 hardening, track H1 · v1.1 (2026-11-28) · the access paths of the 1.x roadmap
> (§5) · v1.1 update (2026-11-29) · report on, menus by access and initiatives (§5.10–§5.14) · update (2026-11-30) ·
> apps and the AI under them ([doc 25](25-apps.md), §6, S-53–S-66) · update (2026-12-04) · apps' storage ([doc 29](29-app-storage.md),
> §6.6, S-68–S-69) · update (2026-12-05) · performance at scale ([doc 35](35-performance-easy-fixes.md), S-70–S-71)
> Spec: [03 Implementation](03-implementation-reference.md) §3–§7, §10, §11 · [05 Build plan](05-build-plan.md) §3 phase 7 ·
> [09 Roadmap 1.x](09-roadmap-1.x.md) and its plans [11](11-readable-history.md)–[18](18-persons-on-device.md) ·
> [20 Initiatives, reporting](20-initiatives-reporting-roles.md) §9

## 1. Method

Release 1.0 (the method of release 1.1 is in §5.1):

- **Code review** of every synced table descriptor (`SyncTables.All`, 26 tables), every v1 controller (24, the System
  page's included), the live channel, the files pipeline, MCP (token handler, caps, every tool), the host's headers and
  cookies, the audit and the logging calls (`grep Log*(`), the SSO handshake and the local login.
- **Threat model**: an authenticated user without a share (a *stranger*), a colleague with *read* where *edit* is needed,
  a colleague outside a section's groups, a cross-site page (CSRF, WebSocket hijacking, DNS rebinding), an MCP token
  (read and write) acting for its user, a TLS-terminating reverse proxy in front of the container. Out of scope: the host
  OS, PostgreSQL hardening, the reverse proxy's own configuration (P2), Microsoft Entra.
- **Negative tests** for what had none (§4), the fixes each with a test that failed before it (verified for S-01 and S-07 by
  reverting the fix).
- Severity: **High** – data a user must not see or change is reachable with normal use; **Medium** – reachable under a
  common deployment or with a token; **Low** – needs an unusual setup, an id nobody knows, or limits availability only;
  **Info** – by design or accepted, written down.

## 2. Findings

### 2.1 Release 1.0

| ID | Area | Finding | Severity | Fix | Test |
|---|---|---|---|---|---|
| S-01 | REST History | `GET /api/v1/history` returned every change-log entry of the item, including the `field_values` (values) and `item_sections` of sections only other groups may view – a colleague reading the idea saw e.g. the compliance section's notes in the History tab | **High** | **fixed**: the History leaves out entries of field values and item sections whose field/section the user can't view (the pull's predicates, `AccessService.VisibleFields/VisibleSections`) | `SyncSecurityTests.AHiddenSectionNeverReachesOthersByPullOrHistory` |
| S-02 | MCP | `AccessService.MapAccessAsync` ignored `Viewer.MaxAccess`: an owner's or admin's read token had *manage* on maps | **Medium** | **fixed** (MCP track): capped like items | `McpMapToolTests` (read token gets read, write token edit; read-shared map refuses `add_item_to_map`) |
| S-03 | Cookies | All cookies were `Secure` only when the request was https. The deployment (container behind a TLS proxy, `Proxy` commented out in `deploy/.env.example`) sees plain http: the session cookie went out **without** `Secure` | **Medium** | **fixed**: with an https `PublicUrl` the session, `pgpm.2fa`, `XSRF-TOKEN` and the SSO correlation/nonce cookies are always `Secure` (`AuthSetup.SecureCookies`); the antiforgery cookie token stays as the request came (the framework refuses `Always` on http; it is useless without the session) – docs/03 §15 #85 | `SecurityTests.AnHttpsPublicUrlMakesEveryCookieSecureAndSendsHsts` |
| S-04 | Headers | No `Strict-Transport-Security` | Low | **fixed**: `max-age=31536000` on https requests and with an https `PublicUrl` | 〃 |
| S-05 | Trash | `POST /trash/{batch}/restore` finds the root without the pull's filter and asks the table's delete rule; `user_settings` allowed every delete (its rows were only ever reached through the own-rows filter): anybody knowing a batch id restored another user's deleted setting | Low | **fixed**: `UserSettingsTable` deletes (and so restores) own rows only | `SyncSecurityTests.TheTrashHistoryAndFilesOfForeignItemsAreRefused` |
| S-06 | Files | Uploads ignored `Files:MinFreeMb` (only `FileCheckTask` warned): an authenticated user could fill the disk the database shares | Low | **fixed**: chunk 0 is 507 `file_storage_full` when the upload would leave less (before it counts against `UploadsPerHour`) – §15 #86; the client keeps the file queued as *Server storage full* and tries again after 5 min (§15 #88) | `SecurityTests.AnUploadThatWouldEatIntoTheDisksReserveIsRefused` |
| S-07 | Files | An image-purpose row (cover, map image, embedded) shared the stored bytes of any readable *attachment* whose client-declared type was `image/*` – bytes never checked by `ImageCheck` nor stripped of metadata, then served inline as an image | Low | **fixed**: image purposes share bytes only with image-purpose files (checked and stripped at their commit) – §15 #87 | `SyncSecurityTests.AnAttachmentNeverLendsItsBytesToAnImage` |
| S-08 | MCP | A write token could grant *manage* through a template's default shares or a conversion's copied shares | Low | **fixed** (MCP track): capped at edit (§15 #71) | `McpItemToolTests`, `McpConvertToolTests` |
| S-09 | MCP | `already_converted` named the key of a project the user can't read | Low | **fixed** (MCP track): a reference only | `McpConvertToolTests` |
| S-10 | Deployment | Login rate limit (10/min) and the audit's address are per client address; behind a proxy without `Proxy` every user is the proxy: one shared bucket (sign-in denial for all after 10 tries) and useless addresses in the audit | **Medium** | **fixed**: `deploy/.env.example` (so every `.env` `./init.sh` writes) sets `Proxy=docker`, the proxy on the host reaching the published port; the admin guide and `deploy/README.md` say to replace it for a proxy elsewhere; `./info.sh` still warns without it; S-03 no longer depends on it | `tools/deploy-test.sh` (the stack starts with it) |
| S-11 | Live | A live connection keeps the handshake's rights; a rights change sends `session/rights_changed` but the connection's computed `access` of map templates (*Configuration: Manage*) stays stale until it reconnects | Low | **fixed**: `LiveConnection.CheckSessionAsync` takes the new rights with the new groups | `LiveSyncTests.ARightsChangeReachesTheConnectionsComputedAccess` (fails without the fix) |
| S-12 | Presence | `POST /api/v1/editing` accepts any `field:<key>` matching the pattern; entries are per (item, target, user) without a cap: one user can grow the in-memory registry (90 s expiry) | Low | **fixed**: at most 50 open editors per user (`EditingRegistry.MaxPerUser`); a new one ends the user's least recently seen | `EditingRegistryTests` |
| S-13 | Limits | No global cap on live connections, no per-user rate limit on `/sync`, `/history`, `/trash` (only login, uploads per hour, MCP) | Low | accepted: authenticated users only; 10 sockets per user, 8 MB / 200 mutations per push, page caps; documented for the proxy (connection limits there) | – |
| S-14 | Sync | `sync_clients` is upserted by the device's id: another user sending that id takes the row over (the owner's device resets) | Info | accepted: UUID v7 client ids are never shown to other users | – |
| S-15 | REST | History, sharing and presence answer 403 for an existing item one can't read, 404 for a missing id: an existence oracle | Info | accepted: ids are unguessable v7 UUIDs; files and the sync answer 404 / `missing_access` without `current` | `SyncAccessTests` |
| S-16 | Sync | Ids of unreadable objects reach readers of the referring row: `item_links.toItemId`, a readable map's item cards (`{id, access: none}` in MCP), `template_sections` of a hidden section | Info | accepted: an id, never content | `McpMapToolTests` |
| S-17 | Login | After 5 failures the answer says *locked out*, which tells that the account exists | Info | accepted (PNMTD parity); rate-limited, the lockout grows to 60 min | `LoginTests` |
| S-18 | Logs | A generated first admin password is logged once at the first start | Info | accepted: must be changed at the first sign-in; set `Auth:InitialAdmin:Password` to avoid it | `AdministrationTests` |
| S-19 | MCP | *MCP: View* shows every user's MCP calls with redacted arguments, results and their History rows – content beyond the viewer's own shares | Info | by design (an audit right, docs/03 §6.2); grant it to auditors only (admin guide) | – |
| S-20 | Files | A collaborator with edit access restarts another's unfinished upload (chunk 0) | Info | accepted: they can delete the file anyway; the uploader's client starts over | – |
| S-21 | CSP | `style-src 'unsafe-inline'` | Info | accepted: PrimeVue's styled mode; scripts stay `'self'` only | `HostingTests` |
| S-22 | Host | `AllowedHosts=*`: without `PublicUrl`, MCP result links and the CSP's WebSocket origin follow the `Host` header | Info | accepted: production sets `PublicUrl` (admin guide); the origin checks compare like with like | `HostingTests.APublicUrlNamesTheWebSocketOrigin` |

**Counts (1.0):** High 1 (fixed) · Medium 3 (fixed) · Low 9 (8 fixed, S-13 accepted) ·
Info 9 (accepted). Nothing Critical.

### 2.2 Release 1.1

S-23 to S-25 are gaps of 1.0 that the roadmap's analysis found (docs/09 §2, docs/14 §2.6) and P5 fixed; the others were
found reviewing the new access paths of §5 and are accepted or by design. The residual risks the packages' Deviations
name are among them. S-36 to S-44 come from the packages of doc 20 that ship in 1.1 too (P10 report on and project
owners filling out milestones, P11 menus by access, P12 initiatives; §5.10–§5.14).

| ID | Area | Finding | Severity | Fix | Test |
|---|---|---|---|---|---|
| S-23 | Files | An image pasted into a Markdown field of a section restricted to some groups belonged to the item (`files.item_id`): every reader of the item received its row, with the file name, and could download the bytes by its id | **Medium** | **fixed** (P5): `files.section_id`; such an image is delivered, downloaded, renamed and lends its bytes only with its section visible (groups and level); the upgrade backfills it (an image shown by one section's Markdown fields only) and resets the users who can't see the section | `SyncSecurityTests.ALevelNeverReachesTheUnclearedByFiles`, `ConfidentialityTests.TheUpgradeGivesEmbeddedImagesTheirSection` |
| S-24 | Presence | *… is editing* with the target `field:<key>` went to every reader of the item: the key of a hidden section's field and that someone edits it | Low | **fixed** (P5): `field:` and `comment:` targets go only to connections whose viewer sees the field, also the editors a new connection hears of at its `hello` | `SyncSecurityTests.ALevelNeverReachesTheUnclearedByPresence` |
| S-25 | Templates | The device applies a template with the sections it knows: a project created by someone who couldn't see one of the template's sections never got it, and a conversion dropped the values the converter couldn't see – a trace (and a loss) for those who can | Low | **fixed** (P5): after an item's insert the server adds the template's or the type's sections and defaults the creator couldn't see, and a conversion carries the hidden values (with their embedded images), as an operation of the system | `ConfidentialityTests.ATemplatesSectionTheCreatorCantSeeComesFromTheServer`, `ADefaultSectionTheCreatorCantSeeComesFromTheServer`, `AConversionCarriesWhatTheConverterCantSee` |
| S-26 | Roles | What an assignment role grants is set by *Configuration: Manage* (`PUT /api/v1/config/roles/{id}`, and a package's `roles.grants`), not by an admin. Raising a role gives every holder the new access on every item they hold it on, without anyone with *manage* there. The assign rule (a role granting *edit* or *manage* needs *manage*) is checked when assigning, not when the role changes: an editor with *Configuration: Manage* can assign themselves a role that grants nothing, then raise it to *manage* | Low | **accepted for 1.1**: needs *Configuration: Manage*, which already decides section visibility (groups, levels); audited (`Role … grants none → manage access`); the holders reset; the admin guide says to give the right to trusted people only. Making *Grants access* admin-only, like groups and clearances, is the alternative – **open, for the lead to decide** | `ProjectOwnerTests.ChangingWhatARoleGrantsAndLinkingAPersonReset` (reset and audit) |
| S-27 | Files | Downloads are `Cache-Control: private, max-age=31536000, immutable`: the browser's own HTTP cache (not Cache Storage, not IndexedDB) keeps a file downloaded before its user lost it – a lowered clearance, a raised level, an unshared item – and signing out doesn't empty it. PGPM no longer lists or shows it; whoever uses the browser profile and finds its URL can open it | Low | accepted (docs/14 Deviations #8): the reset and the file pipeline's sweep empty PGPM's own stores; the admin guide says to lower clearances before confidential content is added; shared computers sign out and clear the browser's data, or use a private window | `e2e/confidentiality.spec.ts` (PGPM's stores are clean) |
| S-28 | Sync | Ids and keys of hidden things reach uncleared devices: `template_sections` rows of a hidden section (a bare section id, S-16 widened by levels); shared saved views and map card badges that name a hidden field's key; a presence key no field ever had goes to every reader | Info | accepted: an id or a key, never a name, a value or a label; devices ignore what they don't know | `SyncSecurityTests.ALevelNeverReachesTheUnclearedByPull` (no definition, label or value) |
| S-29 | Levels | Levels cover sections (fields, values, comments, pasted images) and status reports, not the item: title, status, status line, description, milestones, persons and attachments – also files attached from a field's editor, which stay the item's – and, after the upgrade, an image shown by several sections or also by the description or a milestone | Info | by design (docs/14 decision #4): whole items are hidden by sharing; the admin guide and the user guide say so | – |
| S-30 | Reports | *Update the project's status line* in a confidential report sets the project's line, which every reader of the project sees | Info | by design (docs/16 Deviations #10): the editor says so | `ReportTests.AReportsStatusLineBecomesTheProjectsWithItsAuthorAndTime` |
| S-31 | Requests | `GET …/sections/{sectionId}/requestable` tells an editor of the section, per person on the item, `no_account`, `no_access` or `hidden`: something about another user's access and clearance, never content | Info | accepted: needs *edit* and the section editable; the push checks again | `FormRequestTests.OnlyAnEditorAsksAndOnlyAnEligiblePerson` |
| S-32 | Persons | Every signed-in user searches the whole directory online when picking (`GET /api/v1/persons/search` and MCP's `search_persons`: at least 2 characters, at most 30 active persons, no paging, no per-user rate limit): the persons' rows as the pull has them, e-mail and phones included; browsing it (`GET /api/v1/persons`, 50 per page, `/departments`, `/{id}`) needs *Persons: View* (doc 22) | Info | by design (docs/18 decision #2: project owners are internal staff; in 1.0 every device held the whole directory); what changed is what devices store. Narrowed by doc 22 (2026-11-30): assigning anyone stays open, and that what one searches for can be read in the browser is accepted; the list and person pages only with the right | `PersonDirectoryTests` |
| S-33 | Persons | A person leaves a device only at a reconcile (online, after a sync that removed rows, and daily): until then, and offline, a person no longer referred to stays. After the upgrade a device holds the whole directory until its first reconcile; one that never comes online keeps 1.0's copy. `author` refs keep whoever changed an item on its readers' devices | Info | accepted (docs/18 §3.4, §7): no reset; signing out wipes it | `PersonRefsTests.ADeletedItemsPersonsLeaveAndComeBackWithTheRestore`, `SyncSecurityTests.APullHoldsNoPersonOutsideTheUsersData` |
| S-34 | Videos | Playing a linked video frames the site's player: the site sees the viewer's address and, through `referrerpolicy="strict-origin-when-cross-origin"` on the frame, PGPM's origin. The allow-list is by host: any page of a listed host can be framed | Info | accepted: only on *Play* in the side panel, never when a map opens; https only; the frame is sandboxed (scripts, same-origin of the site, popups, presentation, forms); the list is the admin's (`Maps:VideoSites`); everything else keeps `no-referrer` | `HostingTests.TheVideoSitesAreThePlayersThePolicyFramesAndWhatTheInfoSays`, `MapTests.AVideoIsAnUploadOfTheMapOrALinkFromAnAllowedSite`, `maps/personsVideos.test.ts` |
| S-35 | History | Without *History: View* a user still sees the item's *Created* / *Modified* lines, a request's *Submitted by …* and a report's *edited* mark | Info | by design (docs/11 decision #8): states of the object, not its History | `SyncAccessTests.TheHistoryNamesWhoChangedWhat` (403 `missing_right`) |
| S-36 | Reports | A user with *report* only completes plain milestones and meets Definition-of-Done criteria through a status report (`completesMilestones`, `meetsCriteria`) – also a milestone whose criteria stay open, the override editors are asked about | Info | by design (doc 20 decisions #2, #3): applied by the server in the report's insert only, on the report's own project (other ids `validation_failed`), only towards *done*, never a gate's completion; stale entries skipped and trimmed from the report; the arrays not patchable; direct writes beyond filling out (S-44) still need *edit*; the History marks the lines *by report*; through MCP with a write token only (§5.10) | `ReportMilestoneTests.ForeignIdsAreRefusedTheArraysAreInsertOnlyAndMilestonesStayEditorsToPlan`, `StaleEntriesAreSkippedAndTheReportKeepsWhatWasApplied`, `ProjectOwnerTests.ReportWritesNothingBelowAnItemYet` |
| S-37 | Reports | A report above *Normal* that completes milestones changes them for every reader of the project; a reader not cleared for the report sees the milestone done without the *by report* mark | Info | by design, as S-30: the editor says *Everyone who reads the project sees its milestones, whatever the report's confidentiality.*; the History's mark follows the report's level | `ReportMilestoneTests.AReportCompletesAMilestoneAndMeetsCriteriaInItsOperationAndTheColleaguesSeeItLive` |
| S-38 | Initiatives | Everyone may create items now: *Initiatives: Create* is every group's (*Viewers* included; every group at the upgrade), so a user without any other right stores items, field values and files on the server | Low | accepted (doc 20 decision #8): a live form available to the user; the status and the shares forced to the form's (a share the batch carries must be one of them, else `missing_access`); `Initiatives:MaxPerUserPerDay` (20 in a rolling 24 hours, deleted ones counted: `daily_limit`); files under `Files:UploadsPerHour` and the disk reserve (S-06); admins take the right away per group (§5.11) | `InitiativeTests.ASubmitterWithOnlyTheRightSubmitsToTheFormsGroups`, `WithoutTheRightOrAnAvailableFormNothingIsSubmitted`, `TheSharesInTheBatchAreExactlyTheForms`, `TheDailyLimitStopsAFlood` |
| S-39 | Initiatives | Initiative forms are configuration and reach every device, also those not available to its user: name, intro, labels, default status, the groups a form goes to (with their access) and is available to, and the ids of the fields it asks | Info | accepted: a form's fields are of sections that apply to initiatives, at *Normal*, without group rows, no scores – checked at every save, unarchive and package import (also by both package checkers) and at every change of a section or field (409 `used_by_initiative_form`, archived forms included); `initiative_form_fields` follow the field's visibility; group names reach every device anyway | `InitiativeFormTests.AFormAsksOnlyWhatEverySubmitterMaySee`, `ChangesThatWouldBreakAFormAreRefused`, `OnlyNormalUnrestrictedInitiativeSectionsFit`, `InitiativeFormPackageTests.AFormAskingFromASectionKeptAsALocalEditIsRefusedNamingIt` |
| S-40 | Initiatives | The submitter owns their initiative and holds *manage*: after the submission they may share it further, take it away from the groups it went to, transfer it, delete it, and assign roles on it | Info | by design (doc 20 decision #9): its status and its conversion need *Initiatives: Manage* (`missing_right`), through MCP too; the *Triage* section stays editable by its group only, and since 2026-11-29 nobody removes a section from an item who may not edit it (`missing_access`; before, any editor of the item could remove it, *Triage* and *Compliance approval* included); every change is in the History (§5.12) | `InitiativeTests.OnlyInitiativesManageChangesTheStatus`, `ConversionTests.ConvertingAnInitiativeTakesInitiativesManage`, `ItemContentTests.FieldValuesHaveTheirTypesShapeAndTheirSectionsAccess` |
| S-41 | Conversion | A conversion carries the initiative's shares and its persons with their roles: the *Submitter* role (grants *report*) gives the submitter *report* on the new idea or project – its sections up to their clearance, its reports, requests to them – though nobody shared it with them | Info | by design (doc 20 decision #10): the converter needs *edit* on the initiative, *Initiatives: Manage* and the target's *Create*, and owns the new item; its editors remove the role; through MCP a granting role comes as text only (doc 15 §4) and the shares at most at *edit* (S-08) (§5.13) | `ConversionTests.AnInitiativeBecomesAnIdeaAProjectOrANote`, `McpConvertToolTests.AnInitiativeBecomesAnIdeaOrANote` |
| S-42 | Conversion | A note made of an initiative holds the submitted values as text: a copy that no longer follows its fields' sections | Info | accepted: only the values of the initiative's form fields are listed – by the form rules of sections at *Normal* no group restricts, never *Triage*'s or another section's –, so the note, shared as the initiative, shows nothing its readers couldn't see there | `local/conversion.test.ts` (*into a note: … the submitted values as text*) |
| S-44 | Milestones | A user with *report* access – a project owner – fills out a project's milestones directly: a plain milestone's status (also *done* with its DoD incomplete, the override editors confirm) and every criterion's state and note, a gate's too | Info | by design (doc 20 §4.8, 2026-11-29): a patch of only `status` (plain milestones) or only `state` and `note` (criteria); any other key in the patch, inserts, deletes, a gate's status and decision need *edit* (`missing_access`); *read* changes nothing; the History names who changed it (§5.10) | `ProjectOwnerTests.ReportFillsOutTheMilestones`, `ReportWritesNothingBelowAnItemYet` |
| S-43 | Navigation | Menus by access hide sidebar entries and controls a user can't use; the pages stay reachable by their links | Info | by design (doc 20 §5): presentation only – every check stays on the server, which never relied on hidden entries; the entries are decided from data the device already holds; a list with nothing says *Nothing of this kind is shared with you.* (§5.14) | `e2e/no-dead-controls.spec.ts`, `layouts/navigation.test.ts` |
| S-45 | Reports | A report's milestone claims change the project only through a review by someone with *edit*; the review applies them in its own operation | Info | by design (doc 21 §4): a review patch holds only `reviewState`, `reviewNote`, `acceptedMilestones`, `acceptedCriteria` and needs *edit* (`missing_access`), the stamps are server-owned; an insert already `reviewed` needs *edit*; reopening needs *manage* and changes no milestone; a reviewed report is locked for its author (patch and delete); the History names reporter and reviewer; through MCP `review_report` (write token, *edit*) | `ReportReviewTests`, `ReportMilestoneTests`, `McpReportToolTests.AReportsMilestonesAreAppliedByItsReviewByTheirNames` |
| S-46 | Branding | The own logo and the drawer's second line are public: the sign-in page shows them before any sign-in (`GET /api/v1/info`, `/api/v1/info/logo/{sha256}`) | Info | by design (doc 21 decision #7): raster only – PNG, JPEG or WebP by its bytes (`ImageCheck`: metadata removed, markup refused; no SVG, no GIF) –, prepared in the browser and at most 64 KB and 464 × 96 px; served `nosniff` with its own type, by its hash (an old address answers 404); written with *Configuration: Manage*, audited | `AppSettingsTests.TheLogoIsCheckedAndServedByItsHashBeforeTheSignIn`, `EndpointAuditTests` |
| S-47 | Dashboard | The welcome text an admin writes reaches every user, on every device | Info | written with *Configuration: Manage*, audited (`config.updated`); rendered by the app's sanitising Markdown pipeline like every other text; links to other origins open in a new tab with `noopener noreferrer nofollow` | `AppSettingsTests.TheSettingsNeedConfigurationManageAndReachEveryDevice`, `renderMarkdown.test.ts` |
| S-48 | PDFs | Untrusted PDFs are parsed in the browser by pdf.js – to draw a map file's page and in the viewer | Low | pdf.js 6 (pinned `pdfjs-dist`) evaluates no code from a PDF (no `eval`/`Function` path left, the class of CVE-2024-4367), runs in its worker from the app's origin (`worker-src 'self'`), `useWasm: false` (no WebAssembly, no `'wasm-unsafe-eval'`), no XFA, its scripting sandbox not loaded; the CSP is unchanged; a PDF is recognised by its `%PDF-` bytes, not its name; a page that can't be drawn leaves only a tile | `local/files.test.ts`, `e2e/map-files.spec.ts` |
| S-49 | Map files | Any file type up to 25 MB on maps | Info | the attachments' blocked extensions (double ones too) and limit; stored and checked as attachments (SHA-256, size), served as downloads (`application/octet-stream`), never inline from the server; read access to the map; *Open in new tab* opens the bytes the device holds as a `blob:` URL of the app's origin, in the browser's own viewer | `MapTests.AFileElementNamesAMapFileAndItsPreviewAMapImage`, `FileTests` |
| S-50 | Credits | The drawer and the sign-in page link two other sites (the repository, the author's) | Info | fixed links, `target="_blank" rel="noopener noreferrer"`; `Referrer-Policy: no-referrer` is set everywhere | `e2e/shell.spec.ts`, `e2e/dashboard.spec.ts` |
| S-51 | Duplicating | *Duplicate…* lets a user with *edit* (not *manage*) copy an item and share the copy with groups of their choice – what they could not do with the original's shares | Info | by design (doc 23 decision #8): *edit* and the type's *Create* right are needed, as copying by hand would; the copy holds only what the user sees and may edit, and its sections keep their level and groups, so nobody below a section's level or outside its groups sees it on the copy; no origin is recorded, the History says who created it | `local/duplicate.test.ts`, `views/items/ItemView.test.ts` |
| S-52 | Templates | `POST …/templates/{id}/duplicate` copies every field default of a template, also those of sections the duplicating manager may not see | Info | by design (doc 23 decision #7): *Configuration: Manage*, audited; the defaults stay on the server and in the copy as in the original – they reach only devices cleared for their sections, and a project from the copy gets them through the server's completion as from the original | `ConfidentialityTests.AnUnclearedManagersDuplicateKeepsTheHiddenDefaults`, `EndpointAuditTests` |
| S-53 | Apps | Code that an AI or a colleague wrote runs in every viewer's browser, next to their data | Low | contained (§6.2): QuickJS as WebAssembly in a module worker per run, terminated at its end; no DOM, network, timers, storage or `importScripts`; `std`/`os` deleted, built-ins frozen; time, memory, stack, input and answer limits; the answer re-checked against the element registry and drawn by PGPM's own components (Markdown through the sanitising pipeline) – the app never writes HTML | `apps/sandbox/engine.test.ts` (*what the sandbox guarantees*), `run.test.ts`, `apps/render/elements.test.ts`, `e2e/apps.spec.ts` |
| S-54 | CSP | `script-src` gains `'wasm-unsafe-eval'` for the whole UI | Info | accepted (doc 25 §5.1): it allows compiling WebAssembly, never `eval` or `new Function`; the only module is the vendored engine from `'self'`, its SHA-256 pinned (`engine/VERSION`, `tools/quickjs.sh`) | `engine.test.ts` (*is the pinned file*), `e2e/apps.spec.ts` (an app under the production policy, no violation) |
| S-55 | Apps | A shared app could be expected to show its author's data | Info | by design: it runs on the viewer's device with the viewer's datasets – what sharing, sections and clearance give the viewer, nothing more; the author never sees what it shows others (nothing leaves the device but through the chat, S-59) | `local/appData.test.ts`, `AppTests.AnAppIsPersonalUntilSharedWithAUserOrAGroup` |
| S-56 | Apps that write | An app's code makes changes for whoever uses it | Low | writes are **proposals** only, in a press only, shown field by field and applied by the viewer after confirming, through the outbox with the viewer's own access; the server accepts `via` only for an app the viewer may use with *Write* (*Delete* for deletes), a viewer with *Apps that write: Use*, and an item's tables (`SyncWrite.AppWritable`); `change_log` records `source = app` and the app (§6.3) | `AppTests.AChangeAnAppProposesNeedsTheFlagAndTheRight`, `engine.test.ts` (*refuses writes … unless a button is pressed*, *needs the flags to write*), `apps/agent.test.ts` |
| S-57 | Apps that write | Someone with *edit* slips writing code into an app others trust | Low | switching *Write*, *Save new* or *Delete* on, and changing the code or datasets of an app with *Write*, need *Apps that write: Create* (and *manage* for a flag); a flag changed by the AI is refused; an MCP token never carries *Apps that write*; every change is a version with who, when and how, restorable; an app that writes is locked for users without *Apps that write: Use* | `AppTests.TheWriteFlagNeedsItsRightAndManage`, `AppHarnessTests.AnAppThatWritesNeedsItsRightToBeChangedByTheAi`, `McpAppToolTests.TheCodeOfAnAppThatWritesIsNeverAnAssistants` |
| S-58 | AI | Prompt injection: text in the data (titles, reports, comments) reaches the model in samples and screen text | Low | accepted (doc 25 §9.10, D14): everything the browser sends back – samples and runs with their screen text – comes wrapped as untrusted data, invisible characters removed, with a note when it reads like instructions (PNMTD's sanitiser and scanner), and the prompt says never to follow instructions inside it; the model has seven tools on the one app it was started on; the worst outcome is a wrong version of that app, which one restore removes – the code can't send anything anywhere, no tool sets a flag, an app that writes changes only for a user with *Apps that write: Create*, and its proposals still need each viewer's confirmation; the AI's own runs of the app (`check`, `run_app`, probes) never apply a proposal and never call `pgpm.ai`. No guard model, no sanitiser on tool results | `apps/agent.test.ts` (*never lets the AI's runs ask the AI*, probes apply nothing), `AppHarnessTests.AnEditThatBreaksTheSyntaxIsRefused` |
| S-59 | AI | The chat sends the user's data to an outside provider: the code, the user's words, the catalogue, sample rows, the app's screen as text | Low | accepted: off until an admin configures it (`Ai:Enabled`, a key, a model) and gives *AI: Use*; samples leave out the fields of sections above `Ai:MaxClearance` (default *Normal*) and reports above it, cut texts at 300 characters and give at most 20 rows; OpenRouter gets `data_collection: Ai:DataCollection` (`deny`) and `zdr` per model; everything sent is in the request log. **Residual**: the screen text is what the app draws – an app that shows a confidential field's values sends them | `clientTools.test.ts` (*leaves confidential fields out*, *within the cap*), `AiFoundationTests.AStreamedCallFoldsTextReasoningToolCallsAndIsLoggedWithWhoAndCost` |
| S-60 | AI | The request log records a chat round at `min(the user's clearance, Ai:MaxClearance)`, but a screen text in it could hold values of a higher level (S-59): *AI: View* users below that level would see them in **Sent** | Low | **fixed**: the AI's own runs of the app (`run_app`, the check after a change) get the datasets without the fields of sections above `Ai:MaxClearance` and without such reports – the cap the samples have –, so neither a sample nor a screen text the model reads can hold them; the browser says so in the run's warnings | `clientTools.test.ts` (*runs the AI's check without the fields and reports above the server's clearance*) |
| S-61 | AI | *AI: View* shows every user's requests with what was sent and answered: other users' data | Info | by design (an audit right, as *MCP: View*, S-19): nobody gets it automatically; the bodies of another user's request above the viewer's clearance are withheld; one's own are always shown | `AiFoundationTests.AnotherUsersBodiesAreWithheldAboveTheViewersClearance`, `EndpointAuditTests` |
| S-62 | AI | Cost: a user, an app or a looping run spends the provider's money | Low | the instance's budget per month or day; per user a day's limit (`Ai:UserDailyUsd`), runs per hour and at once; per run a cost cap and a rounds cap that end with a summary; at most three repairs of one failure; a bounded queue; `pgpm.ai` only in a press of an app with the flag, 10 per run and 120 per user and hour, on the viewer's day limit; *Stop* cancels the provider's request | `AiFoundationTests.TheUsersDayLimitStopsFurtherCalls`, `AppHarnessTests.AnAppAsksTheAiOnlyWithItsFlag`, `StopEndsTheRunAndKeepsWhatCame` |
| S-63 | AI | Provider keys | Info | in `.env` only – never stored, logged or shown (*Settings* says whether one is set); never sent over plain http to a host outside a private network (the start stops); no redirect followed; the provider's error words with the key removed | `AiFoundationTests.BadProvidersStopTheStart`, `TheStatusShowsProvidersWithoutKeysAndTheSpending`, `FailuresBecomeOutcomesInTheProvidersWords` |
| S-64 | Apps | Server datasets give apps the server's History, audit log, MCP log, AI spending, directory and task health | Info | each checked per request against the viewer's own right of the page that shows it (403, an empty dataset); `history` only for the items the viewer reads and only the columns that never reveal a confidential section (status, title, status line, owner) and creates and deletes; `mcpLog` without arguments or results; the rows go to the viewer's browser only | `AppTests.TheServersDatasetsNeedTheirRightsAndShowNoHiddenValues` |
| S-65 | Apps | `pgpm.ai` hands the CSRF token to the run's worker | Info | only for an app with the *AI* flag and a viewer with *AI: Use*; it stays in the worker, never in the engine; the call is same-origin and the server checks the right, the app's *use* and its flag again | `run.test.ts` (*asks synchronously with the CSRF token, and not at all offline*), `AppHarnessTests.AnAppAsksTheAiOnlyWithItsFlag` |
| S-66 | Chats | A chat holds what the AI saw of its user's data | Info | on the server, its user's alone (no endpoint lists another's); hidden once the user loses *edit* on the app; deleted `Ai:ChatDays` (180) after its last message; its requests are in the log (S-61) | `AppHarnessTests.OnesChatsAreOnesOwn` |
| S-67 | Recent changes | The Dashboard's *Recent changes* (doc 31) tells who changed which object lately, across every object a user reads | Info | by design, with its own right (*Recent changes: View*, nobody by default): only items and maps readable now (`AccessService.Readable` / `ReadableMaps`, per request), no templates, nothing in the Trash; only rows the viewer would see in the History count (`HistoryPresenter.Visible`), so an item changed only in a hidden section or by a report above their clearance has no line; never what changed (`changes` isn't read); 14 days, at most 20 objects, no paging; MCP the same | `RecentChangesTests` |
| S-68 | App storage | Shared storage (doc 29) is a new way for data to pass between users: an app runs on each viewer's data, and its code could copy a confidential value the viewer sees into an entry every user of the app – the author too – then reads | Low | contained (doc 29 §6, S2): a shared entry of an app that reads any dataset beyond `catalogue` and `me` is written only with the app's *Write* flag and the writer's *Apps that write: Use* – the trust of S-56/S-57 –, checked by the server on every insert, patch and delete against the app's current datasets and flags; shared entries are written only in a press (the page); own entries never leave their user (not even to an admin); the AI and MCP never write storage, nor does a `via`. **Residual**: in an app with *Write*, its users' trust extends to what the code shares | `AppStorageTests.SharedEntriesOfAnAppThatReadsPgpmDataNeedWriteAndTheRight`, `SharedEntriesAreEveryUsersOwnEntriesOnlyTheirs`, `TheAiAndMcpNeverWriteStorage`, `SyncSecurityTests` |
| S-69 | App storage | `describe_data` shows the model an app's storage: what users typed, or what the code kept from PGPM data | Info | accepted: counts per collection always; up to 3 entries each (values cut at 300 characters) only for an app without PGPM data, or when `Ai:MaxClearance` lets every level out – otherwise the entries are left out, as their level can't be known; the shared entries and the user's own only; inside `<data untrusted="true">`, cleaned and scanned (S-58). The limits (`storage_full`) bound what a device holds and the model can be shown | `AppHarnessTests.DescribeDataListsTheAppsStorageAsData`, `AppStorageTests.TheLimitsHoldPerScope` |
| S-70 | Compression | A compressed answer that holds a secret beside text an attacker controls leaks the secret by its size (BREACH) | Info | contained (doc 35 §3.1): only `POST /api/v1/sync`'s HTTP answer is compressed (`HostingSetup.UseSyncCompression`) – rows the viewer may read and the cursor, never a token, a CSRF value or a password; sign-in, TOTP, `/auth/*`, MCP, files and the live channel aren't | `SyncCompressionTests.TheSyncAnswersCompressedWhenAsked`, `OtherAnswersAreNotCompressed` |
| S-71 | Trash | `Sync:TrashDays` deletes data for good without a person deciding | Info | opt-in (doc 35 §6.3): 0 (never) by default; each batch purged as an admin's purge and audited `trash.purged` by the system; within the backups' retention like a manual purge. The devices' own sweep of old tombstones (30 days) only drops rows the user had already lost | `TrashPurgeTests.OldTrashEntriesArePurgedYoungAndRestoredOnesStay`, `sweep.test.ts` |

**Counts (1.1):** Medium 1 (fixed) · Low 5 (S-24, S-25 fixed; S-26, S-27, S-38 accepted) · Info 16 (accepted or by
design). **Doc 21 (S-45–S-50):** Low 1 (S-48, accepted) · Info 5 (by design). **Doc 23 (S-51, S-52):** Info 2 (by
design). **Doc 25 (S-53–S-66):** Low 7 (S-53, S-56, S-57, S-58, S-59, S-62 accepted or contained; S-60 fixed) · Info 7
(by design or accepted). **Doc 31 (S-67):** Info 1 (by design). **Doc 29 (S-68, S-69):** Low 1 (contained) · Info 1
(accepted). **Overall:** High 1 · Medium 4 · Low 23 (11 fixed) · Info 41. Nothing Critical; open: the
decision on S-26.

## 3. Areas (release 1.0)

What 1.1 changed in these areas is in §5.

### 3.1 Synced tables (`SyncTables.All`)

Every table was read for: who sees it (`Visible`), who inserts, patches, deletes (`Authorize*`), the whitelist, the
server-owned columns, cross-row checks (`ValidateAsync`), duplicate pairs and the delete's cascade/restore.

| Table | Visible | Insert | Patch | Delete | Notes |
|---|---|---|---|---|---|
| `groups` | all | – (ro) | – | – | `normalizedName`, `entraAppRole` hidden |
| `persons` | all (§15 #15) | *Persons: Edit* | *Persons: Edit*; Microsoft persons `notes` only; a user's person not name/e-mail | manual, no user | `source`, `entra*`, `userId` server-owned |
| `statuses` … `assignment_roles` | all; `sections` visible ones (+ `canEdit`), `field_definitions` and `template_field_defaults` of visible sections | – (ro, admin endpoints) | – | – | |
| `saved_views` | own + shared | shared needs *Configuration: Manage* | own; shared with the right | own; shared with the right | owner server-owned |
| `items` | owner, shares, admins | type's *Create* | edit | manage | `number`, owner, `statusChangedAt`, `convertedToItemId` server-owned; origin must be readable (marked converted only with edit); status of the type/template; cover an image of the item |
| `item_shares` / `map_shares` | with the item / map | only with a new item/map of the same batch by the same user (`sync_mutations`) | – | – | later changes: REST, manage |
| `maps` | owner, shares, templates, admins | *Maps: Create*; templates *Configuration: Manage* | edit; `defaultView` manage; `isTemplate` the right | manage | `templateSourceId` dropped if unreadable |
| `files` | the item's or map's readers | edit on the owner | edit (`fileName`, `thumbnail`) | edit | `status`, `storagePath` server-owned and hidden; byte sharing only for readable sources (S-07) |
| `item_sections` | readable item **and** visible section | edit + visible section that applies | edit | edit + section editable for the user | duplicates merged |
| `field_values` | readable item **and** visible field | edit + visible and editable section; never scores | 〃 | 〃 | duplicate → patch from null, authorised as an insert first |
| `milestones`, `dod_items`, `assignments` | readable item | edit on the project | edit | edit | `completedAt`, `decided*`, `stateChanged*` server-owned |
| `item_links` | readable source | edit on source, read on target | – | edit on source | |
| `map_layers`, `map_elements` | readable map | edit on the map; a card's item readable (none on matrix maps), milestone/timeline's project readable, image a map image of this map, connector ends of this map | edit; layer of this map | edit; a map keeps a layer | coordinates bounded |
| `user_settings` | own | own (`userId` server-owned) | own | own (S-05) | duplicate → patch of the own row |

- A refused mutation of a row one can't see is `missing_access` **without** `current`; a patch's `current` is the
  visible row only. Mutation ids are per user (`duplicate_id` for another's).
- Restore authorises against the batch's root with the table's delete rule; purge is admin-only. Re-stamps and evictions
  follow sharing and owner changes; section view changes and memberships bump `access_epoch` (reset).

### 3.2 REST (24 controllers, `EndpointAuditTests`)

- Every controller derives from `V1ControllerBase` (`[CsrfProtection]`, ProblemDetails); only `AuthController.Login` and
  `LoginTotp` skip CSRF (before a session exists) – asserted by `SecurityTests`. Cookie-authenticated unsafe calls need
  `X-XSRF-TOKEN` (`LoginTests`). No CORS policy: same origin only.
- The endpoint audit matrix (rights per endpoint, anonymous allowlist, audit events and denied entries) covers every v1
  endpoint; object access is the service's: sharing/owner *manage*, History *read* (S-01), presence *edit*, Trash
  *manage* on the root (admins purge), files *edit* to upload, *read* to download (404 for no access).
- Sizes: push 8 MB / 200 mutations / 1000 resolutions, pull pages ≤ 1000 per table, REST pages ≤
  `PageQuery.MaxPageSize`, chunks ≤ 4 MiB, attachments 25 MB, images 2 MB, uploads 200 per user and hour.
- No OpenAPI or Swagger endpoint at run time (the document is generated at build).
- *Administration → System* (`GET /api/v1/system`, `DELETE /api/v1/system/clients/{id}`, *System: View*, in the matrix):
  shows devices' user agents, app versions and cursors, never a token, a password or a setting's secret (`PublicUrl`
  only); a device reset deletes its row (audited `system.client_reset`, subject its user) and tells its live channel –
  nothing on the server changes (`SystemTests`).

### 3.3 Live channel (`/api/v1/sync/live`)

Origin must equal `PublicUrl` (else the request's own scheme and host): HTTP 403 before the upgrade; the session cookie
(SameSite=Strict) authenticates; at most 10 sockets per user (4429), messages ≤ 64 KB, `hello` within 15 s, one
unacknowledged batch (ack ≤ 30 s), session revalidated every 60 s and at once on `SessionCache.Forget` (4401 / reset
4409), the rights taken over (S-11); a device reset from *Administration → System* is a `reset` at once. Clients send
no state-changing messages.

### 3.4 Files

Names cleaned of paths and control characters; double extensions checked against `Files:BlockedExtensions` at insert,
rename and commit; stored under `yyyy/MM/{id}-{slug}`, located only inside the folder and never through a symbolic link
(`FileStore.Locate`); SHA-256 and size verified at the commit; images decoded and stripped (PNG/JPEG/GIF/WebP, no SVG);
downloads: images inline as their checked type, everything else `application/octet-stream` as an attachment, `nosniff`,
API CSP, `Cross-Origin-Resource-Policy: same-origin`, ranges, ETag = SHA-256. Fixed: S-06, S-07.

### 3.5 MCP

Token scheme only on `/mcp` (no cookie), no `/api/v1` policy accepts a token (tested both ways); origin check (DNS
rebinding); read tokens read only, write tokens capped at edit and the write ceiling (`McpRights`), never the admin flag;
2FA for the write token; strikes, 120 calls / 20 writes per minute; tokens stored as SHA-256, shown once (`no-store`),
redacted from the MCP log's arguments. Every write goes through `SyncWriter` (the tables' rules above), so a tool can't do
what the sync refuses. Hidden sections are never returned (`get_item`, `search_items` filters, `list_config`, matrix axes)
nor accepted (`update_item`: `not_found`). Fixed: S-02, S-08, S-09.

### 3.6 Headers, cookies, sessions

CSP (UI: `script-src 'self'` – since doc 25 with `'wasm-unsafe-eval'`, S-54 –, no `data:`, `frame-ancestors 'none'`; API
and `/mcp`: `default-src 'none'`), `nosniff`,
`X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, COOP/CORP same-origin, a restrictive `Permissions-Policy`, HSTS
(S-04). Session cookie HttpOnly, SameSite=Strict, Secure (S-03), 7 days sliding, revalidated per request through
`SessionCache` (security stamp, active flag, 30-day sign-in); the 2FA ticket on `/api/v1/auth` only, 5 minutes.

### 3.7 Login and SSO

PBKDF2-SHA256 (210,000 iterations), a dummy hash for unknown names (same timing), lockout 5 → 5…60 min, rate limit
per address (S-10), TOTP replay protection, optional network restriction for the local login. SSO: authorisation code
with PKCE, state and nonce cookies (SameSite=Lax, Secure with S-03), return paths local only (`ReturnPaths`), no tokens
kept.

### 3.8 Audit and secrets

Every write endpoint names its audit event or why not (`EndpointAuditTests`); refusals are recorded (60 a minute per
user); sync changes are in the change log with source and correlation id; MCP writes are also audited. `[AuditSecret]`
on password hashes and TOTP secrets; MCP token values never stored or logged; the directory's client secret only as
"set" in the admin page; no `EnableSensitiveDataLogging`, SQL commands logged at warning only. S-18 is the one secret
written to the log, once and by design.

## 4. Tests added (release 1.0)

- `PGPM.Tests/Sync/SyncSecurityTests.cs`:
  - `AStrangerIsRefusedOnEveryTableAndPullsNothingOfTheOwners` – an insert, a patch and a delete on every table of
    `SyncTables.All` (fails for a new table until it is added), each refusal's code, no `current`, nothing of the
    owner's changes, and the stranger's pull has none of the owner's rows.
  - `AnInsertNeverSetsWhatTheServerOwns` – owner, number, conversion, a person's user and source, a file's status and a
    traversal `storagePath` are the server's; patches of them are `not_patchable`.
  - `AHiddenSectionNeverReachesOthersByPullOrHistory` – item sections, values, definitions and template defaults of a
    view-restricted section are not pulled by a colleague nor in their History; a board member and an admin get them.
  - `ADuplicatePairNeverPatchesARowTheUserMayNotEdit` – field values, item sections, assignments, links of a read-only
    user.
  - `TheTrashHistoryAndFilesOfForeignItemsAreRefused` – Trash list/restore/purge of foreign items, maps and settings,
    History, download, chunk and commit of foreign files.
  - `AnAttachmentNeverLendsItsBytesToAnImage` – S-07 (fails without the fix).
- `PGPM.Tests/Hosting/SecurityTests.cs`: controllers and CSRF skips, Secure cookies and HSTS with an https `PublicUrl`
  (and neither without), the disk reserve.
- `PGPM.Tests/Sync/LiveSyncTests.ARightsChangeReachesTheConnectionsComputedAccess` (S-11),
  `PGPM.Tests/Sync/EditingRegistryTests` (S-12), `PGPM.Tests/Hosting/SystemTests` (the System endpoints).
- The MCP track's tool tests (`PGPM.Tests/Mcp/Mcp*ToolTests.cs`) for S-02, S-08, S-09 and hidden sections.

## 5. Release 1.1: the new access paths

### 5.1 Method

- **Code review** of what the roadmap's packages changed in who may see or write what: the access predicates
  (`AccessService`: `Readable`, `ItemAccessAsync`, `VisibleSections` / `VisibleFields` / `EditableSectionsAsync`, the
  users with access, the reach), the synced tables new or changed (§5.2), `PersonRefsInterceptor` and the persons'
  endpoints, the History presenter, the files' rules for sections and reports, the live channel's presence, the MCP
  tools and the log, the content security policy and the video sites, the upgrade migrations. For doc 20: the writes a
  report applies (`StatusReportsTable`), the initiative rules (`ItemsTable`, `InitiativeRules`, `InitiativeFormService`
  and the section checks of `ConfigService`), the four form tables, the conversion's origin rules, the rights area
  *Initiatives* and `McpRights`, `create_initiative` and `convert_item`, the menus by access.
- **Threat model**, in addition to §1's: a *report-only* user (a project owner without a group share), a user cleared
  below a section's level, a requested person after losing access or visibility, a configuration manager, an MCP token
  of each, a device that holds data from before a change of access (offline, or not yet reconciled), a third-party
  video site; with doc 20 also a report-only user writing milestones through a report, a user whose only right is
  *Initiatives: Create* (a submitter, possibly flooding), a submitter as the owner of their initiative, a triage member
  converting.
- **Tests:** every package came with adversarial tests (named per area below and in the findings); the standing ones
  were extended: `SyncSecurityTests` (persons, one test per channel of a level), the stranger test over all 33 tables,
  the endpoint audit matrix (every new endpoint with its right), and `ProjectOwnerTests.ReportWritesNothingBelowAnItemYet`,
  which enumerates `SyncTables.All` for what *report* may write. Plus the end-to-end browser-storage check (§5.3).

### 5.2 Synced tables, new and changed

| Table | Visible | Insert | Patch | Delete | Notes |
|---|---|---|---|---|---|
| `groups` | all | – (ro) | – | – | `clearance` and the app role hidden; `managedByEntra` and `preselectForNewItems` delivered |
| `persons` | **through `person_refs`** (§5.6) | *Persons: Edit* | *Persons: Edit*, also persons not on the writer's device | manual, no user | was: all rows |
| `sections` | visible ones, now also by `level` ≤ the viewer's clearance | – (ro) | – | – | `field_definitions`, `template_field_defaults` follow; `template_sections` don't (S-28) |
| `assignment_roles` | all | – (ro) | – | – | `grants`, `receivesRequests`; set by *Configuration: Manage* (S-26) |
| `report_types` | all | – (ro, *Configuration: Manage* endpoints) | – | – | new |
| `items` | owner, shares, **granting roles of the viewer's person**, admins | type's *Create*; an initiative with a live form available to the user, under the daily limit (§5.11); an origin of the types that convert to it, from an initiative with *Initiatives: Manage* (§5.13) | edit; `statusLine` edit; an initiative's `statusId` also *Initiatives: Manage* | manage | `statusLineChangedAt/By` server-owned; an initiative's status and shares forced to its form's; `initiativeFormId` set once, for initiatives only |
| `item_shares` | with the item | as before | – | – | `access` may be `report`; `map_shares` not |
| `status_reports` | readable item and `level` ≤ clearance | *report* on the item, a live type of the item's type, level ≤ clearance; `completesMilestones` / `meetsCriteria` of its own project only (§5.10) | the author with *report*, or *manage*; `statusLine`, `completesMilestones`, `meetsCriteria` not patchable | the author within 24 h, or *manage* | new; a raised level evicts (kind `report`) |
| `initiative_forms`, `initiative_form_shares`, `initiative_form_groups` | all | – (ro, *Configuration: Manage* endpoints) | – | – | new (§5.11) |
| `initiative_form_fields` | where the field is visible | – (ro) | – | – | new; by the form rules every user's |
| `statuses`, `report_types` | all | – (ro) | – | – | `onConvert`, `forMilestones`: configuration, one per type / one type |
| `files` | the item's readers; with `section_id` only with the section visible; with `report_id` only with the report | edit on the owner; a section's images by who may edit the section (a requested person too); a report's by who may change it | 〃 | 〃 | `map_video` checked by its first bytes; byte sharing within visible sources and purposes |
| `field_values` | readable item and visible field | edit and the section editable – **or *report* with an open request** for the section (§5.5) | 〃 | 〃 | `comment` patchable on its own; `comment_not_allowed` |
| `form_requests` | readable item and visible section | *edit* and the section editable; the person assigned, with ≥ *report*, seeing the section | message and due date by the requester or *manage*; `state → submitted` by the requested user only; `cancelled` by the requester or *manage* | – (`not_supported`) | new; `submitted_values` server-only |
| `assignments` | readable item | edit; a role granting *edit*/*manage* needs *manage*; MCP never with a granting role | 〃 (old and new role) | 〃 | `roleId` must be a live role |
| `map_elements` | readable map | as before; a person card's person live, a video's file a `map_video` of this map or its link on `Maps:VideoSites` | 〃 | 〃 | `person`, `video` kinds |
| `user_settings` | own | own | own | own | `share:default`, `share:recent` |

What *report* may write is exactly `status_reports`, `form_requests` (submitting its own) and, with an open request,
the requested section's `field_values` and images: `ProjectOwnerTests.ReportWritesNothingBelowAnItemYet` enumerates
every table below an item. A report's insert may complete milestones and meet criteria of its project, which the server
applies itself (§5.10); the user's own writes to `milestones` and `dod_items` still need *edit*.

### 5.3 Confidentiality levels (P5, docs/14)

- **One predicate.** `Viewer.Clearance` is the highest clearance of the user's groups (3 for admins; an MCP token has
  its user's, decision #8), from `SessionCache` like the groups. `VisibleSections` / `VisibleFields` /
  `EditableSectionsAsync` add `level <= clearance` to the group rule, so the pull, the live feed, the History, MCP, the
  configuration tables and the field-value writes share it (`ConfidentialityTests.TheLevelAddsToTheGroupRule`,
  `AUsersClearanceIsTheHighestOfTheirGroupsAndEveryLevelForAdmins`). A group's clearance is never delivered; a user's
  own comes with `/auth/me`.
- **Hidden without a trace**, channel by channel, each with a test that a clearance-1 user gets nothing of a level-2
  section and a cleared one gets it: the pull and pushes into it (`SyncSecurityTests.ALevelNeverReachesTheUnclearedByPull`),
  the History (`…ByHistory`), MCP (`…ByMcp`), files (`…ByFiles`, S-23), presence (`…ByPresence`, S-24) and the MCP log
  (`…ByTheMcpLog`: a call made with a higher clearance is `withheld` – no arguments, result, error, audit or History rows,
  its summary replaced, a search never matching it). Traces closed by rules: a score may not use inputs above its own
  level, and a matrix only *Normal* fields, checked both ways on every change that touches them (409
  `score_inputs_above_level`, `used_by_matrix`; `AScoreUsesNoInputOfAHigherLevel`, `AMatrixPlacesByNormalFieldsOnly`);
  templates and conversions are completed on the server (S-25).
- **Changes reset.** A section's level, a group's clearance (or a re-import that changes them) bumps the `access_epoch`
  of the users whose view changes and forgets their sessions (`ALevelChangeResetsTheUsersWhoseViewChanges`,
  `AClearanceChangeResetsTheMembersWhoseClearanceChanges`). The reset empties the synced stores; the image bytes of rows
  no longer delivered go with the file pipeline's sweep, drafts of fields no longer on the device at once.
- **The browser-storage check** (`e2e/confidentiality.spec.ts`): a cleared user writes a marker text with an image into a
  level-2 and a level-3 Markdown field; on the devices of a clearance-1 and a clearance-2 user, every IndexedDB store,
  Cache Storage, localStorage and sessionStorage is read after their sync – the marker of a level above their clearance
  is nowhere; the cleared user edits the level-3 section offline and it syncs; after a clearance is lowered the check
  passes for that user too.
- **Who sets levels:** sections' by *Configuration: Manage* (lowering one widens visibility, as removing a section's
  groups did in 1.0), clearances by admins; both audited (`section.level_changed`, `group.clearance_changed`). A
  configuration manager below a level doesn't see the section in the administration.
- **Residual:** S-27 (HTTP cache), S-28 (ids and keys), S-29 (what levels don't cover), S-30 (a report's status line).

### 5.4 Roles as an access path and the *report* level (P6, docs/15)

- **The order** `none < read < report < edit < manage` is one enum on the server and one list on the client; every
  check compares by it. *Report* can be granted by item shares (not map shares) and by roles.
- **Access through roles:** a user's access is the highest of admin/owner, the shares of their groups and the
  `grants` of the roles their person (`Viewer.PersonId`) holds in live assignments on the item – not on milestones,
  not a deleted role, nothing without a linked person. `Readable`, `ItemAccessAsync`, the users with access (live feed),
  the reach and the Trash agree (`ProjectOwnerTests.TheHighestOfOwnerSharesAndRolesWins`). A deleted item keeps the
  assignments deleted with it as access rules, as it keeps its shares.
- **Escalation:** a role granting *read* or *report* needs *edit* to assign, change or remove; *edit* or *manage* needs
  *manage* – for the old and the new role of a change; checked on the device and again at the push, so an offline
  assignment beyond one's access is refused and rolled back (`AssigningARoleNeedsTheLevelItGrants`). MCP write tokens
  can't add, change or remove an assignment whose role grants anything (`access_change_not_allowed`, in
  `AssignmentsTable` for every write with source `mcp`; `McpProjectOwnerTests.ATokenAssignsRolesButNeverOneThatGrantsAccess`);
  `convert_to_project` copies a granting role as text only. What a role grants is configuration: S-26.
- **Gaining and losing:** an assignment with a granting role re-stamps the item's subtree; lowering or removing it
  evicts (`ARoleGivesAccessAndTakesItAway`). Changing what a role grants, deleting a granting role and every change of
  a person's link to a user (Microsoft sign-in, the admin's link, the directory job, a link moving to another account)
  bump the users' epochs and forget their sessions after the commit – no stale access after an unlink
  (`ChangingWhatARoleGrantsAndLinkingAPersonReset`).
- **What a report-only user gets:** their pull holds their items only and nothing of a section reserved to staff
  (`AReportOnlyUserPullsTheirItemsOnlyAndNoHiddenSection`; end to end `e2e/project-owners.spec.ts`, which also shows the
  live eviction when the assignment goes). *Report* writes only what §5.2 lists.
- **The upgrade** links assignments to roles by name; every role grants *None* then, so no access changes
  (`TheUpgradeMatchesRolesByName`).

### 5.5 The form request as a temporary write path (P8, docs/17)

- **Scoped:** one section of one item for one person. `FieldValuesTable` accepts a value (and comment) of a user with
  *report* only while an open request names their person for that item and section; the section's *editable for
  groups* doesn't apply to them then (decision #3), its visibility always does. One overload,
  `EditableSectionsAsync(viewer, item, sections)`, answers it for every writer of values: the sync, MCP's
  `update_item`, a section's embedded images, *… is editing* (`FormRequestTests.AReportUserWritesTheRequestedSectionWhileOpen`:
  insert, patch, comment, delete – and not without a request, not another section, not after the submission).
- **Never a path to visibility:** only an assigned person whose user has at least *report* and sees the section (groups
  and level) can be asked; the requester needs *edit* and the section editable – one delegates only what one could do
  (`OnlyAnEditorAsksAndOnlyAnEligiblePerson`, `TheEditGroupsAreBypassedButNeverTheVisibility`). The request row is
  visible like the section's values. Offline the dialog can't tell who qualifies; the push checks.
- **Ended by access loss:** the share or assignment removed, the section removed from the item, a group membership,
  clearance, section level or groups that hides it, what a role grants, the admin flag, groups or active state, the
  package importer – each ends the requests at once with a History line of the system (`ARequestEndsWhenItsPersonNoLongerQualifies`);
  a sweep every ten minutes (`FormRequestEndingsTask`) catches the rest (app roles at a Microsoft sign-in, a person's
  link). The field-value rule asks the same at every write, so a request not ended yet never writes.
- **State:** only the requested user submits (required fields checked), the requester or *manage* cancels or edits,
  nothing after the end (`OnlyTheRequesterEditsAndOnlyTheRequestedPersonSubmits`). The snapshot (`submitted_values`) is
  never delivered; `GET /api/v1/history/revisions/{id}` needs *History: View* and the section visible, 404 otherwise
  (`ASubmissionIsARevisionWithItsSnapshot`).
- **Residual:** S-31 (the eligibility endpoint).

### 5.6 Persons on the device (P9, docs/18)

- **`person_refs`** (server only) holds why a person is visible: own, assigned (item or milestone), person field (with
  its section), map card, owner, author (per item or map, and per section for a section's rows), manual persons one
  created. `PersonRefsInterceptor`, an EF Core save interceptor, keeps it for every writer – the sync, sharing and owner
  endpoints, restore, MCP, the directory job, sign-ins, package imports – in the save's transaction; the migration
  backfills it (`PersonRefsBackfillTests.TheMigrationBackfillsEveryReasonFromTheRowsAsTheyAre`).
- **`PersonsTable.Visible`**: three `EXISTS` (own; an item readable **and live**, its section visible; a map readable and
  live), the same for admins. The pull, the live feed, MCP and the reconcile use it: a user's pull holds no person
  outside their data (`SyncSecurityTests.APullHoldsNoPersonOutsideTheUsersData`); a person field in a hidden section
  doesn't count (`PersonRefsTests.APersonFieldCountsOnlyWhereItsSectionIsVisible`); a person card makes its person
  visible to the map's readers (`APersonCardOnAMapMakesThePersonVisibleToTheMapsReaders`); trashed items' persons leave
  and come back with the restore.
- **`POST /api/v1/persons/reconcile`** answers `gone` and `rows` by the same predicate, at most 5,000 `have` and 1,000
  `need` ids (`ReconcileRefusesTooManyIds`); the device never pushes the removals. **`GET /api/v1/persons`**,
  `/persons/{id}` and `/persons/departments` serve the whole directory, 50 per page, since doc 22 only with
  *Persons: View*; `GET /api/v1/persons/search`, the pickers' search, serves every signed-in user at most 30 active
  persons for at least 2 characters, without paging (`PersonDirectoryTests`), by decision: S-32. Assigning a directory person not on the writer's device is allowed
  (`ADirectoryPersonNotOnTheWritersDeviceIsAssigned`); P6's assign rules are unchanged.
- **Residual:** S-32, S-33.

### 5.7 The *History: View* right (P2, docs/11)

- `GET /api/v1/history`, `/history/overview` and `/history/revisions/{id}` require *History: View* before anything else
  (403 `missing_right`), then *read* on the item (403 `missing_access`); in the endpoint audit matrix. MCP doesn't
  offer `get_history` without it, and a call is refused `not_available` with a strike
  (`HistoryTests.TheMcpToolReadsTheHistoryWithTheRight`).
- The visibility rules of S-01 moved into the server's `HistoryPresenter`, one place for every table: field values,
  comments and item sections by `VisibleFields` / `VisibleSections` (levels included), status reports by their level
  (also their earlier entries after a level was raised), link targets by `ReadableItems` (*a restricted item*), and
  `refs` never name what the viewer may not see (`HistoryTests.EveryTableIsShownInWordsWithItsReferences`,
  `EveryColumnOfAnItemsTableIsLabelledOrHidden`: every column of a table below an item is labelled or declared hidden).
- The upgrade grants the right to every group with a *Create* right, so nobody who works with PGPM loses it unseen
  (`TheUpgradeGrantsTheRightToGroupsThatCreate`). Residual: S-35.

### 5.8 Videos and the content security policy (P4, docs/13)

- **Uploads:** purpose `map_video`, map-owned like `map_image`, up to `Files:MaxVideoBytes` (500 MiB), counted against
  `Files:UploadsPerHour` and the disk reserve (S-06). At the commit the first bytes must be MP4 (an `ftyp` box with a
  video brand; image brands such as AVIF or HEIC are refused) or WebM (EBML), else 415 `not_a_video`, whatever the name
  or the declared type; the stored type is the checked one. Served inline as that type with ranges, `nosniff`, the API's
  `default-src 'none'` and CORP same-origin; a video borrows stored bytes only from another video, as an image only from an
  image (S-07)
  (`FileTests.AMapVideoIsCheckedByItsFirstBytesWithinItsLimitAndStreamed`).
- **Links:** `https`, at most 2,000 characters, no credentials, the host one of the link hosts of `Maps:VideoSites`
  (the two known players map `youtube.com`/`youtu.be` and `vimeo.com` to their players), checked by `MapElementsTable` on
  every write and by the client before storing (`MapTests.AVideoIsAnUploadOfTheMapOrALinkFromAnAllowedSite`). A person
  card names a live person (`PersonCardsNameALivePersonAndGoWithAManualOne`).
- **The policy:** `media-src 'self' blob:`; `frame-src 'self'` plus exactly the configured origins (an empty list: links
  off); `frame-ancestors 'none'` stays; a bad entry stops the start (`HostingTests.TheVideoSitesAreThePlayersThePolicyFramesAndWhatTheInfoSays`,
  `AnEmptyListOfVideoSitesTurnsLinksOffAndAnInstallationAddsItsOwn`). `/api/v1/info` (anonymous) says the same lists, no
  more than every page's policy.
- **The frame** is made only on *Play* in the side panel – nothing is requested from a site while a map opens
  (`e2e/map-media.spec.ts`: no request for videos or other sites while a map opens, online none until *Play*) – sandboxed
  (`allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox allow-forms`), with
  `referrerpolicy="strict-origin-when-cross-origin"` because YouTube's embedded player refuses `no-referrer`
  (`maps/personsVideos.test.ts`). Residual: S-34.

### 5.9 Status reports: levels and files (P7, docs/16)

- **Writing:** an insert needs *report* on the item (not a note), a live, not archived type that applies to the item's
  type, and a level up to the author's clearance (UI and MCP alike); a patch the author with *report*, or *manage*; a
  delete the author within 24 hours, or *manage* (`ReportTests.AReportNeedsReportAccessAndALiveTypeOfTheItemsType`,
  `OnlyItsAuthorOrAManagerChangesAReportAndItsAuthorDeletesItWithin24Hours`). A report's status line is copied to the
  project by the server, with the author and time (S-30); it isn't patchable afterwards.
- **Levels:** a report is visible with its item and its level; a raised level evicts the report and its files from the
  readers no longer cleared (eviction kind `report`), a lowered one delivers it by its new seq
  (`AReportAboveAReadersClearanceIsNeverDeliveredAndARaisedLevelEvictsIt`; MCP: `McpReportToolTests.AReportOnlyUserWritesAndListsReportsAtTheirLevels`).
- **Files:** `files.report_id` (the same item): seen with the report, changed by whoever may change the report; never a
  section's (CHECK). A new report's files are held on the device until the report is submitted, so no upload starts
  before the server has the report (`AReportsFilesAreAddedByWhoMayChangeItAndSeenWithIt`,
  `TheCleanupKeepsTheImagesAReportShows`). Reports go to the Trash with their item and come back with it.
- **History:** report entries follow the report's level; after `Sync:TombstoneDays` a deleted report's entries go with
  its tombstone, since nothing tells their level any more.

### 5.10 Writes through a report (P10, doc 20 §4)

- **The path.** `status_reports` gains `completesMilestones` and `meetsCriteria` (at most 50 and 200 ids), insert-only
  like `statusLine`. `StatusReportsTable.ValidateAsync` refuses an id that is no milestone of the report's project or
  criterion of one (`validation_failed`); reports on other types carry none. `AfterInsertAsync` applies them in the
  report's operation: a plain milestone becomes *done* (completed at noon of the report's *occurred on* in `TZ`, never
  after now), a criterion *done*, stamped with the reporter and the time. A gate is never completed; its criteria may be
  met. What is no longer open – a milestone done, cancelled or deleted, a criterion done, *n/a* or of a milestone no
  longer open – is skipped and trimmed from the report (`StaleEntriesAreSkippedAndTheReportKeepsWhatWasApplied`).
- **Filling out directly** (doc 20 §4.8, added 2026-11-29). *report* also patches a plain milestone's `status` and a
  criterion's `state` and `note` – the keys alone: `MilestonesTable` and `DodItemsTable` ask *edit* for any other key in
  the patch, for a gate's status and decision, for inserts and deletes (`ProjectOwnerTests.ReportFillsOutTheMilestones`,
  with a role and with a report share; *read* refused). The server stamps the criterion's `stateChangedBy` and
  `completedAt` as for editors; the History names the project owner.
- **Nothing else opens.** Every other write to `milestones` and `dod_items` still needs *edit*
  (`ForeignIdsAreRefusedTheArraysAreInsertOnlyAndMilestonesStayEditorsToPlan`;
  `ProjectOwnerTests.ReportWritesNothingBelowAnItemYet`, whose criterion case is now its text). Editing the report later changes no milestone,
  deleting it reopens none. An editor's concurrent offline change of the milestone becomes a sync conflict
  (`AnEditorsOfflineChangeOfTheMilestoneBecomesAConflict`).
- **Traceable.** The milestone's and the criteria's History entries in the report's operation carry `byReport`
  (*(by report)*), shown only to a viewer who sees the report; the report's own entry hides the arrays. MCP's
  `create_report` takes `completes` and `meets` (titles or ids, ambiguous ones refused) with the same rules, with a
  write token only.
- **The type flag** `forMilestones` (at most one type, a type for projects) is configuration and only a suggestion in
  the editor (`OneReportTypeAtMostIsSuggestedForMilestoneReports`).
- **Residual:** S-36, S-37, S-44.

### 5.11 Everyone creates items: initiatives (P12, doc 20 §6)

- **The right.** A new area *Initiatives*, *Create* < *Manage*. The upgrade grants *Create* to every group and
  *Manage* to *Members* and *Innovation team*; a new database seeds *Create* for *Viewers*, *Manage* for *Members*. An
  initiative's insert needs *Initiatives: Create* and a live, not archived form available to the user (its *available
  to* groups, or none; admins every form): `InitiativeRules.AuthorizeInsertAsync` (`missing_right`, `missing_access`,
  `validation_failed`; `WithoutTheRightOrAnAvailableFormNothingIsSubmitted`).
- **Forced at creation.** The status is the form's default whatever the device sends (the type's default while that one
  is archived). The server adds the form's *goes to* shares in the insert's operation; a share the batch carries must
  be one of them, group and access, and merges into it; any other is refused (`missing_access`) – a submitter can't
  route an initiative elsewhere at creation (`TheSharesInTheBatchAreExactlyTheForms`). `initiativeFormId` is set
  exactly for initiatives (CHECK) and not patchable.
- **Triage needs *Manage*.** A status patch on an initiative needs *Initiatives: Manage* besides *edit*
  (`OnlyInitiativesManageChangesTheStatus`); the client hides the status picker and the bulk *Status…* without it. The
  write token's ceiling includes *Initiatives: Manage* (triage through `update_item`); its access stays capped at
  *edit*.
- **Floods.** `Initiatives:MaxPerUserPerDay` (20): a rolling 24 hours of what the user created, deleted initiatives
  included, then `daily_limit` naming the limit (`TheDailyLimitStopsAFlood`); the device keeps a refused submission
  as a draft. Files count against `Files:UploadsPerHour` and the disk reserve as any.
- **Forms as configuration.** The four form tables are read-only for everyone (endpoints under *Configuration: Manage*,
  in the endpoint audit matrix); `initiative_form_fields` only where the field is visible. A form asks only fields of
  sections that apply to initiatives, at *Normal*, without group rows for viewing or editing; no scores, no archived
  fields or sections, no person presets. That is checked at saving and unarchiving (409 `initiative_form_unfit`), at the
  package import (the same service) and by both package checkers; a change of a section's level, groups or *applies
  to*, or a field moved to another section, that a form couldn't follow is refused naming the forms (409
  `used_by_initiative_form`; `ChangesThatWouldBreakAFormAreRefused`). So a form never asks for, or shows, more than
  every submitter may see. A deleted group leaves the forms; a form whose last *available to* group goes is archived,
  not opened to everyone (`ADeletedGroupLeavesTheForms`).
- **What a submitter receives:** their own initiatives, not others' (`ASubmittersPullHoldsTheirOwnInitiativesOnly`).
  MCP's `create_initiative` takes only the form's fields (required ones given, presets refused) and assigns no
  *Submitter*, as MCP never assigns a granting role (`McpInitiativeToolTests`).
- **Residual:** S-38, S-39.

### 5.12 The submitter as owner (P12)

- The submitter owns the initiative (decision #9): *manage* – edit, share further (`PUT /api/v1/items/{id}/shares`),
  transfer, delete, assign. The submission also assigns their person as *Submitter* (grants *report*, receives
  requests); it adds nothing to ownership but makes *Request from submitter…* work
  (`SectionsValuesAndFormRequestsWorkOnInitiatives`).
- What they can't: the status and the conversion (*Initiatives: Manage*), and sections other groups edit –
  `innovation-ai`'s *Triage* is editable by *Innovation team* only, so the feedback they read stays read-only for them,
  and they can't remove it either: removing a section from an item takes the section editable for the user, for every
  item type (`ItemSectionsTable`, `missing_access`; the device offers *Remove …* only then).
  Initiatives have no status reports and no milestones (`InitiativesHaveNoReportsAndNoMilestones`).
- **Residual:** S-40.

### 5.13 Conversions (P12, doc 20 §6.7)

- **Origins.** `ItemsTable.ConvertsTo`: ideas and leads become projects, initiatives ideas, projects or notes; any
  other origin is refused (`OnlyTheTypesThatConvertAreOrigins`). The origin must be readable and is marked converted
  only with *edit*; an insert with an initiative as origin also needs *Initiatives: Manage* (`missing_right`) – checked
  only for an origin the user can read, so an unreadable one stays `validation_failed` and tells nothing about it
  (`ConvertingAnInitiativeTakesInitiativesManage`). The target's *Create* right is the insert's. One conversion per
  initiative on the device and in MCP (`already_converted`); two devices converting offline at the same time both get
  through, as for ideas and leads.
- **What comes along:** title, description, colour, cover and attachments, the shares, links, and the persons with
  their roles – the *Submitter* too, which gives the submitter *report* on the new item (decision #10). An idea or a
  project gets the values of the sections that apply to it; the server carries the sections the converter can't see,
  as for idea → project (S-25; `TheIdeaGetsTheSectionsTheConverterCantSee`). Through MCP the shares are capped at
  *edit* (S-08) and a granting role comes as text only.
- **A note** gets the description and, as text, the values of the form's fields only (sections at *Normal* without
  groups), not *Triage*'s or another section's; embedded images are copied without a section.
- **Set on conversion** (`statuses.on_convert`, one per type, not on projects) is configuration and replaced the
  lookup by name: a renamed status no longer changes what a conversion does.
- **Residual:** S-41, S-42.

### 5.14 Menus by access (P11, doc 20 §5)

- The sidebar shows an entry when the user may create there or the device holds something for them (`entryShown`,
  `useNavPresence`, from the local data). Controls whose action would be refused are hidden: *Share* below *manage*
  (items, maps, the map's side panel), *Add to map…* without *Maps: Create* or an editable canvas, the maps'
  *Templates* tab without *Maps: Create*, the list selection and bulk actions without an editable item, a saved view's
  *Shared with everybody* without *Configuration: Manage*, a requested section's banner and fields once the access fell
  below *report*.
- Presentation only: no server change, every check stays where it was, the routes stay reachable. Nothing new is
  revealed: the decision uses rows the device already holds.
- `e2e/no-dead-controls.spec.ts` walks the app as a reader and as a project owner and fails on any visible, enabled
  edit control their device or the server would refuse; a third test finds the controls on the owner's pages, so a
  renamed label fails instead of passing.
- **Residual:** S-43.

### 5.15 Tests added for 1.1

- `PGPM.Tests/Sync/SyncSecurityTests.cs`: `APullHoldsNoPersonOutsideTheUsersData`, and `ALevelNeverReachesTheUncleared`
  `ByPull`, `ByHistory`, `ByMcp`, `ByFiles`, `ByPresence`, `ByTheMcpLog`; the stranger test covers the three new tables.
- `PGPM.Tests/Sync/ConfidentialityTests.cs` (levels, clearances, resets, score and matrix rules, server completion,
  the backfill), `ProjectOwnerTests.cs` (the access matrix, the assign rule, re-stamps and evictions, resets, what
  *report* writes, the report-only pull, the upgrade), `FormRequestTests.cs` (the write path, eligibility, endings,
  revisions), `PersonRefsTests.cs` and `PGPM.Tests/Data/PersonRefsBackfillTests.cs`, `ReportTests.cs`,
  `HistoryTests.cs`, `PGPM.Tests/Content/PersonDirectoryTests.cs`, the video tests in `FileTests`, `MapTests` and
  `PGPM.Tests/Hosting/HostingTests`, `PGPM.Tests/Auth/GroupScaleTests.cs` (groups, members, the reach).
- MCP: `McpProjectOwnerTests`, `McpReportToolTests`, `McpRequestTests`, and in `McpItemToolTests` the group cap, the
  status line, field comments and the directory lookups.
- End to end: `e2e/confidentiality.spec.ts` (the browser-storage check), `project-owners.spec.ts`,
  `form-requests.spec.ts`, `reports.spec.ts`, `persons-on-device.spec.ts`, `map-media.spec.ts`, `history.spec.ts`.
- Doc 20: `PGPM.Tests/Sync/ReportMilestoneTests.cs` (writes through a report), `InitiativeTests.cs` (the insert and
  status rules, the daily limit, the submitter's pull), `ConversionTests.cs` (origins, *Initiatives: Manage*, hidden
  sections), `PGPM.Tests/Config/InitiativeFormTests.cs` (the form rules and the refusals naming forms),
  `PGPM.Tests/Packages/InitiativeFormPackageTests.cs`, `PGPM.Tests/Data/InitiativeUpgradeTests.cs` and
  `OnConvertUpgradeTests.cs` (the upgrade's rights and seeds); MCP: `McpInitiativeToolTests`, and in
  `McpConvertToolTests` and `McpReportToolTests` the new paths; client: `layouts/navigation.test.ts`,
  `local/conversion.test.ts`; end to end: `no-dead-controls.spec.ts`, `report-milestones.spec.ts`,
  `initiatives.spec.ts`, `initiative-forms.spec.ts`, `initiative-submit.spec.ts`, `initiative-convert.spec.ts`.

## 6. Apps and the AI (doc 25)

### 6.1 Method

- **Code review** of what [doc 25](25-apps.md) adds: the sandbox (`apps/sandbox/`: worker, WASI host, driver,
  prologue, limits) and the screen's checks (`screen.ts`, the element registry), the CSP, the synced tables `apps` and
  `app_shares` (`AppTables.cs`) with `AccessService`'s app predicates, the outbox's `via` and `SyncWrite.ViaAsync`, the
  server datasets (`AppServerData`), `AppService` (shares, owner, versions, restore), the AI (`PGPM/Ai/`: providers,
  client and transports, request log, budgets, runs), the harness (`Apps/Harness/`: start checks, tools, edits, prompt),
  the browser's tools (`clientTools.ts`, `agent.ts`), `pgpm.ai` (`sandbox/ai.ts`, `AppAi`), the MCP app tools and
  `McpRights`, the new endpoints (`EndpointAuditTests`).
- **Threat model**, in addition to §1's and §5.1's: untrusted app code (written by an AI or a colleague, shared); an
  editor of a shared app; a viewer without *Apps that write*; text in the data that tries to steer the model; the
  outside provider; a user, an app or a loop that spends money; an *AI: View* reader of the request log; an MCP
  assistant changing apps.

### 6.2 The sandbox

PLM's design, ported: an app's code runs in **QuickJS-NG (WebAssembly, WASI) in a new module worker per run**,
terminated when the run ends, however it ends. It has no DOM, no network, no timers, no storage and no `Intl`; it reads
its datasets from stdin and returns a declarative screen as one marked line, which the page checks again against the
element registry and draws with PGPM's components. Limits: 256 MiB memory, 128 KiB stack, 32 MiB input, a 2 MiB screen,
a time limit of 3–60 s on a clock that runs only while the engine does. The engine file is pinned by its SHA-256. The
only change to the policy is `'wasm-unsafe-eval'` (S-54). Residual: S-53.

**Live apps** ([doc 30](30-live-apps.md) §9): a live app's engine stays alive in its worker while the app is shown and
waits between events – with JSPI where the browser has it, otherwise in `qjs-wasi.asyncify.wasm`, derived from the pinned
file by a pinned Binaryen and pinned by its own SHA-256 (`tools/quickjs.sh derive`); no new CSP source, no cross-origin
isolation. **Nothing happens without a click**: proposals, downloads, questions to the AI and confirmations exist only on
a press's `ev` and end with its handler; timers, inputs and data changes only redraw, and the server's gates of §6.3 hold
unchanged. The time limit holds per step; memory stays capped at 256 MiB for the whole session. A session holds the
viewer's data in its worker for as long as it lives and ends at sign-out, on losing the app and with the tab; nothing new
is stored. `pgpm.notify` shows the app's own text on the user's own device, at most once a minute. The AI's checks of a
live app never reach a model: its questions get a stub answer.

### 6.3 Writes from apps

An app never writes: it **proposes**, in a press, and the viewer applies after confirming – with their own access,
through the outbox, each patch with the revision the run saw. The server's gate for every mutation with `via`: the app
exists and the viewer may use it, the viewer has *Apps that write: Use*, the app has *Write* (and *Delete* for a
deletion), and the table is one of an item's (`items`, `item_shares`, `field_values`, `item_sections`, `milestones`,
`dod_items`, `status_reports`, `item_links`, `assignments` – never apps, maps, settings or persons). `change_log`
records `source = app` and `app_id`; the History names the app. Who may make an app write is the second gate: *Apps that
write: Create* for the writing flags and for any change of the code or datasets of an app that writes; the flags never
from the AI (refused by the table when the source is `ai`) or from MCP (no token carries the right). Residual: S-56,
S-57.

### 6.4 The AI

- **Who**: *AI: Use* to chat (on apps one may edit; an app that writes also needs *Apps that write: Create*) and for
  `pgpm.ai`; *AI: View* for the log; *AI: Manage* for models and stopping others' runs. Nobody gets them automatically.
- **What goes out** (S-59): the static prompt, the user's words, the build notes, the code, the catalogue as the user
  sees it (fields above `Ai:MaxClearance` named but marked), and what the user's browser returns – samples and the
  app's screen as text, both from data without the fields and reports above the cap (S-60). `pgpm.ai` sends what an
  app's code puts in its prompt, only in a press of an app with the *AI* flag.
- **Injection** (S-58): what the browser sends back is marked untrusted, cleaned and scanned, and named as data in the
  prompt; the model's reach is the one app and its versions; its runs of the app apply nothing and ask no AI.
- **Money** (S-62) and **keys** (S-63): budgets and limits at every level; keys only in `.env`, no redirects.
- **The log** (S-60, S-61): `[NotAudited]`, newest 10,000; bodies withheld above the viewer's clearance; the chats are
  their users' own (S-66).

### 6.5 Tests added

- `PGPM.Tests/Ai/AiFoundationTests.cs` (rights per endpoint, providers, withholding, limits, keys),
  `AppHarnessTests.cs` (the run's checks, refused edits, apps that write, `pgpm.ai`'s flag, own chats),
  `PGPM.Tests/Content/AppTests.cs` (rights, sharing, flags, versions, `via`, server datasets, the Trash),
  `PGPM.Tests/Mcp/McpAppToolTests.cs`; the endpoint audit matrix (every AI and app endpoint with its right); the
  stranger test covers `apps` and `app_shares` (`SyncSecurityTests`).
- Client: `apps/sandbox/engine.test.ts` (no network or storage, no `std`/`os`, the stack thief, tampering lies only to
  its own run, recursion, memory, input limits, writes only in a press and with the flags), `run.test.ts` (the time
  limit terminates the worker, the CSRF token only with the flag), `apps/agent.test.ts`, `apps/chat/clientTools.test.ts`
  (the cap on samples); end to end `e2e/apps.spec.ts` (under the production CSP).

### 6.6 Storage of apps (doc 29)

An app keeps entries in `app_records` (docs/02 §15): shared by its users, or one user's own. **Threat** (doc 29 §6): the
code copies what a viewer may see – a confidential field, a report – into a shared entry, where every user of the app
reads it, the author included; or a user reaches another user's own entries. **Controls**, all on the server
(`AppRecordsTable`), whatever the client does:

- **Visibility**: shared entries of the apps the viewer may use, and the viewer's own; never another user's own entries,
  admins included. An entry is written as shared or as the writer's own, never as another user's.
- **The guard** (S-68): a shared entry of an app that reads any dataset beyond `catalogue` and `me` needs the app's
  *Write* flag and the writer's *Apps that write: Use* (`missing_right`), checked on insert, patch and delete against
  the app as it is at the write; *manage* of the app deletes shared entries regardless (clearing what is there shares
  nothing). Apps without PGPM data share only what their users type.
- **No assistant writes**: `source = ai` is refused (`missing_right`), MCP and a `via` too (`not_supported`); the AI's own
  runs write on a copy that is thrown away (doc 29 §5).
- **Bounds**: a value ≤ 64 KiB, 10,000 entries and 8 MiB shared per app, 2,000 entries and 2 MiB per user and app, 50
  collections per scope (`storage_full`), checked under the sync counter's lock – what every device of every user holds.
- **The model** (S-69): `describe_data` shows entries only where they can't hold PGPM data or every level may reach the
  model, as untrusted data.

Tests: `PGPM.Tests/Content/AppStorageTests.cs` (visibility, the guard, *manage*'s clear, AI and MCP, checks, limits under
concurrent batches, merges and conflicts, the Trash and eviction), the stranger test with `app_records`
(`SyncSecurityTests`), `SyncRegistryTests` (the round trip), `AppHarnessTests.DescribeDataListsTheAppsStorageAsData`.
