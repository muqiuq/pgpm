<script setup lang="ts">
import InputText from 'primevue/inputtext'
import MultiSelect from 'primevue/multiselect'
import Select from 'primevue/select'
import SelectButton from 'primevue/selectbutton'
import ToggleSwitch from 'primevue/toggleswitch'
import { computed, inject, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { formatterOf } from '@/components/charts/format'
import RatingInput from '@/components/fields/RatingInput.vue'
import type { FieldConfig } from '@/domain/score'
import type { Choice } from '@/local/appData'
import { parsed, presetRange, RANGE_PRESETS } from '../elements/inputs'
import { textValue, type Declaration } from '../elements/registry'
import { screenContextKey } from './context'

/**
 * The inputs beyond PLM's (docs/25-apps.md §6.4): several options, a segmented choice, a switch, a slider (one value or a
 * range), a range of days with presets, a time, a date and time, a search box (its run 300 ms after typing stops), PGPM's
 * rating, a person and an item from the device, tags. A list or a range is kept as JSON text (screen.ts); each change runs
 * the app as the input says (runner.ts).
 */
const props = defineProps<{ d: Declaration }>()
const ctx = inject(screenContextKey)!
const name = computed(() => String(props.d.name))
const id = computed(() => ctx.id(name.value))
const label = computed(() => `${String(props.d.label ?? '') || name.value}${props.d.required ? ' *' : ''}`)
const raw = computed(() => ctx.raw(props.d))
const disabled = computed(() => ctx.disabled.value)
const options = computed(() =>
  ((props.d.options as unknown[]) ?? []).map((o) => ({ label: String(o), value: String(o) })),
)
const list = computed(() => {
  const value = parsed(raw.value)
  return Array.isArray(value) ? value.map(String) : []
})

const set = (value: string | number | boolean, final = true) => ctx.change(name.value, value, final)
const setList = (value: readonly unknown[]) => set(JSON.stringify(value))

// --- slider ---

const min = computed(() => (typeof props.d.min === 'number' ? props.d.min : 0))
const max = computed(() => (typeof props.d.max === 'number' ? props.d.max : 100))
const step = computed(() => (typeof props.d.step === 'number' ? props.d.step : 1))
const fmt = computed(() => formatterOf(props.d.format))
const sliderOne = computed(() => {
  const n = Number(parsed(raw.value))
  return Number.isFinite(n) ? n : min.value
})
const sliderRange = computed<[number, number]>(() => {
  const value = parsed(raw.value)
  return Array.isArray(value) && value.length === 2 ? [Number(value[0]), Number(value[1])] : [min.value, max.value]
})
function slideRange(which: 0 | 1, value: string, final: boolean) {
  const next: [number, number] = [...sliderRange.value]
  next[which] = Number(value)
  if (next[0] > next[1]) next[which === 0 ? 1 : 0] = next[which]
  set(JSON.stringify(next), final)
}

// --- date range ---

const presets = computed(() =>
  (Array.isArray(props.d.presets) ? (props.d.presets as string[]) : ['7d', '30d', 'quarter', 'year']).filter((p) =>
    (RANGE_PRESETS as readonly string[]).includes(p),
  ),
)
const PRESET_LABELS: Record<string, string> = {
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
  '90d': 'Last 90 days',
  month: 'This month',
  quarter: 'This quarter',
  year: 'This year',
  lastMonth: 'Last month',
  lastQuarter: 'Last quarter',
  lastYear: 'Last year',
}
const rangeRaw = computed(() => parsed(raw.value))
const preset = computed(() => (typeof rangeRaw.value === 'string' && rangeRaw.value ? rangeRaw.value : null))
const range = computed(() => {
  if (preset.value) return presetRange(preset.value) ?? { from: '', to: '' }
  const r = rangeRaw.value as { from?: unknown; to?: unknown } | null
  return r && typeof r === 'object' ? { from: textValue(r.from), to: textValue(r.to) } : { from: '', to: '' }
})
const presetOptions = computed(() => presets.value.map((p) => ({ label: PRESET_LABELS[p] ?? p, value: p })))
function setDay(which: 'from' | 'to', day: string) {
  const next = { ...range.value, [which]: day }
  if (!next.from && !next.to) set('')
  else if (next.from && next.to) set(JSON.stringify(next.from <= next.to ? next : { from: next.to, to: next.from }))
}

// --- search: kept as typed, run 300 ms after typing stops ---

let searchTimer: ReturnType<typeof setTimeout> | undefined
function typeSearch(value: string) {
  set(value, false)
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => set(value, true), 300)
}
function searchNow(value: string) {
  clearTimeout(searchTimer)
  set(value, true)
}
onBeforeUnmount(() => clearTimeout(searchTimer))

