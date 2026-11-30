# PGPM – Hollow shapes, locked layers and a group's projects (plan)

> Status: built (2026-11-30), packages **P25–P29**, with the *Deviations* at the end; decisions all as recommended ·
> wishes W29–W33 (§1) · decisions: §11
> Builds on maps (docs/01 §12.2–§12.6, docs/03 §13), the sync of map rows (docs/02 §9, §11) and the group page
> (doc 12 §3.4)
> Changes: [01](01-functional-overview.md) §12.2, §12.5, §12.6 · [02](02-data-model.md) §9 `map_layers` ·
> [03](03-implementation-reference.md) §3.3 (endpoints), §13.4 · `spec/config-package.schema.json` · admin guide (group
> page) · user guide (maps: layers)

## 1. The wishes

As written on 2026-11-30, numbered on from doc 23:

| # | Wish | Package |
|---|---|---|
| W29 | On a map, a click on a rectangle **without fill** opens its settings. It shouldn't. | **P25** |
| W30 | Elements on a **locked layer** can't be clicked or selected, and this is **configurable**. | **P26** |
| W31 | Someone who keeps clicking an element of a locked map (about **10 times on the same element** in a short time) gets a **hint next to the Layers button**. | **P27** |
| W32 | A locked layer **stays locked on every device** ("not sure if that already is like that"). | It already does (§2.4). **P28** adds the tests that prove it. |
| W33 | `/admin/groups/<id>` lists the **projects the group is assigned to**. | **P29** |

| Package | Size | Depends on |
|---|---|---|
| P25 Hollow shapes | S | – |
| P26 Locked layers: click through, configurable | M | – (build after P25: both change what a click hits) |
| P27 The lock hint | S | P26's hit test |
| P28 Locks on every device: tests | XS | P26 (its browser test clicks a locked element) |
| P29 A group's projects | M | – |

---

## 2. Today

### 2.1 What a click hits

`MapCanvas.vue` `onPointerDown` takes the element from the event's target (`elementIdOf`: the closest
`[data-element-id]`), so the browser's SVG hit testing decides. `pressElement` then **selects** that element,
whatever its layer, and a selection opens the side panel (`panelContent` → `MapSidePanel`).

### 2.2 Shapes without fill (W29)

- *Fill → None* in the style editor stores `style.fill = 'none'`.
- `styles.ts` `paint()` turns `none` (and `transparent`) into **`transparent`**. `ShapeElement.vue` then draws the
  body with `fill="transparent"`.
- SVG's default `pointer-events: visiblePainted` treats every fill other than `none` as painted, `transparent`
  included. So the empty inside of a hollow rectangle or ellipse is hit like a filled one. A click selects the shape
  and opens its style settings, and nothing under it can be clicked.

### 2.3 Locked layers (W30)

Today a lock means *can't be changed*, not *can't be selected*:

| Action on an element of a locked layer | Today |
|---|---|
| Click | **Selects it**, and the side panel opens with its style fields disabled (`MapSidePanel` `canChange`). |
| Drag, nudge, resize, line ends, inline text | Blocked (`isMovable`, `lineEditable`, `isMovableOrLine`). |
| Rubber band, Ctrl+A | Skip locked layers. |
| New elements | Go to the topmost visible unlocked layer (`editor.activeLayer`). |
| **Delete key, Cut** | **Remove it.** `onKeydown` and `onCut` check only `canEdit`, and `editor.remove` doesn't look at the layer. This is a bug. |
| Bring forward / send backward (keys) | **Reorders it**: the same gap. |

**Why it matters.** All four seeded map templates (*Impact field canvas*, *Crazy 8s*, *Customer journey*, *Use-case
funnel* in `Packages/BuiltIn/innovation-ai.pgpm.json`) draw 18–26 background shapes on a **locked** layer
(*Quadrants*, *Frames*, *Grid*, *Columns*) under an empty, unlocked layer. On every map made from them, a click
anywhere on the background selects a frame and opens its panel. It should pan or close the panel instead.

**A trap for any new rule.** The matrix map's cards are a virtual layer with `is_locked: true` (`MatrixMap.vue`).
They are locked so they can't be dragged, but a click must still open the item.

### 2.4 Lock state across devices (W32)

The lock is already shared, by design (docs/01 §12.6: "Layer visibility and lock state are shared"):

