<script setup lang="ts">
import Button from 'primevue/button'
import Tag from 'primevue/tag'
import { computed, ref, watch } from 'vue'
import type { ShareSpec } from '@/api/sync'
import PageHeader from '@/components/PageHeader.vue'
import ShareEditor from '@/components/share/ShareEditor.vue'
import { useNotify } from '@/composables/useNotify'
import { useGroups } from '@/local/lookups'
import { saveDefaultSharing, useSharingSettings } from '@/local/sharing'
import { useSession } from '@/stores/session'
import PasswordForm from './PasswordForm.vue'

/**
 * The own account (PNMTD): who you are, how you sign in, your password. The person the directory knows you as comes
 * with the Persons page (phase 3). *Default sharing* (docs/12 §3.3): the groups new items and maps are shared with,
 * preselected in every create dialog (a template's default shares come first); a personal setting on the device,
 * offline too.
 */
const session = useSession()
const notify = useNotify()
const groups = useGroups()
const settings = useSharingSettings()

const sharing = ref<ShareSpec[]>([])
const saving = ref(false)
const same = (a: readonly ShareSpec[], b: readonly ShareSpec[]) => JSON.stringify(a) === JSON.stringify(b)
// The saved setting arrives late (the live query) and changes on other devices: taken over unless edited here.
watch(
  settings.personal,
  (next, before) => {
    if (!before || same(sharing.value, before)) sharing.value = next.map((s) => ({ ...s }))
  },
  { immediate: true },
)
const changed = computed(() => !same(sharing.value, settings.personal.value))
const preselected = computed(() =>
  groups.value.filter((g) => g.preselectForNewItems && session.groupIds.includes(g.id)).map((g) => g.name),
)

async function save() {
  saving.value = true
  try {
    await saveDefaultSharing(sharing.value)
    notify.success('Default sharing saved')
  } catch (e) {
    notify.error(e, 'Default sharing not saved')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="page">
    <PageHeader title="Account" />
    <div class="two-columns">
      <section class="panel" aria-labelledby="profile-title">
        <div id="profile-title" class="panel-header">Profile</div>
        <dl class="panel-body facts">
          <dt>Username</dt>
          <dd class="mono">{{ session.user?.username }}</dd>
          <dt>Name</dt>
          <dd>{{ session.user?.displayName }}</dd>
          <dt>E-mail</dt>
          <dd>{{ session.user?.email ?? '–' }}</dd>
          <dt>Access</dt>
          <dd>
            <Tag v-if="session.isAdmin" value="Admin" severity="info" />
            <RouterLink v-else :to="{ name: 'security', hash: '#access-title' }">Your groups and rights ›</RouterLink>
          </dd>
          <dt>Signed in with</dt>
          <dd>
            {{ session.times?.authMethod === 'Microsoft' ? 'Microsoft' : 'Password' }}
            <span v-if="session.user?.hasMicrosoftAccount && session.times?.authMethod !== 'Microsoft'" class="muted">
              · Microsoft account linked</span
            >
          </dd>
          <dt>Two-factor</dt>
          <dd>
            <span v-if="session.user?.isTotpEnabled" class="on"><i class="pi pi-shield" /> On</span>
            <span v-else-if="!session.user?.hasPassword" class="muted">Microsoft's</span>
            <span v-else class="muted">Off</span>
            · <RouterLink :to="{ name: 'security' }">Security</RouterLink>
          </dd>
        </dl>
      </section>
      <section class="panel" aria-labelledby="password-title">
        <div id="password-title" class="panel-header">Change password</div>
        <div class="panel-body narrow">
          <PasswordForm v-if="session.user?.hasPassword" />
          <p v-else class="text muted">You sign in with Microsoft: there is no PGPM password to change.</p>
        </div>
      </section>
      <section class="panel" aria-labelledby="sharing-title" data-testid="default-sharing">
        <div id="sharing-title" class="panel-header">Default sharing</div>
        <div class="panel-body form">
          <p class="text muted">
            New notes, ideas, leads, projects and maps are shared with these groups; the create dialog shows them and
            you can change them there. A template’s default sharing comes first.
          </p>
          <ShareEditor v-model="sharing" :groups="groups" id-prefix="default-share" />
          <small class="field-hint">
            <template v-if="sharing.length">Saved on this device and synced to your others.</template>
            <template v-else-if="preselected.length"
              >Without groups here: {{ preselected.join(', ') }} at Edit, as an administrator preselected
              them.</template
            >
            <template v-else>Without groups here, only you and admins see what you create.</template>
          </small>
          <div class="form-actions">
            <Button label="Save" icon="pi pi-check" size="small" :loading="saving" :disabled="!changed" @click="save" />
          </div>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.on {
  color: var(--pgpm-ok);
}

.narrow {
  max-width: 420px;
}

.text {
  margin: 0;
}
</style>
