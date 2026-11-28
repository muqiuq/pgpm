<script setup lang="ts">
import { computed } from 'vue'
import { useNow } from '@/composables/useNow'
import { formatAbsolute, formatRelative, toDate } from '@/format'

/**
 * "5 min ago", updating itself, with the absolute time as a tooltip (PNMTD). With `clock`: the time of day ("14:32",
 * the History's, docs/11 §2.3), the relative time and the full timestamp with its zone in the tooltip.
 */
const props = defineProps<{ value: string | null | undefined; empty?: string; clock?: boolean }>()

const now = useNow()
const date = computed(() => toDate(props.value))
const text = computed(() => {
  if (!date.value) return props.empty ?? 'never'
  return props.clock
    ? date.value.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
    : formatRelative(date.value, now.value)
})
const title = computed(() => {
  if (!date.value) return undefined
  if (!props.clock) return formatAbsolute(date.value)
  const full = date.value.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'long' })
  return `${formatRelative(date.value, now.value)} · ${full}`
})
</script>

<template>
  <time v-if="date" class="relative-time nowrap" :datetime="date.toISOString()" :title="title">{{ text }}</time>
  <span v-else class="relative-time muted">{{ text }}</span>
</template>
