import { call, client, type Schemas } from './client'

/**
 * Recent changes (doc 31): which of the items and maps the user can read others changed in the last 14 days, one line per
 * object, newest first – who and when, never what. Online only; needs *Recent changes: View*. `operation`: the newest
 * operation of an item, for its History (with *History: View*).
 */
export type RecentChange = Schemas['RecentChange']
export type RecentObject = Schemas['RecentObject']
export type RecentChangesPage = Schemas['RecentChangesPage']

/** The most lines the server gives (the block expanded). */
export const recentChangesMax = 20

export const recentChangesApi = {
  list: (take: number = recentChangesMax) =>
    call(client.GET('/api/v1/recent-changes', { params: { query: { take } } })),
}
