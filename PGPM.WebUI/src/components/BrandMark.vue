<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { appApi } from '@/api/app'
import LogoMark from '@/components/LogoMark.vue'
import { refreshBranding, useBranding } from '@/local/branding'
import { useSession } from '@/stores/session'
import { fitBrandText, measureBrandText } from './brandFit'

/**
 * The brand in the drawer's corner and on the sign-in page (doc 21 §3.3): the PGPM mark and wordmark, or an own logo –
 * contained in the room it gets, never enlarged –, and under it the second line, fitted to one line (12 to 10 px, then an
 * ellipsis with the whole text in a tooltip). In the rail (`rail`) the logo alone, 40 × 40 px. Settings from the sync,
 * before the sign-in from `/api/v1/info` (local/branding.ts).
 */
const props = withDefaults(defineProps<{ rail?: boolean; size?: 'drawer' | 'auth' }>(), { rail: false, size: 'drawer' })
const session = useSession()
const branding = useBranding(() => session.user !== null)
// Signed out (the sign-in page), the branding comes from /api/v1/info – asked afresh: the session's answer may be from
// before an admin changed it, and would undo what the synced row put into the cache.
onMounted(() => {
  if (session.user === null) {
    void appApi
      .info()
      .then((info) => refreshBranding(info.branding))
      .catch(() => undefined)
  }
})

/** The room the second line has: the drawer's width less its padding (200 px), 1.5 times that on the sign-in page. */
const textWidth = computed(() => (props.size === 'auth' ? 300 : 200))
const fit = computed(() =>
  branding.value.text ? fitBrandText(branding.value.text, textWidth.value, measureBrandText) : null,
)
const scale = computed(() => (props.size === 'auth' ? 1.5 : 1))
defineExpose({ name: computed(() => branding.value.text ?? 'PGPM') })
</script>

<template>
  <span
    class="brand-mark"
    :class="[`bm-${size}`, { 'bm-rail': rail, 'bm-own': !!branding.logoUrl, 'bm-lines': !!branding.text && !rail }]"
  >
    <span class="first">
      <img
        v-if="branding.logoUrl"
        :src="branding.logoUrl"
        alt="Logo"
        class="logo"
        :class="{ 'in-rail': rail }"
        data-testid="brand-logo"
      />
      <template v-else>
        <LogoMark :size="size === 'auth' ? 32 : 24" />
        <span v-if="!rail" class="wordmark">PGPM</span>
      </template>
    </span>
    <span
      v-if="branding.text && !rail && fit"
      v-tooltip.bottom="fit.ellipsis ? branding.text : undefined"
      class="second ellipsis"
      :style="{ fontSize: `${fit.size * scale}px` }"
      data-testid="brand-text"
      >{{ branding.text }}</span
    >
  </span>
</template>

<style scoped>
.brand-mark {
  display: inline-flex;
  flex-direction: column;
  justify-content: center;
  gap: 2px;
  min-width: 0;
  max-width: 100%;
}

.first {
  display: inline-flex;
  align-items: center;
  gap: var(--pgpm-space-2);
  min-width: 0;
}

.wordmark {
  font-size: 1.2rem;
  font-weight: 500;
  letter-spacing: 0.06em;
}

.bm-auth .wordmark {
  font-size: 1.5rem;
  line-height: 1.1;
}

.logo {
  display: block;
  max-width: 200px;
  max-height: 36px;
  object-fit: contain;
  object-position: left center;
}

.bm-lines .logo {
  max-height: 30px;
}

.bm-auth .logo {
  max-width: 300px;
  max-height: 54px;
}

.bm-auth.bm-lines .logo {
  max-height: 45px;
}

.logo.in-rail {
  max-width: 40px;
  max-height: 40px;
  object-position: center;
}

.second {
  display: block;
  max-width: 200px;
  font-weight: 500;
  line-height: 1.2;
  color: var(--pgpm-text);
}

.bm-auth .second {
  max-width: 300px;
}
</style>
