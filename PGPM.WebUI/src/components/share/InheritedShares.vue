<script setup lang="ts">
import Tag from 'primevue/tag'
import { computed } from 'vue'
import { levelLabel } from '@/api/objectAccess'
import type { Area } from '@/api/rights'
import type { ShareSpec } from '@/api/sync'
import type { GroupRow } from '@/local/rows'
import { inheritedShares } from '@/local/sharing'

/**
 * The groups with access to every object of the type through their Default Share (doc 26 §2): locked rows next to the
 * explicit shares (set under Groups & Rights, not here), with the level an explicit share raises it to. `inline` puts
 * them in one line, for an item's facts.
 */
const props = defineProps<{
  area?: Area
  groups: readonly GroupRow[]
  shares?: readonly ShareSpec[]
  inline?: boolean
}>()
const entries = computed(() => inheritedShares(props.groups, props.area, props.shares))
const label = (level: Parameters<typeof levelLabel>[0]) => levelLabel(level, props.area === 'Apps')
</script>

<template>
  <template v-if="entries.length">
    <template v-if="inline">
      <span v-for="g in entries" :key="g.groupId" class="inline"
        ><i class="pi pi-lock muted" aria-hidden="true" /> {{ g.name }}
        <small class="muted">{{ label(g.effective) }} · Default Share</small></span
      >
    </template>
    <ul v-else class="rows" aria-label="Default Share">
      <li v-for="g in entries" :key="g.groupId" v-tooltip.top="'Set under Groups & Rights → Default Share'">
        <i class="pi pi-lock muted" aria-hidden="true" />
        <span class="name">
          <span class="ellipsis">{{ g.name }}</span>
          <small class="muted ellipsis"
            >Default Share<template v-if="g.level !== g.effective">
              · {{ label(g.level) }}, raised below</template
            ></small
          >
        </span>
        <Tag :value="label(g.level)" severity="secondary" class="level" />
      </li>
    </ul>
  </template>
</template>

<style scoped>
.rows {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-1);
}

.rows li {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-2);
  min-height: 32px;
}

.name {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
  line-height: 1.3;
}

.level {
  flex: none;
}

.inline {
  display: inline-block;
  margin-right: var(--pgpm-space-3);
}
</style>
