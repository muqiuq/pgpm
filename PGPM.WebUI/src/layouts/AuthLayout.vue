<script setup lang="ts">
import AppCredits from '@/components/AppCredits.vue'
import BrandMark from '@/components/BrandMark.vue'

/**
 * The sign-in screens (PNMTD, with GGITSV's Microsoft button): a centred card with the brand – the own logo and second
 * line an admin set, before the sign-in too (doc 21 §3.4) –, the credits under it.
 */
</script>

<template>
  <div class="auth-layout">
    <main class="auth-card panel">
      <header class="brand">
        <BrandMark size="auth" />
      </header>
      <slot />
    </main>
    <footer><AppCredits /></footer>
  </div>
</template>

<style scoped>
.auth-layout {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--pgpm-space-4);
  padding: var(--pgpm-space-4);
}

.auth-card {
  width: 100%;
  max-width: 400px;
  padding: var(--pgpm-space-6);
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-4);
}

.brand {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-3);
  color: var(--p-primary-color);
}

footer {
  font-size: 0.857rem;
  text-align: center;
}

@media (max-width: 599px) {
  .auth-card {
    padding: var(--pgpm-space-4);
    border: none;
    background: transparent;
  }
}
</style>
