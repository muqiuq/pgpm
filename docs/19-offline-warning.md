# PGPM – Unmistakable "not synced" warning (plan)

> Status: built (2026-11-28) · package **P0** of [09](09-roadmap-1.x.md) · wish W13 · independent of every other
> package; proposed as release 1.0.1
> Changes: [01](01-functional-overview.md) §14.3 (sync indicator) · [03](03-implementation-reference.md) §12.6 ·
> decisions to confirm: §8

## 1. Goal

When something is saved while it can't reach the server, the user must see it at once. A **big red note** takes the
place of *Live* in the top bar and stays until the changes are on the server.

## 2. Today (1.0)

- `components/sync/SyncIndicator.vue` is a small pill, 28 px high, in muted grey for *Offline*. Pending changes are a
  grey number next to it. On phones (< 600 px) the label is hidden and only the dot and the number remain.
- **The indicator can say *Live* while nothing is sent.** The sync engine (`local/sync.ts`, `afterSync`) only switches
  to *Offline* when the live channel is closed. After a silent network loss (a laptop waking up, a captive portal, a
  proxy dropping the connection), the WebSocket notices only after two missed heartbeats, about 50 s
  (`local/live.ts`). A push waits up to 60 s for an answer (`api/sync.ts`). Until then: green *Live* with a grey
  number.
- A push the server answers with an error (5xx) keeps the indicator as it was. The engine retries with backoff.
- Signing out and *Flush local cache* already ask first when changes are unsent (`sync.unsent`).

## 3. Behaviour

### 3.1 When the note is red

**Changes are waiting on this device and they are not getting through.** That is the case when any of these holds,
with at least one pending change:

| Situation | Text |
|---|---|
| the browser is offline, or the server can't be reached | **Offline · 3 changes not synced** |
| the session expired or the user was signed out | **Sign in to sync · 3 changes not synced** |
| the server answered the last push with an error, or a push has waited more than **5 s** for an answer | **Not syncing · 3 changes not synced** |

- The 5 s rule makes the note red even while the live channel still looks open (§2). A normal push starts 0.2 s after
  an operation and takes about 0.1 s (docs/07 §1), so 5 s without an answer means something is wrong.
- While a large catch-up is running and the server keeps answering (*Syncing*, after coming back online), the note is
  not red. It shows *Syncing · 120 changes*.
