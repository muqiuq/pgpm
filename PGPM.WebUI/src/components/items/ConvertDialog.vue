<script setup lang="ts">
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import SelectButton from 'primevue/selectbutton'
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useNotify } from '@/composables/useNotify'
import { itemRoute, itemTypes } from '@/domain/itemTypes'
import { useTemplates } from '@/local/catalogue'
import {
  convertedStatus,
  convertItem,
  defaultStatus,
  selectableStatuses,
  titleError,
  today,
  type ConversionTarget,
} from '@/local/items'
import { useStatuses } from '@/local/lookups'
import { repo } from '@/local/repo'
import { hasSections, itemKey, type ItemRow } from '@/local/rows'
import { allowedStatuses, selectableTemplates, templateStatus } from '@/local/templates'
import FirstSyncNotice from '@/components/sync/FirstSyncNotice.vue'
import { useSession } from '@/stores/session'
import { useSyncStore } from '@/stores/sync'
import TemplatePicker from './TemplatePicker.vue'

/**
 * Converting an item (docs/01 §8, §9; docs/03 §12.8; doc 20 §6.7): an idea or lead into a project (*Convert to
 * project*), an initiative into an idea, a project or a note (*Convert initiative*: the target first, among the types
 * the user may create, `targets`). Made on this device – offline too – in one batch, then the new item's page opens. A
 * project asks for a template (or *Blank project*): its allowed statuses, default status and – from the start date – its
 * milestones and gates; an idea or a project gets the sections and values that apply to it either way, a note the
 * submitted values as text. The dialog says what comes along and which status the source moves to (*Set on
 * conversion*).
 */
const props = defineProps<{ source: ItemRow; targets: readonly ConversionTarget[] }>()
const visible = defineModel<boolean>('visible', { default: false })
const router = useRouter()
const notify = useNotify()
const session = useSession()
const statuses = useStatuses()
const { templates } = useTemplates()
const sync = useSyncStore()

const target = ref<ConversionTarget>('project')
const title = ref('')
const statusId = ref<string | null>(null)
const templateId = ref<string | null>(null)
const startDate = ref(today())
const error = ref<string | null>(null)
const saving = ref(false)

const sourceInfo = computed(() => itemTypes[props.source.type])
const label = computed(() => sourceInfo.value.label)
const into = computed(() => itemTypes[target.value])
// Ideas and leads become projects only: the dialog is *Convert to project*; an initiative's asks for the target.
const several = computed(() => sourceInfo.value.convertsTo.length > 1)
const header = computed(() =>
  several.value
    ? `Convert ${label.value}`
    : `Convert to ${itemTypes[sourceInfo.value.convertsTo[0] ?? 'project'].label}`,
)
const choices = computed(() => props.targets.map((t) => ({ label: itemTypes[t].title, value: t })))
const pickable = computed(() => selectableTemplates([...templates.value.byId.values()]))
const template = computed(() =>
  target.value === 'project' && templateId.value ? (templates.value.byId.get(templateId.value) ?? null) : null,
)
const targetStatuses = computed(() =>
  target.value === 'project'
    ? allowedStatuses(statuses.all.value, template.value)
    : target.value === 'note'
      ? []
      : selectableStatuses(statuses.all.value, target.value),
)
const preselected = computed(() =>
  target.value === 'project'
    ? (templateStatus(statuses.all.value, template.value)?.id ?? null)
    : target.value === 'note'
      ? null
      : (defaultStatus(statuses.all.value, target.value)?.id ?? null),
)
const next = computed(() => convertedStatus(statuses.all.value, props.source.type))

watch(
  visible,
  (open) => {
    if (!open) return
    target.value = props.targets[0] ?? 'project'
    title.value = props.source.title
    templateId.value = null
    startDate.value = today()
    statusId.value = preselected.value
    error.value = null
  },
  { immediate: true },
)
// Another target or template: its default status, unless one of its own was picked.
watch(preselected, (value, before) => {
  if (!visible.value) return
  const allowed = targetStatuses.value.some((s) => s.id === statusId.value)
  if (!statusId.value || statusId.value === before || !allowed) statusId.value = value
})

