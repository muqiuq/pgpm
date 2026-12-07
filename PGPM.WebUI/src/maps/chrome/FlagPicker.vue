<script setup lang="ts">
import InputText from 'primevue/inputtext'
import { computed, onMounted, ref } from 'vue'
import { flagName, flagUrl, loadFlags, recentFlags, searchFlags, sortedFlags } from '../flags'

/**
 * The flag picker (doc 32 §10.1): a search (*Switzerland*, *CH*, *Schweiz*) on top, the recently used ones, then every flag
 * by name in the user's language. Arrows move between flags, Enter picks one. Its images are `blob:` URLs made from the
 * flags' chunk, loaded when the picker first opens.
 */
const props = defineProps<{ chosen?: string | null; disabled?: boolean }>()
const emit = defineEmits<{ choose: [code: string] }>()
const query = ref('')
const ready = ref(false)
const urls = ref<Record<string, string>>({})
const all = sortedFlags()
const recent = ref(recentFlags())
const found = computed(() => searchFlags(query.value, all))
const grid = ref<HTMLElement | null>(null)
const root = ref<HTMLElement | null>(null)

onMounted(async () => {
  await loadFlags()
  const made: Record<string, string> = {}
  for (const code of all) made[code] = (await flagUrl(code)) ?? ''
  urls.value = made
  ready.value = true
  root.value?.querySelector<HTMLInputElement>('input')?.focus()
})

function onKey(e: KeyboardEvent) {
  const buttons = [...(grid.value?.querySelectorAll<HTMLButtonElement>('button.flag') ?? [])]
  const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
  const columns = 6
  const step: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns }
  if (!(e.key in step)) return
  e.preventDefault()
  const next = at < 0 ? 0 : Math.min(buttons.length - 1, Math.max(0, at + step[e.key]!))
  buttons[next]?.focus()
}

function pick(code: string) {
  if (!props.disabled) emit('choose', code)
}
</script>

<template>
  <div ref="root" class="flag-picker" data-testid="flag-picker" @keydown="onKey">
    <InputText
      v-model="query"
      size="small"
      placeholder="Search a country…"
      aria-label="Search a country"
      data-testid="flag-search"
      @keydown.enter.prevent="found[0] && pick(found[0])"
    />
    <div ref="grid" class="lists">
      <template v-if="!query && recent.length">
        <h4>Recent</h4>
        <div class="grid" role="group" aria-label="Recent flags">
          <button
            v-for="code in recent"
            :key="`r-${code}`"
            type="button"
            class="flag"
            :class="{ chosen: code === chosen }"
            :title="flagName(code)"
            :aria-label="flagName(code)"
            :aria-pressed="code === chosen"
            :disabled="disabled"
            @click="pick(code)"
          >
            <img v-if="urls[code]" :src="urls[code]" alt="" />
          </button>
        </div>
        <h4>All</h4>
      </template>
      <p v-if="!ready" class="muted">Loading the flags…</p>
      <p v-else-if="!found.length" class="muted">No country matches.</p>
      <div v-else class="grid" role="group" aria-label="Flags">
        <button
          v-for="code in found"
          :key="code"
          type="button"
          class="flag"
          :class="{ chosen: code === chosen }"
          :title="flagName(code)"
          :aria-label="flagName(code)"
          :aria-pressed="code === chosen"
          :disabled="disabled"
          :data-flag="code"
          @click="pick(code)"
        >
          <img :src="urls[code]" alt="" loading="lazy" />
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.flag-picker {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-2);
  width: 17rem;
}

.lists {
  max-height: 18rem;
  overflow-y: auto;
}

h4 {
  margin: var(--pgpm-space-1) 0;
  font-size: 0.75rem;
  color: var(--pgpm-muted);
}

.grid {
  display: grid;
  grid-template-columns: repeat(6, 1fr);
  gap: 4px;
}

.flag {
  padding: 2px;
  border: 1px solid transparent;
  border-radius: 4px;
  background: none;
  cursor: pointer;
  aspect-ratio: 4 / 3;
}

.flag img {
  width: 100%;
  height: 100%;
  display: block;
  border: 1px solid var(--pgpm-border);
}

.flag:hover,
.flag:focus-visible,
.flag.chosen {
  border-color: var(--p-primary-color);
}
</style>