- **It is stored on the map.** `map_layers.is_locked` is a column of a synced table (docs/02 §9). `LayerPanel` calls
  `editor.setLayerLocked`, which puts a patch of `map_layers` in the outbox as one undo step.
- **The server accepts it** from anyone with *edit* on the map (`MapLayersTable.Patchable` has `isLocked`).
- **Other devices follow it.** Devices online follow `map_layers` live (`localSource.ts`). Devices offline get it at
  their next sync. Two offline toggles of the same layer meet as a sync conflict (docs/01 §12.10).
- **Only the eye has a personal part.** With read access, the eye hides a layer for oneself
  (`user_settings` `map:<id>` `hiddenLayerIds`). That follows the user to their other devices, not to other users.

What is missing is a test: no unit or browser test locks a layer at all.

### 2.5 The group page (W33)

`views/admin/GroupView.vue` shows the group's rights, its settings and its members (`GET /users?groupId=`, paged on
the server). Nothing says what the group is shared with.

- **How a group reaches an item.** Only through **`item_shares`** (`group_id`, `access`: read, report, edit, manage;
  docs/02 §4). Templates and initiative forms add groups by writing such shares into each new item.
- **What already exists.** The table has an index on (`group_id`, `item_id`). The projects list can filter
  *Shared with* a group (`itemList.ts` `groupIds`), but only on the device, and the URL doesn't carry the filter.

---

## 3. P25 – Hollow shapes (W29)

**Behaviour.** A rectangle or ellipse whose fill is *None* is only its outline and its label. A click inside it reaches
what is below: an element, or the background (pan, close the panel). A click on its edge or on its text selects it, as
today.

**Build** (`maps/styles.ts`, `elements/ShapeElement.vue`):

1. `resolveStyle` also reports whether the fill is none: `hollow: boolean`. It is true when the stored fill is `none`
   or `transparent`; a kind's default fill never is.
2. `ShapeElement` draws a hollow body with `fill="none"`. The picture is the same, but the inside isn't hit.
3. A transparent **edge** goes on top, like a line's `.hit` path in `LineElement.vue`: the same rect or ellipse with
   `fill="none"`, `stroke="transparent"` and width `max(14, strokeWidth + 8)`. The outline stays easy to hit, even at
   1.5 px or with *Stroke → None*.
