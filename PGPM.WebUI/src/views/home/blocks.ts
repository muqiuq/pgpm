import type { Component } from 'vue'
import DueSoonBlock from './DueSoonBlock.vue'
import MyItemsBlock from './MyItemsBlock.vue'
import MyTasksBlock from './MyTasksBlock.vue'
import RecentChangesBlock from './RecentChangesBlock.vue'
import RecentReportsBlock from './RecentReportsBlock.vue'
import RequestsForMeBlock from './RequestsForMeBlock.vue'
import RequestsISentBlock from './RequestsISentBlock.vue'
import ReviewReportsBlock from './ReviewReportsBlock.vue'

/**
 * The blocks of the *Dashboard* (doc 15 §2.4, doc 21 §2.3), shown in their `order`: P8's *Requests for me* (10),
 * *Reports to review* (12, doc 21 §4.6), *Due soon* (15, §2.6), P7's *Recent reports* (20), *Recent changes* (25, doc 31:
 * online, with *Recent changes: View*), *My items* (30), P8's *Requests I sent* (40). From 1200 px on,
 * two `half` blocks sit side by side; a `full` one takes the whole width. A later package adds its entry here (see
 * dashboard.ts for what a block is and the other plug-in points).
 */
export interface DashboardBlock {
  key: string
  order: number
  width: 'half' | 'full'
  component: Component
}

export const dashboardBlocks: DashboardBlock[] = [
  { key: 'requests-for-me', order: 10, width: 'half', component: RequestsForMeBlock },
  { key: 'reports-to-review', order: 12, width: 'half', component: ReviewReportsBlock },
  // doc 32 §7.1: the open tasks assigned to me.
  { key: 'my-tasks', order: 14, width: 'half', component: MyTasksBlock },
  { key: 'due-soon', order: 15, width: 'half', component: DueSoonBlock },
  { key: 'recent-reports', order: 20, width: 'half', component: RecentReportsBlock },
  { key: 'recent-changes', order: 25, width: 'full', component: RecentChangesBlock },
  { key: 'my-items', order: 30, width: 'full', component: MyItemsBlock },
  { key: 'requests-i-sent', order: 40, width: 'full', component: RequestsISentBlock },
]

/** The blocks in their order. */
export function orderedBlocks(blocks: readonly DashboardBlock[] = dashboardBlocks): DashboardBlock[] {
  return [...blocks].sort((a, b) => a.order - b.order || a.key.localeCompare(b.key))
}
