<script setup lang="ts">
import CoverImage from '@/components/files/CoverImage.vue'

/** An item's cover image (docs/01 §4.1) as a panel of the Overview's right column (doc 32 §3.3). */
defineProps<{ itemId: string; imageFileId: string | null; canEdit: boolean }>()
</script>

<template>
  <section class="panel" aria-labelledby="cover-title">
    <div id="cover-title" class="panel-header">Cover image</div>
    <div class="panel-body">
      <CoverImage :item-id="itemId" :image-file-id="imageFileId" :can-edit="canEdit" />
    </div>
  </section>
</template>
