<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useNotify } from '@/composables/useNotify'
import { formatAbsolute } from '@/format'
import { changesText, useSyncStore } from '@/stores/sync'
import SyncDialog from './SyncDialog.vue'

/**
 * The sync indicator in the app bar (docs/03 §12.6, docs/01 §14.3): *live* (green dot), *syncing*, *online* (without
 * the live channel), *offline* (grey), the pending changes and the conflicts (orange). A click opens the sync dialog.
 *
 * Changes waiting that don't get through (docs/19 §3): a red note instead – *Offline · 3 changes not synced*, on
 * phones *3 not synced*, never folded away. Turning red is announced once, each further change saved pulses it once,
 * and when the changes are through a toast confirms them (*3 changes synced*).
 *
 * The button holds the label (or the red note) and says the counts in words in its name (*Sync: Live, 2 pending*); the
 * bare numbers are badges beside it in the same pill, hidden from assistive technology, and the button's click area
 * covers them. So its visible text is its label, part of its name (WCAG 2.5.3) – the numbers inside would read *Live2*.
 */
const sync = useSyncStore()
const notify = useNotify()

const label = computed(
  () =>
    ({
      live: 'Live',
      // The first sync after signing in copies everything once (docs/03 §12.6): it says so.
      syncing: sync.firstSync ? 'First sync' : 'Syncing',
      online: 'Online',
      offline: 'Offline',
      starting: 'Connecting',
      'signed-out': 'Signed out',
      stopped: 'Not syncing',
    })[sync.state],
)

const tooltip = computed(() => {
  const parts = [sync.status.lastSyncAt ? `Last sync ${formatAbsolute(sync.status.lastSyncAt)}` : 'Not synced yet']
  if (sync.pendingCount) parts.push(`${sync.pendingCount} pending`)
  if (sync.conflictCount) parts.push(`${sync.conflictCount} conflict${sync.conflictCount === 1 ? '' : 's'}`)
  return parts.join(' · ')
})

const ariaLabel = computed(() => {
  const parts = sync.notSynced
    ? [sync.stuckLabel, `${changesText(sync.pendingCount)} not synced`]
    : [label.value, sync.pendingCount ? `${sync.pendingCount} pending` : '']
  if (sync.conflictCount) parts.push(`${sync.conflictCount} conflict${sync.conflictCount === 1 ? '' : 's'}`)
  return `Sync: ${parts.filter(Boolean).join(', ')}`
})

/** The live region's words, set as the note turns red: screen readers announce that once (docs/19 §3.2). */
const announcement = ref('')
/** Counts the further changes saved while red: the class flips between two animations, so each one starts over. */
const pulses = ref(0)
/** The state as classes – of the pill (its look) and of the button (what the tests and the page read). */
const stateClasses = computed(() => [
  sync.state,
  { conflicts: sync.conflictCount > 0, 'not-synced': sync.notSynced },
  pulses.value ? `pulse-${pulses.value % 2}` : '',
])
/** The most changes waiting while red; confirmed once they are all through (docs/19 §3.4). */
let stuckChanges = 0

watch(
  () => sync.notSynced,
  (red) => {
    announcement.value = red ? `${sync.stuckLabel}. ${changesText(sync.pendingCount)} not synced.` : ''
    if (!red) pulses.value = 0
  },
)

watch(
  () => sync.lastChange,
  (latest, before) => {
    if (sync.notSynced && latest && before && latest > before) pulses.value++
  },
)

watch(
  () => [sync.notSynced, sync.pendingCount] as const,
  ([red, pending]) => {
    if (red) {
      stuckChanges = Math.max(stuckChanges, pending)
    } else if (!pending) {
      // Through (answered), not gone with a sign-out's wipe.
      if (stuckChanges && !sync.stuck) notify.success(`${changesText(stuckChanges)} synced`)
      stuckChanges = 0
    }
  },
)
</script>

<template>
  <span class="sync" :class="stateClasses">
    <button
      v-tooltip.bottom="tooltip"
      type="button"
      class="sync-indicator"
      :class="stateClasses"
      :aria-label="ariaLabel"
      aria-haspopup="dialog"
      data-testid="sync-indicator"
      @click="sync.openDialog(sync.conflictCount ? 'conflicts' : 'status')"
    >
      <template v-if="sync.notSynced">
        <i class="pi pi-exclamation-triangle" aria-hidden="true" />
        <span class="note"
          ><span class="reason">{{ sync.stuckLabel }} · </span
          ><span data-testid="sync-pending">{{ sync.pendingCount }}</span
          ><span class="noun">{{ sync.pendingCount === 1 ? ' change' : ' changes' }}</span> not synced</span
        >
      </template>
      <template v-else>
        <span class="dot" aria-hidden="true" />
        <span class="label">{{ label }}</span>
      </template>
    </button>
    <span v-if="!sync.notSynced && sync.pendingCount" class="count" aria-hidden="true" data-testid="sync-pending">{{
      sync.pendingCount
    }}</span>
    <span v-if="sync.conflictCount" class="count conflict" aria-hidden="true" data-testid="sync-conflicts">
      <i class="pi pi-exclamation-triangle" aria-hidden="true" />{{ sync.conflictCount }}
    </span>
  </span>
  <span class="sr-only" role="status" data-testid="sync-announcement">{{ announcement }}</span>
  <SyncDialog />
