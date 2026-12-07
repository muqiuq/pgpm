<script setup lang="ts">
import { computed } from 'vue'
import { itemRoute } from '@/domain/itemTypes'
import { commentsOf, mayComment, PANEL_COMMENTS } from '@/local/comments'
import { localDb } from '@/local/db'
import type { CommentRow, ItemRow, Stored } from '@/local/rows'
import { useLive } from '@/local/useLive'
import CommentComposer from './CommentComposer.vue'
import CommentView from './CommentView.vue'

/**
 * The Overview's comments (doc 32 §4.1), below *Details*: the composer for whoever may comment, the three newest, and *All*
 * to the Comments tab. The count is of what the device holds – the comments the user is cleared for (§4.2 #2).
 */
const props = defineProps<{ item: Stored<ItemRow> }>()
const comments = useLive(
  () => commentsOf(localDb(), props.item.id),
  [] as Stored<CommentRow>[],
  () => props.item.id,
)
const all = computed(() => comments.value.value)
const newest = computed(() => [...all.value].reverse().slice(0, PANEL_COMMENTS))
const canWrite = computed(() => mayComment(props.item.access) && !props.item.deleted)
</script>

<template>
  <section class="panel" aria-labelledby="comments-title" data-testid="comments-panel">
    <div class="panel-header with-action">
      <span id="comments-title">Comments ({{ all.length }})</span>
      <RouterLink v-if="all.length" :to="itemRoute(item, 'comments')" class="all">All →</RouterLink>
    </div>
    <div class="panel-body">
      <CommentComposer v-if="canWrite" :item-id="item.id" compact />
      <CommentView v-for="c in newest" :key="c.id" :comment="c" :access="item.access" clamp />
      <p v-if="!all.length && !canWrite" class="muted">No comments yet.</p>
    </div>
  </section>
</template>

<style scoped>
.with-action {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.panel-body {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-2);
}

.all {
  font-weight: normal;
}
</style>
