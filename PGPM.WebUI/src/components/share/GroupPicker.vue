<script setup lang="ts">
import AutoComplete from 'primevue/autocomplete'
import Button from 'primevue/button'
import { computed, nextTick, ref } from 'vue'
import type { GroupRow } from '@/local/rows'
import { useSharingSettings } from '@/local/sharing'
import { useSession } from '@/stores/session'
import { searchGroups, type GroupReason } from './groupSearch'

/**
 * A group, by type-ahead (docs/12 §3.1): name and description, accents ignored, over the synced groups – offline too.
 * The user's own groups come first, then the ones they shared with recently, then the rest by name (groupSearch.ts);
 * each with its description on one line and a *Microsoft* tag when an Entra app role sets its members. An accessible
 * combobox (PrimeVue AutoComplete): arrows, Enter adds, Escape closes.
 *
 * Alone it emits each pick (`pick`) and empties itself – *Add group…* of GroupAccessList. With `multiple`, v-model is
 * a list of group ids shown as chips with a remove button above it (filters, the user drawer); `locked` ones have none.
 * `unpickable` groups are offered, but can't be picked (with the reason).
 */
const props = withDefaults(
  defineProps<{
    groups: readonly GroupRow[]
    multiple?: boolean
    exclude?: readonly string[]
    locked?: readonly string[]
    unpickable?: (group: GroupRow) => string | null
    placeholder?: string
    inputId?: string
    ariaLabel?: string
    ariaLabelledby?: string
    disabled?: boolean
    size?: 'small'
  }>(),
  {
    multiple: false,
    exclude: () => [],
    locked: () => [],
    unpickable: undefined,
    placeholder: 'Add group…',
    inputId: undefined,
    ariaLabel: undefined,
    ariaLabelledby: undefined,
    disabled: false,
    size: undefined,
  },
)
const selected = defineModel<string[]>({ default: () => [] })
const emit = defineEmits<{ pick: [group: GroupRow] }>()
const session = useSession()
const settings = useSharingSettings()

interface Suggestion {
  id: string
  /** What a screen reader says: everything the option shows, in its order (axe: label in name). */
  label: string
  group: GroupRow
  reason: GroupReason
  unpickable: string | null
}

const reasons: Record<Exclude<GroupReason, null>, string> = { mine: 'Your group', recent: 'Recent' }

/** PrimeVue scrolls the suggestions in a container of its own: reachable by keyboard (WCAG 2.1.1). */
const passThrough = { listContainer: { tabindex: 0 } }

const text = ref<string>('')
const suggestions = ref<Suggestion[]>([])
const total = ref(0)
const byId = computed(() => new Map(props.groups.map((g) => [g.id, g])))
const chips = computed(() =>
  props.multiple
    ? selected.value.map((id) => ({
        id,
        name: byId.value.get(id)?.name ?? 'Unknown group',
        locked: props.locked.includes(id),
      }))
    : [],
)

function search(event: { query: string }) {
  const result = searchGroups(props.groups, event.query, {
    mine: session.groupIds,
    recent: settings.recent.value,
    exclude: props.multiple ? [...props.exclude, ...selected.value] : props.exclude,
  })
  total.value = result.total
  suggestions.value = result.matches.map(({ group, reason }) => {
    const unpickable = props.unpickable?.(group) ?? null
    const label = [
      group.name,
      reason ? reasons[reason] : null,
      group.managedByEntra ? 'Microsoft' : null,
      unpickable ?? group.description,
    ]
    return { id: group.id, label: label.filter(Boolean).join(', '), group, reason, unpickable }
  })
}

function pick(event: { value: unknown }) {
  const choice = event.value as Suggestion
  // The field empties. PrimeVue holds the picked option as its own value, its label in the field, until v-model
  // changes; picked without typing (the list opens on focus) it stays '' – so it changes twice.
  text.value = choice?.label ?? ' '
  void nextTick(() => (text.value = ''))
  if (!choice || choice.unpickable) return
  if (props.multiple) {
    if (!selected.value.includes(choice.id)) selected.value = [...selected.value, choice.id]
  } else {
    emit('pick', choice.group)
  }
}

