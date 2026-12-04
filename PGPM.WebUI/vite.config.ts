import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'
import { VitePWA } from 'vite-plugin-pwa'
import { fileURLToPath, URL } from 'node:url'

// The UI lives at / (PGPM serves it from wwwroot, docs/03 §2.4). In development (WEB=dev ./start.sh) Vite serves it with
// HMR and proxies the API to the app; PGPM_API_URL is the app's address (inside start.sh's container: its name on the
// network). The service worker exists in the build only.
const api = process.env.PGPM_API_URL ?? 'http://localhost:7330'

/** The installed app (docs/03 §11.2): static, served as /manifest.webmanifest. */
const manifest = {
  id: '/',
  name: 'PGPM',
  short_name: 'PGPM',
  description: 'Capture and drive innovation work – ideas, leads, projects and maps, offline and live.',
  lang: 'en',
  start_url: '/',
  scope: '/',
  display: 'standalone' as const,
  launch_handler: { client_mode: 'focus-existing' as const },
  theme_color: '#3b59a5',
  background_color: '#f1f5f9',
  icons: [
    { src: '/pwa-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: '/pwa-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: '/pwa-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    { src: '/favicon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
  ],
  // The installed app's jump list, the same for everyone (static): pages every user can reach – *New note* and *New idea*
  // landed most users without the right on *You can't create…* (doc 20 §5.2) – and *Submit an initiative*, which
  // everyone may by default (doc 20 §6.3, decision #8): its form, or the chooser. An open window is focused and handed
  // the URL (launch_handler, src/pwa/launch.ts); a list's `?new=1` still opens its create dialog
  // (src/views/items/createRequest.ts).
  shortcuts: [
    {
      name: 'Dashboard',
      short_name: 'Dashboard',
      description: 'What waits for you',
      url: '/dashboard',
      icons: [{ src: '/pwa-192.png', sizes: '192x192', type: 'image/png' }],
    },
    {
      name: 'Submit an initiative',
      short_name: 'Initiative',
      description: 'Propose something worth doing',
      url: '/initiatives?new=1',
      icons: [{ src: '/pwa-192.png', sizes: '192x192', type: 'image/png' }],
    },
    { name: 'Maps', url: '/maps' },
  ],
}

export default defineConfig({
  base: '/',
  plugins: [
    vue(),
    // Not under Vitest: it has nothing to build there.
    ...(process.env.VITEST
      ? []
      : [
          VitePWA({
            // src/sw.ts is ours (PLM's behaviours, docs/03 §11.1); the plugin builds it and injects the precache list.
            strategies: 'injectManifest',
            srcDir: 'src',
            filename: 'sw.ts',
            // src/pwa/register.ts registers it, with the update toast.
            injectRegister: false,
            manifestFilename: 'manifest.webmanifest',
            includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
            manifest,
            injectManifest: {
              rollupFormat: 'iife',
              // Everything the shell needs offline: code, styles and woff2 fonts (the plugin adds the manifest, its icons and
              // includeAssets itself; PrimeIcons' svg/ttf/eot fonts are for browsers without woff2). Images imported into
              // assets/ join with phase 3. The Markdown editor's lazy chunks are code like any other (Crepe, Monaco and its
              // worker, Mermaid's diagram types, docs/03 §18.7), plus Monaco's icon font, which only comes as ttf. 10 MB:
              // Monaco's chunk exceeds Workbox's 2 MB default.
              // mjs: pdf.js' worker (doc 21 §5.3), for previews and the viewer offline. wasm: the apps' engine, QuickJS
              // (docs/25-apps.md §5.1, about 1.5 MB), so apps run offline.
              globPatterns: ['**/*.{js,mjs,css,html,woff2,wasm}', '**/codicon-*.ttf'],
              // The live apps' Asyncify engine only where there's no JSPI: kept by sw.ts once fetched (docs/30 §5.4).
              globIgnores: ['**/node_modules/**/*', '**/qjs-wasi.asyncify*.wasm'],
              maximumFileSizeToCacheInBytes: 10 * 1024 * 1024,
            },
            devOptions: { enabled: false },
          }),
        ]),
  ],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: {
    host: true,
    port: 5173,
    strictPort: true,
    proxy: {
      // ws: the live sync channel (phase 2, /api/v1/sync/live).
      '/api': { target: api, changeOrigin: false, secure: false, ws: true },
      '/healthz': { target: api, changeOrigin: false, secure: false },
    },
  },
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    sourcemap: false,
    // No data: URIs: the CSP allows fonts, images and scripts from 'self' (and blob: images) only (PGPM/Hosting/HostingSetup.cs).
    assetsInlineLimit: 0,
    // kB. The largest chunks are the Markdown editor's, lazy and precached (docs/03 §18.7): Monaco (about 3,230 kB,
    // as in PNMTD) and Mermaid's ELK layout (about 1,500 kB). A chunk above this is something new.
    chunkSizeWarningLimit: 3300,
  },
  // Monaco's editor worker (components/markdown/monacoSetup.ts, PNMTD's), bundled from PGPM itself and loaded from its
  // own origin: the CSP's worker-src 'self' covers it, no blob: worker is needed. ES modules, since the worker's code
  // is split like the app's.
  worker: { format: 'es' },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.ts', 'evals/**/*.test.ts'],
    restoreMocks: true,
    // Live apps wait in the engine with JSPI where Node has it (behind a flag in Node 24), so their tests run on both of
    // the engines a browser may use (docs/30-live-apps.md §5.3).
    execArgv: ['--experimental-wasm-jspi'],
  },
})