4. On a hollow shape, the label's text takes clicks (`pointer-events: auto` on its `span`, not on the box). A frame
   titled *Discover* can be picked by its title (decision #3).

**Unchanged:**

- Text elements stay clickable over their whole box: a text box has no edge to aim at.
- Icons keep their hit square.
- A line end dropped inside a hollow shape still attaches to it (`targetAt` is geometric).
- Rubber band and Ctrl+A select hollow shapes as before.

A double-click inside a hollow shape no longer edits its text. A double-click on the edge or the label does, and so
does Enter on the selected shape.

---

## 4. P26 – Locked layers: click through, configurable (W30)

### 4.1 Behaviour

A locked layer gets a **mode**, chosen per layer (decision #1):

| | Unlocked | **Locked** (the default when locking) | Locked, selectable |
|---|---|---|---|
| Click | Selects | **Goes through**: to the element below, else to the background (pan, close the panel) | Selects. The panel shows the element's own settings read-only; an item card's item stays editable, as today. |
| Hover cursor | Pointer | Default (as today) | Default |
| Drag, resize, nudge, text, style, delete, cut, reorder, move to layer | Yes | No | No |
| Rubber band, Ctrl+A | Yes | No | No |
| Deep link `?focus=element:` | Selects | Selects (read-only panel) | Selects |
| A line end dropped on it | Attaches | Attaches | Attaches |

- ***Locked, selectable*** suits a layer of item or person cards that should stay in place while people still open
  them.
- ***Locked*** suits backgrounds, frames and grids, which is what the seeded templates lock.
- The matrix map's virtual card layer is *Locked, selectable*.

### 4.2 Layer panel

The lock button (`chrome/LayerPanel.vue`) opens a small menu instead of toggling:

- **Unlocked**: elements can be selected and changed.
- **Locked**: elements can't be selected or changed; clicks go through.
- **Locked, selectable**: elements can't be changed; a click shows them.

Below the three choices: *Locks apply to everybody* (§6).

- **The button.** The current mode is checked. The icon is `pi-lock-open` or `pi-lock`, and the label names the mode
  (*Background: locked, clicks go through*).
- **Read access.** The row shows the lock icon as today, with the mode as its title.
- **Undo.** Each choice is one undo step (*Lock layer*, *Unlock layer*, *Make layer selectable*).

### 4.3 Data

`map_layers.locked_selectable bool not null default false` (on the wire: `lockedSelectable`). Together with
`is_locked`, it says whether the layer's elements can still be selected. It is shared like the lock. See §8 for the
upgrade.

### 4.4 Build

- **`MapCanvas.vue`**
  - `throughLayers`: the ids of layers that are locked and not `locked_selectable`.
  - `pickAt(e)` replaces `elementIdOf(e.target)` in `onPointerDown` and in `elementAt` (double-click):
    1. The target's element, if its layer isn't a through layer.
    2. Otherwise the first element in `document.elementsFromPoint(x, y)` that isn't on a through layer.
    3. Otherwise nothing: the press is on the background.

    It also returns the topmost element under the pointer when that element's layer is locked (either mode), for
    P27.
  - Cost: `elementsFromPoint` runs only when the target is on a through layer, once per press.
  - Hollow shapes: the browser still decides what is hit, so P25 works the same way here.
  - Unit tests: without `elementsFromPoint` (jsdom), an element on a through layer counts as background.
  - The rest of a press is unchanged: `pressElement` selects, and `isMovable` keeps a locked element in place.
- **`editor.ts`.** One guard, `unlocked(ids)`, used by `remove`, `reorder`, `setStyle`, `setConfig`, `setText`,
  `move`, `setFrame`, `setLineEnd` and `moveToLayer`. It leaves out elements on locked layers.
  - This closes the Delete, Cut and reorder gap of §2.3 for every caller (keys, side panel, cut) in one place.
  - Undo and redo stay as they are: they put back what the user did.
- **`MatrixMap.vue`.** The virtual layer gets `locked_selectable: true`.
- **`MapSidePanel.vue`.** Unchanged. It already disables changes for a locked element and marks its layer
  *(locked)*.
- **`templates.ts` and `local/maps.ts`.** *New map from template* and *Duplicate…* copy the new column along with
  `is_locked`.
- **Server:**
  - `MapLayerEntity.LockedSelectable` and the migration.
  - `MapLayersTable.Patchable` gets `lockedSelectable`.
  - MCP `get_map` names it with each layer.
  - The package importer and the export read and write it; `spec/config-package.schema.json` gets the optional key
    (default `false`).

---

## 5. P27 – The lock hint (W31)

### 5.1 When it appears

- **What counts.** In the select tool, a **press on an element of a locked layer that moves nothing** counts.
  - On a *Locked* layer: a press that went through to the background, or to an element that can't be moved either.
  - On a *Locked, selectable* layer: any press on it (the user is trying to drag it).
  - A press that reaches a movable element below doesn't count: the user got something.
  - "The same element" is the topmost locked element under the pointer, as `pickAt` reports it.
- **The threshold.** **10 presses on the same element within 8 s** show the hint. The window slides: the last 10
  presses span at most 8 s. A press anywhere else starts the count over.
  - The constants `LOCK_HINT_PRESSES = 10` and `LOCK_HINT_WINDOW_MS = 8000` live in a small pure module,
    `maps/lockHint.ts`: `nextStreak(streak, elementId, now) → { streak, show }`. It is tested like `culling.ts`.
- **Every layer locked or hidden.** Then no layer takes new elements (`editor.activeLayer` is null), and a press with a
  placing tool (rectangle, note, …) does nothing today. In that case the hint shows at the **first** press, since
  nothing else tells the user why.
- **Who sees it.** Only users who can edit, because they can unlock. With read access there is nothing to unlock
  (decision #5).
- **How often.** At most once per layer while the map is open. Unlocking the layer, or closing the hint, ends it.

### 5.2 What it shows

A small callout to the right of the **Layers** button, pointing at it (`chrome/LockHint.vue`):

> **This layer is locked**
> *Background* is locked: its elements can't be selected or moved.
> [Show layers] [Unlock *Background*] [×]

- **Where it lives.** In the canvas's `.left` box, not inside the toolbar: the toolbar's `overflow-y: auto` would clip
  it. `MapToolbar` exposes its Layers button so the callout can line up with it.
- **Every layer locked:** **The map is locked**. *Every layer is locked, so nothing can be selected, moved or added.*
  [Show layers] [×]
- **The actions.** *Show layers* opens the layer panel and highlights the layer's row. *Unlock* unlocks the layer for
  everyone, as one undo step; its tooltip says *Unlocks it for everyone*.
- **Panel already open.** The layer's row is highlighted instead of showing the callout.
- **Accessibility and closing.** `role="status"`, so it is announced politely. Escape or × closes it, and it goes by
  itself after 15 s.
- **Phones.** It stays within the screen (`max-width: calc(100vw - 80px)`, like the layer panel).

---

## 6. P28 – Locks on every device (W32)

The behaviour doesn't change (§2.4). These tests prove it:

- **Browser test** in `e2e/maps.spec.ts`, next to *two users co-edit a map live*:
  1. Ana locks a layer on her device.
  2. Ben's layer panel shows it locked within the live latency (< 1 s), and Ben's click on one of its elements doesn't
     select it (P26).
  3. Ben reloads: the layer is still locked.
  4. Ana unlocks it offline and reconnects: Ben sees it unlocked.
- **Unit test** in `dataSourceBehaviour.ts`: a patch of `is_locked` and `locked_selectable` round-trips through the
  memory source and the local source.
- **In the app.** The lock menu says *Locks apply to everybody* (§4.2), as the user guide already does.

---

## 7. P29 – A group's projects (W33)

### 7.1 Behaviour

The group page gets a panel **Shared with** in the right column, under *Members*, built like the members list:

- **Type.** A choice of **Projects** (the default), Initiatives, Ideas, Leads and Notes, each with its count
  (decision #7).
- **Rows.** The key and title (a link to the item), its status, and the group's access as a tag (*Read*, *Report*,
  *Edit*, *Manage*).
- **Order and paging.** Sorted by key, 25 per page. A search on the title and the key (`P-12` or `12`) appears from
  6 rows on, as for members.
- **What is left out.** Items in the trash. With none left: *Not shared with any project.*
- **Read-only.** Shares are changed on the item, through *Share*, which checks reach and writes the item's History
  (decision #8).
- **Delete dialog.** It names what goes: *Its 4 members lose what it gave them. It is shared with 12 projects and 3
  ideas; those shares end.*

### 7.2 Server

- **The endpoint.** `GET /api/v1/groups/{id}/items?type=project&search=&sort=&page=&pageSize=` in `GroupsController`
  (`[RequireAdmin]`, `[NotAudited("A lookup: it changes nothing.")]`).
  - It returns `Paged<GroupShareItem>` with `GroupShareItem(Guid ItemId, ItemType Type, string Key, string Title,
    string? Status, ItemAccess Access, DateTime UpdatedAt)`.
  - It answers 404 for an unknown or deleted group, like `GET /groups/{id}`.
- **The query.** The group's live `item_shares`, joined with the live items of the type and their status names.
  - Search: the key's number and the title (`ILIKE`).
  - Sort: `key` (the default), `title`, `access` or `updated`.
  - The index on (`group_id`, `item_id`) serves it.
- **No access filter.** Admins have *manage* on every item (docs/02 §4.1). Titles carry no confidentiality level: doc
  14's levels are on sections.
- **Counts.** `GroupDetail` gets `Shared: IReadOnlyDictionary<ItemType, int>` for the type choice and the delete
  dialog, from one grouped count query.

### 7.3 Client

- **`api/admin.ts`.** `adminApi.groups.items(id, query)`, with `openapi.json` from the Debug build and `gen:api`.
- **`GroupView.vue`.** The panel uses `useServerTable` (key `[...adminKeys.groups, id, 'items', type]`), a `Select`
  for the type and tags for the access. The delete dialog gets the new text.
- **Why the server and not the device.** The admin pages already work online, and the server holds every share. An
  admin's device may still be syncing.

---

## 8. Data model and upgrade

- **One migration:** `map_layers.locked_selectable bool not null default false`. Docs/02 §9 gets the row.
- **Behaviour that changes on upgrade:**
  - **Elements of existing locked layers can no longer be clicked** (decision #2). On maps made from the seeded
    templates, a click on the background pans and closes the panel. Setting a layer to *Locked, selectable* brings
    back the old behaviour.
  - A click inside a hollow rectangle or ellipse goes through.
  - Delete, Cut and the reorder keys leave elements of locked layers alone.

  The release notes say so.
- **Older clients.** A tab still on the previous version ignores the column and treats locked layers as selectable
  until it reloads. Rows already on a device lack the key and read as `false`, so no resync is needed.
- **Packages.** Each map template layer gets an optional `lockedSelectable` (default `false`). The built-in package
  needs no change.
- **MCP.** `get_map` reports the mode per layer, next to its `locked`. Placing still skips locked layers. No new
  tools.

---

## 9. Tests

- **Server (`PGPM.Tests`)**
  - `Content/MapTests`: `lockedSelectable` is patchable with *edit* and refused with *read*; it is `false` on insert.
  - `Packages/PackageTests`: a map template layer's `lockedSelectable` round-trips; a package without it imports as
    `false`.
  - `Mcp/McpMapToolTests`: `get_map` names it.
  - `Auth/GroupScaleTests` (or a new `GroupSharesTests`):
    - the list has the group's projects with their access;
    - it leaves out deleted items, deleted shares and other types;
    - search by the key's number and by title; paging and the sorts;
    - the counts in `GroupDetail`;
    - 403 for a non-admin, 404 for an unknown group.
  - `Hosting/EndpointAuditTests`: the new endpoint is in the matrix as admin-only and not audited.
- **Client unit tests**
  - **`styles.test`, `ShapeElement`:** `hollow` for `none` and `transparent`; a hollow shape draws `fill="none"` and
    the edge; a filled one doesn't.
  - **`lockHint.test`:** 9 presses don't show the hint; the 10th within 8 s does; a press elsewhere starts over; 10
    presses over 9 s don't.
  - **`editor.test`:** `remove`, `reorder`, `setStyle`, `setText` and `move` leave elements of a locked layer alone,
    while elements of other layers in the same call still change.
  - **`MapCanvas.test`:**
    - a press on an element of a *Locked* layer selects nothing and closes the panel;
    - a press on one of a *Locked, selectable* layer selects it;
    - Delete with a locked element selected keeps it;
    - a matrix card is still selected;
    - the hint appears after the 10th press, and at the first press with a placing tool when every layer is locked.
  - **`LayerPanel`:** the menu's three choices emit the right patches; with read access only the icon shows.
  - **`GroupView`:** rows link to their items; the type choice reloads; the empty text; the delete text with the
    counts.
- **End-to-end (`e2e/`)**
  - **`maps.spec.ts`:**
    - P28's two-device test (§6).
    - Draw a rectangle over a card and set *Fill → None*: a click inside selects the card, a click on the edge selects
      the rectangle.
    - On a map from *Customer journey*, a click on a frame closes the panel. With *Grid* set to *Locked,
      selectable*, the same click selects the frame.
    - Ten quick clicks on a locked frame show the hint, and *Unlock* unlocks the layer.
  - **`groups.spec.ts`:** a project shared with a group appears on the group's page with its access and leads to the
    project.
  - **`no-dead-controls.spec.ts`:** its `Lock|Unlock` buttons become the menu.
  - **`a11y.spec.ts`:** the hint, the lock menu and the group page's new panel.

---

## 10. Steps

1. **P25** (client only).
2. **P26 server:** the migration, the entity, `Patchable`, packages, MCP, OpenAPI and their tests.
3. **P26 client:** the `editor` guard first (it fixes a bug on its own), then `pickAt`, the lock menu, the matrix
   layer, templates and duplicates.
4. **P27**, on top of `pickAt`.
5. **P28** tests.
6. **P29**: the server, then the client.
7. **Documentation** listed under *Changes*:
   - docs/01 §12.2 (what a click hits, hollow shapes), §12.5, §12.6 (lock modes, the hint);
   - docs/02 §9;
   - docs/03 §3.3 and §13.4;
   - the user guide's map section and the admin guide's group page;
   - the release notes.

**Done when:**

- `dotnet test`, the client checks (`check:api`, lint, typecheck, unit tests) and the Playwright suite pass.
- By hand:
  - on a map from each seeded template, a click on the background pans and closes the panel;
  - a hollow frame lets the card inside it be picked;
  - ten clicks on a locked frame show the hint next to *Layers*;
  - a lock set on the laptop is there on the phone;
  - a group's page lists its projects.

---

## 11. Decisions

| # | Question | Recommendation |
|---|---|---|
| 1 | Where is "clickable when locked" set? | **Per layer**, in the lock menu. A map often has both a background to click through and a layer of cards to keep in place but still open. The cheaper alternative is one map-wide switch in *Map properties* (`maps.settings`, no migration), but it can't do both. A per-user switch would make the same map behave differently for two people looking at it together. |
| 2 | Existing locked layers after the upgrade | **Click through**, as W30 asks and as the seeded templates need. The alternative: the migration sets `locked_selectable = true` on the layers locked today, so nothing changes until someone chooses. |
| 3 | Does a hollow shape's label take clicks? | **Yes, its text** (not the box), so a titled frame can be picked by its title. |
| 4 | The hint's threshold | **10 presses on the same element within 8 s**, as asked, at most once per layer per visit. A lower threshold (5 in 5 s) helps sooner, but also shows to people who are just clicking around. |
| 5 | A hint for read access? | **No.** They have nothing to unlock, and the toolbar already shows them no editing tools. |
| 6 | *Unlock* in the hint? | **Yes**, next to *Show layers*. The lock is shared, so the tooltip says *Unlocks it for everyone*. |
| 7 | Which shares does the group page list? | **Items, projects first**, with a choice of type. Not maps (`map_shares`) for now: a second list for little gain. |
| 8 | Change shares from the group page? | **No.** The list links to the item, whose *Share* dialog checks reach and writes History. |
| 9 | Cards on a *Locked* layer | **Clicks go through them like everything else.** Cards that should open go on a *Locked, selectable* layer. Treating cards as an exception would make the lock unpredictable. |
| 10 | Should the server refuse changes to elements of locked layers? | **No.** A lock guards against accidents; it isn't a right, and anyone with *edit* can unlock. The editor guard (§4.4) covers the client, and MCP already places elements only on unlocked layers. |

## Deviations

As built: everything of §3–§9, and the documentation of §10 step 7. Where the build differs from the plan, or adds to it:

| # | Plan | As built |
|---|---|---|
| 1 | §4.4: `pickAt` returns the topmost element when its layer is locked. | It is the press's target element when that is locked: the browser's topmost hit. Presses on a matrix card never count for the hint (cards are locked by design). |
| 2 | §4.2: the lock button opens a small menu. | A popover with three buttons (`aria-pressed` on the current one) and *Locks apply to everybody.*; the button is named *Lock of <layer>: <mode>* (no-dead-controls looks for `^Lock of `). Unlocking sets `locked_selectable` back to false, so the next lock starts as *Locked*. |
| 3 | §4.3: rows already on a device read as false. | The map model fills in `locked_selectable: false` for such rows, so a patch of it names `false` as its old value – the server would otherwise see a conflict (it has false, the patch would say nothing). `setLayerLock` writes only the columns that change. |
| 4 | §4.4: the editor guard `unlocked(ids)`. | Also `setFrame`, `setText` and `move` (one id or positions) check the element; a call left with nothing to change writes nothing and adds no undo step. |
| 5 | §4.4 (server): packages read and write `lockedSelectable`. | Written only where true, in the dry run's form as in the export, so the map templates imported before keep their hashes (a later package update stays an *update*, not a *conflict*). MCP `get_map` names `lockedSelectable` with each layer (false while unlocked). |
| 6 | §5.2: `MapToolbar` exposes its Layers button. | The button carries `data-layers-button`; the canvas measures it against the toolbar's box when the hint opens. The hint's text says *can't be moved or changed* for a selectable layer, and *Every layer is locked or hidden* when some are only hidden. |
| 7 | §7.2: `[NotAudited]` on the endpoint. | Not needed: GET endpoints aren't audited; the endpoint audit matrix lists it as admin-only. `GroupDetail.shared` is keyed by the type's wire name (`project`, `idea`, …), a type with none missing. |
| 8 | §9: `dataSourceBehaviour` round-trips the patches. | The local source's outbox merges two waiting patches of one layer: the test checks that every write is a patch of that layer and that the state reads back. |
| 9 | – | Found by the browser test: the canvas's left box (toolbar, layer panel, now the hint) reached down the canvas and took clicks across its whole width, so with the layer panel open a strip of the map below it couldn't be clicked. The box now lets clicks through; only its toolbar, panel and hint take them (as the top bar). The test also waits for the lock menu to close – it fades out over the frames. |