- Without pending changes, *Offline* stays grey as today (decision #1). Offline browsing is normal and not alarming.
- Conflicts stay orange, as today, and are shown next to the red note if both apply.

### 3.2 Look

```
 Top bar, normal:            ● Live
 Top bar, changes stuck:   ┌────────────────────────────────────┐
                           │ ⚠  Offline · 3 changes not synced   │   red, white bold text
                           └────────────────────────────────────┘
 Phone (< 600 px):         ┌────────────────┐
                           │ ⚠  3 not synced │
                           └────────────────┘
```

- Red background (PrimeVue's danger colour), white bold text, a warning icon. It is 36 px high instead of 28, and
  wider than any other element of the top bar. The colour is never the only signal: the icon and the words say it too.
- **On phones it never collapses.** The label hiding of < 600 px does not apply in this state.
- It turns red **in the same moment** the change is saved, when the app already knows it is offline. Otherwise it turns
  red when the push fails, or after 5 s at the latest.
- Each further change saved while red makes it pulse once. There is no motion with *prefers-reduced-motion*.
- Click: the sync dialog (exists), with a red block on top:
  *Your changes are saved on this device only. They are sent automatically when the connection is back; until then
  nobody else sees them. Don't sign out, flush the cache or clear the browser's data on this device.* Below it are the
  pending changes (exists) and *Sync now*.
- Screen readers: the indicator gets `role="status"`. Turning red is announced once: *Offline. 3 changes not synced.*
- Light and dark theme both pass the contrast check (AA).

### 3.3 Saving and submitting while offline

- Local actions that confirm with a message say what really happened. When not synced, the message gets a second line,
  **Saved on this device – sent when online**. Today these are *Added to …* (a map), *Map deleted*, the map template
  switch, and the creating and converting flows. Later they include submitting a status report (P7) and a form request
  (P8).
- Administration messages (*Section saved* …) are unchanged. Those pages work online only and save directly on the
  server.
- Inline edits have no message. The red note covers them.

### 3.4 Back online

- The note turns blue *Syncing*, then green *Live*.
- If it was red, a short message confirms: *3 changes synced*.
- Changes the server refuses are rolled back with the existing notice (*Change undone: …*).

### 3.5 Everywhere

The installed app (PWA) and every open tab show it. The count is read from IndexedDB in every tab (`stores/sync.ts`).
Follower tabs get the engine's state from the leader tab as today.

## 4. Client

| Where | Change |
|---|---|
| `local/sync.ts` | `status.pushWaitingSince` (set when a push starts, cleared on its answer) and `status.lastPushFailed` (an error answer or a timeout); listen to the browser's `offline` event to switch at once |
| `stores/sync.ts` | `notSynced`: pending > 0 and (connection *offline* / *signed-out* / *stopped*, or `lastPushFailed`, or a push waiting > 5 s); `notSyncedText` for §3.1 |
| `components/sync/SyncIndicator.vue` | the red variant, the texts, no label hiding in that state, `role="status"`, the pulse |
| `components/sync/SyncDialog.vue` | the red explanation block |
| `composables/useNotify.ts` | `saved(summary)`: like `success`, plus *Saved on this device – sent when online* when not synced |
| local actions' confirmations (`views/maps/MapsView.vue`, `ItemMapsTab.vue`, create and convert dialogs) | `saved()` instead of `success()` |

No server change.

## 5. Tests

- **Unit:**
  - `notSynced` for each row of §3.1, and not red while *Syncing* with answers coming;
  - the 5 s rule with fake timers;
  - the indicator's texts and classes, and the label on narrow screens;
  - `saved()` online and offline.
- **End-to-end (Playwright):**
  - offline (`context.setOffline(true)`), edit a title: the red note shows within 1 s, with *1 change not synced*;
  - reconnect: *Live* again and *1 change synced*;
  - a silent drop, simulated by routing `/api/v1/sync` to never answer while the live channel stays open: red after
    5 s, *Not syncing*;
  - the server answers 500: red *Not syncing*;
  - phone viewport: the note is visible with its text;
  - axe audit (contrast) in light and dark.

## 6. Steps

| Step | Content | Size |
|---|---|---|
| 1 | Engine flags, store, indicator, dialog block, confirmation texts; unit and end-to-end tests; docs 01 §14.3 and the user guide's offline section | S |

## 7. Documentation

01 §14.3 describes the red note. The user guide's offline section shows it with a screenshot. Release notes 1.0.1.

## 8. Decisions to confirm

| # | Question | Recommendation |
|---|---|---|
| 1 | Red only with pending changes, or whenever offline? | **Confirmed 2026-11-28:** only with pending changes. Offline without changes stays grey: nothing is at risk, and a permanent red note would soon be ignored. |
| 2 | Wording | *Offline · 3 changes not synced*, *Sign in to sync · …*, *Not syncing · …* (§3.1). |
| 3 | The 5 s rule | Yes. Without it a silent network loss shows *Live* for up to a minute. |
| 4 | A confirmation after reconnecting | Yes, *3 changes synced*, only if the note was red. |
| 5 | Ship it alone as 1.0.1, before wave 1 | Yes. It is small, touches no data, and fixes a real risk of 1.0. |

## Deviations

- **`role="status"`** is on a visually hidden live region beside the indicator, not on the button itself: the button
  keeps its role, and the region's text is set only as the note turns red, so it is announced once and not with every
  count.
- **The flags** are set for every sync request (a push, with a pull or without): a pull that hangs holds the waiting
  changes back as well. `lastPushFailed` is also set when the request fails without an answer: the client can't tell a
  timeout from a network error (both are status 0). A stop (sign-out) aborting a request is no failure.
- **Offline ends with the first answer**: the engine switches from *Offline* to *Online* as soon as a request is
  answered, not after the whole run, so the catch-up after reconnecting shows *Syncing*, not the red note.
- **Stopped** (the engine not running) says *Sign in to sync*, like *signed out*.
- **The pulse** follows the latest change time in the outbox, read only while red, so a change coalesced into a waiting
  entry pulses too.
- **`saved()`** is used by every local action's confirmation, not only the ones listed in §3.3: also deleting an item,
  the bulk actions, updating a saved view, recording a gate decision and its status offer, and creating, saving and
  (de)activating a person. With the second line the toast stays 5 s instead of 3 s; a toast's detail keeps its line
  breaks (base.css).
- **The confirmation** counts the most changes waiting while red; changes that come back as a conflict or are refused
  count in it too (they reached the server; their own notices follow).
- **The dialog** also shows the last error while live when the note is red, and its status line says *Not syncing* then.
  Its red block is PrimeVue's error message; in the dark theme its text is red 300 now (preset.ts): Aura's red 500 on
  the tint failed the contrast check (4:1).
- **The documentation** (docs/01 §14.3, the user guide's offline section with a screenshot, release notes 1.0.1) is
  left to the documentation pass over all packages.
