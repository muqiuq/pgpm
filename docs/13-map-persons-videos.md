# PGPM – Persons and videos on maps (plan)

> Status: built (2026-11-28) · package **P4** of [09](09-roadmap-1.x.md) · wish W10
> Changes: [01](01-functional-overview.md) §12.3–§12.9 · [02](02-data-model.md) §6 `files`, §9 `map_elements`, §14 ·
> [03](03-implementation-reference.md) §3.1 (CSP), §7.3–§7.4 (MCP), §10.4 (files), §11.14, §13.9 (maps), §14 · decisions to confirm: §9

## 1. Goal

Two new element kinds on canvas maps:
- **Person**: a card for someone from the directory. Use it for stakeholder maps, team set-ups, or who is behind which
  idea.
- **Video**: a recorded demo, a pitch, or a workshop recording, uploaded or linked, played from the map.

## 2. Behaviour

### 2.1 Person cards

```
┌──────────────────────────────┐
│ (AM)  Anna Muster            │
│       Head of Finance Ops    │
│       Finance · Contoso AG   │
└──────────────────────────────┘
```

- **Content:** an avatar with initials and a colour from the name, the name, the job title, and the department and
  company. A *Guest* tag for Entra guests; inactive persons are faded with an *Inactive* tag. Size: compact (name only)
  or expanded, like item cards.
- **Adding:**
  - the toolbar gets a **Person** tool: click on the canvas, then pick a person (name, e-mail, department). Until P9,
    the whole directory is on the device. With P9 the picker offers the persons on the device, and online the whole
    directory; offline it warns that only persons on the device can be picked (doc 18 §3.6);
  - the library panel gets a **Persons** tab;
  - an item's side panel offers *Place on map* next to each assigned person.
  
  A person may appear any number of times, like items.
- **Side panel:** the directory details (e-mail, phones, department, company, notes), **Assigned on** (the items the
  viewer can read where this person is assigned, with roles, each opening its item), and *Open in directory*.
- **Show assignments** (a toggle next to *Show links*): dashed connectors from person cards to the cards of items the
  person is assigned to, labelled with the role. They are derived, not stored, like *Show links* (docs/01 §12.3).
- **Lines** can connect to person cards like to any element.
- **Filter bar:** *Persons* as an element type. The existing filter *assigned person* also highlights that person's
  cards.
- **Map templates** don't copy person cards, as with item cards (decision #2).
- **Matrix maps:** person cards are allowed as free elements on top, like text and shapes.
- **Always readable:** with P9, placing a person on a map makes that person visible to the map's readers (doc 18
  §3.1), so there is no *Restricted* person card.

### 2.2 Videos

