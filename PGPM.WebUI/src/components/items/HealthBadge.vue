<script setup lang="ts">
import Button from 'primevue/button'
import Popover from 'primevue/popover'
import { computed, ref } from 'vue'
import RelativeTime from '@/components/RelativeTime.vue'
import { useNotify } from '@/composables/useNotify'
import { evaluateHealth, healthColor, healthStates, healthText } from '@/domain/health'
import { itemTypeFacts } from '@/domain/itemTypeFacts'
import { localDb } from '@/local/db'
import { healthMilestones, setHealth, setHealthOff } from '@/local/health'
import { today } from '@/local/items'
import { useUserPersons } from '@/local/lookups'
import { repo } from '@/local/repo'
import type { Health, ItemRow, Stored } from '@/local/rows'

/**
 * An item's traffic light (doc 32 §5.1): a dot – its state in words in the tooltip and accessible name, a symbol inside –,
 * set in one click and one choice by whoever may edit the item. The popover: the three states and *Not set*, *Evaluate from
 * milestones* on projects (a suggestion with its reason, applied only on *Apply*), *Switch off*, and who set it when. A
 * report that set it is named only when the device has that report (§4.2 #15). Rendered only where it shows (the caller
 * asks `showsHealth`).
 */
const props = defineProps<{ item: Stored<ItemRow>; canEdit: boolean; size?: 'small' | 'normal' }>()
const notify = useNotify()
const people = useUserPersons()
const panel = ref<InstanceType<typeof Popover> | null>(null)
const suggestion = ref<{ health: Health | null; reason: string } | null>(null)
const canEvaluate = computed(() => itemTypeFacts[props.item.type].milestones)
const state = computed(() => healthStates.find((s) => s.value === props.item.health))
const label = computed(() => `Traffic light: ${healthText(props.item.health)}`)
const reportShown = ref(false)

async function open(e: Event) {
  suggestion.value = null
  const reportId = props.item.healthReportId
  reportShown.value =
    !!reportId &&
    !!(await localDb()
      .synced('status_reports')
      .get(reportId)
      .then((r) => r && !r.deleted))
  panel.value?.toggle(e)
}

async function choose(health: Health | null, source: 'manual' | 'milestones' = 'manual') {
  try {
    if (health !== (props.item.health ?? null)) await setHealth(repo, props.item, health, source)
    panel.value?.hide()
  } catch (e) {
    notify.error(e, 'Traffic light not set')
  }
}

async function evaluate() {
  suggestion.value = evaluateHealth(await healthMilestones(localDb(), props.item.id), today())
}

async function switchOff() {
  try {
    await setHealthOff(repo, props.item, true)
    panel.value?.hide()
  } catch (e) {
    notify.error(e, 'Traffic light not switched off')
  }
}

const setBy = computed(() => {
  if (!props.item.health || !props.item.healthChangedAt) return null
  const who = people.nameOf(props.item.healthChangedBy ?? null, 'Someone')
  if (props.item.healthSource === 'milestones') return `Evaluated from milestones by ${who}`
  return props.item.healthSource === 'report' && reportShown.value ? `Set by ${who} with a report` : `Set by ${who}`
})
</script>

<template>
  <span class="health" :class="size ?? 'normal'">
    <button
      type="button"
      class="dot"
      :class="[item.health ?? 'unset']"
      :style="{ background: healthColor(item.health) }"
      :aria-label="label"
      :title="label"
      :disabled="!canEdit"
      data-testid="health"
      @click="open"
    >
      <span aria-hidden="true">{{ state?.symbol ?? '' }}</span>
    </button>
    <Popover ref="panel">
      <div class="menu" role="group" aria-label="Traffic light">
        <button
          v-for="s in healthStates"
          :key="s.value"
          type="button"
          class="choice"
          :aria-pressed="item.health === s.value"
          :data-testid="`health-${s.value}`"
          @click="choose(s.value)"
        >
          <span class="dot small" :style="{ background: healthColor(s.value) }" aria-hidden="true">{{ s.symbol }}</span>
          <strong>{{ s.label }}</strong> <span class="muted">{{ s.meaning }}</span>
        </button>
        <button type="button" class="choice" :aria-pressed="!item.health" @click="choose(null)">
          <span class="dot small unset" aria-hidden="true" /> <span>Not set</span>
        </button>
        <hr />
        <template v-if="canEvaluate">
          <Button
            label="Evaluate from milestones"
            icon="pi pi-sync"
            size="small"
            text
            data-testid="health-evaluate"
            @click="evaluate"
          />
          <div v-if="suggestion" class="suggestion" data-testid="health-suggestion" aria-live="polite">
            <template v-if="suggestion.health">
              <strong>{{ healthText(suggestion.health) }}</strong> – {{ suggestion.reason }}
              <Button
                label="Apply"
                size="small"
                data-testid="health-apply"
                @click="choose(suggestion.health, 'milestones')"
              />
            </template>
            <span v-else class="muted">{{ suggestion.reason }}</span>
          </div>
        </template>
        <Button label="Switch off" icon="pi pi-ban" size="small" text severity="secondary" @click="switchOff" />
        <small v-if="setBy" class="muted set-by">
          {{ setBy }} · <RelativeTime :value="item.healthChangedAt" clock />
        </small>
      </div>
    </Popover>
  </span>
</template>

<style scoped>
.health {
  display: inline-flex;
  align-items: center;
}

.dot {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.5rem;
  height: 1.5rem;
  border-radius: 50%;
  border: 2px solid var(--pgpm-health-ring);
  color: #fff;
  font-size: 0.75rem;
  font-weight: 700;
  padding: 0;
  cursor: pointer;
}

.health.small .dot {
  width: 1.125rem;
  height: 1.125rem;
  font-size: 0.625rem;
}

.dot:disabled {
  cursor: default;
}

.dot.unset {
  background: transparent;
  border-style: dashed;
}

.dot.yellow {
  color: #1f2937;
}

.dot.small {
  width: 1rem;
  height: 1rem;
  font-size: 0.625rem;
  border-width: 1px;
}

.menu {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-1);
  min-width: 16rem;
}

.choice {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-2);
  background: none;
  border: none;
  padding: var(--pgpm-space-1) var(--pgpm-space-2);
  border-radius: var(--pgpm-radius, 4px);
  cursor: pointer;
  text-align: left;
  color: inherit;
}

.choice[aria-pressed='true'] {
  background: color-mix(in srgb, var(--p-primary-color) 12%, transparent);
}

hr {
  border: none;
  border-top: 1px solid var(--pgpm-border);
  width: 100%;
}

.suggestion {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-1);
  max-width: 18rem;
}

.set-by {
  max-width: 18rem;
}
</style>
