import { watch } from 'vue'
import { personsApi } from '@/api/persons'
import { liveUrl, postSync, trashApi } from '@/api/sync'
import { mapMedia } from '@/maps/media'
import { requestBackgroundSync } from '@/pwa/register'
import { useSession } from '@/stores/session'
import { claimLocalData, localDb, onWipe } from './db'
import { appDrafts } from './drafts'
import { FilePipeline } from './files'
import { PersonsSync } from './persons'
import { clearEditing, receiveEditing } from './presence'
import { repo, setRepoContext } from './repo'
import { conflictActions } from './resolve'
import type { SocketLike } from './live'
import { SyncEngine, type Notice } from './sync'
import { tableDef } from './tables'
import { sweepTombstones } from './sweep'
import { setLivePulling } from './useLive'

/**
 * The app's sync, wired to the session (docs/03 §11.7, docs/01 §14.5): it runs while a user is signed in and no gate
 * holds the session up; it stops on sign-out, and a sign-out wipes the local data first (session.ts). A different
 * user's sign-in wipes the previous user's data (claimLocalData). A session that ends meanwhile (401, close 4401) keeps
 * the data: the same user signs in again and the pending changes go out.
 */

const noticeListeners = new Set<(notice: Notice) => void>()

/**
 * A browser without JSPI runs live apps in the Asyncify engine (docs/30-live-apps.md §5.4): fetched once after sign-in,
 * in idle time, so the service worker keeps it and a live app opens offline there too. A browser with JSPI never fetches
 * it.
 */
function warmLiveEngine() {
  const idle = (fn: () => void) =>
    typeof requestIdleCallback === 'function' ? requestIdleCallback(fn, { timeout: 30_000 }) : setTimeout(fn, 5_000)
  idle(() => {
    void import('@/apps/sandbox/wasi').then(async ({ hasJspi }) => {
      if (hasJspi()) return
      const { asyncifyUrl } = await import('@/apps/sandbox/spawn')
      await fetch(asyncifyUrl)
        .then((r) => r.arrayBuffer())
        .catch(() => undefined)
    })
  })
}

/** A draft's object – and the field it is of – is still on the device (drafts of what is gone are swept). */
async function draftExists(table: string, id: string, part?: string): Promise<boolean> {
  if (!tableDef(table) || !(await localDb().synced(table).get(id))) return false
  const field = part?.startsWith('field.') ? part.slice('field.'.length) : null
  return (
    !field ||
    (await localDb()
      .synced('field_definitions')
      .filter((f) => f.key === field && f.deleted !== true)
      .count()) > 0
  )
}

/** The engine's toasts (App.vue shows them). */
export function onSyncNotice(listener: (notice: Notice) => void): () => void {
  noticeListeners.add(listener)
  return () => noticeListeners.delete(listener)
}

let appVersion = 'unknown'

export const engine: SyncEngine = new SyncEngine({
  post: postSync,
  socket: typeof WebSocket === 'undefined' ? null : (url) => new WebSocket(url) as unknown as SocketLike,
  liveUrl,
  appVersion: () => appVersion,
  backgroundSync: requestBackgroundSync,
  notify: (notice) => noticeListeners.forEach((l) => l(notice)),
  onEditing: receiveEditing,
  // The file pipeline after each run that reached the server: the bytes of the rows it has now, then the images
  // every device keeps (docs/03 §10.2); the persons' reconcile (docs/18 §6); once a day the old deleted rows
  // (docs/35 §6.2).
  afterRun: (): Promise<number> => {
    appPersons.schedule()
    void sweepTombstones(localDb()).catch(() => undefined)
    return appFiles.flushPendingUploads().then(() => appFiles.prefetch())
  },
  pulled: (changes, evictions) => appPersons.noted(changes, evictions),
  onSignedOut: () => void useSession().refresh(),
  onSession: (state) => void (state === 'rights_changed' ? useSession().load(true) : useSession().refresh()),
  // After a reset what the user may see changed (docs/02 §11.5, docs/14 §2.5): drafts of what is gone go too.
  onReset: () => {
    void useSession().load(true)
    void appDrafts.sweep(draftExists)
  },
  onAppVersion: (version) => {
    if (version !== appVersion) {
      void navigator.serviceWorker
        ?.getRegistration()
        .then((r) => r?.update())
        .catch(() => undefined)
    }
  },
})

/**
 * The app's files (docs/03 §10.2, local/files.ts): attachments, covers, images in texts – stored on this device first,
 * uploaded after the sync, downloaded on demand. Online as far as the browser and the sync know.
 */
export const appFiles: FilePipeline = new FilePipeline({
  repo,
  videoLimit: () => mapMedia(useSession().info).maxVideoBytes,
  online: (): boolean =>
    (typeof navigator === 'undefined' || navigator.onLine !== false) &&
    engine.status.connection !== 'offline' &&
    engine.status.connection !== 'signed-out',
  notify: (notice) => noticeListeners.forEach((l) => l(notice)),
})

/**
 * The persons on this device (docs/18 §6, local/persons.ts): those of the data the user sees, kept so by the server's
 * reconcile after the pulls, after removals, once a day. Online only.
 */
export const appPersons: PersonsSync = new PersonsSync({
  post: (body) => personsApi.reconcile(body),
  online: (): boolean =>
    (typeof navigator === 'undefined' || navigator.onLine !== false) &&
    engine.status.connection !== 'offline' &&
    engine.status.connection !== 'signed-out',
})

setRepoContext({ changed: () => engine.localChange() })
// While the engine pulls, the live queries (lists above all) re-run at most twice a second instead of after every
// page, whose writes would wait for their reads (docs/07 §2.3) – in every tab: a follower has the leader's status.
watch(() => engine.status.syncing, setLivePulling, { flush: 'sync' })
onWipe('before', () => engine.stop())
onWipe('after', () => clearEditing())
onWipe('after', () => appFiles.reset())
onWipe('before', () => appPersons.stop())

/** The conflict dialog's decisions on the app's data. */
export const conflicts = conflictActions({
  db: localDb,
  repo,
  restoreBatch: (batchId) => trashApi.restore(batchId),
  findBatch: async (_table, rowId) => {
    for (let page = 1; page <= 20; page++) {
      const found = await trashApi.list({ page, pageSize: 200 })
      const hit = found.items.find((t) => t.rootId === rowId)
      if (hit) return hit.batchId
      if (page * found.pageSize >= found.totalCount) break
    }
    return null
  },
  syncNow: () => engine.syncNow(),
})

let installed = false

/** Starts and stops the sync with the session; the drafts' mirror and sweep. Once, from main.ts. */
export function installSync() {
  if (installed) return
  installed = true
  const session = useSession()
  appDrafts.install()
  void appDrafts.promote()
  watch(
    () => session.info?.version,
    (version) => (appVersion = version ?? 'unknown'),
    { immediate: true },
  )
  watch(
    () => {
      const user = session.user
      const gated =
        !!session.flags?.mustChangePassword || !!session.flags?.totpSetupRequired || !!session.times?.totpDue
      return user && !gated ? user.id : null
    },
    async (userId) => {
      if (!userId) {
        await engine.stop()
        return
      }
      setRepoContext({ userId })
      await claimLocalData(userId)
      engine.start()
      void appDrafts.sweep(draftExists)
      warmLiveEngine()
    },
    { immediate: true },
  )
}
