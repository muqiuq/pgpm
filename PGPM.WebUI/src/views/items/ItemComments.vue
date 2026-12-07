<script setup lang="ts">
import Button from 'primevue/button'
import { computed, nextTick, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import CommentComposer from '@/components/comments/CommentComposer.vue'
import CommentView from '@/components/comments/CommentView.vue'
import EmptyState from '@/components/EmptyState.vue'
import { commentsOf, mayComment, TAB_COMMENTS } from '@/local/comments'
import { localDb } from '@/local/db'
import type { CommentRow, ItemRow, Stored } from '@/local/rows'
import { useLive } from '@/local/useLive'

/**
 * An item's *Comments* tab (doc 32 §4.1): every comment the user is cleared for, oldest first like a conversation, the
 * composer below. A long thread shows its newest 50 with *Show earlier* (doc 35 §8). `?comment=<id>` scrolls to one and
 * highlights it (links from the History and Recent changes).
 */
const props = defineProps<{ item: Stored<ItemRow> }>()
const route = useRoute()
const comments = useLive(
  () => commentsOf(localDb(), props.item.id),
  [] as Stored<CommentRow>[],
  () => props.item.id,
)
const showAll = ref(false)
const wanted = computed(() => (typeof route.query.comment === 'string' ? route.query.comment : null))
const shown = computed(() => {
  const all = comments.value.value
  if (showAll.value || all.length <= TAB_COMMENTS) return all
  const index = wanted.value ? all.findIndex((c) => c.id === wanted.value) : -1
  return index >= 0 && index < all.length - TAB_COMMENTS ? all.slice(index) : all.slice(-TAB_COMMENTS)
})
const earlier = computed(() => comments.value.value.length - shown.value.length)
const canWrite = computed(() => mayComment(props.item.access) && !props.item.deleted)

watch(
  () => [wanted.value, comments.value.value.length] as const,
  async ([id]) => {
    if (!id) return
    await nextTick()
    document.querySelector(`[data-comment="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'center' })
  },
  { immediate: true },
)
</script>

<template>
  <section class="comments" aria-label="Comments" data-testid="item-comments">
    <Button
      v-if="earlier > 0"
      :label="`Show earlier (${earlier})`"
      size="small"
      text
      class="earlier"
      @click="showAll = true"
    />
    <EmptyState v-if="!comments.value.value.length" icon="pi pi-comments" title="No comments yet." />
    <CommentView v-for="c in shown" :key="c.id" :comment="c" :access="item.access" :highlighted="c.id === wanted" />
    <CommentComposer v-if="canWrite" :item-id="item.id" class="composer" />
  </section>
</template>

<style scoped>
.comments {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-2);
  max-width: 48rem;
}

.earlier {
  align-self: flex-start;
}

.composer {
  margin-top: var(--pgpm-space-3);
}
</style>
