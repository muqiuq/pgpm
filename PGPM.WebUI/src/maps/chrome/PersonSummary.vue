<script setup lang="ts">
import Tag from 'primevue/tag'
import { computed } from 'vue'
import type { PersonAssignment } from '../sceneTypes'
import type { PersonRow } from '../types'

/**
 * A person card's summary in the side panel (doc 13 §2.1): the directory's details (e-mail, phones, department, company,
 * notes) and *Assigned on* – the items the viewer can read where the person is assigned, with the roles, each opening its
 * item. The host lists them all (its `#person-panel`, from the device's data); without it, those on this map.
 */
const props = defineProps<{ person: PersonRow; assigned: readonly PersonAssignment[]; cardCount: number }>()
const emit = defineEmits<{ openItem: [itemId: string]; selectAll: [] }>()

const phones = computed(() => [props.person.phone, props.person.mobile_phone].filter((p): p is string => !!p?.trim()))
</script>

<template>
  <section>
    <h3>Directory</h3>
    <dl class="facts">
      <template v-if="person.job_title">
        <dt>Job title</dt>
        <dd>{{ person.job_title }}</dd>
      </template>
      <dt>E-mail</dt>
      <dd>
        <a v-if="person.email" :href="`mailto:${person.email}`">{{ person.email }}</a>
        <span v-else class="muted">–</span>
      </dd>
      <template v-if="phones.length">
        <dt>Phone</dt>
        <dd>
          <template v-for="(p, i) in phones" :key="p"
            ><a :href="`tel:${p.replace(/[^+\d]/g, '')}`">{{ p }}</a
            ><span v-if="i < phones.length - 1">, </span></template
          >
        </dd>
      </template>
      <template v-if="person.department">
        <dt>Department</dt>
        <dd>{{ person.department }}</dd>
      </template>
      <template v-if="person.company_name">
        <dt>Company</dt>
        <dd>{{ person.company_name }}</dd>
      </template>
    </dl>
    <div v-if="person.user_type === 'Guest' || person.is_active === false" class="tags">
      <Tag v-if="person.user_type === 'Guest'" value="Guest" severity="secondary" />
      <Tag v-if="person.is_active === false" value="Inactive" severity="secondary" />
    </div>
    <p v-if="person.notes" class="notes">{{ person.notes }}</p>
  </section>
  <section>
    <h3>
      Assigned on <span v-if="assigned.length" class="count">{{ assigned.length }}</span>
    </h3>
    <p v-if="!assigned.length" class="muted small">Not assigned to anything you can see.</p>
    <ul v-else class="rows" aria-label="Assigned on">
      <li v-for="a in assigned" :key="a.id">
        <button type="button" class="row" @click="emit('openItem', a.itemId)">
          <i :class="a.icon" class="muted" aria-hidden="true" />
          <span class="row-name">{{ a.label }}</span>
          <span v-if="a.role" class="muted small">{{ a.role }}</span>
        </button>
      </li>
    </ul>
  </section>
  <section v-if="cardCount > 1">
    <h3>On this map</h3>
    <p class="small">
      {{ cardCount }} cards of this person.
      <button type="button" class="link" @click="emit('selectAll')">Select all</button>
    </p>
  </section>
</template>

<style scoped>
.facts {
  display: grid;
  grid-template-columns: minmax(6rem, max-content) minmax(0, 1fr);
  gap: var(--pgpm-space-1) var(--pgpm-space-3);
  margin: 0;
}

dt {
  color: var(--pgpm-muted);
}

dd {
  margin: 0;
  overflow-wrap: anywhere;
}

.tags {
  display: flex;
  gap: var(--pgpm-space-1);
}

.notes {
  margin: 0;
  white-space: pre-line;
}

.rows {
  list-style: none;
  margin: 0;
  padding: 0;
}

.row {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-2);
  width: 100%;
  padding: 4px;
  border: 0;
  border-radius: var(--p-border-radius-sm);
  background: none;
  color: var(--pgpm-text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.row:hover {
  background: var(--p-content-hover-background);
}

.row-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.small {
  font-size: 0.857rem;
}

.link {
  border: 0;
  padding: 0;
  background: none;
  color: var(--p-primary-color);
  font: inherit;
  cursor: pointer;
  text-decoration: underline;
}
</style>
