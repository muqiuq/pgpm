<script setup lang="ts">
import { computed } from 'vue'
import { useNow } from '@/composables/useNow'
import { formatDate } from '@/domain/fields/renderValue'
import { itemRoute, itemTypes } from '@/domain/itemTypes'
import { localDb } from '@/local/db'
import { today as todayOf } from '@/local/items'
import { useUserPersons } from '@/local/lookups'
import type { FormRequestRow, Stored } from '@/local/rows'
import { useLive } from '@/local/useLive'
import { useSession } from '@/stores/session'
import { forMe, loadRequestLookups, requestEntries, sentBy, type RequestEntry } from './requests'

/**
 * A the *Dashboard* block of form requests (doc 17 §2.2, §2.3): `mine` – *Requests for me*: item, section, from whom, due
 * (*overdue* when passed), the message; `sent` – *Requests I sent*: open and recently submitted ones, with whom they ask
 * and their state. A click opens the item at the section. Nothing at all when there is nothing.
 */
const props = defineProps<{ kind: 'mine' | 'sent' }>()
const session = useSession()
const users = useUserPersons()
const now = useNow()

const entries = useLive(
  async () => {
    const db = localDb()
    const all = (await db.synced('form_requests').toArray()) as unknown as Stored<FormRequestRow>[]
    const chosen = props.kind === 'mine' ? forMe(all, session.personId) : sentBy(all, session.user?.id ?? null)
    if (!chosen.length) return [] as RequestEntry[]
    return requestEntries(chosen, await loadRequestLookups(db, chosen, (id) => users.nameOf(id)), todayOf())
  },
  [] as RequestEntry[],
  () =>
    `${props.kind}:${session.personId ?? ''}:${session.user?.id ?? ''}:${users.persons.value.length}:${todayOf(now.value)}`,
)
const title = computed(() => (props.kind === 'mine' ? 'Requests for me' : 'Requests I sent'))
const titleId = computed(() => `requests-${props.kind}-title`)

const linkOf = (e: RequestEntry) => ({ ...itemRoute(e.item), query: { section: e.section.id } })
const stateOf = (e: RequestEntry) =>
  e.request.state === 'submitted'
    ? `Submitted${e.request.revision ? ` · revision ${e.request.revision}` : ''}${
        e.request.submittedAt ? ` on ${formatDate(e.request.submittedAt.slice(0, 10))}` : ''
      }`
    : e.overdue
      ? 'Overdue'
      : 'Open'
</script>

<template>
  <section v-if="entries.value.value.length" class="panel" :aria-labelledby="titleId" :data-testid="`requests-${kind}`">
    <div class="panel-header">
      <span :id="titleId"
        >{{ title }} <span class="muted">({{ entries.value.value.length }})</span></span
      >
    </div>
    <ul class="panel-body requests">
      <li v-for="e in entries.value.value" :key="e.request.id" :data-testid="`request-${e.request.id}`">
        <i :class="itemTypes[e.item.type].icon" class="muted" aria-hidden="true" />
        <span class="main">
          <RouterLink :to="linkOf(e)" class="title"
            >{{ e.section.name }} <span class="muted">·</span> <span class="mono">{{ e.key }}</span>
            {{ e.item.title }}</RouterLink
          >
          <small class="muted">
            <template v-if="kind === 'mine'">From {{ e.requester }}</template>
            <template v-else>Asked {{ e.person }}</template>
            <template v-if="e.request.dueOn && e.request.state === 'open'">
              · due <span :class="{ overdue: e.overdue }">{{ formatDate(e.request.dueOn) }}</span></template
            >
          </small>
          <small v-if="e.request.message && kind === 'mine'" class="message">“{{ e.request.message }}”</small>
        </span>
        <span class="state" :class="{ overdue: e.overdue }">{{ stateOf(e) }}</span>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.requests {
  list-style: none;
  margin: 0;
  display: flex;
  flex-direction: column;
}

.requests li {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--pgpm-space-2);
  min-height: 40px;
  padding: var(--pgpm-space-1) 0;
  border-bottom: 1px solid var(--pgpm-border);
}

.requests li:last-child {
  border-bottom: none;
}

.main {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.title {
  overflow-wrap: anywhere;
}

.message {
  white-space: pre-line;
  overflow-wrap: anywhere;
}

.state {
  font-size: 0.857rem;
  white-space: nowrap;
}

.overdue {
  color: var(--pgpm-fail);
  font-weight: 600;
}
</style>
