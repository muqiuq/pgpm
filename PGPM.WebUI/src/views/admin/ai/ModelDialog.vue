<script setup lang="ts">
import Button from 'primevue/button'
import Checkbox from 'primevue/checkbox'
import Dialog from 'primevue/dialog'
import InputNumber from 'primevue/inputnumber'
import InputText from 'primevue/inputtext'
import Message from 'primevue/message'
import Select from 'primevue/select'
import SelectButton from 'primevue/selectbutton'
import ToggleSwitch from 'primevue/toggleswitch'
import { computed, ref, watch } from 'vue'
import { ApiError } from '@/api/client'
import type { AiModelInput, AiModelItem, AiModelOptions } from '@/api/aiAdmin'
import { emptyModel, fromItem, normalise, patchAllowed, problems, useLabel } from './modelForm'

/**
 * A model's settings (docs/25 §4.1): the provider of .env and its name of the model, the family (the prompt's profile, §9.8),
 * the thinking levels offered and the default, the token limits, the temperature (empty: not sent – reasoning models), the
 * opt-in features (streaming, tools, images, cache breakpoints, zero data retention), the transport and the edit format
 * (apply_patch only over OpenRouter's Responses API, D-N5), the stronger model *Try a stronger model* offers, the uses and the
 * defaults, on or off, the order. Saved by the parent (POST or PUT); the server's refusal is shown per field.
 */
const props = defineProps<{
  model: AiModelItem | null
  options: AiModelOptions | null
  models: readonly AiModelItem[]
  saving: boolean
  error: unknown
}>()
const emit = defineEmits<{ save: [input: AiModelInput]; cancel: [] }>()
const visible = defineModel<boolean>('visible', { required: true })

const form = ref<AiModelInput>(emptyModel(props.options))
watch(
  () => [visible.value, props.model] as const,
  ([open, model]) => {
    if (open) form.value = model ? fromItem(model) : emptyModel(props.options)
  },
  { immediate: true },
)
watch(
  () => form.value.api,
  (api) => {
    if (api !== 'responses') form.value.editFormat = 'replace'
  },
)
watch(
  () => [...form.value.efforts],
  (efforts) => {
    if (form.value.defaultEffort && !efforts.includes(form.value.defaultEffort)) form.value.defaultEffort = null
  },
)
watch(
  () => [...form.value.uses],
  (uses) => (form.value.defaultFor = form.value.defaultFor.filter((u) => uses.includes(u))),
)

const found = computed(() => problems(form.value))
const serverErrors = computed(() => (props.error instanceof ApiError ? props.error.errors : {}))
const fieldError = (key: keyof AiModelInput) => found.value[key] ?? serverErrors.value[key]?.[0]
const valid = computed(() => Object.keys(found.value).length === 0)
const shown = ref(false)

const providers = computed(() => props.options?.providers ?? [])
const families = computed(() => props.options?.families ?? [])
const efforts = computed(() => props.options?.efforts ?? [])
const uses = computed(() => props.options?.uses ?? [])
const stronger = computed(() =>
  props.models.filter((m) => m.id !== props.model?.id).map((m) => ({ value: m.id, label: m.label })),
)
const apis = [
  { value: 'chat', label: 'Chat Completions' },
  { value: 'responses', label: 'Responses (OpenRouter)' },
]
const editFormats = computed(() => [
  { value: 'replace', label: 'edit_code (string replacement)' },
  { value: 'patch', label: 'apply_patch (V4A)', disabled: !patchAllowed(form.value) },
])

function save() {
  shown.value = true
  if (!valid.value) return
  emit('save', normalise(form.value, efforts.value))
}
</script>

