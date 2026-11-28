<script setup lang="ts">
import AutoComplete from 'primevue/autocomplete'
import { computed, ref } from 'vue'
import { normalise } from '@/composables/useLocalTable'
import { defaultRoles } from '@/local/items'
import { useRoles } from '@/local/lookups'
import { grantsLabel, grantsOf, mayAssign, roleNamed } from '@/local/roles'
import type { Access } from '@/local/rows'

/** One suggestion: a configured role (with its id), a default role's name, or the typed text as *Other: …*. */
export interface RoleOption {
  label: string
  name: string
  roleId: string | null
}

/**
 * An assignment's role (docs/01 §4.1, doc 15 §2.2): a configured role (`assignment_roles`) – those that grant access
 * with the level after the name, *Project owner · report access* – or free text as *Other: …*, which grants nothing.
 * v-model is the role as shown, `v-model:role-id` the configured role (null: free text). Without configured roles the
 * default names are suggested. `access`: the user's access to the item – a role that takes more to assign (decision #2)
 * isn't offered; left out, every role is (the bulk action checks per item). `grants: false` (a milestone): roles give
 * nothing there, so no levels.
 */
const props = withDefaults(
  defineProps<{
    inputId?: string
    disabled?: boolean
    placeholder?: string
    access?: Access | null
    grants?: boolean
  }>(),
  {
    inputId: undefined,
    disabled: false,
    placeholder: 'Role (optional)',
    access: undefined,
    grants: true,
  },
)
const role = defineModel<string | null>({ default: null })
const roleId = defineModel<string | null>('roleId', { default: null })
const roles = useRoles()
const suggestions = ref<RoleOption[]>([])

/** The roles one may pick here, as options: configured and not archived, else the defaults. */
const options = computed<RoleOption[]>(() => {
  const configured = roles.all.value.filter((r) => !r.isArchived)
  if (!configured.length) return defaultRoles.map((name) => ({ label: name, name, roleId: null }))
  return configured
    .filter((r) => !props.grants || props.access === undefined || mayAssign(props.access, grantsOf(r)))
    .map((r) => {
      const level = props.grants ? grantsLabel(grantsOf(r)) : null
      return { label: level ? `${r.name} · ${level}` : r.name, name: r.name, roleId: r.id }
    })
})

function search(event: { query: string }) {
  const typed = event.query.trim()
  const query = normalise(typed)
  const found = options.value.filter((o) => normalise(o.name).includes(query))
  const exact = found.some((o) => normalise(o.name) === query)
  suggestions.value = typed && !exact ? [...found, { label: `Other: ${typed}`, name: typed, roleId: null }] : found
}

/** A pick sets both; typed text is free text – unless it is a configured role's name, which is that role. */
function update(value: unknown) {
  if (value && typeof value === 'object') {
    const option = value as RoleOption
    role.value = option.name
    roleId.value = option.roleId
    return
  }
  const text = typeof value === 'string' && value.trim() ? value : null
  role.value = text
  roleId.value = roleNamed(roles.all.value, text)?.id ?? null
}
</script>

<template>
  <AutoComplete
    :model-value="role ?? ''"
    :suggestions="suggestions"
    option-label="label"
    :input-id="inputId"
    :placeholder="placeholder"
    :disabled="disabled"
    complete-on-focus
    size="small"
    fluid
    @complete="search"
    @update:model-value="update"
  />
</template>
