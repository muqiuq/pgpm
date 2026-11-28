<script setup lang="ts">
import { computed } from 'vue'
import type { PersonCardModel } from '../cards'
import type { Detail } from '../culling'
import type { Rect } from '../geometry'
import { CARD_RADIUS } from '../scene'
import type { ElementRow } from '../types'

/**
 * A person card (doc 13 §2.1): a `<rect class="paper">` and a `<foreignObject>` with the HTML card – an avatar with the
 * initials in a colour from the name, the name, and when expanded the job title and the department and company; a
 * *Guest* tag for Entra guests, inactive persons faded with an *Inactive* tag. Below the level-of-detail zoom, as item
 * cards: the avatar's colour on the left and the name in plain SVG (no text at the far zoom). Highlighted: the filter's
 * assigned-person choice names the person. Without a model the person isn't on this device.
 */
const props = withDefaults(
  defineProps<{
    element: ElementRow
    frame: Rect
    person: PersonCardModel | null
    detail: Detail
    selected?: boolean
    highlighted?: boolean
  }>(),
  { selected: false, highlighted: false },
)

const expanded = computed(() => props.element.config?.size !== 'compact')
const lod = computed(() => props.detail !== 'full')
const lodName = computed(() => {
  const name = props.person?.name ?? 'Unknown person'
  const max = Math.max(4, Math.floor((props.frame.width - 30) / 7.2))
  return name.length > max ? `${name.slice(0, max - 1)}…` : name
})
const label = computed(() => {
  const p = props.person
  if (!p) return 'Person: unknown'
  const tags = [p.guest ? 'guest' : null, p.inactive ? 'inactive' : null].filter(Boolean)
  return `Person: ${p.name}${p.jobTitle ? `, ${p.jobTitle}` : ''}${tags.length ? ` (${tags.join(', ')})` : ''}`
})
</script>

<template>
  <g
    class="map-element person-card"
    :class="{ selected, highlighted, inactive: person?.inactive, unknown: !person }"
    :data-element-id="element.id"
    role="button"
    :aria-label="label"
    :transform="`translate(${frame.x} ${frame.y})`"
  >
    <rect
      v-if="highlighted"
      class="halo"
      :x="-4"
      :y="-4"
      :width="frame.width + 8"
      :height="frame.height + 8"
      :rx="CARD_RADIUS + 4"
    />
    <rect class="paper" :width="frame.width" :height="frame.height" :rx="CARD_RADIUS" />
    <template v-if="!person || lod">
      <rect
        class="lod-avatar"
        :width="6"
        :height="frame.height"
        rx="3"
        :style="person ? { fill: person.color } : undefined"
      />
      <text v-if="detail !== 'far'" class="lod-name" :x="14" :y="frame.height / 2" dominant-baseline="central">
        {{ lodName }}
      </text>
    </template>
    <foreignObject v-else :width="frame.width" :height="frame.height">
      <div xmlns="http://www.w3.org/1999/xhtml" class="card" :class="{ compact: !expanded }">
        <span class="avatar" :style="{ '--avatar': person.color }" aria-hidden="true">{{ person.initials }}</span>
        <div class="text">
          <div class="name-line">
            <span class="name">{{ person.name }}</span>
            <span v-if="person.guest" class="tag">Guest</span>
            <span v-if="person.inactive" class="tag">Inactive</span>
          </div>
          <template v-if="expanded">
            <div v-if="person.jobTitle" class="line">{{ person.jobTitle }}</div>
            <div v-if="person.organisation" class="line muted">{{ person.organisation }}</div>
          </template>
        </div>
      </div>
    </foreignObject>
  </g>
</template>

<style scoped>
.person-card {
  cursor: pointer;
}

.paper {
  fill: var(--pgpm-panel);
  stroke: color-mix(in srgb, var(--pgpm-text) 22%, transparent);
  stroke-width: 1;
}

.unknown .paper {
  fill: var(--pgpm-none-soft);
  stroke: var(--pgpm-none);
  stroke-dasharray: 5 4;
}

.halo {
  fill: none;
  stroke: var(--p-primary-color);
  stroke-width: 3;
  pointer-events: none;
}

.inactive {
  opacity: 0.55;
}

.lod-avatar {
  fill: var(--pgpm-none);
  pointer-events: none;
}

.lod-name {
  fill: var(--pgpm-text);
  font-size: 14px;
  font-weight: 600;
  pointer-events: none;
}

.card {
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  overflow: hidden;
  padding: 8px 10px;
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 12px;
  line-height: 1.35;
  color: var(--pgpm-text);
  user-select: none;
}

.card.compact {
  padding: 4px 8px;
  gap: 8px;
}

.avatar {
  flex: none;
  display: inline-grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  border: 2px solid color-mix(in srgb, var(--avatar) 70%, var(--pgpm-text));
  background: var(--avatar);
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0.02em;
}

.compact .avatar {
  width: 28px;
  height: 28px;
  font-size: 11px;
}

.text {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.name-line {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}

.name {
  font-size: 13px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tag {
  flex: none;
  padding: 0 5px;
  border-radius: 999px;
  border: 1px solid var(--pgpm-border);
  color: var(--pgpm-muted);
  font-size: 10.5px;
}

.line {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
