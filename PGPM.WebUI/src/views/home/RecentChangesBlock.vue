<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import Button from 'primevue/button'
import RelativeTime from '@/components/RelativeTime.vue'
import { itemRoute } from '@/domain/itemTypes'
import type { ItemType } from '@/local/rows'
import type { RecentChange } from '@/api/recentChanges'
import { useOnline } from '@/local/lookups'
import { useSession } from '@/stores/session'
import { useSyncStore } from '@/stores/sync'
import {
  expanded,
  isNew,
  markSeen,
  objectOf,
  recentChangesFolded,
  refetchDelay,
  seenAt,
  setExpanded,
  useRecentChanges,
  useRecentChangesAllowed,
  verbOf,
  whoOf,
} from './recentChanges'

/**
 * *Recent changes* (doc 31 §3.1): which of the items and maps the user can read others changed in the last 14 days, one
 * sentence per object – *Ben Keller updated project P-0042 Invoice capture · 20 min ago* –, never what changed. Five lines,
 * *Show more* up to twenty; a dot on what changed since the newest change the user saw here (that position moves on once
 * the block was in view for 3 s). With *History: View* an item's time opens its History at the change. The Dashboard's
 * first block that needs the server: online it reads again after a pull (at most every 10 s) and when the tab comes back;
 * offline it keeps this visit's last answer, greyed, *available online*. Only with *Recent changes: View*.
 */
const session = useSession()
const sync = useSyncStore()
const online = useOnline()
const allowed = useRecentChangesAllowed()
const query = useRecentChanges()

const changes = computed<RecentChange[]>(() => query.data.value?.items ?? [])
const shown = computed(() => (expanded.value ? changes.value : changes.value.slice(0, recentChangesFolded)))
const more = computed(() => Math.max(0, changes.value.length - recentChangesFolded))
const history = computed(() => session.allows(['History', 'View']))
const asOf = computed(() =>
  query.dataUpdatedAt.value
    ? new Date(query.dataUpdatedAt.value).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
    : null,
)

// Reading again when the device's cursor moves – a pull, or the live feed's changes –: at most every 10 s, the last ones included.
let timer: ReturnType<typeof setTimeout> | undefined
watch(
  () => sync.status.cursor,
  (now, before) => {
    if (!before || now === before || !online.value || !allowed()) return
    clearTimeout(timer)
    timer = setTimeout(() => void query.refetch(), refetchDelay(query.dataUpdatedAt.value, Date.now()))
  },
)

// The seen position moves on once the block was in view for 3 s with an answer.
const root = ref<HTMLElement | null>(null)
let seenTimer: ReturnType<typeof setTimeout> | undefined
let observer: IntersectionObserver | undefined
const inView = ref(typeof IntersectionObserver === 'undefined')
const newest = computed(() => changes.value[0]?.at ?? null)
watch(
  [inView, newest],
  ([visible, at]) => {
    clearTimeout(seenTimer)
    if (visible && at) seenTimer = setTimeout(() => markSeen(at), 3000)
  },
  { immediate: true },
)
onMounted(() => {
  if (typeof IntersectionObserver === 'undefined') return
  observer = new IntersectionObserver((entries) => (inView.value = entries.some((e) => e.isIntersecting)))
  watch(
    root,
    (element) => {
      observer?.disconnect()
      if (element) observer?.observe(element)
    },
    { immediate: true },
  )
})
onBeforeUnmount(() => {
  clearTimeout(timer)
  clearTimeout(seenTimer)
  observer?.disconnect()
})

function objectRoute(change: RecentChange) {
  const o = change.object
  return o.kind === 'item' && o.type
    ? itemRoute({ type: o.type as ItemType, id: o.id })
    : { name: 'map', params: { id: o.id } }
}

function historyRoute(change: RecentChange) {
  const o = change.object
  return { ...itemRoute({ type: o.type as ItemType, id: o.id }, 'history'), query: { operation: change.operation! } }
}
</script>

<template>
  <section
    v-if="allowed()"
    ref="root"
    class="panel"
    :class="{ stale: !online }"
    aria-labelledby="recent-changes-title"
    data-testid="recent-changes"
  >
    <div class="panel-header">
      <span id="recent-changes-title">Recent changes</span>
    </div>
    <div class="panel-body">
      <p v-if="!online" class="muted note" data-testid="recent-changes-offline">
        <i class="pi pi-wifi" aria-hidden="true" />
        <template v-if="asOf"> As of {{ asOf }} · available online</template>
        <template v-else> Recent changes are available online</template>
      </p>
      <p v-else-if="query.isError.value" class="muted note">Recent changes couldn't be loaded.</p>
      <p v-else-if="query.isPending.value" class="muted note">Loading…</p>
      <p v-else-if="!changes.length" class="muted note" data-testid="recent-changes-empty">
        Nothing changed in the last 14 days on what you can see.
      </p>
      <ul v-if="shown.length" class="changes">
        <li v-for="change in shown" :key="change.object.id" :data-object="change.object.id">
          <span class="dot" :class="{ on: isNew(change, seenAt) }" data-testid="recent-change-new"
            ><span v-if="isNew(change, seenAt)" class="sr-only">New:</span></span
          >
          <span class="text">
            <strong>{{ whoOf(change).first }}</strong>
            <template v-if="whoOf(change).rest">
              and
              <strong
                v-if="whoOf(change).others.length"
                v-tooltip.top="whoOf(change).others.join(', ')"
                tabindex="0"
                class="others"
                >{{ whoOf(change).rest }}</strong><strong v-else>{{ whoOf(change).rest }}</strong>
            </template>
            {{ verbOf(change.kind) }} {{ objectOf(change).type }}
            <RouterLink :to="objectRoute(change)" class="object"
              ><span v-if="objectOf(change).key" class="mono">{{ objectOf(change).key }}</span>
              {{ change.object.title }}</RouterLink
            >
          </span>
          <small class="muted time">
            <RouterLink
              v-if="history && change.operation && change.object.kind === 'item'"
              :to="historyRoute(change)"
              class="history"
              ><RelativeTime :value="change.at" /><span class="sr-only">
                · History of {{ change.object.title }}</span
              ></RouterLink
            >
            <RelativeTime v-else :value="change.at" />
          </small>
        </li>
      </ul>
      <div v-if="more" class="toggle">
        <Button
          :label="expanded ? 'Show fewer' : `Show more (${more})`"
          text
          size="small"
          data-testid="recent-changes-toggle"
          @click="setExpanded(!expanded)"
        />
      </div>
    </div>
  </section>
</template>

<style scoped>
.note {
  margin: 0;
}

.stale .changes {
  opacity: 0.6;
}

.changes {
  list-style: none;
  margin: 0;
  padding: 0;
}

.changes li {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--pgpm-space-2);
  min-height: 40px;
  border-bottom: 1px solid var(--pgpm-border);
}

.changes li:last-child {
  border-bottom: none;
}

.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
}

.dot.on {
  background: var(--p-primary-color);
}

.text {
  min-width: 0;
  line-height: 1.4;
}

.others {
  text-decoration: underline dotted;
  cursor: help;
}

.object {
  color: inherit;
  font-weight: 600;
}

.time {
  white-space: nowrap;
}

.toggle {
  display: flex;
  justify-content: flex-end;
  margin-top: var(--pgpm-space-2);
}

@media (max-width: 599px) {
  .time {
    grid-column: 2;
  }
}
</style>
