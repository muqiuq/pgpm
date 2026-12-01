<script setup lang="ts">
import Button from 'primevue/button'
import { computed, inject, ref, watch } from 'vue'
import FieldEditor from '@/components/fields/FieldEditor.vue'
import { valueError } from '@/domain/fields/fieldWidget'
import type { Declaration } from '../elements/registry'
import { screenContextKey } from './context'
import type { FormData } from './formData'

/**
 * `pgpm.form` (docs/25-apps.md §8.4, D-N7): an item's fields with PGPM's own widgets – the item page's `FieldEditor` in its
 * form mode, so a rating is stars and a person a picker –, read-only where the item page would be. Editing runs nothing.
 * *Save* checks the changed values as the item page does, puts `{ item, patch: { fields } }` under the form's name and
 * presses it: the handler proposes the change, which the user confirms like any other – never saved without asking.
 * Every run of the app reads the item again (a proposal applied shows); what was typed and not saved stays.
 */
const props = defineProps<{ d: Declaration }>()
const ctx = inject(screenContextKey)!
const name = computed(() => String(props.d.name ?? ''))
const itemId = computed(() => String(props.d.item ?? ''))
const keys = computed(() => (Array.isArray(props.d.fields) ? props.d.fields.map(String) : []))
const data = ref<FormData | null>(null)
const loaded = ref(false)
const changed = ref<Record<string, unknown>>({})
const problems = ref<Record<string, string>>({})

watch(
  () => props.d,
  async (d, before) => {
    if (before && String(before.item) !== String(d.item)) changed.value = {}
    data.value = await ctx.form(itemId.value, keys.value)
    loaded.value = true
  },
  { immediate: true },
)

const label = computed(() =>
  props.d.label ? String(props.d.label) : data.value ? `${data.value.item.key} ${data.value.item.title}` : 'Form',
)
const dirty = computed(() => Object.keys(changed.value).length > 0)
const inputId = (key: string) => ctx.id(`${name.value}-${key}`)
const shown = (key: string, stored: unknown) => (key in changed.value ? changed.value[key] : stored)

async function set(key: string, value: unknown) {
  changed.value = { ...changed.value, [key]: value }
  problems.value = Object.fromEntries(Object.entries(problems.value).filter(([k]) => k !== key))
}

function save() {
  const form = data.value
  if (!form || !dirty.value) return
  const found: Record<string, string> = {}
  for (const f of form.fields) {
    if (!f.field || !(f.key in changed.value)) continue
    const problem = valueError(f.field, changed.value[f.key])
    if (problem) found[f.key] = problem
  }
  problems.value = found
  if (Object.keys(found).length) return
  ctx.change(name.value, JSON.stringify({ item: form.item.id, patch: { fields: { ...changed.value } } }), false)
  ctx.press(name.value)
  changed.value = {}
}
</script>

<template>
  <section class="app-form panel" :aria-label="label" data-test="app-form">
    <header class="panel-header head">
      <span class="title">{{ label }}</span>
      <button
        v-if="data && d.label"
        type="button"
        class="item-link"
        :title="`Open ${data.item.key}`"
        @click="ctx.navigate(data.item.url)"
      >
        {{ data.item.key }} {{ data.item.title }}
      </button>
    </header>
    <div class="panel-body">
      <p v-if="!loaded" class="muted">Loading…</p>
      <p v-else-if="!data" class="muted">This item isn’t on this device: deleted, or not shared with you.</p>
      <template v-else>
        <dl class="fields">
          <template v-for="f in data.fields" :key="f.key">
            <dt>
              <label :id="`${inputId(f.key)}-label`" :for="inputId(f.key)">{{ f.field?.label ?? f.key }}</label>
            </dt>
            <dd>
              <FieldEditor
                v-if="f.field"
                :field="f.field"
                :value="shown(f.key, f.value)"
                :save="(v: unknown) => set(f.key, v)"
                :readonly="f.readonly"
                form
                :input-id="inputId(f.key)"
                :invalid="!!problems[f.key]"
              />
              <span v-else class="muted">{{ f.readonly }}</span>
              <small v-if="problems[f.key]" class="problem" role="alert">{{ problems[f.key] }}</small>
            </dd>
          </template>
        </dl>
        <div class="actions">
          <span v-if="dirty" class="muted hint">The change is proposed; you confirm it before it is saved.</span>
          <Button
            :label="d.submit ? String(d.submit) : 'Save'"
            icon="pi pi-check"
            size="small"
            :data-button="name"
            :disabled="!dirty || ctx.disabled.value"
            @click="save"
          />
        </div>
      </template>
    </div>
  </section>
</template>

<style scoped>
.head {
  display: flex;
  align-items: baseline;
  gap: var(--pgpm-space-3);
  flex-wrap: wrap;
}

.title {
  font-weight: 600;
}

.item-link {
  background: none;
  border: 0;
  padding: 0;
  color: var(--p-primary-color);
  cursor: pointer;
  font: inherit;
}

.fields {
  display: grid;
  grid-template-columns: minmax(8rem, max-content) 1fr;
  gap: var(--pgpm-space-2) var(--pgpm-space-4);
  margin: 0;
}

.fields dt {
  font-weight: 500;
  padding-top: 0.375rem;
}

.fields dd {
  margin: 0;
  min-width: 0;
}

.problem {
  color: var(--p-red-600);
  display: block;
}

.actions {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: var(--pgpm-space-3);
  margin-top: var(--pgpm-space-3);
}

.hint {
  font-size: 0.8125rem;
}

@media (max-width: 600px) {
  .fields {
    grid-template-columns: 1fr;
  }
}
</style>
