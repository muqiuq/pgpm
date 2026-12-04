<script setup lang="ts">
import Button from 'primevue/button'
import Checkbox from 'primevue/checkbox'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import type { ShareSpec } from '@/api/sync'
import ShareEditor from '@/components/share/ShareEditor.vue'
import FirstSyncNotice from '@/components/sync/FirstSyncNotice.vue'
import { useNotify } from '@/composables/useNotify'
import { itemRoute, itemTypes } from '@/domain/itemTypes'
import { duplicateItem, titleError } from '@/local/items'
import { useGroups, useStatuses } from '@/local/lookups'
import { repo } from '@/local/repo'
import { hasSections, type ItemRow } from '@/local/rows'
import { copyName } from '@/views/maps/mapList'
import { useSession } from '@/stores/session'
import { useSyncStore } from '@/stores/sync'

/**
 * *Duplicate…* on an item's page (doc 23 §6): a new item of the same type, made on this device – offline too – in one
 * batch, then its page opens. The title (*Copy of …*), *Share with* (the original's preselected), for a project its start
 * (another one moves the end and every due date by as many days), and what comes along besides the content: milestones
 * and gates (projects, starting over), the assigned persons (off: their roles may give access), the links. The dialog
 * says what the copy gets and what stays with the original, and afterwards which files were left out (still uploading
 * from another device). A cleared start gives a project without start (nothing moves).
 */
const props = defineProps<{ source: ItemRow; originalShares: readonly ShareSpec[] }>()
const visible = defineModel<boolean>('visible', { default: false })
const router = useRouter()
const notify = useNotify()
const session = useSession()
const statuses = useStatuses()
const groups = useGroups()
const sync = useSyncStore()

const title = ref('')
const shares = ref<ShareSpec[]>([])
const startDate = ref('')
const milestones = ref(true)
const persons = ref(false)
const links = ref(true)
const error = ref<string | null>(null)
const saving = ref(false)

const info = computed(() => itemTypes[props.source.type])
const project = computed(() => props.source.type === 'project')

watch(
  visible,
  (open) => {
    if (!open) return
    title.value = copyName(props.source.title).slice(0, 300)
    shares.value = props.originalShares.map((s) => ({ groupId: s.groupId, access: s.access }))
    startDate.value = props.source.projectStartDate ?? ''
    milestones.value = true
    persons.value = false
    links.value = true
    error.value = null
  },
  { immediate: true },
)

async function duplicate() {
  error.value = titleError(title.value)
  if (error.value || sync.firstSync) return
  saving.value = true
  try {
    const result = await duplicateItem(repo, props.source.id, statuses.all.value, {
      title: title.value,
      shares: shares.value,
      startDate: project.value ? startDate.value || null : null,
      milestones: milestones.value,
      persons: persons.value,
      links: links.value,
      allows: session.allows,
    })
    visible.value = false
    notify.saved(`${info.value.title} duplicated`, `${result.item.title} is yours.`)
    const left = result.leftOut.files
    if (left)
      notify.info(
        left === 1 ? '1 file left out' : `${left} files left out`,
        left === 1 ? 'It is still uploading from another device.' : 'They are still uploading from another device.',
      )
    await router.push(itemRoute(result.item))
  } catch (e) {
    notify.error(e, 'Not duplicated')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <Dialog v-model:visible="visible" :header="`Duplicate ${info.label}`" modal :style="{ width: 'min(34rem, 100vw)' }">
    <form id="duplicate-item" class="form" novalidate @submit.prevent="duplicate">
      <FirstSyncNotice v-if="sync.firstSync" compact />
      <div class="field">
        <label for="duplicate-title">Title</label>
        <InputText id="duplicate-title" v-model="title" maxlength="300" :invalid="!!error" autofocus />
        <small v-if="error" class="field-error">{{ error }}</small>
      </div>
      <div class="field">
        <span class="label">Share with</span>
        <ShareEditor v-model="shares" :area="info.create[0]" :groups="groups" id-prefix="duplicate-share" />
        <small class="field-hint">
          {{ shares.length ? 'Members of these groups will see it.' : 'No group shares.' }}
        </small>
      </div>
      <div v-if="project" class="field">
        <label for="duplicate-start">Start date</label>
        <InputText id="duplicate-start" v-model="startDate" type="date" />
        <small class="field-hint">
          {{
            source.projectStartDate && startDate
              ? 'Another start moves the end date and every due date by as many days.'
              : 'The due dates stay as they are.'
          }}
        </small>
      </div>
      <fieldset class="along">
        <legend class="label">Take along</legend>
        <span v-if="project" class="choice">
          <Checkbox v-model="milestones" binary input-id="duplicate-milestones" />
          <label for="duplicate-milestones">Milestones and gates, starting over</label>
        </span>
        <span class="choice">
          <Checkbox v-model="persons" binary input-id="duplicate-persons" />
          <label for="duplicate-persons">Assigned persons and their roles</label>
        </span>
        <small v-if="persons" class="field-hint">Their roles may give them access to the copy.</small>
        <span class="choice">
          <Checkbox v-model="links" binary input-id="duplicate-links" />
          <label for="duplicate-links">Links to other items</label>
        </span>
      </fieldset>
      <div class="carried" data-testid="duplicate-carried">
        <span class="label">The copy gets</span>
        <ul>
          <li>the description (with its images), colour, cover image and attachments</li>
          <li v-if="hasSections(source.type)">the sections and field values you see</li>
          <li v-if="source.type !== 'note'">the default status, and you as its owner</li>
        </ul>
        <p class="muted">
          {{
            source.type === 'note'
              ? 'Its map cards and History stay with the original.'
              : 'Its reports, requests, map cards and History stay with the original.'
          }}
        </p>
      </div>
    </form>
    <template #footer>
      <Button label="Cancel" severity="secondary" text @click="visible = false" />
      <Button
        type="submit"
        form="duplicate-item"
        label="Duplicate"
        icon="pi pi-copy"
        :loading="saving"
        :disabled="sync.firstSync"
      />
    </template>
  </Dialog>
</template>

<style scoped>
.label {
  font-weight: 600;
}

.along {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-2);
  border: none;
  margin: 0;
  padding: 0;
}

.along legend {
  padding: 0;
  margin-bottom: var(--pgpm-space-1);
}

.choice {
  display: inline-flex;
  align-items: center;
  gap: var(--pgpm-space-2);
}

.carried ul {
  margin: var(--pgpm-space-1) 0;
  padding-left: 1.25rem;
}

.carried p {
  margin: 0;
}
</style>
