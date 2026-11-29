<script setup lang="ts">
import { useSession } from '@/stores/session'

/**
 * The credits under the drawer and on the sign-in page (doc 21 §3.5): the version, the repository and who made PGPM –
 * fixed, not configurable (decision #10). Both links open a new tab, without a referrer.
 */
const session = useSession()

const repositoryUrl = 'https://github.com/muqiuq/pgpm'
const authorUrl = 'https://uisa.ch'
</script>

<template>
  <div class="credits" data-testid="credits">
    <div>
      <span class="muted">PGPM {{ session.info?.version ?? '' }}</span>
      <span class="muted" aria-hidden="true"> · </span>
      <a :href="repositoryUrl" target="_blank" rel="noopener noreferrer" data-testid="credits-repository"
        >GitHub <i class="pi pi-external-link" aria-hidden="true" /><span class="sr-only">
          (opens in a new tab)</span
        ></a
      >
    </div>
    <div class="muted">
      Created by
      <a :href="authorUrl" target="_blank" rel="noopener noreferrer" data-testid="credits-author"
        >Philipp Albrecht <i class="pi pi-external-link" aria-hidden="true" /><span class="sr-only">
          (opens in a new tab)</span
        ></a
      >
    </div>
  </div>
</template>

<style scoped>
.credits {
  display: flex;
  flex-direction: column;
  gap: 2px;
  line-height: 1.4;
}

.credits a {
  white-space: nowrap;
}

.credits i {
  font-size: 0.7em;
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
}
</style>
