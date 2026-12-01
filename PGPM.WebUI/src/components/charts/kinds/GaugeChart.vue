<script setup lang="ts">
import { computed } from 'vue'
import { arc, linear } from '../geometry'
import type { GaugeSpec } from '../spec'

/**
 * One value against its range (docs/25-apps.md §6.2): the `gauge`, a half ring filled to the value over coloured bands, the
 * target as a tick; the `bullet`, a bar over its bands with the target as a line across. The value is written beside it.
 */
const props = defineProps<{ spec: GaugeSpec }>()
const clamp = (v: number) => Math.max(props.spec.min, Math.min(props.spec.max, v))
const angle = computed(() => linear([props.spec.min, props.spec.max], [-Math.PI / 2, Math.PI / 2]))
const bandArcs = computed(() => {
  let from = props.spec.min
  return props.spec.bands.map((b) => {
    const to = clamp(b.to)
    const path = arc(0, 0, 0.72, 1, angle.value(from), angle.value(to))
    from = to
    return { path, colour: b.colour }
  })
})
const value = computed(() => arc(0, 0, 0.78, 0.94, angle.value(props.spec.min), angle.value(clamp(props.spec.value))))
const target = computed(() => {
  if (props.spec.target === null) return null
  const a = angle.value(clamp(props.spec.target))
  return { x1: 0.66 * Math.sin(a), y1: -0.66 * Math.cos(a), x2: 1.04 * Math.sin(a), y2: -1.04 * Math.cos(a) }
})
const x = computed(() => linear([props.spec.min, props.spec.max], [0, 100]))
const bulletBands = computed(() => {
  let from = props.spec.min
  return props.spec.bands.map((b) => {
    const to = clamp(b.to)
    const out = { left: x.value(from), width: Math.max(0, x.value(to) - x.value(from)), colour: b.colour }
    from = to
    return out
  })
})
</script>

<template>
  <div class="gauge-body" :data-test="spec.shape">
    <svg v-if="spec.shape === 'gauge'" viewBox="-1.1 -1.1 2.2 1.25" class="gauge" role="img" :aria-label="spec.summary">
      <path :d="arc(0, 0, 0.72, 1, -Math.PI / 2, Math.PI / 2)" class="track" />
      <path v-for="(b, i) in bandArcs" :key="i" :d="b.path" class="band" :class="b.colour" />
      <path :d="value" class="value" :class="spec.colour" />
      <line v-if="target" v-bind="target" class="target" />
      <text x="0" y="-0.12" text-anchor="middle" class="figure">{{ spec.fmt(spec.value) }}</text>
      <text x="-0.86" y="0.14" text-anchor="middle" class="end">{{ spec.fmt(spec.min) }}</text>
      <text x="0.86" y="0.14" text-anchor="middle" class="end">{{ spec.fmt(spec.max) }}</text>
    </svg>
    <div v-else class="bullet" role="img" :aria-label="spec.summary">
      <div class="bullet-track">
        <span
          v-for="(b, i) in bulletBands"
          :key="i"
          class="bullet-band"
          :class="b.colour"
          :style="{ left: `${b.left}%`, width: `${b.width}%` }"
        />
        <span class="bullet-value" :class="spec.colour" :style="{ width: `${x(clamp(spec.value))}%` }" />
        <span v-if="spec.target !== null" class="bullet-target" :style="{ left: `${x(clamp(spec.target))}%` }" />
      </div>
      <span class="bullet-figure"
        >{{ spec.fmt(spec.value)
        }}<small v-if="spec.target !== null" class="muted"> / {{ spec.fmt(spec.target) }}</small></span
      >
    </div>
  </div>
</template>

<style scoped>
.gauge {
  width: 200px;
  max-width: 100%;
  display: block;
}

.track {
  fill: var(--pgpm-bg);
}

.band {
  fill: var(--chart);
  opacity: 0.25;
}

.value {
  fill: var(--chart);
}

.target {
  stroke: var(--pgpm-text);
  stroke-width: 0.03;
}

.figure {
  fill: var(--pgpm-text);
  font-size: 0.26px;
  font-weight: 600;
}

.end {
  fill: var(--pgpm-muted);
  font-size: 0.11px;
}

.bullet {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-2);
}

.bullet-track {
  position: relative;
  flex: 1;
  height: 18px;
  background: var(--pgpm-bg);
  border-radius: 3px;
  overflow: hidden;
  min-width: 80px;
}

.bullet-band {
  position: absolute;
  top: 0;
  bottom: 0;
  background: var(--chart);
  opacity: 0.22;
}

.bullet-value {
  position: absolute;
  left: 0;
  top: 5px;
  height: 8px;
  background: var(--chart);
  border-radius: 2px;
}

.bullet-target {
  position: absolute;
  top: 1px;
  bottom: 1px;
  width: 2px;
  background: var(--pgpm-text);
}

.bullet-figure {
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
</style>
