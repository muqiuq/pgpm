<script setup lang="ts">
import Button from 'primevue/button'
import Column from 'primevue/column'
import DataTable from 'primevue/datatable'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import SelectButton from 'primevue/selectbutton'
import Tag from 'primevue/tag'
import Textarea from 'primevue/textarea'
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import EmptyState from '@/components/EmptyState.vue'
import PageHeader from '@/components/PageHeader.vue'
import RelativeTime from '@/components/RelativeTime.vue'
import { useActions } from '@/composables/useActions'
import InheritedShares from '@/components/share/InheritedShares.vue'
import { localDb } from '@/local/db'
import { useGroups, useUserPersons } from '@/local/lookups'
import { repo } from '@/local/repo'
import type { AppRow, AppShareRow } from '@/local/rows'
import { useLive } from '@/local/useLive'
import { useSession } from '@/stores/session'
import { noticedApps as notices } from '@/apps/liveUi'

/**
 * *Work → Apps* (docs/25-apps.md §7.2): one's apps and those shared with one, from the device (offline too) – name,
 * description, owner, *Writes*, shared or personal, when the code last changed and how. An app that writes is locked for
 * users without *Apps that write: Use* (§8.2). *New app* (Apps: Create): a name, and *What should it do?* – with a text and
 * *AI: Use*, the app opens with the chat already at work.
 */
const router = useRouter()
const noticedApps = computed(() => notices.value)
const session = useSession()
const users = useUserPersons()
const groups = useGroups()
const appDefaults = computed(() => groups.value.filter((g) => !g.deleted && g.defaultShares?.Apps))
const { notify } = useActions()

const apps = useLive(
  async () => ((await localDb().synced('apps').toArray()) as unknown as AppRow[]).filter((a) => !a.deleted),
  [] as AppRow[],
)
const shares = useLive(
  async () => ((await localDb().synced('app_shares').toArray()) as unknown as AppShareRow[]).filter((s) => !s.deleted),
  [] as AppShareRow[],
)
const sharedCount = computed(() => {
  const counts = new Map<string, number>()
  for (const s of shares.value.value) counts.set(s.appId, (counts.get(s.appId) ?? 0) + 1)
  return counts
})

const canCreate = computed(() => session.allows(['Apps', 'Create']))
const usesWriting = computed(() => session.allows(['AppWrites', 'Use']))
const canChat = computed(() => session.allows(['Ai', 'Use']))
const me = computed(() => session.user?.id ?? null)

const filter = ref<'all' | 'mine' | 'shared'>('all')
const filters = [
  { label: 'All', value: 'all' },
  { label: 'Mine', value: 'mine' },
  { label: 'Shared with me', value: 'shared' },
]
const shown = computed(() =>
  apps.value.value
    .filter((a) => filter.value === 'all' || (filter.value === 'mine') === (a.ownerUserId === me.value))
    .sort((a, b) => a.name.localeCompare(b.name)),
)
const locked = (a: AppRow) => a.write && !usesWriting.value

const viaLabel: Record<string, string> = {
  ui: '',
  ai: 'by the AI',
  restore: 'restored',
  package: 'from a package',
  mcp: 'by an assistant (MCP)',
}

// --- New app ---------------------------------------------------------------------------------------------------------

const creating = ref(false)
const name = ref('')
const wish = ref('')
const saving = ref(false)
const nameError = computed(() =>
  !name.value.trim() ? 'A name is needed.' : name.value.trim().length > 120 ? 'At most 120 characters.' : null,
)

function startNew() {
  name.value = ''
  wish.value = ''
  creating.value = true
}