</template>

<style scoped>
/* The pill: its look by the state; the button inside it is the label, its click area the whole pill (the badges too). */
.sync {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: var(--pgpm-space-2);
  padding: 0 var(--pgpm-space-2);
  height: 28px;
  border-radius: 999px;
  font-size: 0.857rem;
  color: var(--pgpm-muted);
  white-space: nowrap;
  cursor: pointer;
}

/* Above the states' own grounds (offline), as the red note's own hover is. */
.sync:not(.not-synced):hover {
  background: var(--p-content-hover-background);
}

.sync-indicator {
  display: inline-flex;
  align-items: center;
  gap: var(--pgpm-space-2);
  height: 100%;
  padding: 0;
  border: none;
  background: transparent;
  font: inherit;
  color: inherit;
  white-space: nowrap;
  cursor: pointer;
}

.sync-indicator::after {
  content: '';
  position: absolute;
  inset: 0;
  z-index: 1;
  border-radius: inherit;
}

.sync-indicator:focus-visible {
  outline: none;
}

.sync:has(.sync-indicator:focus-visible) {
  outline: 2px solid var(--p-primary-color);
  outline-offset: 1px;
}

.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--pgpm-none, var(--pgpm-muted));
}

.live .dot {
  background: var(--pgpm-ok);
}

.online .dot,
.starting .dot {
  background: var(--p-primary-color);
}

.syncing .dot {
  background: var(--p-primary-color);
  animation: pulse 1s ease-in-out infinite;
}

.sync.offline,
.sync.signed-out {
  background: var(--pgpm-none-soft, transparent);
}

.offline .dot,
.signed-out .dot,
.stopped .dot {
  background: var(--pgpm-muted);
}

.count {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  min-width: 1.25rem;
  justify-content: center;
  padding: 0 0.35rem;
  border-radius: 999px;
  background: var(--p-content-hover-background);
  color: var(--pgpm-text);
  font-variant-numeric: tabular-nums;
}

.count.conflict {
  background: var(--pgpm-warn-soft);
  color: var(--pgpm-warn);
}

.count i {
  font-size: 0.75rem;
}

/* The red note (docs/19 §3.2): taller and bolder than the rest of the bar, and not the colour alone – the icon and the
   words say it too. White on red 600 is 4.8:1 in both themes (AA). */
.sync.not-synced {
  height: 36px;
  padding: 0 var(--pgpm-space-3);
  border-radius: 6px;
  background: var(--p-red-600);
  color: #fff;
  font-size: 1rem;
  font-weight: 700;
}

.sync.not-synced:hover {
  background: var(--p-red-700);
}

/* On the red, the conflicts' orange keeps a ground of its own (the dark theme's tint is translucent). */
.not-synced .count.conflict {
  background: var(--pgpm-panel);
}

/* A further change saved while red: one pulse (none with prefers-reduced-motion, base.css). */
.sync.not-synced.pulse-0 {
  animation: pulse-once-0 0.6s ease-out;
}

.sync.not-synced.pulse-1 {
  animation: pulse-once-1 0.6s ease-out;
}

@keyframes pulse-once-0 {
  from {
    transform: scale(1.08);
    box-shadow: 0 0 0 0 color-mix(in srgb, var(--p-red-600) 60%, transparent);
  }
  to {
    transform: scale(1);
    box-shadow: 0 0 0 10px transparent;
  }
}

@keyframes pulse-once-1 {
  from {
    transform: scale(1.08);
    box-shadow: 0 0 0 0 color-mix(in srgb, var(--p-red-600) 60%, transparent);
  }
  to {
    transform: scale(1);
    box-shadow: 0 0 0 10px transparent;
  }
}

@keyframes pulse {
  50% {
    opacity: 0.3;
  }
}

/* Phones: the label goes, the dot and the count stay – the red note only shortens, to *3 not synced*. */
@media (max-width: 599px) {
  .label,
  .reason,
  .noun {
    display: none;
  }

  .sync.not-synced {
    padding: 0 var(--pgpm-space-2);
  }
}
</style>
