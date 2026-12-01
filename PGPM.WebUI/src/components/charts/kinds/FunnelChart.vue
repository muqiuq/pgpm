<script setup lang="ts">
import { computed, inject } from 'vue'
import { chartTipKey } from '../download'
import type { FunnelSpec, Picked } from '../spec'

/**
 * Stages that narrow (docs/25-apps.md §6.2 `funnel`): ideas → assessed → projects → in operation. Each stage a centred bar
 * as wide as its share of the first, with its value and what share of the stage before it went on.
 */
const props = defineProps<{ spec: FunnelSpec }>()
const emit = defineEmits<{ pick: [picked: Picked] }>()
const tip = inject(chartTipKey, null)
const first = computed(() => Math.max(1e-9, props.spec.steps[0]?.value ?? 1))
const share = (i: number) => {
  if (i === 0) return ''
  const before = props.spec.steps[i - 1]!.value
  return before > 0 ? `${Math.round((props.spec.steps[i]!.value / before) * 100)} % of the step before` : ''
}
const text = (i: number) => {
  const s = props.spec.steps[i]!
  return [`${s.label}: ${props.spec.fmt(s.value)}`, share(i)].filter(Boolean).join('\n')
}
function pick(i: number) {
  if (!props.spec.clickable) return
  const s = props.spec.steps[i]!
  emit('pick', { chart: props.spec.title, series: null, label: s.label, value: s.value, id: s.id, link: s.link })
}
</script>

<template>
  <ol class="funnel" role="img" :aria-label="spec.summary" data-test="funnel">
    <li
      v-for="(s, i) in spec.steps"
      :key="i"
      :class="[s.colour, { clickable: spec.clickable }]"
      tabindex="0"
      :role="spec.clickable ? 'button' : 'img'"
      :aria-label="text(i).replace(/\n/g, ', ')"
      @mousemove="tip?.show($event, text(i))"
      @focus="tip?.show($event, text(i))"
      @blur="tip?.hide()"
      @click="pick(i)"
      @keydown.enter.prevent="pick(i)"
    >
      <span class="label"
        ><bdi>{{ s.label }}</bdi></span
      >
      <span class="track">
        <span class="bar" :style="{ width: `${Math.max(2, (Math.max(0, s.value) / first) * 100)}%` }" />
      </span>
      <span class="value"
        >{{ spec.fmt(s.value) }}<small v-if="share(i)" class="muted"> · {{ share(i).split(' ')[0] }} %</small></span
      >
    </li>
  </ol>
</template>

<style scoped>
.funnel {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 4px;
}

li {
  display: grid;
  grid-template-columns: minmax(6rem, 10rem) 1fr auto;
  align-items: center;
  gap: var(--pgpm-space-2);
  outline: none;
}

li.clickable {
  cursor: pointer;
}

li:focus-visible .bar {
  outline: 2px solid var(--p-primary-color);
  outline-offset: 1px;
}

.label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 0.929rem;
}

.track {
  display: flex;
  justify-content: center;
}

.bar {
  display: block;
  height: 22px;
  background: var(--chart);
  border-radius: 3px;
}

.value {
  font-variant-numeric: tabular-nums;
  font-size: 0.929rem;
  white-space: nowrap;
}
</style>