async function create() {
  if (nameError.value) return
  saving.value = true
  try {
    const app = await repo.create<AppRow>('apps', {
      name: name.value.trim(),
      code: '',
      datasets: ['items'],
      contexts: [],
      settings: {},
    } as Partial<AppRow>)
    creating.value = false
    const ask = wish.value.trim()
    await router.push({ name: 'app', params: { id: app.id }, query: ask && canChat.value ? { ask } : {} })
  } catch (e) {
    notify.error(e, 'The app was not made')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="page">
    <PageHeader title="Apps">
      <template #actions>
        <SelectButton
          v-model="filter"
          :options="filters"
          option-label="label"
          option-value="value"
          :allow-empty="false"
          size="small"
        />
        <Button v-if="canCreate" label="New app" icon="pi pi-plus" @click="startNew" />
      </template>
    </PageHeader>
    <EmptyState
      v-if="!shown.length"
      icon="pi pi-objects-column"
      title="No apps yet"
      :text="
        canCreate
          ? 'An app shows your data the way you want: KPIs, charts, tables, buttons. Describe one, and the AI writes it.'
          : 'Apps shared with you appear here.'
      "
    />
    <DataTable v-else :value="shown" data-key="id" size="small" class="apps" data-testid="apps-list">
      <Column header="Name">
        <template #body="{ data }">
          <RouterLink :to="{ name: 'app', params: { id: data.id } }" class="name">
            <i :class="`pi pi-${data.icon ?? 'objects-column'}`" aria-hidden="true" />
            <span>{{ data.name }}</span>
            <Tag v-if="data.mode === 'live'" value="Live" severity="success" class="live-tag" />
            <i
              v-if="noticedApps.has(data.id)"
              class="pi pi-circle-fill notice-dot"
              title="This live app has a notice for you."
              aria-label="New notice"
            />
            <i
              v-if="locked(data)"
              class="pi pi-lock muted"
              title="This app changes data: you need Apps that write: Use."
            />
          </RouterLink>
          <div v-if="data.description" class="muted description ellipsis">{{ data.description }}</div>
        </template>
      </Column>
      <Column header="">
        <template #body="{ data }">
          <Tag v-if="data.write" value="Writes" severity="warn" />
          <Tag v-if="data.ai" value="AI" severity="info" class="tag-gap" />
        </template>
      </Column>
      <Column header="Owner">
        <template #body="{ data }">{{
          data.ownerUserId === me ? 'You' : users.nameOf(data.ownerUserId, 'Someone')
        }}</template>
      </Column>
      <Column header="Shared">
        <template #body="{ data }">
          {{
            sharedCount.get(data.id)
              ? `${sharedCount.get(data.id)} share${sharedCount.get(data.id) === 1 ? '' : 's'}`
              : appDefaults.length
                ? 'Default Share'
                : 'Not shared'
          }}
        </template>
      </Column>
      <Column header="Code changed">
        <template #body="{ data }">
          <template v-if="data.codeChangedAt">
            <RelativeTime :value="data.codeChangedAt" />
            <span v-if="viaLabel[data.codeChangedVia ?? 'ui']" class="muted">
              · {{ viaLabel[data.codeChangedVia ?? 'ui'] }}</span
            >
          </template>
        </template>
      </Column>
    </DataTable>

    <Dialog v-model:visible="creating" header="New app" modal :style="{ width: 'min(32rem, 100vw)' }">
      <form class="form" @submit.prevent="create">
        <div class="field">
          <label for="new-app-name">Name</label>
          <InputText
            id="new-app-name"
            v-model="name"
            maxlength="120"
            autofocus
            fluid
            :invalid="!!name && !!nameError"
          />
        </div>
        <div v-if="canChat" class="field">
          <label for="new-app-wish">What should it do? <span class="muted">(optional)</span></label>
          <Textarea
            id="new-app-wish"
            v-model="wish"
            rows="4"
            auto-resize
            fluid
            placeholder="Show our projects by phase, the late milestones per owner, and the reports still to review."
          />
          <small class="field-hint"
            >The AI writes it and shows it at once; you change it in the chat or in the code.</small
          >
        </div>
        <div v-if="appDefaults.length" class="field">
          <span class="label">Shared with</span>
          <InheritedShares :groups="groups" area="Apps" />
          <small class="field-hint">Every app is shared with these groups (their Default Share).</small>
        </div>
      </form>
      <template #footer>
        <Button label="Cancel" severity="secondary" text @click="creating = false" />
        <Button
          :label="wish.trim() && canChat ? 'Make it' : 'Create'"
          icon="pi pi-check"
          :loading="saving"
          :disabled="!!nameError"
          @click="create"
        />
      </template>
    </Dialog>
  </div>
</template>

<style scoped>
.live-tag {
  font-size: 0.7rem;
  padding: 0 0.35rem;
}

.notice-dot {
  font-size: 0.5rem;
  color: var(--p-primary-color);
}

.label {
  font-weight: 500;
}

.name {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  font-weight: 600;
}

.description {
  max-width: 40rem;
  font-size: 0.8125rem;
}

.tag-gap {
  margin-left: 0.25rem;
}

.form {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
}
</style>
