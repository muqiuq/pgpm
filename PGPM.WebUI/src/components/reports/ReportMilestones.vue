<script setup lang="ts">
import Button from 'primevue/button'
import Checkbox from 'primevue/checkbox'
import Message from 'primevue/message'
import Tag from 'primevue/tag'
import { computed, ref, useId, watch } from 'vue'
import { formatDay } from '@/views/items/itemList'
import { overrideWarning, type MilestoneChoice } from '@/local/reports'

/**
 * The report editor's block *Milestones* (doc 20 §4.3), for a new report on a project: the open milestones and gates, the
 * user's own first and marked *yours*. A plain milestone has *completed*; ticking it shows its open criteria and, while
 * some stay open, the override warning editors get (docs/01 §11). A gate is never completed by a report – the decision
 * is its deciders' (decision #3) –, its criteria can be ticked; so can any open milestone's, to report progress. Folded
 * by default, unfolded with what it holds; `focus` (*Report on this milestone*) unfolds it with that milestone's
 * criteria shown. The server applies it when it accepts the report.
 */
const props = defineProps<{
  choices: readonly MilestoneChoice[]
  completes: readonly string[]
  meets: readonly string[]
  open: boolean
  focus?: string | null
  error?: string | null
}>()
const emit = defineEmits<{
  'update:open': [open: boolean]
  complete: [choice: MilestoneChoice, on: boolean]
  meet: [criterionId: string, on: boolean]
}>()

const id = useId()
/** The milestones whose criteria are shown: the completed ones, the focused one, and those the user unfolded. */
const unfolded = ref(new Set<string>(props.focus ? [props.focus] : []))
watch(
  () => props.focus,
  (focus) => {
    if (focus) unfolded.value = new Set([...unfolded.value, focus])
  },
)
const shown = (c: MilestoneChoice) => unfolded.value.has(c.milestone.id) || props.completes.includes(c.milestone.id)
function unfold(c: MilestoneChoice) {
  const next = new Set(unfolded.value)
  if (shown(c)) {
    next.delete(c.milestone.id)
  } else {
    next.add(c.milestone.id)
  }
  unfolded.value = next
}
function complete(c: MilestoneChoice, on: boolean) {
  emit('complete', c, on)
}

const summary = computed(() => {
  const done = props.completes.length
  const met = props.meets.length
  if (!done && !met) return props.choices.length ? `${props.choices.length} open` : 'none open'
  return [done ? `${done} completed` : null, met ? `${met} criteri${met === 1 ? 'on' : 'a'} met` : null]
    .filter(Boolean)
    .join(' · ')
})
</script>

