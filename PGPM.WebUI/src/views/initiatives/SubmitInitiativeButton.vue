<script setup lang="ts">
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import { ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useNotify } from '@/composables/useNotify'
import { useFormsAvailableToMe } from '@/local/initiatives'
import { useSession } from '@/stores/session'
import { createRequested } from '@/views/items/createRequest'
import { firstLine, submitRoute } from './submit'

/**
 * *Submit an initiative* (doc 20 §6.3, decision #7) for everyone with *Initiatives: Create* and a form available to them
 * – nothing otherwise: in the top bar (`bar`: icon and label; `compact` on phones: the icon, named for assistive
 * technology), at the top of the *Dashboard*, on the *Initiatives* list (its *New*). With one form it opens that form's page;
 * with several a chooser lists them with the first line of their intro. `request`: this one answers `/initiatives?new=1`
 * (createRequest.ts: the installed app's shortcut) once the forms are on the device.
 */
defineOptions({ inheritAttrs: false })
const props = withDefaults(defineProps<{ bar?: boolean; compact?: boolean; request?: boolean }>(), {
  bar: false,
  compact: false,
  request: false,
})
const router = useRouter()
const session = useSession()
const notify = useNotify()
const { forms, loaded } = useFormsAvailableToMe()
const choosing = ref(false)

function start() {
  const list = forms.value
  if (list.length === 1) void router.push(submitRoute(list[0]!.form.id))
  else if (list.length) choosing.value = true
}

if (props.request) {
  watch(
    [createRequested, loaded],
    ([type, ready]) => {
      if (type !== 'initiative' || !ready) return
      createRequested.value = null
      if (forms.value.length) start()
      else
        notify.info(
          'You can’t submit initiatives',
          session.isAdmin || session.allows(['Initiatives', 'Create'])
            ? 'No form is offered to you yet.'
            : 'Your rights don’t include it.',
        )
    },
    { immediate: true },
  )
}

defineExpose({ start })
</script>

<template>
  <template v-if="forms.length">
    <Button
      v-if="compact"
      v-tooltip.bottom="'Submit an initiative'"
      v-bind="$attrs"
      icon="pi pi-send"
      text
      rounded
      severity="secondary"
      aria-label="Submit an initiative"
      @click="start"
    />
    <Button
      v-else
      v-bind="$attrs"
      label="Submit an initiative"
      icon="pi pi-send"
      size="small"
      :outlined="bar"
      @click="start"
    />
    <Dialog
      v-model:visible="choosing"
      modal
      dismissable-mask
      header="Submit an initiative"
      :style="{ width: 'min(34rem, 94vw)' }"
      data-testid="initiative-chooser"
    >
      <p class="lead">Which form fits what you want to propose?</p>
      <ul class="forms">
        <li v-for="f in forms" :key="f.form.id">
          <RouterLink :to="submitRoute(f.form.id)" class="form" @click="choosing = false">
            <span class="name">{{ f.form.name }}</span>
            <span v-if="firstLine(f.form.intro)" class="intro">{{ ' ' }}{{ firstLine(f.form.intro) }}</span>
          </RouterLink>
        </li>
      </ul>
    </Dialog>
  </template>
</template>

<style scoped>
.lead {
  margin: 0 0 var(--pgpm-space-3);
}

.forms {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-2);
  margin: 0;
  padding: 0;
  list-style: none;
}

.form {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-1);
  padding: var(--pgpm-space-2) var(--pgpm-space-3);
  border: 1px solid var(--pgpm-border);
  border-radius: var(--p-border-radius-md);
  color: var(--pgpm-text);
}

.form:hover,
.form:focus-visible {
  background: var(--p-content-hover-background);
  text-decoration: none;
}

.name {
  font-weight: 600;
  color: var(--p-primary-color);
}

.intro {
  color: var(--pgpm-muted);
  font-size: 0.9286rem;
}
</style>
