import type { Component } from 'vue'
import MyItemsBlock from './MyItemsBlock.vue'
import RecentReportsBlock from './RecentReportsBlock.vue'
import RequestsForMeBlock from './RequestsForMeBlock.vue'
import RequestsISentBlock from './RequestsISentBlock.vue'

/**
 * The blocks of *My work* (doc 15 §2.4), shown in their `order`: P8's *Requests for me* (10), *My items* (20), P7's
 * *Recent reports* (30), P8's *Requests I sent* (40). A later package adds its entry here (see myWork.ts for what a
 * block is and the other plug-in points).
 */
export interface MyWorkBlock {
  key: string
  order: number
  component: Component
}

export const myWorkBlocks: MyWorkBlock[] = [
  { key: 'requests-for-me', order: 10, component: RequestsForMeBlock },
  { key: 'my-items', order: 20, component: MyItemsBlock },
  { key: 'recent-reports', order: 30, component: RecentReportsBlock },
  { key: 'requests-i-sent', order: 40, component: RequestsISentBlock },
]

/** The blocks in their order. */
export function orderedBlocks(blocks: readonly MyWorkBlock[] = myWorkBlocks): MyWorkBlock[] {
  return [...blocks].sort((a, b) => a.order - b.order || a.key.localeCompare(b.key))
}
