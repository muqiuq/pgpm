<script setup lang="ts">
import Button from 'primevue/button'
import Checkbox from 'primevue/checkbox'
import { computed, ref, watch } from 'vue'
import { settingsApi } from '@/api/config'
import { useNotify } from '@/composables/useNotify'
import { itemTypeFacts, itemTypesWith } from '@/domain/itemTypeFacts'
import { engine } from '@/local/boot'
import { useOnline } from '@/local/lookups'
import { useAppSettings } from '@/local/settings'

/**
 * *Administration → Settings → Traffic light* (doc 32 §5.1): the item types whose items have one. All that may by default;
 * saved online with the other settings, kept as they are.
 */
const online = useOnline()
const notify = useNotify()
const { settings } = useAppSettings()
const types = itemTypesWith('health')
const chosen = ref<string[]>([...types])
const saved = computed(() => settings.value?.healthTypes ?? [...types])
watch(saved, (value) => (chosen.value = [...value]), { immediate: true })
const changed = computed(() => [...chosen.value].sort().join() !== [...saved.value].sort().join())
const busy = ref(false)

async function save() {
  busy.value = true
  const s = settings.value
  try {
    await settingsApi.update({
      welcomeShown: s?.welcomeShown ?? false,
      welcomeTitle: s?.welcomeTitle ?? null,
      welcomeBody: s?.welcomeBody ?? null,
      initiativeTitle: s?.initiativeTitle ?? null,
      initiativeText: s?.initiativeText ?? null,
      logoText: s?.logoText ?? null,
      healthTypes: types.filter((t) => chosen.value.includes(t)),
    })
    notify.success('Traffic light saved')
    void engine.syncNow()
  } catch (e) {
    notify.error(e, 'Not saved')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section class="panel" aria-labelledby="settings-health-title" data-testid="settings-health">
    <div id="settings-health-title" class="panel-header">Traffic light</div>
    <div class="panel-body form">
      <p class="muted">Green, yellow or red on the items of these types, set by their editors and shown on maps.</p>
      <label v-for="t in types" :key="t" class="check" :for="`health-type-${t}`">
        <Checkbox v-model="chosen" :input-id="`health-type-${t}`" :value="t" />
        <span>{{ itemTypeFacts[t].plural }}</span>
      </label>
      <div>
        <Button label="Save" :loading="busy" :disabled="!online || !changed" data-testid="health-save" @click="save" />
      </div>
    </div>
  </section>
</template>

<style scoped>
.form {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-2);
}

.check {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-2);
}
</style>
