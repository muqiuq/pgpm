<script setup lang="ts">
import SelectButton from 'primevue/selectbutton'
import { computed } from 'vue'
import type { Schemas } from '@/api/client'
import { levelLabel, shareLevels, type ShareLevel } from '@/api/objectAccess'
import type { Area } from '@/api/rights'

/**
 * A group's *Default Share* (doc 26 §2), laid out as RightsTable: a row per type with its level from *Off* up, the
 * members' access to every existing and future object of the type. v-model holds the levels; the page saves them.
 */
const props = defineProps<{ settings: readonly Schemas['DefaultShareSetting'][] }>()
const levels = defineModel<Partial<Record<Area, ShareLevel>>>({ required: true })

const rows = computed(() =>
  props.settings.map((s) => {
    const apps = s.area === 'Apps'
    const level = levels.value[s.area] ?? s.access
    const things = s.area.toLowerCase()
    const existing = s.objects === 1 ? `the 1 existing ${things.slice(0, -1)}` : `all ${s.objects} existing ${things}`
    return {
      area: s.area,
      level,
      options: shareLevels(s.area).map((l) => ({ value: l, label: levelLabel(l, apps) })),
      hint:
        level !== 'none'
          ? `Members get ${levelLabel(level, apps)} on ${existing} and on new ones.`
          : level !== s.access
            ? `Members lose what this gave them on ${existing}, unless shared with them otherwise.`
            : null,
      changed: level !== s.access,
    }
  }),
)
</script>

<template>
  <div class="defaults" role="table" aria-label="Default Share of the group">
    <div v-for="row in rows" :key="row.area" class="row" role="row">
      <div class="area" role="rowheader">{{ row.area }}</div>
      <div class="level" role="cell">
        <SelectButton
          :model-value="row.level"
          :options="row.options"
          option-label="label"
          option-value="value"
          :allow-empty="false"
          size="small"
          :aria-label="row.area"
          @update:model-value="(v: ShareLevel) => (levels = { ...levels, [row.area]: v })"
        />
        <small v-if="row.hint" class="hint" :class="{ changed: row.changed }">{{ row.hint }}</small>
      </div>
    </div>
  </div>
</template>

<style scoped>
.defaults {
  display: grid;
  gap: var(--pgpm-space-2);
}

.row {
  display: grid;
  grid-template-columns: 9rem minmax(0, 1fr);
  gap: var(--pgpm-space-3);
  align-items: start;
  padding: var(--pgpm-space-2) 0;
  border-bottom: 1px solid var(--pgpm-border);
}

.row:last-child {
  border-bottom: none;
}

.area {
  font-weight: 600;
  padding-top: var(--pgpm-space-1);
}

.level {
  display: grid;
  gap: var(--pgpm-space-1);
  justify-items: start;
}

.hint {
  color: var(--pgpm-muted);
}

.hint.changed {
  color: var(--pgpm-text);
  font-weight: 500;
}

@media (max-width: 599px) {
  .row {
    grid-template-columns: 1fr;
    gap: var(--pgpm-space-1);
  }
}
</style>
