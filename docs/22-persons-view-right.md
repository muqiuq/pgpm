# PGPM – Browsing the directory needs a right: *Persons: View* (plan)

> Status: built (2026-11-30), with the *Deviations* at the end; decisions #1–#3 as decided, #4–#7 as recommended · narrows doc 18's decision #2 ("everyone searches the whole directory, no new right") and
> doc 20's decision #5: everyone still searches when picking, only browsing needs the right · decisions: §10
> Changes: [01](01-functional-overview.md) §4.6, §16 · [03](03-implementation-reference.md) §3.3 (endpoints), §6.2
> (rights), §7 (MCP), §8.4 (the directory online), §12.12 (person pickers), §15 #15 · [06](06-security-review.md) S-32,
> S-33 · [15](15-project-owners.md) §2.6 · [18](18-persons-on-device.md) §3.3, §5 · [20](20-initiatives-reporting-roles.md)
> rights table, decision #5 · admin guide, user guide

## 1. Goal

Today a user without any right can open *Persons*, browse and filter the whole directory, and open anyone's page.
Browsing the directory and opening person pages will need a new level, **Persons: View**. *Persons: Edit* includes it.

**Assigning stays open to everyone** (decision #3). Every person picker still searches the whole directory, so anyone
can be assigned, named in a person field, placed on a map, or made an owner. What one searches for and picks could be
read from the browser; that is accepted. The right keeps the *list* away, not the people.

## 2. Today

- **The right.** `PGPM/Auth/Rights/Rights.cs` gives *Persons* one level: *Edit*, "Create and edit manual persons,
  and notes on persons. Everybody reads the directory."
- **The directory endpoints.** `PersonsController` has `GET /api/v1/persons`, `/departments` and `/{id}`.
  - They need only a session and return any non-deleted person with every column.
  - The list pages through everybody: up to 50 a page, with filters and sorting.
- **What a device holds.** The sync pull and `POST /api/v1/persons/reconcile` deliver only the persons that
  `PersonRefs.Visible` allows (doc 18 §3.1).
- **Pickers.** `PersonPicker.vue` covers assignments, milestones, person fields and map person cards.
  - It offers the device's persons and, online, a *From the directory* block. That block comes from
    `GET /api/v1/persons` with `search`, `active=true` and `pageSize=30`.
  - A pick is stored on the device (`storeDirectoryPerson`).
  - The owner transfer in `ShareDialog.vue` calls the same list with `users=true` and `pageSize=20`, even before
    anything is typed.
- **Pages.** The drawer entry *Persons* and the routes `/persons` and `/persons/:id` are open to everyone.
  - The global search has *Search the directory for …*, and device persons link to their pages.
  - So do assignees (`AssignmentsPanel.vue`), milestone persons (`MilestonePersons.vue`) and the map side panel's
    *Open in directory*.
- **MCP.** `search_persons` needs no right and pages through everybody, with or without a text.
  `ToolConfig.PersonIdAsync` resolves any id or e-mail. Neither token cap (`McpRights`) includes *Persons*.

## 3. Behaviour

### 3.1 The right

| Level | Allows |
|---|---|
| View | The directory: the Persons page with its list and filters, and a person's page. Picking a person searches all persons without it. |
| Edit | View, plus creating and editing manual persons, and notes on persons. |

**Nobody gets *View* automatically**, on an upgrade or on a new installation (decision #1). Admins have every right,
and groups with *Persons: Edit* now have *View* too. Every other group gets it only from an admin.

### 3.2 With *Persons: View*

Everything works as today.

### 3.3 Without it

- **No directory pages.** There is no *Persons* entry in the drawer; the *Directory* group disappears when it is
  empty. `/persons` and `/persons/:id` lead to the Dashboard (decision #2).
- **Names, not links.** Assignees, milestone persons and persons on maps appear as plain names. The map side panel has
  no *Open in directory*.
- **The global search** has no *Search the directory for …* entry and no persons group; both lead to the gated pages.
- **Pickers work as today.**
  - They offer the device's persons and, online, *From the directory*.
  - That block searches all active persons once two characters are typed, and shows at most 30 hits.
  - Any person can be picked.
- **The owner transfer** searches all active users as today, once two characters are typed (decision #4).
- **The server**
  - Refuses the list, the departments and a person by id with 403 `missing_right` (*Persons*, *View*).
  - Answers the picker search (§5.2) for everyone.
  - Writes accept every person, as today.
- **MCP**
  - `search_persons` needs a text of at least two characters and returns at most 30 hits, with no further pages.
  - "me", ids and e-mails resolve as today, so `assign_person` etc. reach everyone (decision #5).
- **Unchanged:** the pull and reconcile.

## 4. Data model

No change.

- **Existing rights keep working.** Levels are stored by name (`group_rights.level`, lower-case text), so existing
  `('persons', 'edit')` rows stay valid and now rank above *View*.
- **No migration.** `ck_group_rights_level` already allows `'view'`, so there is no migration and no upgrade grant.
- **Seeds and packages stay as they are.** `SeedGroups`, `core` and `innovation-ai` give no Persons right, and keep it
  that way.
- **The package schema:** `spec/config-package.schema.json` changes *Persons* to `"enum": ["View", "Edit"]`.

## 5. Server

1. **The right.** In `Rights.cs`, *Persons* gets the levels `[View, Edit]` with the texts of §3.1.
2. **Endpoints** (`PersonsController`)
   - `List`, `Departments` and `Get` get `[RequireRight(Area.Persons, Level.View)]`.
   - **New: `GET /api/v1/persons/search?text=…&users=true|false`**, the pickers' search, for every signed-in user.
     - `text` is trimmed and must be at least 2 characters. Otherwise 400, with the error on `text`.
     - It returns active persons only. With `users=true`, it returns only the persons of active users (the owner
       transfer).
     - It returns at most **30**, sorted by name. There is no paging and no total, so the directory can't be paged
       through (decision #7).
     - Rows come as the pull delivers them; the picker stores the picked person on the device.
     - Build it from `PersonDirectory.ListAsync` with a fixed `PersonQuery` (`Search = text`, `Active = true`,
       `Users`, page 1, page size 30), and return the items only.
   - `Reconcile` stays session-only.
   - Update the class comment.
3. **MCP.**
   - `search_persons` still needs no right. Without *Persons: View* in the token's rights, it requires `text` (at least
     2 characters) and returns only the first 30 hits. With *View*, it works as today.
   - `McpRights.Ceiling` and `ReadOnlyCap` get `[Area.Persons] = Level.View`, so a token whose user holds *View* can page
     through, and no token ever gets *Edit*. Update the comments that list *Persons* among the administration areas.
   - `ToolConfig.PersonIdAsync` is unchanged.
4. **OpenAPI.** The Debug build writes `PGPM.WebUI/src/api/openapi.json`. Commit it with the change; CI checks it.

## 6. Client (`PGPM.WebUI/src`)

These follow the existing pattern. A `right` on a `NavItem` hides the entry and gates its route. Everything else uses
`session.allows(['Persons', 'View'])`.

1. **Routes.**
   - `layouts/navigation.ts`: the *Persons* entry gets `right: ['Persons', 'View']`, and its comment is updated.
   - `router/index.ts`: the `person` route (`/persons/:id`) gets `meta.right: ['Persons', 'View']`.
2. **Links.** Without *View*, the person is plain text in `components/items/AssignmentsPanel.vue` and
   `views/items/milestones/MilestonePersons.vue`. `maps/chrome/MapSidePanel.vue` hides *Open in directory*.
3. **Global search.** `components/GlobalSearch.vue` leaves out the directory entry and the persons group without
   *View*. The persons group comes from `local/search.ts`.
4. **The search client.** `api/persons.ts` gets `search(text, { users })` for `GET /api/v1/persons/search`; update its
   comment.
5. **Pickers.** `components/items/PersonPicker.vue` calls `personsApi.search(query)` instead of `list(...)` for
   everyone. Its behaviour is unchanged: it already waits for 2 characters and shows at most 10 directory hits beside
   the device's.
6. **Owner transfer.** `components/share/ShareDialog.vue` calls `personsApi.search(text, { users: true })` for everyone.
   Before 2 characters it offers nothing, as the pickers.
7. **Generated types and test catalogue.**
   - Run `tools/npm.sh run gen:api` for `api/schema.d.ts`.
   - `test/catalogue.ts` gives *Persons* `['View', 'Edit']`.
8. **To check:** before the catalogue is loaded, `holds()` in `api/rights.ts` accepts only the exact level. Make sure
   the catalogue is loaded or cached (`stores/session.ts`) before the route guard decides. Otherwise a *Persons: Edit*
   holder is sent away from `/persons` on a cold start.

## 7. Upgrade

- **What changes for users.** After the upgrade, only admins and holders of *Persons: Edit* see the Persons page and
  person pages. Assigning and the owner transfer work for everyone as before.
  - The release notes say so.
  - The admin guide says to give *Persons: View* to the groups that should browse the directory.
- **Rights change at once.** Changing a group's rights forgets its members' sessions (`GroupService.SetRightsAsync`),
  and a live client receives `session/rights_changed`.
- **No sync reset.** *View* doesn't change what a device holds, so none is needed (docs/03 §6.2: "Rights don't change
  visibility").

## 8. Tests

- **Server (`PGPM.Tests`)**
  - `Content/PersonDirectoryTests`:
    - Without the right, list, departments and get return 403 `missing_right` (*Persons*, *View*).
    - With *View*, the whole directory is listed.
    - Without the right, the search finds anyone with 2 characters. It returns active persons only, and `users=true`
      returns only active users' persons.
    - The search returns at most 30, gives 400 for fewer than 2 characters, and has no paging.
    - Reconcile works without the right.
  - `Hosting/EndpointAuditTests`: the three endpoints move to *Persons: View* in the matrix; the search and reconcile
    are signed-in.
  - `Auth/AdministrationTests.TheRightsCatalogueIsTheDocs`: the catalogue has *Persons: View* and *Persons: Edit*.
  - MCP:
    - `McpItemToolTests`: without *View*, `search_persons` needs a text and stops at 30; with *View*, it pages as
      today. `assign_person` by e-mail reaches anyone, as today.
    - `McpTokenTests`: `McpRights.For` caps *Persons* at *View*.
- **Client unit tests**
  - `layouts/navigation.test.ts`: *Persons* appears only with *View*; it is no longer "the Dashboard and Persons for
    everyone".
  - `components/items/PersonPicker.test.ts`: the mocks use `search` instead of `list`, with and without a session that
    has *View*.
  - `components/share/ShareDialog.test.ts`: the owner search uses `search` with `users`; nothing is offered before 2
    characters.
  - `components/GlobalSearch.test.ts`: the directory entry and persons appear only with *View*.
- **End-to-end (`e2e/`)**
  - `persons-on-device.spec.ts` keeps its team without a Persons right. Its *From the directory* assignment now proves
    that picking works without *View*.
  - `map-media.spec.ts`: the person tool still works; *Open in directory* is hidden for its team, which has no *View*.
  - `no-dead-controls.spec.ts`: `commonPages` opens `/persons` only for users with the right, and the expected drawers
    lose *Persons* for the others.
  - `a11y.spec.ts` visits `/persons` as a user who has the right.
  - `project-owners.spec.ts` and the owner transfer type at least 2 characters.

## 9. Steps

1. **Server:** the right, the gated endpoints, the search endpoint, MCP, the package schema, `openapi.json` and the
   server tests.
2. **Client:** the routes, the links, the global search, `personsApi.search` in the pickers and the owner transfer, the
   generated types and the unit tests.
3. **End-to-end:** the Playwright specs.
4. **Documentation:**
   - Replace "everybody reads the directory" with "everybody searches when picking; browsing needs *Persons: View*" in
     the files listed under *Changes* above.
   - Add the upgrade note to the release notes.
   - Mark doc 18's decision #2 and doc 20's decision #5 as narrowed by this doc.

**Done when:**
- `dotnet test` and the client checks (`check:api`, lint, unit tests) pass, and so does the Playwright suite.
- By hand, a user in a group without rights:
  - sees no *Persons*, and `/persons` and `/persons/<id>` lead to the Dashboard;
  - sees plain names on a shared item;
  - can still assign anybody through *From the directory*;
  - gets 403 from `GET /api/v1/persons`.
- Once an admin gives the group *Persons: View*, the Persons page and person pages come back.

## 10. Decisions

| # | Question | Decision or recommendation |
|---|---|---|
| 1 | Who gets *Persons: View*, on an upgrade and on a new installation? | **Decided 2026-11-30:** nobody automatically; admins grant it. |
| 2 | Without *View*, may one open the page of a person on one's own items? | **Decided 2026-11-30:** no. Person pages are gated too, and names are plain text. |
| 3 | Without *View*, may one assign any person? | **Decided 2026-11-30:** yes. The pickers search the whole directory for everyone. That what one searches for can be read from the browser is accepted. Only the list and person pages need the right. Writes stay as they are. |
| 4 | The owner transfer without *View* | It searches all active users as today, through the same search. |
| 5 | MCP tokens | *Persons: View* in both caps, never *Edit*. Without *View*, `search_persons` behaves like the pickers' search. Lookups by id or e-mail stay as they are. |
| 6 | Markdown links to `/persons/…` in texts | They stay links. Without the right, the route guard leads to the Dashboard. |
| 7 | The search's limits | At least 2 characters, at most 30 hits, active persons only, no paging. This is enough for every picker (they show 10 directory hits), and the list can't be paged through. |

## Deviations

As built: everything of §5–§8, and the documentation of §9 step 4. Where the build differs from the plan, or adds to it:

| # | Plan | As built |
|---|---|---|
| 1 | §6.6: a line "Type at least two characters" in the owner field. | No line: the field's `minLength` keeps its list closed before 2 characters, as the pickers do. |
| 2 | §6.2: *Open in directory* hidden in `MapSidePanel.vue`. | The map's components don't read the session: `MapView` passes `personPages` (*Persons: View*) through `MapCanvas` and `MatrixMap` to the side panel, `true` by default. |
| 3 | §6.3: no directory entry and no persons in the global search. | Also no offline line about persons there: without *View* it finds none. |
| 4 | §6.8: check the cold start. | A first visit waits for the catalogue (as before). With an offline copy from before the upgrade the first check uses the old catalogue (Persons: Edit only), so one navigation to `/persons` may still lead to the Dashboard. The session's `can()` now reads the catalogue, so the drawer and every check follow it as soon as the new one is loaded. |
| 5 | §5.3: `search_persons` without *View* returns only the first 30. | It also refuses a `cursor` (`invalid_argument`) and leaves out `total` and `nextCursor`, so the directory's size isn't told either. |