// --- rating ---

const rating = computed<number | 'na' | null>(() => {
  const r = raw.value
  if (r === 'na') return 'na'
  if (r === '' || r === null || r === undefined) return null
  const n = Number(r)
  return Number.isFinite(n) ? n : null
})
const ratingConfig = computed(() => ({ min: 0, max: 5, allowNa: props.d.na === true }) as FieldConfig)

// --- person and item: picked among the rows on the device (or the rows the code passed) ---

const pickerOptions = ref<Choice[]>([])
const loading = ref(false)
const given = computed(() =>
  Array.isArray(props.d.items)
    ? (props.d.items as { id: string; title: string; key: string | null }[]).map((i) => ({
        id: i.id,
        title: i.title,
        subtitle: i.key,
      }))
    : null,
)
const pickerTypes = computed(() =>
  props.d.kind === 'person'
    ? ['person']
    : Array.isArray(props.d.types) && props.d.types.length
      ? (props.d.types as string[])
      : ['item'],
)
const chosenIds = computed(() =>
  props.d.kind === 'item' && props.d.multiple ? list.value : textValue(raw.value) ? [textValue(raw.value)] : [],
)

async function load(query = '') {
  if (props.d.kind !== 'person' && props.d.kind !== 'item') return
  if (given.value) {
    const q = query.trim().toLowerCase()
    pickerOptions.value = given.value
      .filter((c) => !q || c.title.toLowerCase().includes(q) || c.subtitle?.toLowerCase().includes(q))
      .slice(0, 200)
    return
  }
  loading.value = true
  try {
    const found = (await Promise.all(pickerTypes.value.map((t) => ctx.choices(t, query).catch(() => [])))).flat()
    found.sort((a, b) => a.title.localeCompare(b.title))
    for (const chosen of chosenIds.value) {
      if (found.some((c) => c.id === chosen)) continue
      const one = await ctx.choice(pickerTypes.value[0]!, chosen).catch(() => null)
      if (one) found.unshift(one)
    }
    pickerOptions.value = found
  } finally {
    loading.value = false
  }
}
onMounted(() => void load())
watch(
  () => [props.d.types, props.d.items],
  () => void load(),
)

// --- tags ---

const draft = ref('')
const suggestions = computed(() =>
  (Array.isArray(props.d.suggestions) ? (props.d.suggestions as string[]) : []).filter((s) => !list.value.includes(s)),
)
function addTag(text = draft.value) {
  const tag = text.trim().replace(/,$/, '').trim()
  draft.value = ''
  if (!tag || list.value.includes(tag)) return
  setList([...list.value, tag])
}
function onTagKey(event: KeyboardEvent) {
  if (event.key === 'Enter' || event.key === ',') {
    event.preventDefault()
    addTag()
  } else if (event.key === 'Backspace' && !draft.value && list.value.length) {
    setList(list.value.slice(0, -1))
  }
}
</script>