Two sources (decision #1):

| Source | How | Plays |
|---|---|---|
| **Upload** | the toolbar's **Video** tool, or drop or paste a video file; MP4 (H.264/AAC) or WebM; up to **500 MB** (configurable) | online, streamed from PGPM with range requests (exists); not stored for offline use (decision #4) |
| **Link** | paste a link from an allowed site: YouTube (played through `youtube-nocookie.com`), Vimeo, Microsoft Stream / SharePoint; the list is configurable (`Maps:VideoSites`) | online only, in the site's player |

```
┌────────────────────────────────┐
│ ▶  Customer pitch – v2   3:42  │
│ [ poster frame ]               │
└────────────────────────────────┘
```

- **On the canvas:** a poster frame with a play button, the title (editable, by default the file name or the link's
  host) and the duration.
  - **Uploads:** the browser takes the poster frame and duration from the file before uploading. The poster is stored
    as an image file of the map, so it shows offline.
  - **Links:** a neutral tile with the site's name. An image can be pasted on it as the poster (decision #3).
- **Playing:** a click selects; the side panel then shows the player (native `<video>` controls, or the site's player
  in a frame), with *Full screen*. A double-click starts full screen. Videos don't play inline on the canvas: zooming
  and panning a playing video in an SVG `foreignObject` is unreliable (Safari) and slow on large maps (docs/07 §2.2).
- **Offline:** the poster and title show, with *Plays when online*. The map opens as fast as without videos (§2.3).
- **Upload:** chunked, queued while offline, and resumable, as attachments are (docs/01 §4.5). Progress shows on the
  element.
- **Map templates** copy video elements like images, since they are drawings.

### 2.3 Maps with videos open without delay, offline too

A video must never slow down a map. Offline, the map opens as fast as the same map without videos. Only the video
itself doesn't play.
- **No player on the canvas**, online or offline: a video element is drawn like an image element, as its poster or the
  neutral tile. There is no `<video>` and no frame on the canvas.
- **Nothing is requested when a map opens:** no video bytes, no video metadata, nothing from YouTube or other sites.
  The player is made only when the user opens it in the side panel. Offline it isn't even tried: the panel shows the
  poster, the title and *Plays when online*.
- **Small posters, always cached:** the browser makes the poster at most 640 px wide (WebP, about 50 KB). It is a
  `map_image`, and images placed on maps are always downloaded (docs/01 §4.5), so it is in the file cache when the map
  is opened offline.
- **No waiting for a missing poster:** if a poster isn't cached (evicted, or not downloaded yet), the neutral tile
  shows at once. There is no spinner and no timeout.
- **Uploads queued offline:** the element shows the poster made from the local file, with *Uploads when online*. The
  video file waits in the upload queue, apart from the map's rows, so it doesn't slow the map down. A file larger than
  the browser lets the app store is refused at once, with a message.

### 2.4 Not part of this change

- Videos as item attachments with a player (attachments already accept files up to 25 MB, downloaded, not streamed)
  and videos in Markdown texts.
- Transcoding or thumbnails on the server: the browser does the poster, and the formats are those browsers play.
- Photos of persons from Microsoft Graph (doc 09 §7). Initials first.
- Inline playback on the canvas.

## 3. Data model

`map_elements`:

| Column | Change |
|---|---|
| `kind` | gains `person` and `video` (CHECK) |
| `person_id` | uuid null → persons, for `kind = person` |
| `file_id` | for `kind = video` with an upload: the video file (as for images) |
| `config` | `person`: `{ "size": "compact" }`. `video`: `{ "source": "file" \| "link", "url": "https://…" (link), "posterFileId": "…" \| null, "durationS": 222, "title": "…" }` |

`files.purpose` gains `map_video` (map-owned, like `map_image`). The poster is a `map_image`.

- CHECKs: `kind = person` needs `person_id`. `kind = video` needs `file_id` or `config.url`, but not both.
- Link URLs: `https` only, the host on `Maps:VideoSites`, at most 2,000 characters.
- `Files:MaxVideoBytes` = 500 MB (new). Content types `video/mp4` and `video/webm`, checked by the first bytes on the
  server (as `ImageCheck` does for images).
- IndexedDB: `map_elements` gets an index on `person_id`, for the panel's *Place on map* and the deletion below. This
  is a Dexie version bump.
- Deleting a person (manual persons only) removes their cards. Directory persons are never deleted; inactive ones stay
  on maps, faded.

## 4. Server

- `MapElementsTable`: the new kinds, columns and CHECKs; `person_id` must be a live person. `config.url` is validated
  against `Maps:VideoSites`.
- `FileService` / `FileStore`: purpose `map_video`, its size limit, the first-bytes check, streamed with range requests
  (`enableRangeProcessing` exists). Uploads count against `Files:UploadsPerHour` and the disk reserve (S-06).
- **Content security policy** (`HostingSetup.UiCsp`):
  - `media-src 'self' blob:` for uploads and the local preview before upload;
  - `frame-src` with the hosts of `Maps:VideoSites` (default: `https://www.youtube-nocookie.com
    https://player.vimeo.com`; Stream and SharePoint added per installation, e.g. `https://contoso.sharepoint.com`).
  - `frame-ancestors 'none'` stays.
  
  An empty `Maps:VideoSites` turns links off.
- The pull: person cards on readable maps are delivered as other elements. The person row is delivered by its own
  rule.
- MCP: `add_item_to_map` stays. A new `add_person_to_map { mapId, person, x?, y? }`; `get_map` lists person and video
  elements (videos with title, source and link).

## 5. Client

| Where | Change |
|---|---|
| `maps/types.ts`, `maps/tools.ts`, `maps/chrome/MapToolbar.vue` | kinds `person` and `video`; tools **Person** and **Video** |
| `maps/elements/PersonCard.vue` (new) | §2.1, with the level-of-detail rule of item cards |
| `maps/elements/VideoElement.vue` (new) | drawn like an image: poster or tile, play icon, title, duration, upload progress, *Plays when online*; never a player (§2.3) |
| `maps/chrome/PersonSummary.vue`, `VideoPlayer.vue` (new) | the side panel content (§2.1, §2.2) |
| `views/maps/LibraryPanel.vue` | *Persons* tab |
| `maps/cards.ts`, `maps/scene.ts` | *Show assignments* connectors, derived from `assignments` |
| `maps/filter.ts`, `maps/chrome/MapFilterBar.vue` | element type *Persons* |
| `maps/clipboard.ts`, `maps/templates.ts` | persons copied by clipboard, not by templates; videos by both |
| `components/files/` upload pipeline | `map_video`: poster frame (at most 640 px, WebP) and duration from a `<video>` element, then the chunked upload |
| `views/maps/ItemQuickEdit.vue` | *Place on map* per assigned person |

## 6. Tests

- **Server:**
  - kinds and CHECKs;
  - person must exist;
  - link host allow-list and https;
  - video size limit and the first-bytes check (a renamed `.exe` refused);
  - range requests;
  - CSP from the configured sites;
  - MCP `add_person_to_map`.
- **Client:**
  - person card rendering and level of detail;
  - *Show assignments* derivation;
  - video element states (uploading, ready, offline, link, poster missing);
  - poster extraction (a fixture video);
  - clipboard and templates.
- **End-to-end:**
  - place a person by the toolbar and by the library panel;
  - *Show assignments* draws a connector to the item the person is assigned to;
  - upload a small MP4 and play it in the side panel (`currentTime` advances);
  - a YouTube link shows the tile and embeds `youtube-nocookie.com`;
  - offline: the poster shows, the player says *Plays when online*;
  - **no delay**: offline, a map with 50 video elements opens within 10 % of the same map with 50 images (docs/07
    §2.2's set-up), and the browser requests nothing for videos or other sites while it opens. Online, there is no
    video request until *Play*;
  - a poster missing from the cache shows the tile at once;
  - axe audit of the side panel with a player.

## 7. Steps

| Step | Content | Size |
|---|---|---|
| 1 | Persons: kind, column, CHECKs, card, tool, library tab, side panel, *Show assignments*, filter, MCP; tests | M |
| 2 | Videos, server: purpose, limits, first-bytes check, CSP and sites; tests | S |
| 3 | Videos, client: element, upload with poster, player in the panel, links; tests | M |
| 4 | End-to-end, docs (01 §12, admin guide: `Maps:VideoSites`, `Files:MaxVideoBytes`, CSP for Stream), release notes | S |

Steps 1 and 2–3 are independent; persons can ship first.

## 8. Operations

- Storage: videos grow the file volume quickly. The admin guide's backup section gets a note. The *System* page
  already shows storage.
- The reverse proxy must allow large request bodies for chunks: chunks are small, so this is unchanged. Long-running
  range responses need proxy buffering off (`proxy_buffering off` for `/api/v1/files/`).

## 9. Decisions to confirm

| # | Question | Recommendation |
|---|---|---|
| 1 | Videos: upload, link, or both? Which sites? | Both. YouTube (privacy-enhanced) and Vimeo by default, Stream / SharePoint per installation. |
| 2 | Map templates copy person cards? | No, like item cards. Templates are for structure, not people. |
| 3 | Posters for linked videos | A neutral tile, plus an optional pasted image. No server fetching of thumbnails from other sites (outbound requests, privacy). |
| 4 | Videos available offline? | No. 500 MB files don't fit the 200 MB file cache. The poster is offline, and the map opens without delay (§2.3). |
| 5 | Upload limit | 500 MB, configurable. |
| 6 | *Show assignments* connectors | Yes. They are cheap, since *Show links* already draws derived connectors. |

## Deviations

As built, steps 1–3 and the tests of §6; the documentation of step 4 (01 §12, 02, 03, admin guide, release notes) is
left to the final documentation pass. Where it differs from the plan:

- **`Maps:VideoSites` lists the players' origins** (`https://www.youtube-nocookie.com https://player.vimeo.com`, an
  installation adds `https://contoso.sharepoint.com`): they are the policy's `frame-src`. The two known players take the
  links people paste (youtube.com, youtu.be → youtube-nocookie.com; vimeo.com → player.vimeo.com); any other origin takes
  links of its own host, framed as they are. A bad entry stops the start. `frame-src` keeps `'self'` (before, `default-src
  'self'` allowed same-origin frames); an empty list leaves `frame-src 'self'` only.
- **`/api/v1/info` says what videos may be** (`maps: {videoSites, maxVideoBytes}`), so that the client checks links and
  sizes before storing anything; the last answer is kept for an offline start (`maps/media.ts`). It is anonymous, as the
  content security policy of every page is.
- **IndexedDB version 3 has a second change**: besides the index on `map_elements.personId`, a store `uploads` keeps a map
  video's upload bookkeeping (next chunk, refusal, waiting) beside its bytes, so that a chunk's progress or the element's
  state never reads or rewrites hundreds of megabytes.
- **A video's bytes leave the device once uploaded** (decision #4: not kept for offline use); until then they don't count
  against the 200 MB cache (they would push posters out), and map videos upload after every other file, so that a long
  upload holds up no poster. Before its upload the uploader plays the local bytes (`media-src blob:`).
- **The site's frame sends the origin as referrer** (`referrerpolicy="strict-origin-when-cross-origin"` on the iframe):
  with the app's `Referrer-Policy: no-referrer` YouTube's embedded player refuses to play.
- **New person cards are expanded** (240 × 76, as the sketch of §2.1; MCP's `add_person_to_map` too); compact is the name
  only. The assigned-person filter highlights the chosen persons' cards (a ring) and hides no person card.
- ***Assigned on*** lists a milestone's or gate's assignment too, under its project.
- **A link's poster** is chosen in the side panel (*Poster image…*) or pasted while the link is selected.
- **The person picker** shows the department beside the e-mail and job title (§2.1: name, e-mail, department).
- **The no-delay check** compares the medians of four offline opens each and allows one frame (17 ms) above the 10 %,
  the timer's grain on a fast machine, and 1 ms per video for drawing its bar, title, play button and note: GitHub's
  small runners take that (a map with 50 videos 35–45 % slower than with 50 images there, under 10 % on a developer's
  machine, also with its CPU throttled or limited to one core); waiting for a video's bytes would cost far more. A video
  is clipped only with rounded corners (or a link's site name without a poster), as an image.

