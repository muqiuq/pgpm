<script setup lang="ts">
import AutoComplete from 'primevue/autocomplete'
import Button from 'primevue/button'
import IconField from 'primevue/iconfield'
import InputIcon from 'primevue/inputicon'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import Tag from 'primevue/tag'
import { computed, ref, watch } from 'vue'
import type { Schemas } from '@/api/client'
import { levelLabel, objectAccess, shareLevels, sourceText, type ShareKind, type ShareLevel } from '@/api/objectAccess'
import { personsApi, SEARCH_MIN_LENGTH } from '@/api/persons'
import { useActions } from '@/composables/useActions'
import { engine } from '@/local/boot'
import type { PersonRow } from '@/local/rows'
import { useSyncStore } from '@/stores/sync'

/**
 * *People with access* in Share (doc 26 §3), for managers, online: every active account with access, once, with its
 * level and each source – searched and paged on the server (`GET /sharing/{kind}/{id}/audience`). On an item or a map,
 * a person can be given a level of their own (a direct share, `PUT …/users/{userId}`), and it can be removed again;
 * apps have their own *People* in AppShareDialog.
 */
const props = defineProps<{ kind: ShareKind; id: string }>()
const emit = defineEmits<{ changed: [] }>()
const { done } = useActions()
const search = ref('')
const page = ref(1)
const revision = ref(0)
const result = ref<Schemas['PagedOfAudienceUser']>()
const error = ref('')
const saving = ref(false)
const pick = ref<PersonRow | string | null>(null)
const suggestions = ref<PersonRow[]>([])
const level = ref<ShareLevel>('read')
const apps = computed(() => props.kind === 'apps')
const options = computed(() =>
  shareLevels(props.kind === 'maps' ? 'Maps' : 'Projects')
    .filter((l) => l !== 'none')
    .map((l) => ({ value: l, label: levelLabel(l) })),
)
const pages = computed(() => Math.max(1, Math.ceil((result.value?.totalCount ?? 0) / (result.value?.pageSize || 1))))
const picked = computed(() => (pick.value && typeof pick.value === 'object' && pick.value.userId ? pick.value : null))

watch(search, () => (page.value = 1))
// A change made here just before (an assignment, a share) reaches the server with the push: read the list again then.
const sync = useSyncStore()
watch(
  () => sync.pendingCount,
  (now, before) => {
    if (now === 0 && before > 0) revision.value++
  },
)
watch(
  [() => props.id, () => props.kind, search, page, revision],
  async ([id, kind, text, number], _, onCleanup) => {
    let current = true
    onCleanup(() => (current = false))
    error.value = ''
    try {
      const data = await objectAccess.audience(kind, id, number, text)
      if (current) result.value = data
    } catch (e) {
      if (current) error.value = e instanceof Error ? e.message : 'The list was not loaded.'
    }
  },
  { immediate: true },
)

let latestSearch = 0
async function suggest(text: string) {
  const request = ++latestSearch
  if (text.trim().length < SEARCH_MIN_LENGTH) {
    suggestions.value = []
    return
  }
  try {
    const found = await personsApi.search(text, { users: true })
    if (request === latestSearch) suggestions.value = found.filter((p) => p.userId)
  } catch {
    if (request === latestSearch) suggestions.value = []
  }
}

