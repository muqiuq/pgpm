<script setup lang="ts">
import Checkbox from 'primevue/checkbox'
import InputText from 'primevue/inputtext'
import RadioButton from 'primevue/radiobutton'
import Select from 'primevue/select'
import Textarea from 'primevue/textarea'
import { computed, inject } from 'vue'
import { textValue, type Declaration } from '../elements/registry'
import { screenContextKey } from './context'

/**
 * PLM's inputs (docs/25-apps.md §5.4) in PrimeVue's controls: text, several lines, a number, a checkbox, a choice (a list
 * or radio buttons), a day, a month. A box typed into keeps its value in memory as it is typed and on the device when it
 * is left; a choice keeps it as it is made. Each change runs the app (`input`) unless it says `runs: false`, or presses
 * its `onChange` (runner.ts).
 */
const props = defineProps<{ d: Declaration }>()
const context = inject(screenContextKey)!
const name = computed(() => String(props.d.name))
const id = computed(() => context.id(name.value))
const label = computed(() => `${String(props.d.label ?? '') || name.value}${props.d.required ? ' *' : ''}`)
const raw = computed(() => context.raw(props.d))
const text = computed(() => textValue(raw.value))
const options = computed(() =>
  ((props.d.options as unknown[]) ?? []).map((o) => ({ label: String(o), value: String(o) })),
)
const disabled = computed(() => context.disabled.value)

const typed = (value: string | undefined, final: boolean) => context.change(name.value, value ?? '', final)
const chosen = (value: string | number | boolean | null | undefined) => context.change(name.value, value ?? '', true)
</script>

<template>
  <div v-if="d.kind === 'checkbox'" class="app-field inline" :data-name="name">
    <Checkbox
      :input-id="id"
      binary
      :model-value="raw === true"
      :disabled="disabled"
      @update:model-value="chosen($event === true)"
    />
    <label :for="id">{{ label }}</label>
  </div>
  <fieldset v-else-if="d.kind === 'radio'" class="app-field radio" :data-name="name">
    <legend>{{ label }}</legend>
    <div v-for="(option, i) in options" :key="option.value" class="inline">
      <RadioButton
        :input-id="`${id}-${i}`"
        :name="id"
        :value="option.value"
        :model-value="text"
        :disabled="disabled"
        @update:model-value="chosen($event as string)"
      />
      <label :for="`${id}-${i}`">{{ option.label }}</label>
    </div>
  </fieldset>
  <div v-else class="app-field" :data-name="name">
    <label :for="id">{{ label }}</label>
    <Textarea
      v-if="d.kind === 'textarea'"
      :id="id"
      rows="3"
      auto-resize
      :model-value="text"
      :disabled="disabled"
      @update:model-value="typed($event, false)"
      @change="typed(($event.target as HTMLTextAreaElement).value, true)"
    />
    <Select
      v-else-if="d.kind === 'select'"
      :input-id="id"
      :options="options"
      option-label="label"
      option-value="value"
      placeholder="—"
      show-clear
      :model-value="text || null"
      :disabled="disabled"
      @update:model-value="chosen($event ?? '')"
    />
    <InputText
      v-else-if="d.kind === 'number'"
      :id="id"
      type="number"
      :step="typeof d.step === 'number' ? String(d.step) : 'any'"
      :min="typeof d.min === 'number' ? String(d.min) : undefined"
      :max="typeof d.max === 'number' ? String(d.max) : undefined"
      :model-value="text"
      :disabled="disabled"
      @update:model-value="typed($event, false)"
      @change="typed(($event.target as HTMLInputElement).value, true)"
    />
    <InputText
      v-else-if="d.kind === 'date'"
      :id="id"
      type="date"
      :model-value="text"
      :disabled="disabled"
      @change="typed(($event.target as HTMLInputElement).value, true)"
    />
    <InputText
      v-else-if="d.kind === 'month'"
      :id="id"
      type="month"
      placeholder="YYYY-MM"
      :model-value="text"
      :disabled="disabled"
      @update:model-value="typed($event, false)"
      @change="typed(($event.target as HTMLInputElement).value, true)"
    />
    <InputText
      v-else
      :id="id"
      type="text"
      autocomplete="off"
      :model-value="text"
      :disabled="disabled"
      @update:model-value="typed($event, false)"
      @change="typed(($event.target as HTMLInputElement).value, true)"
    />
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

.app-field > label,
legend {
  color: var(--pgpm-muted);
  font-size: 0.929rem;
}

.inline {
  flex-direction: row;
  align-items: center;
  gap: var(--pgpm-space-2);
  display: flex;
}

.inline > label {
  color: var(--pgpm-text);
  font-size: 1rem;
}

.radio {
  border: none;
  margin: 0;
  padding: 0;
  gap: var(--pgpm-space-1);
}
</style>