async function convert() {
  error.value = titleError(title.value)
  if (error.value || sync.firstSync) return
  saving.value = true
  try {
    const result = await convertItem(repo, props.source.id, statuses.all.value, {
      to: target.value,
      title: title.value,
      statusId: target.value === 'note' ? null : statusId.value,
      templateId: target.value === 'project' ? templateId.value : null,
      startDate: target.value === 'project' ? startDate.value || null : null,
      allows: session.allows,
    })
    visible.value = false
    notify.saved(
      `Converted to ${/^[aeiou]/.test(into.value.label) ? 'an' : 'a'} ${into.value.label}`,
      result.sourceStatus ? `${itemKey(props.source)} is now ${result.sourceStatus.name}.` : undefined,
    )
    await router.push(itemRoute(result.item))
  } catch (e) {
    notify.error(e, 'Not converted')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <Dialog v-model:visible="visible" :header="header" modal :style="{ width: 'min(32rem, 100vw)' }">
    <form id="convert-item" class="form" novalidate @submit.prevent="convert">
      <FirstSyncNotice v-if="sync.firstSync" compact />
      <div v-if="several" class="field">
        <span id="convert-target-label" class="field-label">Convert into</span>
        <SelectButton
          v-model="target"
          :options="choices"
          option-label="label"
          option-value="value"
          :allow-empty="false"
          size="small"
          aria-labelledby="convert-target-label"
          data-testid="convert-target"
        />
      </div>
      <div class="field">
        <label for="convert-title">{{ into.title }} title</label>
        <InputText id="convert-title" v-model="title" maxlength="300" :invalid="!!error" autofocus />
        <small v-if="error" class="field-error">{{ error }}</small>
      </div>
      <template v-if="target === 'project'">
        <div class="field">
          <label for="convert-template">Template</label>
          <TemplatePicker v-model="templateId" :templates="pickable" input-id="convert-template" />
        </div>
        <div v-if="template?.milestones.length" class="field">
          <label for="convert-start">Start date</label>
          <InputText id="convert-start" v-model="startDate" type="date" />
          <small class="field-hint">The template’s milestones are due relative to it.</small>
        </div>
      </template>
      <div v-if="target !== 'note'" class="field">
        <label id="convert-status-label" for="convert-status">Status</label>
        <Select
          v-model="statusId"
          input-id="convert-status"
          aria-labelledby="convert-status-label"
          :options="targetStatuses"
          option-label="name"
          option-value="id"
          :placeholder="`No ${into.label} status yet`"
          size="small"
        />
      </div>
      <div class="carried" data-testid="convert-carried">
        <span class="label">The {{ into.label }} gets</span>
        <ul>
          <template v-if="target === 'note'">
            <li>title, colour, cover image and attachments</li>
            <li>the description, then the submitted values as a list</li>
          </template>
          <li v-else>title, description (with its images), colour, cover image and attachments</li>
          <li>sharing, assigned persons and links</li>
          <li v-if="target !== 'note' && hasSections(source.type)">
            the sections and field values that apply to {{ into.plural.toLowerCase() }}
          </li>
          <li v-if="template">the template’s sections, defaults, milestones and gates</li>
          <li v-else-if="target === 'idea'">the sections every new idea gets</li>
          <li>a link to this {{ label }}</li>
        </ul>
        <p class="muted">
          The {{ label }} is kept<template v-if="next">
            and moves to <strong>{{ next.name }}</strong></template
          >.
        </p>
      </div>
    </form>
    <template #footer>
      <Button label="Cancel" severity="secondary" text @click="visible = false" />
      <Button
        type="submit"
        form="convert-item"
        label="Convert"
        icon="pi pi-arrow-right"
        :loading="saving"
        :disabled="sync.firstSync || !targets.length"
      />
    </template>
  </Dialog>
</template>

<style scoped>
.label,
.field-label {
  font-weight: 600;
}

.carried ul {
  margin: var(--pgpm-space-1) 0;
  padding-left: 1.25rem;
}

.carried p {
  margin: 0;
}
</style>