async function save(userId: string, access: ShareLevel, name: string) {
  saving.value = true
  try {
    if (
      await done(() => objectAccess.direct(props.kind, props.id, userId, access), {
        success: access === 'none' ? `${name}'s own access removed` : `${name} has ${levelLabel(access)} now`,
        failure: 'Access not changed',
      })
    ) {
      pick.value = null
      revision.value++
      emit('changed')
      if (!engine.isLive) void engine.syncNow()
    }
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <section class="field audience" aria-label="People with access" data-testid="share-audience">
    <span class="label">People with access</span>
    <IconField v-if="(result?.totalCount ?? 0) > 5 || search">
      <InputIcon class="pi pi-search" />
      <InputText
        v-model="search"
        size="small"
        placeholder="Search the people with access"
        aria-label="Search the people with access"
        fluid
      />
    </IconField>
    <p v-if="error" class="field-error" role="alert">
      {{ error }} <Button label="Retry" size="small" text @click="revision++" />
    </p>
    <ul v-if="result" class="people">
      <li v-for="user in result.items" :key="user.userId" :data-user="user.userId">
        <div class="who">
          <span class="ellipsis"
            >{{ user.name }} <span class="muted mono username">{{ user.username }}</span></span
          >
          <small class="muted sources">
            <template v-for="(source, i) in user.sources" :key="source.source + source.label"
              >{{ i ? ' · ' : '' }}{{ sourceText(source) }}: {{ levelLabel(source.access, apps) }}</template
            >
          </small>
        </div>
        <Tag :value="levelLabel(user.access, apps)" severity="secondary" />
        <Button
          v-if="!apps && user.sources.some((s) => s.source === 'direct')"
          v-tooltip.top="'Remove the direct share'"
          icon="pi pi-times"
          text
          rounded
          size="small"
          severity="secondary"
          :disabled="saving"
          :aria-label="`Remove ${user.name}'s direct share`"
          @click="save(user.userId, 'none', user.name)"
        />
        <span v-else-if="!apps" class="spacer" aria-hidden="true" />
      </li>
      <li v-if="!result.items.length" class="muted">{{ search ? 'Nobody found.' : 'Nobody has access yet.' }}</li>
    </ul>
    <div v-if="result && pages > 1" class="pager">
      <Button
        icon="pi pi-angle-left"
        text
        size="small"
        :disabled="page <= 1"
        aria-label="Previous people"
        @click="page--"
      />
      <span class="muted">{{ page }} / {{ pages }} · {{ result.totalCount }}</span>
      <Button
        icon="pi pi-angle-right"
        text
        size="small"
        :disabled="page >= pages"
        aria-label="Next people"
        @click="page++"
      />
    </div>
    <div v-if="!apps" class="add">
      <AutoComplete
        v-model="pick"
        input-id="direct-person"
        aria-label="Share with a person"
        option-label="displayName"
        :suggestions="suggestions"
        :min-length="SEARCH_MIN_LENGTH"
        placeholder="Share with a person… (search)"
        empty-search-message="No active user found."
        force-selection
        size="small"
        fluid
        class="person"
        @complete="suggest($event.query)"
      >
        <template #option="{ option }">
          <div class="option">
            <span>{{ option.displayName }}</span>
            <small v-if="option.email || option.department" class="muted">
              {{ [option.email, option.department].filter(Boolean).join(' · ') }}
            </small>
          </div>
        </template>
      </AutoComplete>
      <Select
        v-model="level"
        :options="options"
        option-label="label"
        option-value="value"
        size="small"
        aria-label="Level of the direct share"
        class="level"
      />
      <Button
        label="Add"
        size="small"
        :disabled="saving || !picked"
        @click="picked && save(picked.userId!, level, picked.displayName)"
      />
    </div>
  </section>
</template>

<style scoped>
.label {
  font-weight: 600;
}

.people {
  list-style: none;
  margin: 0;
  padding: 0;
  max-height: 16rem;
  overflow-y: auto;
}

.people li {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  gap: var(--pgpm-space-2);
  align-items: center;
  min-height: 40px;
  padding-block: var(--pgpm-space-1);
  border-bottom: 1px solid var(--pgpm-border);
}

.people li:last-child {
  border-bottom: none;
}

.who {
  display: flex;
  flex-direction: column;
  min-width: 0;
  line-height: 1.3;
}

.username {
  font-size: 0.857rem;
}

.sources {
  font-size: 0.857rem;
}

.spacer {
  width: 2rem;
}

.pager {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--pgpm-space-1);
}

.add {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-2);
}

.person {
  flex: 1;
  min-width: 0;
}

.level {
  width: 8rem;
  flex: none;
}

.option {
  display: flex;
  flex-direction: column;
  line-height: 1.3;
}
</style>