<template>
  <div v-if="d.kind === 'toggle'" class="app-field inline" :data-name="name">
    <ToggleSwitch
      :input-id="id"
      :model-value="raw === true || raw === 'true'"
      :disabled="disabled"
      @update:model-value="set($event === true)"
    />
    <label :for="id">{{ label }}</label>
  </div>

  <fieldset v-else-if="d.kind === 'rating'" class="app-field plain" :data-name="name">
    <legend>{{ label }}</legend>
    <RatingInput
      :label="String(d.label ?? name)"
      :config="ratingConfig"
      :disabled="disabled"
      :model-value="rating"
      @update:model-value="set($event === null ? '' : $event)"
    />
  </fieldset>

  <div v-else-if="d.kind === 'segmented'" class="app-field" :data-name="name">
    <span :id="`${id}-label`" class="label">{{ label }}</span>
    <SelectButton
      :options="options"
      option-label="label"
      option-value="value"
      :allow-empty="false"
      :model-value="textValue(raw) || null"
      :disabled="disabled"
      :aria-labelledby="`${id}-label`"
      @update:model-value="$event !== null && $event !== undefined && set($event)"
    />
  </div>

  <div v-else-if="d.kind === 'dateRange'" class="app-field wide" :data-name="name">
    <span :id="`${id}-label`" class="label">{{ label }}</span>
    <div class="range-row" role="group" :aria-labelledby="`${id}-label`">
      <Select
        :options="presetOptions"
        option-label="label"
        option-value="value"
        placeholder="Custom"
        show-clear
        :model-value="preset"
        :disabled="disabled"
        aria-label="Preset"
        @update:model-value="set($event ?? '')"
      />
      <InputText
        :id="id"
        type="date"
        aria-label="From"
        :model-value="range.from"
        :disabled="disabled"
        @change="setDay('from', ($event.target as HTMLInputElement).value)"
      />
      <span class="muted" aria-hidden="true">–</span>
      <InputText
        type="date"
        aria-label="To"
        :model-value="range.to"
        :disabled="disabled"
        @change="setDay('to', ($event.target as HTMLInputElement).value)"
      />
    </div>
  </div>

  <div v-else-if="d.kind === 'slider'" class="app-field" :data-name="name">
    <label :for="id">
      {{ label }}
      <output class="figure">{{ d.range ? `${fmt(sliderRange[0])} – ${fmt(sliderRange[1])}` : fmt(sliderOne) }}</output>
    </label>
    <div v-if="d.range" class="range-row">
      <input
        :id="id"
        type="range"
        :min="min"
        :max="max"
        :step="step"
        :value="sliderRange[0]"
        :disabled="disabled"
        :aria-label="`${label}: from`"
        @input="slideRange(0, ($event.target as HTMLInputElement).value, false)"
        @change="slideRange(0, ($event.target as HTMLInputElement).value, true)"
      />
      <input
        type="range"
        :min="min"
        :max="max"
        :step="step"
        :value="sliderRange[1]"
        :disabled="disabled"
        :aria-label="`${label}: to`"
        @input="slideRange(1, ($event.target as HTMLInputElement).value, false)"
        @change="slideRange(1, ($event.target as HTMLInputElement).value, true)"
      />
    </div>
    <input
      v-else
      :id="id"
      type="range"
      :min="min"
      :max="max"
      :step="step"
      :value="sliderOne"
      :disabled="disabled"
      :aria-valuetext="fmt(sliderOne)"
      @input="set(Number(($event.target as HTMLInputElement).value), false)"
      @change="set(Number(($event.target as HTMLInputElement).value), true)"
    />
  </div>

  <div v-else class="app-field" :data-name="name">
    <label :for="id">{{ label }}</label>
    <MultiSelect
      v-if="d.kind === 'multiSelect'"
      :input-id="id"
      :options="options"
      option-label="label"
      option-value="value"
      filter
      display="chip"
      placeholder="—"
      :model-value="list"
      :disabled="disabled"
      @update:model-value="setList($event ?? [])"
    />
    <InputText
      v-else-if="d.kind === 'time'"
      :id="id"
      type="time"
      :model-value="textValue(raw)"
      :disabled="disabled"
      @change="set(($event.target as HTMLInputElement).value)"
    />
    <InputText
      v-else-if="d.kind === 'datetime'"
      :id="id"
      type="datetime-local"
      :model-value="textValue(raw)"
      :disabled="disabled"
      @change="set(($event.target as HTMLInputElement).value)"
    />
    <InputText
      v-else-if="d.kind === 'search'"
      :id="id"
      type="search"
      autocomplete="off"
      :placeholder="typeof d.placeholder === 'string' ? d.placeholder : 'Search'"
      :model-value="textValue(raw)"
      :disabled="disabled"
      @update:model-value="typeSearch($event ?? '')"
      @keydown.enter="searchNow(($event.target as HTMLInputElement).value)"
    />
    <MultiSelect
      v-else-if="d.kind === 'item' && d.multiple"
      :input-id="id"
      :options="pickerOptions"
      option-label="title"
      option-value="id"
      filter
      display="chip"
      placeholder="—"
      :loading="loading"
      :model-value="list"
      :disabled="disabled"
      @filter="load($event.value)"
      @update:model-value="setList($event ?? [])"
    />
    <Select
      v-else-if="d.kind === 'item' || d.kind === 'person'"
      :input-id="id"
      :options="pickerOptions"
      option-label="title"
      option-value="id"
      filter
      filter-placeholder="Search"
      placeholder="—"
      show-clear
      :loading="loading"
      :model-value="textValue(raw) || null"
      :disabled="disabled"
      @filter="load($event.value)"
      @update:model-value="set($event ?? '')"
    >
      <template #option="{ option }">
        <span class="choice">
          <span class="ellipsis">{{ option.title }}</span>
          <small v-if="option.subtitle" class="muted mono">{{ option.subtitle }}</small>
        </span>
      </template>
    </Select>
    <div v-else-if="d.kind === 'tags'" class="tags" :class="{ disabled }">
      <span v-for="tag in list" :key="tag" class="tag">
        {{ tag }}
        <button
          type="button"
          class="remove"
          :aria-label="`Remove ${tag}`"
          :disabled="disabled"
          @click="setList(list.filter((t) => t !== tag))"
        >
          <i class="pi pi-times" aria-hidden="true" />
        </button>
      </span>
      <input
        :id="id"
        v-model="draft"
        class="tag-input"
        type="text"
        autocomplete="off"
        :list="suggestions.length ? `${id}-suggestions` : undefined"
        :placeholder="list.length ? '' : 'Type and press Enter'"
        :disabled="disabled"
        @keydown="onTagKey"
        @change="suggestions.includes(draft) && addTag()"
        @blur="draft && addTag()"
      />
      <datalist v-if="suggestions.length" :id="`${id}-suggestions`">
        <option v-for="s in suggestions" :key="s" :value="s" />
      </datalist>
    </div>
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

