<script setup lang="ts">
import Select from 'primevue/select'
import { computed, inject, onMounted, ref, watch } from 'vue'
import type { Choice } from '@/local/appData'
import { textValue, type Declaration } from '../elements/registry'
import { screenContextKey } from './context'

/**
 * `pgpm.object(name, label, type)` (docs/25-apps.md §5.4): PLM's object input as a searchable picker of the rows of a type
 * on the device – items of a type, milestones, reports, persons, maps – 50 at a time, the search narrowing them. Its value
 * is the row's id.
 */
const props = defineProps<{ d: Declaration }>()
const context = inject(screenContextKey)!
const name = computed(() => String(props.d.name))
const id = computed(() => context.id(name.value))
const label = computed(() => `${String(props.d.label ?? '') || name.value}${props.d.required ? ' *' : ''}`)
const value = computed(() => textValue(context.raw(props.d)) || null)
const options = ref<Choice[]>([])
const loading = ref(false)

async function load(query = '') {
  loading.value = true
  try {
    const found = await context.choices(String(props.d.type), query)
    const chosen = value.value
    if (chosen && !found.some((c) => c.id === chosen)) {
      const one = await context.choice(String(props.d.type), chosen)
      if (one) found.unshift(one)
    }
    options.value = found
  } finally {
    loading.value = false
  }
}

onMounted(() => void load())
watch(
  () => props.d.type,
  () => void load(),
)
</script>

<template>
  <div class="app-field" :data-name="name">
    <label :for="id">{{ label }}</label>
    <Select
      :input-id="id"
      :options="options"
      option-label="title"
      option-value="id"
      filter
      filter-placeholder="Search"
      placeholder="—"
      show-clear
      :loading="loading"
      :model-value="value"
      :disabled="context.disabled.value"
      @filter="load($event.value)"
      @update:model-value="context.change(name, $event ?? '', true)"
    >
      <template #option="{ option }">
        <span class="choice">
          <span class="ellipsis">{{ option.title }}</span>
          <small v-if="option.subtitle" class="muted mono">{{ option.subtitle }}</small>
        </span>
      </template>
    </Select>
  </div>
</template>

<style scoped>
.app-field {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-1);
  min-width: 12rem;
  max-width: 32rem;
}

.app-field > label {
  color: var(--pgpm-muted);
  font-size: 0.929rem;
}

.choice {
  display: flex;
  align-items: baseline;
  gap: var(--pgpm-space-2);
  min-width: 0;
}
</style>