<template>
  <Dialog
    v-model:visible="visible"
    modal
    :header="model ? `Edit ${model.label}` : 'New model'"
    :style="{ width: 'min(46rem, 96vw)' }"
    @hide="emit('cancel')"
  >
    <form class="form" @submit.prevent="save">
      <div class="row">
        <div class="field grow">
          <label for="ai-label">Label</label>
          <InputText
            id="ai-label"
            v-model="form.label"
            placeholder="Claude (OpenRouter)"
            :invalid="shown && !!fieldError('label')"
            fluid
          />
          <small v-if="shown && fieldError('label')" class="error">{{ fieldError('label') }}</small>
        </div>
        <div class="field">
          <label for="ai-order">Order</label>
          <InputNumber v-model="form.sortOrder" input-id="ai-order" :use-grouping="false" :min="0" :max="9999" />
        </div>
      </div>
      <div class="row">
        <div class="field">
          <label for="ai-provider">Provider</label>
          <Select
            v-model="form.providerId"
            input-id="ai-provider"
            :options="providers"
            option-label="label"
            option-value="id"
            :invalid="shown && !!fieldError('providerId')"
          >
            <template #option="{ option }"
              >{{ option.label }} <span class="muted mono small">{{ option.id }}</span></template
            >
          </Select>
          <small v-if="fieldError('providerId')" class="error">{{ fieldError('providerId') }}</small>
        </div>
        <div class="field grow">
          <label for="ai-model">Model</label>
          <InputText
            id="ai-model"
            v-model="form.model"
            class="mono"
            placeholder="anthropic/claude-sonnet-4.5"
            :invalid="shown && !!fieldError('model')"
            fluid
          />
          <small v-if="shown && fieldError('model')" class="error">{{ fieldError('model') }}</small>
        </div>
        <div class="field">
          <label for="ai-family">Family</label>
          <Select v-model="form.family" input-id="ai-family" :options="families" />
        </div>
      </div>

      <fieldset class="field">
        <legend>Thinking levels offered</legend>
        <div class="checks">
          <label v-for="e in efforts" :key="e" class="check">
            <Checkbox v-model="form.efforts" :value="e" :input-id="`ai-effort-${e}`" />
            <span>{{ e }}</span>
          </label>
        </div>
        <small class="muted">None: the model is called without a thinking level.</small>
      </fieldset>
      <div class="row">
        <div class="field">
          <label for="ai-default-effort">Default level</label>
          <Select
            v-model="form.defaultEffort"
            input-id="ai-default-effort"
            :options="form.efforts"
            placeholder="medium where offered"
            show-clear
            :disabled="!form.efforts.length"
          />
          <small v-if="fieldError('defaultEffort')" class="error">{{ fieldError('defaultEffort') }}</small>
        </div>
        <div class="field">
          <label for="ai-max">Max tokens</label>
          <InputNumber
            v-model="form.maxTokens"
            input-id="ai-max"
            :min="256"
            :max="1000000"
            :invalid="shown && !!fieldError('maxTokens')"
          />
          <small class="muted">Per answer, thinking included.</small>
          <small v-if="shown && fieldError('maxTokens')" class="error">{{ fieldError('maxTokens') }}</small>
        </div>
        <div class="field">
          <label for="ai-context">Context tokens</label>
          <InputNumber
            v-model="form.contextTokens"
            input-id="ai-context"
            :min="1000"
            :max="10000000"
            placeholder="unknown"
          />
          <small v-if="fieldError('contextTokens')" class="error">{{ fieldError('contextTokens') }}</small>
        </div>
        <div class="field">
          <label for="ai-temperature">Temperature</label>
          <InputNumber
            v-model="form.temperature"
            input-id="ai-temperature"
            :min="0"
            :max="2"
            :min-fraction-digits="0"
            :max-fraction-digits="2"
            placeholder="not sent"
          />
          <small v-if="fieldError('temperature')" class="error">{{ fieldError('temperature') }}</small>
        </div>
      </div>

      <div class="switches">
        <label class="switch"><ToggleSwitch v-model="form.stream" /> Streams its answers</label>
        <label class="switch"><ToggleSwitch v-model="form.tools" /> Calls tools</label>
        <label class="switch"><ToggleSwitch v-model="form.vision" /> Sees images</label>
        <label class="switch"><ToggleSwitch v-model="form.cacheControl" /> Cache breakpoints (Anthropic)</label>
        <label class="switch"><ToggleSwitch v-model="form.zdr" /> Zero data retention (OpenRouter)</label>
      </div>

      <div class="row">
        <div class="field">
          <span class="label">Transport</span>
          <SelectButton
            v-model="form.api"
            :options="apis"
            option-label="label"
            option-value="value"
            :allow-empty="false"
          />
        </div>
        <div class="field">
          <span class="label">Edit format</span>
          <SelectButton
            v-model="form.editFormat"
            :options="editFormats"
            option-label="label"
            option-value="value"
            option-disabled="disabled"
            :allow-empty="false"
          />
          <small v-if="!patchAllowed(form)" class="muted">apply_patch needs OpenRouter’s Responses API.</small>
          <small v-if="fieldError('editFormat')" class="error">{{ fieldError('editFormat') }}</small>
        </div>
      </div>

      <div class="row">
        <fieldset class="field">
          <legend>Used for</legend>
          <label v-for="u in uses" :key="u" class="check">
            <Checkbox v-model="form.uses" :value="u" :input-id="`ai-use-${u}`" />
            <span>{{ useLabel(u) }}</span>
          </label>
        </fieldset>
        <fieldset class="field">
          <legend>The default for</legend>
          <label v-for="u in uses" :key="u" class="check">
            <Checkbox
              v-model="form.defaultFor"
              :value="u"
              :input-id="`ai-default-${u}`"
              :disabled="!form.uses.includes(u)"
            />
            <span>{{ useLabel(u) }}</span>
          </label>
          <small class="muted">One default per use: choosing it here takes it from another model.</small>
        </fieldset>
        <div class="field">
          <label for="ai-stronger">Stronger model</label>
          <Select
            v-model="form.strongerModelId"
            input-id="ai-stronger"
            :options="stronger"
            option-label="label"
            option-value="value"
            placeholder="none"
            show-clear
          />
          <small class="muted">Offered when the repairs fail.</small>
        </div>
      </div>

      <label class="switch"><ToggleSwitch v-model="form.enabled" /> On: offered to users</label>

      <Message
        v-if="error && !(error instanceof ApiError && Object.keys(error.errors).length)"
        severity="error"
        :closable="false"
      >
        {{ error instanceof Error ? error.message : 'Not saved.' }}
      </Message>
    </form>
    <template #footer>
      <Button label="Cancel" severity="secondary" text @click="visible = false" />
      <Button :label="model ? 'Save' : 'Add'" icon="pi pi-check" :loading="saving" @click="save" />
    </template>
  </Dialog>
</template>

<style scoped>
.row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--pgpm-space-3);
}

.grow {
  flex: 1 1 14rem;
}

fieldset.field {
  border: 0;
  margin: 0;
  padding: 0;
}

legend,
.label {
  font-size: 0.857rem;
  color: var(--pgpm-muted);
  margin-bottom: var(--pgpm-space-1);
}

.checks,
.switches {
  display: flex;
  flex-wrap: wrap;
  gap: var(--pgpm-space-2) var(--pgpm-space-4);
}

.check,
.switch {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-2);
}

.small {
  font-size: 0.8rem;
}

.error {
  color: var(--pgpm-fail);
}
</style>
