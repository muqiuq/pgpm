<script setup lang="ts">
import Button from 'primevue/button'
import Checkbox from 'primevue/checkbox'
import InputNumber from 'primevue/inputnumber'
import Textarea from 'primevue/textarea'
import { onBeforeUnmount, ref } from 'vue'
import AppScreen from '@/apps/AppScreen.vue'
import { runForAgent, type AgentRunResult } from '@/apps/agent'
import { AppRunner } from '@/apps/runner'
import type { AppDefinition } from '@/apps/runs'
import { DATASETS, type DatasetName } from '@/apps/sandbox/app'
import { MemoryScreenCache, MemoryValuesStore } from '@/apps/stores'
import { AppDatasets, datasetUserOf } from '@/local/appData'
import { localDb } from '@/local/db'
import { useSession } from '@/stores/session'

/**
 * The app sandbox by hand (docs/25-apps.md §5): code, datasets and flags on the left, the screen as AppScreen draws it on
 * the right, and what the AI's `run_app` would see of it. Development only, on the signed-in user's device data; the last
 * screen and the values are kept in memory.
 */
const session = useSession()
const datasets = new AppDatasets(localDb(), () => datasetUserOf(session.user))

const code = ref(`// The projects by phase, from the device's data.
const projects = pgpm.data.items.filter((i) => i.type === 'project')
const phase = pgpm.inputs.phase ?? 'all'
const shown = phase === 'all' ? projects : projects.filter((p) => p.status?.name === phase)

pgpm.ui([
  pgpm.heading('Projects'),
  pgpm.select('phase', 'Phase', ['all', ...pgpm.unique(projects, 'status.name')], { default: 'all' }),
  pgpm.value('Projects', shown.length),
  pgpm.barChart('By phase', pgpm.countBy(projects, 'status.name').slice(0, 20)),
  pgpm.table(shown.slice(0, 200), ['key', 'title', 'status.name', 'owner.name']),
  pgpm.button('csv', 'Export as CSV'),
])

pgpm.on('csv', () => {
  const cell = (v) => '"' + String(v ?? '').replaceAll('"', '""') + '"'
  pgpm.download('projects.csv', ['key,title', ...shown.map((p) => [p.key, p.title].map(cell).join(','))].join('\\r\\n'))
})
`)
const chosen = ref<DatasetName[]>(['items'])
const flags = ref({ write: false, saveNew: false, delete: false, ai: false })
const timeLimit = ref(10)
const agent = ref<AgentRunResult | null>(null)

const app = (): AppDefinition => ({
  id: 'dev-app',
  code: code.value,
  datasets: chosen.value,
  flags: { ...flags.value },
  timeLimit: timeLimit.value,
})

const runner = new AppRunner(app(), {
  data: (names, onBuild) => datasets.textsOf(names, onBuild),
  watch: (names, onChange) => datasets.watch(names, onChange),
  screens: new MemoryScreenCache(),
  values: new MemoryValuesStore(),
})
void runner.open()
onBeforeUnmount(() => runner.dispose())

function apply() {
  void runner.update(app())
}

async function asAgent() {
  agent.value = await runForAgent(
    { code: code.value, datasets: chosen.value, flags: flags.value, probe: [{ press: 'csv' }] },
    { data: (names) => datasets.textsOf(names) },
  )
}
</script>

<template>
  <div class="page dev-app">
    <section class="panel editor">
      <div class="panel-header">App code</div>
      <div class="panel-body">
        <Textarea v-model="code" class="code" rows="24" spellcheck="false" />
        <fieldset>
          <legend>Datasets</legend>
          <label v-for="name in DATASETS" :key="name" class="check">
            <Checkbox v-model="chosen" :value="name" /> {{ name }}
          </label>
        </fieldset>
        <fieldset>
          <legend>Flags</legend>
          <label v-for="(_, flag) in flags" :key="flag" class="check">
            <Checkbox v-model="flags[flag]" binary /> {{ flag }}
          </label>
          <label class="check">Time limit <InputNumber v-model="timeLimit" :min="3" :max="60" suffix=" s" /></label>
        </fieldset>
        <div class="actions">
          <Button label="Save and run" icon="pi pi-play" @click="apply" />
          <Button label="Run as the AI would" severity="secondary" @click="asAgent" />
        </div>
        <pre v-if="agent" class="agent"
          >{{ agent.screenText }}
{{ agent.warnings.length ? `\nWarnings:\n${agent.warnings.join('\n')}` : '' }}
{{ agent.steps.length ? `\nSteps:\n${JSON.stringify(agent.steps, null, 2)}` : '' }}</pre>
      </div>
    </section>
    <section class="panel screen">
      <div class="panel-header">Screen</div>
      <div class="panel-body">
        <AppScreen :runner="runner" can-fix />
      </div>
    </section>
  </div>
</template>

<style scoped>
.dev-app {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.4fr);
  gap: var(--pgpm-space-3);
  align-items: start;
}

.code {
  width: 100%;
  font-family: var(--pgpm-mono);
  font-size: 0.857rem;
}

fieldset {
  border: none;
  padding: 0;
  margin: var(--pgpm-space-2) 0;
  display: flex;
  flex-wrap: wrap;
  gap: var(--pgpm-space-2) var(--pgpm-space-3);
}

legend {
  color: var(--pgpm-muted);
  margin-bottom: var(--pgpm-space-1);
}

.check {
  display: inline-flex;
  align-items: center;
  gap: var(--pgpm-space-1);
}

.actions {
  display: flex;
  gap: var(--pgpm-space-2);
}

.agent {
  white-space: pre-wrap;
  font-size: 0.8rem;
  max-height: 24rem;
  overflow: auto;
}
</style>
