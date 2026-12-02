# Blank thumbnails in Work → Maps

## Cause

The Maps list turns a saved thumbnail into a `data:` URL. PGPM serves the application with the Content Security Policy (CSP) directive `img-src 'self' blob:`. The browser therefore blocks the image. The thumbnail button keeps its border, and the map-kind icon never appears because the list already selected the image branch. This explains how a populated map can have an empty-looking frame on both desktop and phone. [Preview URL builder](../PGPM.WebUI/src/maps/preview.ts) · [Maps list and fallback icon](../PGPM.WebUI/src/views/maps/MapsView.vue) · [UI response policy](../PGPM/Hosting/HostingSetup.cs)

The preview is a 320 × 200 schematic saved as base64 in `maps.preview`. When an online editor leaves a map, the editor generates it if the preview is missing or the session recorded writes. A missing preview takes the icon branch. A genuinely empty canvas can also produce a valid background-only image. To check an individual row, inspect its thumbnail in the hosted app and look for a `data:image/…` source and an `img-src` violation in the browser console. [Preview generation](../PGPM.WebUI/src/views/maps/MapView.vue) · [Scene drawing and encoding](../PGPM.WebUI/src/maps/preview.ts)

## Browser check

In an isolated Chromium page served with PGPM’s image directive, I passed a known 320 × 200 WebP through the current `previewSrc` helper. The image failed to decode, its natural dimensions were 0 × 0, and Chromium reported an `img-src` violation for `data`. The same bytes decoded at 320 × 200 through a `blob:` URL under the same policy. This reproduces the display failure independently of the contents of the pictured *Default* map.

## Fix

The proposal held up on review, with one correction. The policy is deliberate: the UI's CSP names no `data:` anywhere, and the application logo and the Markdown upload placeholder already use `blob:` URLs for the same reason. So the fix keeps the policy and changes the list. The Vite dev server sends no CSP, which is why the thumbnails looked fine in development. The correction: `fromBase64` throws on invalid base64 (`atob`), so decoding has to be guarded rather than trusted.

- `previewBlob` replaces `previewSrc`: it detects WebP, PNG or JPEG from the first bytes as before and answers a `Blob`, or null for a missing or undecodable preview. [Preview helpers](../PGPM.WebUI/src/maps/preview.ts)
- `MapThumbnail` holds one object URL per preview value, made in a watcher rather than in the template. It revokes the URL when the value changes and on unmount, and shows the map kind's icon for a missing preview, invalid base64 or an image error. Both the table and the phone list use it inside the existing *Open …* button. [Thumbnail](../PGPM.WebUI/src/maps/MapThumbnail.vue) · [Maps list](../PGPM.WebUI/src/views/maps/MapsView.vue)

Stored previews display at once, offline too. No migration, regeneration or CSP change.

## Regression check

The unit test expected a `data:` prefix, so it passed while the hosted browser blocked the result. It now checks the Blob's type and the null cases. The component tests cover object URL creation, reuse, revocation and the icon fallback. The browser test runs against the PGPM-served UI. It draws a rectangle, returns to the list, and asserts that the row's `blob:` image decodes at 320 × 200 with no CSP violation, on desktop and phone. A map that was never opened still shows its kind icon. [Preview tests](../PGPM.WebUI/src/maps/preview.test.ts) · [Thumbnail tests](../PGPM.WebUI/src/maps/MapThumbnail.test.ts) · [Map browser tests](../PGPM.WebUI/e2e/maps.spec.ts)
