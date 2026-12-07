<script setup lang="ts">
import Button from 'primevue/button'
import Checkbox from 'primevue/checkbox'
import InputText from 'primevue/inputtext'
import Message from 'primevue/message'
import Textarea from 'primevue/textarea'
import { computed, ref, watch } from 'vue'
import { ApiError } from '@/api/client'
import { settingsApi, type AppSettingsInput } from '@/api/config'
import MarkdownEditor from '@/components/markdown/MarkdownEditor.vue'
import PageHeader from '@/components/PageHeader.vue'
import { useNotify } from '@/composables/useNotify'
import { engine } from '@/local/boot'
import { useOnline } from '@/local/lookups'
import { defaultInitiativeText, defaultInitiativeTitle, settingsLimits, useAppSettings } from '@/local/settings'
import BrandingSettings from './BrandingSettings.vue'
import TrafficLightSettings from './TrafficLightSettings.vue'

/**
 * *Administration → Settings* (doc 21 §2.7, *Configuration: Manage*): the Dashboard's welcome box – shown or not, its
 * title and Markdown content – and the initiative box's heading and text (empty: the defaults); below, the branding (P15).
 * The values come from the device (the synced `app_settings` row) and are saved online (`PUT /api/v1/config/settings`,
 * all at once); every device gets them through the sync, live.
 */
const notify = useNotify()
const online = useOnline()
const { settings, loaded } = useAppSettings()

const welcomeShown = ref(false)
const welcomeTitle = ref('')
const welcomeBody = ref('')
const initiativeTitle = ref('')
const initiativeText = ref('')
const opened = ref(false)
const editorKey = ref(0)
/** The content's editor: what it holds now, the visual editor's last keystrokes too (v-model follows after a pause). */
const bodyEditor = ref<InstanceType<typeof MarkdownEditor> | null>(null)
const errors = ref<Record<string, string | undefined>>({})
const saving = ref(false)

/** The values as the device holds them; again after a save (the sync brings the server's). */
function fill() {
  const s = settings.value
  welcomeShown.value = s?.welcomeShown ?? false
  welcomeTitle.value = s?.welcomeTitle ?? ''
  welcomeBody.value = s?.welcomeBody ?? ''
  initiativeTitle.value = s?.initiativeTitle ?? ''
  initiativeText.value = s?.initiativeText ?? ''
  editorKey.value++
  opened.value = true
}
watch(loaded, (ready) => ready && !opened.value && fill(), { immediate: true })

const changed = computed(() => {
  const s = settings.value
  return (
    opened.value &&
    (welcomeShown.value !== (s?.welcomeShown ?? false) ||
      welcomeTitle.value.trim() !== (s?.welcomeTitle ?? '') ||
      (welcomeBody.value.trim() ? welcomeBody.value : '') !== (s?.welcomeBody ?? '') ||
      initiativeTitle.value.trim() !== (s?.initiativeTitle ?? '') ||
      initiativeText.value.trim() !== (s?.initiativeText ?? ''))
  )
})

function validate(): boolean {
  const next: Record<string, string | undefined> = {}
  if (welcomeTitle.value.trim().length > settingsLimits.welcomeTitle)
    next.welcomeTitle = `At most ${settingsLimits.welcomeTitle} characters.`
  if (welcomeBody.value.length > settingsLimits.welcomeBody)
    next.welcomeBody = `At most ${settingsLimits.welcomeBody.toLocaleString()} characters.`
  if (initiativeTitle.value.trim().length > settingsLimits.initiativeTitle)
    next.initiativeTitle = `At most ${settingsLimits.initiativeTitle} characters.`
  if (initiativeText.value.trim().length > settingsLimits.initiativeText)
    next.initiativeText = `At most ${settingsLimits.initiativeText} characters.`
  if (welcomeShown.value && !welcomeTitle.value.trim() && !welcomeBody.value.trim())
    next.welcomeTitle = 'A title or content, to show the box.'
  errors.value = next
  return !Object.values(next).some(Boolean)
}