.app-field.wide {
  max-width: 44rem;
}

.app-field > label,
.label,
legend {
  color: var(--pgpm-muted);
  font-size: 0.929rem;
}

.app-field > label {
  display: flex;
  justify-content: space-between;
  gap: var(--pgpm-space-2);
}

.figure {
  color: var(--pgpm-text);
  font-variant-numeric: tabular-nums;
}

.inline {
  flex-direction: row;
  align-items: center;
  gap: var(--pgpm-space-2);
}

.inline > label {
  color: var(--pgpm-text);
  font-size: 1rem;
}

.plain {
  border: none;
  margin: 0;
  padding: 0;
}

.range-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--pgpm-space-2);
}

input[type='range'] {
  accent-color: var(--p-primary-color);
  min-width: 8rem;
  flex: 1;
}

.choice {
  display: flex;
  align-items: baseline;
  gap: var(--pgpm-space-2);
  min-width: 0;
}

.tags {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  padding: 4px 6px;
  border: 1px solid var(--p-inputtext-border-color, var(--pgpm-border));
  border-radius: var(--p-border-radius-md);
  background: var(--p-inputtext-background, var(--pgpm-panel));
}

.tags:focus-within {
  border-color: var(--p-primary-color);
}

.tags.disabled {
  opacity: 0.6;
}

.tag {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 0 4px 0 8px;
  border-radius: 999px;
  background: var(--pgpm-none-soft);
  font-size: 0.857rem;
}

.remove {
  all: unset;
  cursor: pointer;
  display: inline-flex;
  padding: 2px;
  border-radius: 50%;
  font-size: 0.643rem;
}

.remove:focus-visible {
  outline: 2px solid var(--p-primary-color);
}

.tag-input {
  flex: 1;
  min-width: 6rem;
  border: none;
  outline: none;
  background: transparent;
  color: var(--pgpm-text);
  font: inherit;
  padding: 2px;
}
</style>
