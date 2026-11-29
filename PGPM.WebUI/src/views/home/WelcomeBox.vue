<script setup lang="ts">
import Button from 'primevue/button'
import { computed, ref, useId } from 'vue'
import MarkdownView from '@/components/markdown/MarkdownView.vue'
import { textHash, useAppSettings, welcomeOf } from '@/local/settings'

/**
 * The Dashboard's welcome box (doc 21 §2.4): the title and Markdown content an admin set in *Administration → Settings*,
 * shown when switched on – synced, so offline too and live. Each user may fold it; the device remembers that with the
 * content's hash, so a changed text unfolds again.
 */
const { settings } = useAppSettings()
const welcome = computed(() => welcomeOf(settings.value))
const hash = computed(() =>
  welcome.value ? textHash(`${welcome.value.title ?? ''}\n${welcome.value.body ?? ''}`) : '',
)

const foldKey = 'pgpm.dashboard.welcome-folded'
const foldedHash = ref(localStorage.getItem(foldKey))
const folded = computed(() => !!hash.value && foldedHash.value === hash.value)
const bodyId = useId()

function toggle() {
  foldedHash.value = folded.value ? null : hash.value
  if (foldedHash.value) localStorage.setItem(foldKey, foldedHash.value)
  else localStorage.removeItem(foldKey)
}
</script>

<template>
  <section v-if="welcome" class="panel welcome" aria-labelledby="welcome-title" data-testid="welcome-box">
    <div class="panel-header">
      <span id="welcome-title">{{ welcome.title ?? 'Welcome' }}</span>
      <Button
        v-if="welcome.body"
        :icon="folded ? 'pi pi-angle-down' : 'pi pi-angle-up'"
        text
        rounded
        size="small"
        severity="secondary"
        :aria-expanded="!folded"
        :aria-controls="bodyId"
        :aria-label="folded ? 'Show the welcome text' : 'Fold the welcome text'"
        data-testid="welcome-fold"
        @click="toggle"
      />
    </div>
    <div v-if="welcome.body && !folded" :id="bodyId" class="panel-body">
      <MarkdownView :source="welcome.body" />
    </div>
  </section>
</template>

<style scoped>
.welcome {
  border-left: 3px solid var(--p-primary-color);
}

.panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 1.07rem;
}
</style>