async function save() {
  const current = bodyEditor.value?.current()
  if (typeof current === 'string') welcomeBody.value = current
  if (!online.value || !validate()) return
  saving.value = true
  const body: AppSettingsInput = {
    welcomeShown: welcomeShown.value,
    welcomeTitle: welcomeTitle.value.trim() || null,
    welcomeBody: welcomeBody.value.trim() ? welcomeBody.value : null,
    initiativeTitle: initiativeTitle.value.trim() || null,
    initiativeText: initiativeText.value.trim() || null,
    // The second line is the branding's, the traffic light's types their panel's: kept as they are.
    logoText: settings.value?.logoText ?? null,
    healthTypes: settings.value?.healthTypes ?? null,
  }
  try {
    await settingsApi.update(body)
    notify.success('Settings saved')
    void engine.syncNow()
  } catch (e) {
    if (e instanceof ApiError && Object.keys(e.errors).length) {
      errors.value = Object.fromEntries(
        ['welcomeTitle', 'welcomeBody', 'initiativeTitle', 'initiativeText'].map((f) => [f, e.field(f) ?? undefined]),
      )
    } else {
      notify.error(e, 'Not saved')
    }
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="page settings">
    <PageHeader title="Settings" :crumbs="[{ label: 'Administration' }]" />
    <Message v-if="!online" severity="secondary" :closable="false">The settings are saved online only.</Message>

    <section class="panel" aria-labelledby="settings-dashboard-title" data-testid="settings-dashboard">
      <div id="settings-dashboard-title" class="panel-header">Dashboard</div>
      <form class="panel-body form" novalidate @submit.prevent="save">
        <h2 class="part">Welcome box</h2>
        <label class="check" for="welcome-shown">
          <Checkbox v-model="welcomeShown" input-id="welcome-shown" binary />
          <span>Show on the dashboard</span>
        </label>
        <div class="field">
          <label for="welcome-title">Title</label>
          <InputText
            id="welcome-title"
            v-model="welcomeTitle"
            :maxlength="settingsLimits.welcomeTitle"
            :invalid="!!errors.welcomeTitle"
            fluid
          />
          <small class="muted counter">{{ welcomeTitle.trim().length }} / {{ settingsLimits.welcomeTitle }}</small>
          <small v-if="errors.welcomeTitle" class="field-error">{{ errors.welcomeTitle }}</small>
        </div>
        <div class="field" role="group" aria-labelledby="welcome-body-label">
          <span id="welcome-body-label" class="label">Content</span>
          <MarkdownEditor
            v-if="opened"
            ref="bodyEditor"
            :key="editorKey"
            v-model="welcomeBody"
            mode="field"
            layout="inline"
            :uploads="false"
            height="14rem"
            placeholder="What everyone sees first: what PGPM is for here, links, contacts…"
          />
          <small class="muted">Markdown: headings, lists, links. Links to other sites open in a new tab.</small>
          <small v-if="errors.welcomeBody" class="field-error">{{ errors.welcomeBody }}</small>
        </div>

        <h2 class="part">Initiative box</h2>
        <div class="field">
          <label for="initiative-title">Heading</label>
          <InputText
            id="initiative-title"
            v-model="initiativeTitle"
            :maxlength="settingsLimits.initiativeTitle"
            :placeholder="defaultInitiativeTitle"
            :invalid="!!errors.initiativeTitle"
            fluid
          />
          <small v-if="errors.initiativeTitle" class="field-error">{{ errors.initiativeTitle }}</small>
        </div>
        <div class="field">
          <label for="initiative-text">Text</label>
          <Textarea
            id="initiative-text"
            v-model="initiativeText"
            :maxlength="settingsLimits.initiativeText"
            :placeholder="defaultInitiativeText"
            :invalid="!!errors.initiativeText"
            rows="2"
            auto-resize
            fluid
          />
          <small class="muted">Empty: the default shown here. Seen by those who may submit initiatives.</small>
          <small v-if="errors.initiativeText" class="field-error">{{ errors.initiativeText }}</small>
        </div>
        <div class="actions">
          <Button label="Undo changes" severity="secondary" text :disabled="!changed || saving" @click="fill" />
          <Button
            type="submit"
            label="Save"
            icon="pi pi-check"
            :loading="saving"
            :disabled="!online || !changed"
            data-testid="settings-save"
          />
        </div>
      </form>
    </section>

    <BrandingSettings />
    <TrafficLightSettings />
  </div>
</template>

<style scoped>
.settings {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-4);
  max-width: 60rem;
}

.form {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-3);
}

.part {
  margin: var(--pgpm-space-2) 0 0;
  font-size: 1rem;
  font-weight: 600;
}

.part:first-child {
  margin-top: 0;
}

.field {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-1);
}

.label,
.field > label {
  font-weight: 500;
}

.check {
  display: inline-flex;
  align-items: center;
  gap: var(--pgpm-space-2);
}

.counter {
  align-self: flex-end;
}

.actions {
  display: flex;
  justify-content: flex-end;
  gap: var(--pgpm-space-2);
}
</style>
