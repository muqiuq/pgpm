import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import { engine } from '@/local/boot'
import type { ConflictEntry } from '@/local/conflicts'
import { localDb, onWipe } from '@/local/db'
import type { SyncStatus } from '@/local/sync'
import { useLive } from '@/local/useLive'

/**
 * The sync's state for the UI (docs/03 §12.6): the engine's status (live / syncing / offline, cursor, last sync, the last
 * error; in a follower tab as the leader broadcasts it) and, from IndexedDB in every tab, the pending changes and the
 * conflicts. The sync dialog opens from here. Changes waiting that don't get through make the indicator red (docs/19).
 */
export type SyncState = 'live' | 'syncing' | 'online' | 'offline' | 'starting' | 'signed-out' | 'stopped'

/** Why changes saved now don't reach the server (docs/19 §3.1). */
export type StuckReason = 'offline' | 'signed-out' | 'not-syncing'

/** How long a request may wait for its answer (docs/19 §3.1): a push takes about 0.1 s (docs/07 §1). */
export const pushPatience = 5000

/** The red note's first words, by the reason (docs/19 §3.1). */
export const stuckLabels: Record<StuckReason, string> = {
  offline: 'Offline',
  'signed-out': 'Sign in to sync',
  'not-syncing': 'Not syncing',
}

/**
 * Why a change saved now would not reach the server, or null when it goes out (docs/19 §3.1): offline (the browser
 * or the server can't be reached), no session (signed out, the engine stopped), or the last request failed or has
 * waited longer than {@link pushPatience} (`overdue`). A catch-up whose requests are answered is none of these.
 */
export function stuckReason(
  status: Pick<SyncStatus, 'connection' | 'lastPushFailed'>,
  overdue: boolean,
): StuckReason | null {
  if (status.connection === 'offline') return 'offline'
  if (status.connection === 'signed-out' || status.connection === 'stopped') return 'signed-out'
  return status.lastPushFailed || overdue ? 'not-syncing' : null
}

/** "1 change", "3 changes". */
export function changesText(count: number): string {
  return count === 1 ? '1 change' : `${count} changes`
}

export const useSyncStore = defineStore('sync', () => {
  const status = engine.status
  const pending = useLive(() => localDb().outbox.count(), 0)
  const conflictList = useLive(
    // An app's storage entries are the app's to merge (pgpm.conflicts, docs/29 §4.5), never the dialog's.
    async () =>
      (await localDb().conflicts.toArray())
        .filter((c) => c.table !== 'app_records')
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    [] as ConflictEntry[],
  )
  // When this device last synced (meta `lastSyncAt`): never means the first sync after signing in is still running.
  const lastSynced = useLive(() => localDb().getMeta<string | null>('lastSyncAt', null), null as string | null)
  onWipe('after', () => {
    pending.refresh()
    conflictList.refresh()
    lastSynced.refresh()
  })
  /**
   * The first sync after signing in hasn't finished (docs/03 §12.6): the statuses, templates, sections and groups may
   * not be on the device yet, so creating waits and the lists say why they are empty. Only while the engine runs (a
   * stopped one – signed out, the tests – never syncs).
   */
  const firstSync = computed(
    () =>
      lastSynced.loaded.value &&
      !lastSynced.value.value &&
      !status.lastSyncAt &&
      status.connection !== 'stopped' &&
      status.connection !== 'signed-out',
  )

  const state = computed<SyncState>(() => {
    if (status.syncing) return 'syncing'
    switch (status.connection) {
      case 'live':
        return 'live'
      case 'online':
        return 'online'
      case 'offline':
        return 'offline'
      case 'signed-out':
        return 'signed-out'
      case 'stopped':
        return 'stopped'
      default:
        return 'starting'
    }
  })

  /**
   * What only this device has, in words ("2 changes not sent yet", "1 unresolved conflict"): signing out and flushing
   * the local cache lose it, so they ask first.
   */
  const unsent = computed(() => {
    const changes = pending.value.value
    const conflicts = conflictList.value.value.length
    return [
      changes ? `${changes} change${changes === 1 ? '' : 's'} not sent yet` : '',
      conflicts ? `${conflicts} unresolved conflict${conflicts === 1 ? '' : 's'}` : '',
    ].filter(Boolean)
  })

  // The 5 s rule (docs/19 §3.1): a request waiting longer is overdue, even while the live channel still looks open
  // (after a silent network loss its heartbeat notices only after about 50 s, the request's timeout after 60 s).
  const overdue = ref(false)
  let overdueTimer: ReturnType<typeof setTimeout> | undefined
  watch(
    () => status.pushWaitingSince,
    (since) => {
      clearTimeout(overdueTimer)
      overdue.value = false
      if (since === null) return
      const left = since + pushPatience - Date.now()
      if (left <= 0) overdue.value = true
      else overdueTimer = setTimeout(() => (overdue.value = true), left)
    },
    { immediate: true },
  )

  /** Why changes saved now would not get through (null: they go out); `saved()` toasts say so (docs/19 §3.3). */
  const stuck = computed(() => stuckReason(status, overdue.value))
  /** The red note (docs/19 §3.1): changes are waiting on this device and they are not getting through. */
  const notSynced = computed(() => pending.value.value > 0 && stuck.value !== null)
  /** "Offline · 3 changes not synced" while red. */
  const notSyncedText = computed(() =>
    notSynced.value ? `${stuckLabels[stuck.value!]} · ${changesText(pending.value.value)} not synced` : null,
  )
  /**
   * While red: the latest change waiting (its `clientChangedAt`, coalesced ones included), so that each further change
   * makes the note pulse (docs/19 §3.2). Read only then: the whole outbox is read.
   */
  const lastChange = useLive(
    async () => {
      if (!notSynced.value) return null
      let latest = ''
      await localDb().outbox.each((entry) => {
        if (entry.clientChangedAt > latest) latest = entry.clientChangedAt
      })
      return latest || null
    },
    null as string | null,
    () => notSynced.value,
  )

  const dialogOpen = ref(false)
  const dialogTab = ref<'status' | 'conflicts'>('status')

  function openDialog(tab: 'status' | 'conflicts' = 'status') {
    dialogTab.value = tab
    dialogOpen.value = true
  }

  return {
    status,
    state,
    pendingCount: computed(() => pending.value.value),
    conflicts: computed(() => conflictList.value.value),
    conflictCount: computed(() => conflictList.value.value.length),
    unsent,
    firstSync,
    stuck,
    stuckLabel: computed(() => (stuck.value ? stuckLabels[stuck.value] : null)),
    notSynced,
    notSyncedText,
    lastChange: computed(() => lastChange.value.value),
    dialogOpen,
    dialogTab,
    openDialog,
    syncNow: () => engine.syncNow(),
  }
})
