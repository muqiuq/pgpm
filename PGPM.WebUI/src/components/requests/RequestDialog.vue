<script setup lang="ts">
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import Message from 'primevue/message'
import RadioButton from 'primevue/radiobutton'
import Textarea from 'primevue/textarea'
import { computed, ref, watch } from 'vue'
import { requestsApi } from '@/api/sync'
import { useNotify } from '@/composables/useNotify'
import { localDb } from '@/local/db'
import { useOnline, usePersons, useRoles } from '@/local/lookups'
import { repo } from '@/local/repo'
import { createRequest, editRequest, eligibility, itemPersons, MAX_MESSAGE, RequestError } from '@/local/requests'
import type { AssignmentRow, FormRequestRow, ItemRow, SectionRow, Stored } from '@/local/rows'
import { useLive } from '@/local/useLive'

/**
 * *Request from …* (doc 17 §2.1): asks a person on the item to fill out the section – **From** the item's persons, the one
 * whose role receives requests (*Project owner*) preselected, those who can't be asked greyed out with the reason; an
 * optional **Message** (plain text, up to 1,000 characters) and **Due on**. Online the server says who has *report* access
 * and sees the section; offline the device knows only who has no account, and the push checks the rest (a refused
 * request is rolled back with the usual notice). With `request`: *Edit request…*, its message and due date only.
 */
const props = defineProps<{
  item: ItemRow
  section: SectionRow
  request?: FormRequestRow | null
  /** The person to ask (*Request again…*). */
  preselect?: string | null
}>()
const visible = defineModel<boolean>('visible', { default: false })
const emit = defineEmits<{ done: [id: string] }>()
const notify = useNotify()
const online = useOnline()
const persons = usePersons()
const roles = useRoles()

const assignments = useLive(
  async () =>
    (await localDb().synced('assignments').where('itemId').equals(props.item.id).toArray()) as unknown as Stored<
      AssignmentRow[]
    >,
  [] as Stored<AssignmentRow>[],
  () => props.item.id,
)
const onItem = computed(() => itemPersons(assignments.value.value, persons.byId.value, roles.byId.value))

/** The server's reasons by person, once asked (null: not asked, offline, or the check failed). */
const checked = ref<Map<string, string | null> | null>(null)
const checking = ref(false)
async function check() {
  checked.value = null
  if (!online.value || props.request) return
  checking.value = true
  try {
    const answer = await requestsApi.requestable(props.item.id, props.section.id)
    checked.value = new Map(answer.map((p) => [p.personId, p.reason ?? null]))
  } catch {
    // Offline after all, or refused: the push checks it.
  } finally {
    checking.value = false
  }
}

const choices = computed(() => eligibility(onItem.value, checked.value))
const editing = computed(() => !!props.request)
const asked = computed(() => (props.request ? persons.byId.value.get(props.request.personId)?.displayName : null))

const personId = ref<string | null>(null)
const message = ref('')
const dueOn = ref('')
const error = ref<string | null>(null)
const saving = ref(false)

function choose() {
  const eligible = choices.value.filter((c) => !c.reason)
  if (personId.value && eligible.some((c) => c.person.id === personId.value)) return
  personId.value = (eligible.find((c) => c.receives) ?? eligible[0])?.person.id ?? null
}

watch(
  visible,
  (open) => {
    if (!open) return
    personId.value = props.preselect ?? null
    message.value = props.request?.message ?? ''
    dueOn.value = props.request?.dueOn ?? ''
    error.value = null
    void check()
    choose()
  },
  { immediate: true },
)
watch(choices, () => {
  if (visible.value && !editing.value) choose()
})

const title = computed(() =>
  editing.value ? `Edit the request for ${props.section.name}` : `Request ${props.section.name}`,
)
const formId = computed(() => `request-${props.item.id}-${props.section.id}`)

async function save() {
  error.value = null
  if (!editing.value && !personId.value) {
    error.value = 'Choose whom to ask.'
    return
  }
  if (message.value.trim().length > MAX_MESSAGE) {
    error.value = `At most ${MAX_MESSAGE.toLocaleString()} characters.`
    return
  }
  saving.value = true
  try {
    const id = await repo.transaction(async (tx) => {
      if (props.request) {
        await editRequest(tx, props.request.id, { message: message.value, dueOn: dueOn.value || null })
        return props.request.id
      }
      return createRequest(tx, {
        itemId: props.item.id,
        section: props.section,
        personId: personId.value!,
        message: message.value,
        dueOn: dueOn.value || null,
      })
    })
    const name = persons.byId.value.get(props.request?.personId ?? personId.value!)?.displayName ?? 'the person'
    notify.saved(editing.value ? 'Request saved' : `${props.section.name} requested from ${name}`)
    visible.value = false
    emit('done', id)
  } catch (e) {
    if (e instanceof RequestError) error.value = e.message
    else notify.error(e, 'Not requested')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <Dialog v-model:visible="visible" :header="title" modal :style="{ width: 'min(32rem, 100vw)' }">
    <form :id="formId" class="form" novalidate @submit.prevent="save">
      <p v-if="editing" class="muted">Asked: {{ asked ?? 'a person' }}</p>
      <fieldset v-else class="field persons">
        <legend>From</legend>
        <p v-if="!choices.length" class="muted">Nobody is on this item yet: add persons first.</p>
        <div v-for="c in choices" :key="c.person.id" class="choice" :data-testid="`request-person-${c.person.id}`">
          <RadioButton
            v-model="personId"
            :value="c.person.id"
            :input-id="`${formId}-${c.person.id}`"
            :disabled="!!c.reason"
            name="request-person"
          />
          <label :for="`${formId}-${c.person.id}`">
            {{ c.person.displayName }}
            <small v-if="c.role" class="muted">{{ c.role }}</small>
            <small v-if="c.reason" class="reason">({{ c.reason }})</small>
          </label>
        </div>
        <small v-if="!online" class="field-hint">
          Offline, this device can't tell who may see the section: the server checks it when the request is sent.
        </small>
        <small v-else-if="checking" class="field-hint">Checking who may be asked…</small>
      </fieldset>
      <div class="field">
        <label :for="`${formId}-message`">Message</label>
        <Textarea
          :id="`${formId}-message`"
          v-model="message"
          rows="3"
          auto-resize
          :maxlength="MAX_MESSAGE"
          placeholder="What to fill out, and why"
        />
        <small class="field-hint">{{ message.length.toLocaleString() }} / {{ MAX_MESSAGE.toLocaleString() }}</small>
      </div>
      <div class="field">
        <label :for="`${formId}-due`">Due on</label>
        <InputText :id="`${formId}-due`" v-model="dueOn" type="date" />
      </div>
      <Message v-if="error" severity="error" :closable="false" data-testid="request-error">{{ error }}</Message>
    </form>
    <template #footer>
      <Button label="Cancel" severity="secondary" text @click="visible = false" />
      <Button
        type="submit"
        :form="formId"
        :label="editing ? 'Save' : 'Send request'"
        :loading="saving"
        :disabled="!editing && !personId"
      />
    </template>
  </Dialog>
</template>

<style scoped>
.persons {
  border: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-2);
}

.persons legend {
  padding: 0;
  margin-bottom: var(--pgpm-space-1);
  font-weight: 600;
}

.choice {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-2);
}

.choice label {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--pgpm-space-1) var(--pgpm-space-2);
}

.reason {
  font-style: italic;
}
</style>
