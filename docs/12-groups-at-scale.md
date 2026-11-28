# PGPM – Groups at scale (plan)

> Status: built (2026-11-28) · package **P3** of [09](09-roadmap-1.x.md) · wish W2
> Changes: [01](01-functional-overview.md) §4.2, §15.2 · [02](02-data-model.md) §3 `groups`, §13 `user_settings` ·
> [03](03-implementation-reference.md) §3.3 (admin endpoints), §6.3, §7.3–§7.4, §12.6, §12.11 (share UI), §17 · decisions to confirm: §9

## 1. Goal

Every place where groups are chosen, listed or preselected works as well with **2,000 groups** as with five. The access
model doesn't change: shares, rights and section restrictions stay as they are.

## 2. Where groups are chosen today

| Place | Today | Problem with many groups |
|---|---|---|
| `ShareEditor` (create dialogs for items, *New map*, *Place*, template default shares) and the *Share* dialog | one row per group, each with a select (*No access* … *Manage*), in an 18rem scroll box | hundreds of rows to scroll through; nothing to search |
| Default sharing of a new item | **all** the creator's groups at *edit* (docs/01 §4.2) | a member of 30 groups shares every note with 30 groups |
| Section dialog (*visible / editable for groups*) | one row per group with a select | as above |
| User drawer and *New user* | a multi-select of all groups | a long, unsorted list |
| Group page, *Add member* | loads up to 500 users into a select | users beyond 500 can't be added |
| *Groups* admin list | all groups, no search, no paging | slow and unusable beyond a few hundred |
| List filter *Shared with*, matrix filter *shared with groups* | a multi-select of all groups | long, unsorted |
| MCP `list_config include=groups` | every group | thousands of tokens of an AI assistant's context |

## 3. Behaviour

### 3.1 One group picker

`GroupPicker` (new) replaces every list of all groups:
- A search field (name and description, as you type, accents ignored). Offline it searches the synced `groups` rows.
- The results are ranked: **my groups** first, then groups **I used recently** for sharing (the last 10, per user),
  then alphabetical. Without a search text it shows these first two blocks.
- Each result shows the name, the description cut to one line, and a *Microsoft* tag when an Entra app role manages
  the group.
- Keyboard: arrows, Enter adds, Esc closes. It is an accessible combobox (PrimeVue `AutoComplete`, docs/03 §12.10).

### 3.2 Access lists show only what is granted

`GroupAccessList` (new) replaces `ShareEditor`'s list of all groups:

```
Share with
  Innovation team          [ Edit   ⌄ ]  ✕
  Review board             [ Read   ⌄ ]  ✕
  [ + Add group…  (search)                 ]
  Owner (you) and admins always manage it.
```

- Only the groups with access are listed, each with its level and a remove button.
- *Add group…* is the `GroupPicker`. An added group starts at the level most used in this list, otherwise *Read*.
- The same component, with the levels *View* / *Edit*, replaces the section dialog's group list.
- Template default shares, *New map*, *Place* and the *Share* dialog all use it.
- The *Share* dialog adds a line on reach: *About 140 people have access*. This is a server count, online only like the
  dialog.

### 3.3 Default sharing of new items