function typed(value: unknown) {
  // A pick arrives as the option (handled by `pick`); typing as text.
  text.value = typeof value === 'string' ? value : ''
}

function remove(id: string) {
  selected.value = selected.value.filter((g) => g !== id)
}

// Escape closes the suggestions only, not the dialog around (PrimeVue's dialog listens on the document).
const open = ref(false)
function keydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && open.value) event.stopPropagation()
}
</script>

<template>
  <div class="group-picker" @keydown="keydown">
    <ul v-if="multiple && chips.length" class="chips" aria-label="Picked groups">
      <li v-for="chip in chips" :key="chip.id" class="chip">
        <i v-if="chip.locked" class="pi pi-lock" role="img" aria-label="Set by Microsoft" />
        <span class="ellipsis">{{ chip.name }}</span>
        <Button
          v-if="!chip.locked"
          icon="pi pi-times"
          text
          rounded
          size="small"
          severity="secondary"
          class="remove"
          :disabled="disabled"
          :aria-label="`Remove ${chip.name}`"
          @click="remove(chip.id)"
        />
      </li>
    </ul>
    <AutoComplete
      :model-value="text"
      :suggestions="suggestions"
      option-label="label"
      option-disabled="unpickable"
      data-key="id"
      :input-id="inputId"
      :aria-label="ariaLabel"
      :aria-labelledby="ariaLabelledby"
      :placeholder="placeholder"
      :disabled="disabled"
      :size="size"
      :delay="0"
      complete-on-focus
      auto-option-focus
      empty-search-message="No group found."
      :pt="passThrough"
      fluid
      @complete="search"
      @update:model-value="typed"
      @option-select="pick"
      @before-show="open = true"
      @before-hide="open = false"
    >
      <template #option="{ option }">
        <!-- The spaces between the parts: its text reads as its accessible name does (axe: label in name). -->
        <div class="group-option" :data-group="option.id">
          <span class="line"
            ><span class="ellipsis name">{{ option.group.name }}</span
            >{{ ' ' }}<span v-if="option.reason" class="tag">{{ reasons[option.reason as 'mine' | 'recent'] }}</span
            >{{ ' '
            }}<span v-if="option.group.managedByEntra" class="tag"
              ><i class="pi pi-microsoft" aria-hidden="true" /> Microsoft</span
            ></span
          >{{ ' ' }}<small v-if="option.unpickable" class="muted ellipsis">{{ option.unpickable }}</small
          ><small v-else-if="option.group.description" class="muted ellipsis">{{ option.group.description }}</small>
        </div>
      </template>
      <template #footer>
        <small v-if="total > suggestions.length" class="more muted">
          {{ suggestions.length }} of {{ total }} shown – type more to narrow it down.
        </small>
      </template>
    </AutoComplete>
  </div>
</template>

<style scoped>
.group-picker {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-2);
  min-width: 0;
}

.chips {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-wrap: wrap;
  gap: var(--pgpm-space-1);
}

.chip {
  display: inline-flex;
  align-items: center;
  gap: var(--pgpm-space-1);
  max-width: 100%;
  min-height: 1.75rem;
  padding: 0 var(--pgpm-space-1) 0 var(--pgpm-space-2);
  border: 1px solid var(--pgpm-border);
  border-radius: 999px;
  font-size: 0.857rem;
}

.chip:has(.pi-lock) {
  padding-right: var(--pgpm-space-2);
}

.chip .remove {
  width: 1.5rem;
  height: 1.5rem;
}

.group-option {
  display: flex;
  flex-direction: column;
  min-width: 0;
  line-height: 1.3;
}

.line {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-2);
  min-width: 0;
}

.name {
  min-width: 0;
}

.tag {
  flex: none;
  font-size: 0.714rem;
  padding: 0 var(--pgpm-space-1);
  border: 1px solid var(--pgpm-border);
  border-radius: var(--p-border-radius-sm);
  color: var(--pgpm-muted);
  white-space: nowrap;
}

.more {
  display: block;
  padding: var(--pgpm-space-1) var(--pgpm-space-3);
}
</style>
