<script setup lang="ts">
import Button from 'primevue/button'
import InputText from 'primevue/inputtext'
import RadioButton from 'primevue/radiobutton'
import { computed, ref, watch } from 'vue'
import { ApiError } from '@/api/client'
import { settingsApi } from '@/api/config'
import BrandMark from '@/components/BrandMark.vue'
import { useNotify } from '@/composables/useNotify'
import { engine } from '@/local/boot'
import { useOnline } from '@/local/lookups'
import { settingsLimits, useAppSettings } from '@/local/settings'
import { LogoError, prepareLogo } from './logo'

/**
 * *Administration → Settings → Branding* (doc 21 §3.2): the logo in the drawer's corner – PGPM's, or an own one, uploaded
 * and prepared in the browser (logo.ts), saved at once – and the second line under it (one line, at most 40 characters).
 * The preview is the drawer's, the rail's and the sign-in page's brand as the device has it. Online only; every device
 * gets it through the sync, the sign-in page from `/api/v1/info`.
 */
const notify = useNotify()
const online = useOnline()
const { settings, loaded } = useAppSettings()

const hasOwn = computed(() => !!settings.value?.logoSha256)
const choice = ref<'default' | 'own'>('default')
watch(hasOwn, (own) => (choice.value = own ? 'own' : 'default'), { immediate: true })

const logoText = ref('')
const textOpened = ref(false)
watch(
  loaded,
  (ready) => {
    if (ready && !textOpened.value) {
      logoText.value = settings.value?.logoText ?? ''
      textOpened.value = true
    }
  },
  { immediate: true },
)
const textChanged = computed(() => textOpened.value && logoText.value.trim() !== (settings.value?.logoText ?? ''))
const textError = ref<string | null>(null)
const busy = ref(false)
const input = ref<HTMLInputElement | null>(null)

async function upload(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0]
  if (input.value) input.value.value = ''
  if (!file || !online.value) return
  busy.value = true
  try {
    await settingsApi.setLogo(await prepareLogo(file))
    notify.success('Logo saved')
    void engine.syncNow()
  } catch (e) {
    notify.error(e instanceof LogoError ? new Error(e.message) : e, 'Logo not saved')
    choice.value = hasOwn.value ? 'own' : 'default'
  } finally {
    busy.value = false
  }
}

async function useDefault() {
  if (!hasOwn.value || !online.value) return
  busy.value = true
  try {
    await settingsApi.clearLogo()
    notify.success('PGPM’s logo is back')
    void engine.syncNow()
  } catch (e) {
    notify.error(e, 'Not saved')
    choice.value = 'own'
  } finally {
    busy.value = false
  }
}

function pick(value: 'default' | 'own') {
  choice.value = value
  if (value === 'default') void useDefault()
  else if (!hasOwn.value) input.value?.click()
}

async function saveText() {
  const text = logoText.value.trim()
  if (text.length > settingsLimits.logoText || /[\u0000-\u001f\u007f\u2028\u2029]/.test(text)) {
    textError.value = `One line, at most ${settingsLimits.logoText} characters.`
    return
  }
  textError.value = null
  busy.value = true
  const s = settings.value
  try {
    await settingsApi.update({
      welcomeShown: s?.welcomeShown ?? false,
      welcomeTitle: s?.welcomeTitle ?? null,
      welcomeBody: s?.welcomeBody ?? null,
      initiativeTitle: s?.initiativeTitle ?? null,
      initiativeText: s?.initiativeText ?? null,
      logoText: text || null,
      healthTypes: s?.healthTypes ?? null,
    })
    notify.success('Second line saved')
    void engine.syncNow()
  } catch (e) {
    textError.value = e instanceof ApiError ? (e.field('logoText') ?? null) : null
    if (!textError.value) notify.error(e, 'Not saved')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section class="panel" aria-labelledby="settings-branding-title" data-testid="settings-branding">
    <div id="settings-branding-title" class="panel-header">Branding</div>
    <div class="panel-body form">
      <div class="field" role="radiogroup" aria-labelledby="logo-label">
        <span id="logo-label" class="label">Logo</span>
        <div class="choices">
          <label class="check" for="logo-default">
            <RadioButton
              :model-value="choice"
              input-id="logo-default"
              value="default"
              :disabled="busy || !online"
              @update:model-value="pick('default')"
            />
            <span>PGPM (default)</span>
          </label>
          <label class="check" for="logo-own">
            <RadioButton
              :model-value="choice"
              input-id="logo-own"
              value="own"
              :disabled="busy || !online"
              @update:model-value="pick('own')"
            />
            <span>Own logo</span>
          </label>
          <Button
            :label="hasOwn ? 'Replace image…' : 'Upload image…'"
            icon="pi pi-upload"
            size="small"
            outlined
            :loading="busy"
            :disabled="!online"
            data-testid="logo-upload"
            @click="input?.click()"
          />
          <input
            ref="input"
            type="file"
            accept="image/png,image/jpeg,image/webp"
            hidden
            data-testid="logo-input"
            @change="upload"
          />
        </div>
        <small class="muted"
          >PNG, JPEG or WebP. Scaled to fit {{ settingsLimits.logoWidth }} × {{ settingsLimits.logoHeight }} pixels
          (shown at half that); at most {{ settingsLimits.logoBytes / 1024 }} KB once prepared.</small
        >
      </div>
      <div class="field">
        <label for="logo-text">Second line</label>
        <div class="text-row">
          <InputText
            id="logo-text"
            v-model="logoText"
            :maxlength="settingsLimits.logoText"
            placeholder="Innovation Hub"
            :invalid="!!textError"
            fluid
          />
          <Button
            label="Save"
            icon="pi pi-check"
            size="small"
            :loading="busy"
            :disabled="!online || !textChanged"
            data-testid="logo-text-save"
            @click="saveText"
          />
        </div>
        <small class="muted counter">{{ logoText.trim().length }} / {{ settingsLimits.logoText }}</small>
        <small v-if="textError" class="field-error">{{ textError }}</small>
        <small class="muted">Under the logo, in one line: made smaller to fit, cut with … when still too long.</small>
      </div>
      <div class="field">
        <span class="label">Preview</span>
        <div class="previews" data-testid="branding-preview">
          <div class="preview drawer" aria-label="The drawer">
            <BrandMark />
          </div>
          <div class="preview rail" aria-label="The rail">
            <BrandMark rail />
          </div>
          <div class="preview auth" aria-label="The sign-in page">
            <BrandMark size="auth" />
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.form {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-4);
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

.choices {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--pgpm-space-4);
}

.check {
  display: inline-flex;
  align-items: center;
  gap: var(--pgpm-space-2);
}

.text-row {
  display: flex;
  gap: var(--pgpm-space-2);
  align-items: center;
  max-width: 28rem;
}

.counter {
  max-width: 28rem;
  text-align: right;
}

.previews {
  display: flex;
  flex-wrap: wrap;
  gap: var(--pgpm-space-3);
  align-items: flex-start;
}

.preview {
  display: flex;
  align-items: center;
  padding: var(--pgpm-space-2) var(--pgpm-space-4);
  border: 1px dashed var(--pgpm-border);
  border-radius: var(--p-border-radius-md);
  background: var(--pgpm-panel);
  color: var(--p-primary-color);
}

.preview.drawer {
  width: var(--pgpm-drawer-width);
  min-height: 60px;
}

.preview.rail {
  width: var(--pgpm-rail-width);
  min-height: 60px;
  justify-content: center;
  padding: var(--pgpm-space-2) 0;
}

.preview.auth {
  min-height: 80px;
}
</style>