<template>
  <section class="report-milestones" :aria-labelledby="`${id}-head`" data-testid="report-milestones">
    <button
      :id="`${id}-head`"
      type="button"
      class="head"
      :aria-expanded="open"
      :aria-controls="`${id}-body`"
      @click="emit('update:open', !open)"
    >
      <i :class="open ? 'pi pi-chevron-down' : 'pi pi-chevron-right'" aria-hidden="true" />
      <span class="label">Milestones</span>
      <span class="muted">{{ summary }}</span>
    </button>
    <small v-if="error" class="field-error">{{ error }}</small>
    <div v-if="open" :id="`${id}-body`" class="body">
      <p v-if="!choices.length" class="muted empty">No open milestones: every one is done or cancelled.</p>
      <ul v-else class="list">
        <li
          v-for="c in choices"
          :key="c.milestone.id"
          :class="{ focused: focus === c.milestone.id }"
          :data-testid="`report-milestone-${c.milestone.id}`"
        >
          <div class="line">
            <template v-if="c.milestone.kind === 'milestone'">
              <Checkbox
                :model-value="completes.includes(c.milestone.id)"
                binary
                :input-id="`${id}-done-${c.milestone.id}`"
                @update:model-value="(on: boolean) => complete(c, on)"
              />
              <label :for="`${id}-done-${c.milestone.id}`" class="title">
                <span class="strong">{{ c.milestone.title }}</span>
                <span v-if="c.yours" class="yours">(yours)</span>
                <span class="muted">completed</span>
              </label>
            </template>
            <span v-else class="title">
              <i class="pi pi-stop gate-mark" aria-hidden="true" />
              <span class="strong">{{ c.milestone.title }}</span>
              <Tag value="Gate" severity="contrast" />
              <span v-if="c.yours" class="yours">(yours)</span>
              <span class="muted hint">criteria only – the deciders record the decision</span>
            </span>
            <span v-if="c.milestone.dueDate" class="muted due">due {{ formatDay(c.milestone.dueDate) }}</span>
            <Button
              v-if="c.open.length"
              :label="`${c.open.length} open`"
              :icon="shown(c) ? 'pi pi-angle-up' : 'pi pi-angle-down'"
              icon-pos="right"
              size="small"
              text
              severity="secondary"
              :aria-expanded="shown(c)"
              :aria-controls="`${id}-dod-${c.milestone.id}`"
              :aria-label="`Definition of Done of ${c.milestone.title}: ${c.open.length} of ${c.total} open`"
              @click="unfold(c)"
            />
          </div>
          <fieldset v-if="shown(c) && c.open.length" :id="`${id}-dod-${c.milestone.id}`" class="criteria">
            <legend class="muted">Definition of Done – the criteria met</legend>
            <span v-for="d in c.open" :key="d.id" class="criterion">
              <Checkbox
                :model-value="meets.includes(d.id)"
                binary
                :input-id="`${id}-met-${d.id}`"
                @update:model-value="(on: boolean) => emit('meet', d.id, on)"
              />
              <label :for="`${id}-met-${d.id}`">{{ d.text }}</label>
            </span>
          </fieldset>
          <Message
            v-if="overrideWarning(c, { completes: [...completes], meets: [...meets] })"
            severity="warn"
            size="small"
            :closable="false"
            class="override"
            data-testid="override-warning"
          >
            <i class="pi pi-exclamation-triangle" aria-hidden="true" />
            {{ overrideWarning(c, { completes: [...completes], meets: [...meets] }) }}
          </Message>
        </li>
      </ul>
    </div>
  </section>
</template>

<style scoped>
.report-milestones {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-2);
}

.head {
  display: inline-flex;
  align-items: center;
  gap: var(--pgpm-space-2);
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  cursor: pointer;
  text-align: left;
}

.head .label {
  font-weight: 600;
}

.body {
  padding-left: var(--pgpm-space-4);
}

.list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-2);
}

.list > li {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-1);
  padding: var(--pgpm-space-2) var(--pgpm-space-3);
  border: 1px solid var(--pgpm-border);
  border-radius: var(--p-border-radius-md);
}

.list > li.focused {
  border-color: var(--p-primary-color);
}

.line {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--pgpm-space-2);
}

.title {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--pgpm-space-1) var(--pgpm-space-2);
  flex: 1;
  min-width: 0;
}

.strong {
  font-weight: 600;
}

.gate-mark {
  transform: rotate(45deg) scale(0.75);
}

.yours {
  color: var(--p-primary-color);
  font-weight: 600;
}

.hint,
.due {
  font-size: 0.857rem;
}

.criteria {
  display: flex;
  flex-wrap: wrap;
  gap: var(--pgpm-space-2) var(--pgpm-space-4);
  margin: 0;
  padding: 0 0 0 var(--pgpm-space-6);
  border: 0;
}

.criteria legend {
  padding: 0;
  margin-bottom: var(--pgpm-space-1);
  font-size: 0.857rem;
}

.criterion {
  display: inline-flex;
  align-items: center;
  gap: var(--pgpm-space-2);
}

.override {
  margin: 0;
}

.empty {
  margin: 0;
}
</style>
