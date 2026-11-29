<script setup lang="ts">
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import StatusBadge from '@/components/items/StatusBadge.vue'
import { itemRoute } from '@/domain/itemTypes'
import { localDb } from '@/local/db'
import { useFormsAvailableToMe } from '@/local/initiatives'
import { itemKey, type ItemRow, type StatusRow } from '@/local/rows'
import { initiativeBoxOf, useAppSettings } from '@/local/settings'
import { useLive } from '@/local/useLive'
import { useSession } from '@/stores/session'
import { firstLine, submitRoute } from '@/views/initiatives/submit'
import { myInitiatives } from './dashboard'

/**
 * The Dashboard's initiative box (doc 21 §2.5): for those who may submit and have a form – the rule of *Submit an
 * initiative* (`useFormsAvailableToMe`) – or have initiatives of their own. Its heading and text an admin may set
 * (*Administration → Settings*). One form: a large button to it; several: a tile per form (name, the intro's first line),
 * from five on four tiles and *All forms…*. Below, *Your initiatives*: the newest three with their status, and *All*.
 */
const router = useRouter()
const session = useSession()
const { forms } = useFormsAvailableToMe()
const { settings } = useAppSettings()
const box = computed(() => initiativeBoxOf(settings.value))

const mine = useLive(
  async () => {
    const userId = session.user?.id ?? null
    if (!userId) return { items: [] as ItemRow[], statuses: new Map<string, StatusRow>() }
    const db = localDb()
    const own = (await db.synced('items').where('ownerUserId').equals(userId).toArray()) as unknown as ItemRow[]
    const items = myInitiatives(own, userId)
    const ids = [...new Set(items.map((i) => i.statusId).filter((s): s is string => !!s))]
    const statuses = ((await db.synced('statuses').bulkGet(ids)) as (StatusRow | undefined)[]).filter(
      (s): s is StatusRow => !!s,
    )
    return { items, statuses: new Map(statuses.map((s) => [s.id, s])) }
  },
  { items: [] as ItemRow[], statuses: new Map<string, StatusRow>() },
  () => session.user?.id ?? '',
)

const tileLimit = 4
const tiles = computed(() => (forms.value.length > tileLimit ? forms.value.slice(0, tileLimit) : forms.value))
const more = computed(() => forms.value.length > tileLimit)
const choosing = ref(false)
const shown = computed(() => forms.value.length > 0 || mine.value.value.items.length > 0)

function submitOnly() {
  const only = forms.value[0]
  if (only) void router.push(submitRoute(only.form.id))
}
</script>

<template>
  <section
    v-if="shown"
    class="panel initiative-box"
    aria-labelledby="initiative-box-title"
    data-testid="initiative-box"
  >
    <div class="intro">
      <i class="pi pi-send big" aria-hidden="true" />
      <div>
        <h2 id="initiative-box-title" class="heading">{{ box.title }}</h2>
        <p class="text">{{ box.text }}</p>
      </div>
    </div>
    <div v-if="forms.length === 1" class="one">
      <Button
        label="Submit an initiative"
        icon="pi pi-send"
        size="large"
        data-testid="submit-initiative-dashboard"
        @click="submitOnly"
      />
      <span v-if="firstLine(forms[0]!.form.intro)" class="muted">{{ firstLine(forms[0]!.form.intro) }}</span>
    </div>
    <ul v-else-if="forms.length" class="tiles" data-testid="initiative-forms">
      <li v-for="f in tiles" :key="f.form.id">
        <RouterLink :to="submitRoute(f.form.id)" class="tile">
          <span class="name">{{ f.form.name }} <i class="pi pi-arrow-right" aria-hidden="true" /></span>
          <span v-if="firstLine(f.form.intro)" class="tile-intro">{{ firstLine(f.form.intro) }}</span>
        </RouterLink>
      </li>
      <li v-if="more">
        <button type="button" class="tile all" @click="choosing = true">
          <span class="name"
            >All forms… <span class="muted">({{ forms.length }})</span></span
          >
        </button>
      </li>
    </ul>
    <div v-if="mine.value.value.items.length" class="mine" data-testid="my-initiatives">
      <span class="muted label">Your initiatives:</span>
      <span v-for="item in mine.value.value.items" :key="item.id" class="own">
        <RouterLink :to="itemRoute(item)"
          ><span class="mono">{{ itemKey(item) }}</span> {{ item.title }}</RouterLink
        >
        <StatusBadge :status="item.statusId ? (mine.value.value.statuses.get(item.statusId) ?? null) : null" />
      </span>
      <RouterLink :to="{ name: 'initiatives' }" class="all-link"
        >All <i class="pi pi-arrow-right" aria-hidden="true"
      /></RouterLink>
    </div>
    <Dialog
      v-model:visible="choosing"
      modal
      dismissable-mask
      header="Submit an initiative"
      :style="{ width: 'min(34rem, 94vw)' }"
    >
      <ul class="chooser">
        <li v-for="f in forms" :key="f.form.id">
          <RouterLink :to="submitRoute(f.form.id)" class="tile" @click="choosing = false">
            <span class="name">{{ f.form.name }}</span>
            <span v-if="firstLine(f.form.intro)" class="tile-intro">{{ firstLine(f.form.intro) }}</span>
          </RouterLink>
        </li>
      </ul>
    </Dialog>
  </section>
</template>

<style scoped>
.initiative-box {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-4);
  padding: var(--pgpm-space-6);
  background: linear-gradient(
    135deg,
    color-mix(in srgb, var(--p-primary-color) 9%, var(--pgpm-panel)),
    var(--pgpm-panel) 70%
  );
}

.intro {
  display: flex;
  align-items: flex-start;
  gap: var(--pgpm-space-4);
}

.big {
  font-size: 1.6rem;
  color: var(--p-primary-color);
  margin-top: 0.2rem;
}

.heading {
  margin: 0;
  font-size: 1.43rem;
  font-weight: 600;
}

.text {
  margin: var(--pgpm-space-1) 0 0;
  color: var(--pgpm-muted);
  white-space: pre-line;
}

.one {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-3);
  flex-wrap: wrap;
}

.tiles,
.chooser {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr));
  gap: var(--pgpm-space-3);
}

.chooser {
  grid-template-columns: 1fr;
}

.tile {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-1);
  height: 100%;
  width: 100%;
  padding: var(--pgpm-space-3);
  border: 1px solid var(--pgpm-border);
  border-radius: var(--p-border-radius-md);
  background: var(--pgpm-panel);
  color: var(--pgpm-text);
  text-align: left;
  font: inherit;
  cursor: pointer;
}

.tile:hover,
.tile:focus-visible {
  border-color: var(--p-primary-color);
  text-decoration: none;
}

.name {
  font-weight: 600;
  color: var(--p-primary-color);
}

.tile-intro {
  color: var(--pgpm-muted);
  font-size: 0.9286rem;
}

.mine {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--pgpm-space-2) var(--pgpm-space-4);
}

.own {
  display: inline-flex;
  align-items: center;
  gap: var(--pgpm-space-2);
  min-width: 0;
}

.all-link {
  margin-left: auto;
}

@media (max-width: 599px) {
  .initiative-box {
    padding: var(--pgpm-space-4);
  }
}
</style>