The rule "all the creator's groups at *edit*" goes (decision #1). New rule:
1. Projects from a template: the template's default shares, as today.
2. Otherwise **my default sharing**, a personal setting (*Account → Default sharing*), a `GroupAccessList`.
3. Without one: the groups an admin marked **Preselect for new items** (new group flag) among the creator's groups, at
   *edit*.
4. Without any: private. The dialog says *Only you and admins will see it* before saving.

The create dialog still shows the preselection and lets the user change it before saving, offline too.

### 3.4 Administration

- **Groups list**: server-side search, sort (name, members, created) and paging; columns *members*, *rights* (a
  summary), *Microsoft app role*, *preselect*.
- **Group page, members**: search and paging over the members; *Add members* searches users on the server (name,
  username, e-mail) and adds several at once. *Paste a list* takes usernames or e-mail addresses, one per line, and
  reports those it didn't find.
- **User drawer**: the user's groups as chips with remove, and *Add group* as the `GroupPicker`. Groups managed by an
  Entra app role are shown locked, as today.

### 3.5 Filters and MCP

- The list filter *Shared with* and the matrix filter use the `GroupPicker`, with several picks shown as chips.
- MCP `list_config`: `include=groups` takes an optional `groupQuery` (name contains) and returns at most 100 groups,
  plus a `groupsTruncated` flag. The tool description says to search.

### 3.6 Not part of this change

- **Syncing Entra security groups** into PGPM groups (question Q8 of doc 09). Today Entra app roles bind groups. If the
  many groups come from Entra, a group directory sync is a package of its own.
- Nested groups and group categories (decision #4).
- Changing who may see group names: all users receive all group names, which they need for the picker.

**Fewer groups through roles:** P6 lets an assignment's role grant access (doc 15). Many groups exist only to share one
project with its team; with P6 the team gets access by being assigned. P3 makes many groups bearable, and P6 makes many
of them unnecessary.

## 4. Data model

| Table | Change |
|---|---|
| `groups` | `preselect_for_new_items` bool not null default false (delivered to clients) |
| `user_settings` | key `share:default`: `{ shares: [{ groupId, access }] }`; key `share:recent`: `{ groupIds: [...] }`, the last 10. Both are synced per user, like other settings. |

No other change. Rows of deleted groups are already hidden (docs/02 §3), so the picker never offers them.

## 5. Server

- `GET /api/v1/groups`: `search`, `sort`, `page`, `pageSize`, and `memberCount` per group. A group's members come from
  `GET /api/v1/users?groupId=…`, which already searches (username, name, e-mail), sorts and pages; the group page
  uses it instead of loading 500 users.
- `POST /api/v1/groups/{id}/members` takes several user ids. `POST …/members/resolve` maps pasted names or e-mail
  addresses to users and returns those not found.
- `GET /api/v1/items/{id}/shares/reach` and the same for maps: the distinct number of users with access, *manage* only.
- `PUT /api/v1/groups/{id}`: `preselectForNewItems`.
- MCP `ToolConfig`: `groupQuery`, the cap of 100, `groupsTruncated`.
- Configuration packages: groups seeded by a package carry `preselectForNewItems`.

## 6. Client

| Where | Change |
|---|---|
| `components/share/GroupPicker.vue` (new) | §3.1, over `useGroups()` plus the session's group ids plus `share:recent` |
| `components/share/GroupAccessList.vue` (new) | §3.2, levels given by the caller (item access or section view/edit) |
| `components/share/ShareEditor.vue` | becomes a thin wrapper of `GroupAccessList` (keeps its `v-model` of `ShareSpec[]`) |
| `views/items/ItemCreateDialog.vue`, `views/maps/NewMapDialog.vue`, `views/maps/PlaceDialog.vue`, `local/templates.ts` | the default-sharing rule of §3.3 |
| `components/share/ShareDialog.vue` | reach line |
| `views/admin/sections/SectionDialog.vue` | `GroupAccessList` with *View* / *Edit* |
| `views/admin/GroupsView.vue`, `GroupView.vue`, `UsersView.vue` | server search and paging, *Add members* and *Paste a list*, chips |
| `views/account/` | *Default sharing* |
| `components/items/ItemFiltersPanel.vue`, `views/maps/MatrixConfigDialog.vue` | `GroupPicker` for filters |

## 7. Tests

- **Server:**
  - group and member search, sort, paging;
  - bulk add and resolve;
  - the reach count (admins counted once, inactive users not counted);
  - `preselect` in packages;
  - MCP truncation.
- **Client:**
  - `GroupPicker` ranking (mine, recent, alphabetical) and accents;
  - `GroupAccessList` add, level, remove;
  - the default-sharing rule's four cases, offline included;
  - the section dialog with the list.
- **End-to-end:**
  - a seeded stack with 2,000 groups;
  - share an item by searching a group;
  - add 3 members by pasting their e-mail addresses;
  - the create dialog preselects the personal default;
  - axe audit of the dialogs;
  - the time to open the *Share* dialog stays under 200 ms.

## 8. Steps

| Step | Content | Size |
|---|---|---|
| 1 | `GroupPicker`, `GroupAccessList`; replace the share editor and the section dialog list; tests | M |
| 2 | Default sharing: group flag, personal setting, create dialogs; tests | S |
| 3 | Administration: server search and paging, members, bulk add, user drawer chips; MCP cap; tests | M |
| 4 | End-to-end with 2,000 groups, docs (01 §4.2, admin and user guides) | S |

## 9. Decisions to confirm

| # | Question | Recommendation |
|---|---|---|
| 1 | Default sharing of new items (also docs/01 §18.2 #1) | **Confirmed 2026-11-28:** template defaults, then the personal default, then groups flagged *Preselect for new items*, otherwise private (§3.3). |
| 2 | Show the number of people with access in the *Share* dialog | Yes. It makes over-sharing visible. |
| 3 | Target size | 2,000 groups and 10,000 users. Beyond that, measure again. |
| 4 | Group categories (department, team, project …) or nested groups | Not now. Search and ranking first. Categories are cheap to add later as a filter in the picker. |
| 5 | Where do the groups come from (doc 09 Q8)? | If Entra security groups, plan a group directory sync as a separate package after P3. |

## Deviations

What the build did differently from the plan above, or added to it:

| # | Plan | As built |
|---|---|---|
| 1 | §3.1: without a search text the picker shows my groups and the recent ones. | These two blocks lead, then the rest fills up by name to 20 suggestions, so a small installation sees all its groups at once. A search offers at most 50 and says how many more match. Each suggestion is tagged *Your group* or *Recent*. |
| 2 | §3.1: a *Microsoft* tag for groups an Entra app role manages. | The synced `groups` rows carry a computed `managedByEntra` (the app role itself stays server-only). The migration re-stamps the groups that have an app role, so devices receive the flag. |
| 3 | §5: `GET /api/v1/groups` with `memberCount`. | The count keeps its existing name `members`; `createdAt` is added for the sort. The search also matches the Entra app role. `GroupDetail` no longer lists the members, only their count: the group page reads them paged from `GET /users?groupId=`. |
| 4 | §5: bulk add and resolve. | Also `DELETE /api/v1/groups/{id}/members/{userId}`, since a paged member list can't send the full list to `PUT …/members`. `POST …/members/resolve` takes `{ text }`: one username or address per line, also separated by commas or semicolons, `Name <address>` as Outlook copies it; at most 1,000 entries. |
| 5 | §3.2: the reach line. | It counts the saved sharing ("… have access now"), read when the dialog opens: exact up to 20 people, then rounded to two digits ("About 140 people"). |
| 6 | §3.3: the personal setting. | An empty list means no personal default (the preselected groups apply). The create dialog names where its preselection comes from while it is unchanged. `share:recent` gets the groups a user picks: added to a create dialog's preselection or in the *Share* dialog (an accepted preselection writes nothing, so it adds no pending change offline). |
| 7 | §5: packages carry the flag. | `core` preselects *Members*, `innovation-ai` the *Innovation team*. Both packages are now version 1.1.0, so an existing installation sees the update under *Configuration packages*. An upgrade sets no flag by itself: until an admin sets one (or imports 1.1.0), new items are private unless the creator has a default sharing. |
| 8 | §6: filters. | The *Gate decisions* list's *Shared with* filter uses the picker too. |
| 9 | §8 step 4: docs 01 §4.2, the admin and user guides. | Left to the final documentation pass of the 1.x packages. |

