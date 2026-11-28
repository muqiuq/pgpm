<script setup lang="ts">
/**
 * The line every search for persons shows while offline (docs/18 §3.6): the pickers (above their results, as soon as they
 * open), the Persons page and the global search. Only the persons on the device can be found then.
 */
defineProps<{ id?: string }>()
</script>

<template>
  <div :id="id" class="offline-persons" data-testid="offline-persons">
    <i class="pi pi-exclamation-triangle" aria-hidden="true" />
    <span
      ><strong>Offline:</strong> only people already on this device can be picked. The whole directory is searchable
      when you're online.</span
    >
  </div>
</template>

<style scoped>
.offline-persons {
  display: flex;
  align-items: flex-start;
  gap: var(--pgpm-space-2);
  padding: var(--pgpm-space-2) var(--pgpm-space-3);
  color: var(--pgpm-warn);
  background: var(--pgpm-warn-soft);
  border-radius: var(--p-border-radius-sm);
  font-size: 0.857rem;
  line-height: 1.4;
}

.offline-persons .pi {
  margin-top: 0.15em;
}
</style>
