import { call, client, type Schemas } from './client'

export type AppShareItem = Schemas['AppShareItem']
export type AppShareRequest = Schemas['AppShareRequest']
export type AppVersionItem = Schemas['AppVersionItem']
export type AppVersionDetail = Schemas['AppVersionDetail']

/** The query keys of an app's online parts (vue-query). */
export const appKeys = {
  all: ['apps'] as const,
  shares: (id: string) => ['apps', id, 'shares'] as const,
  versions: (id: string) => ['apps', id, 'versions'] as const,
  version: (id: string, n: number) => ['apps', id, 'versions', n] as const,
}

/**
 * Apps online (docs/25-apps.md §7): the shares with groups and single users and the owner (manage), the versions (use)
 * and a version's restore (edit). The apps themselves are synced rows, written through the outbox.
 */
export const appsApi = {
  shares: (id: string) => call(client.GET('/api/v1/apps/{id}/shares', { params: { path: { id } } })),
  setShares: (id: string, shares: AppShareRequest[]) =>
    call(client.PUT('/api/v1/apps/{id}/shares', { params: { path: { id } }, body: shares })),
  reach: (id: string) => call(client.GET('/api/v1/apps/{id}/shares/reach', { params: { path: { id } } })),
  owner: (id: string, userId: string) =>
    call(client.POST('/api/v1/apps/{id}/owner', { params: { path: { id } }, body: { userId } })),
  versions: (id: string) => call(client.GET('/api/v1/apps/{id}/versions', { params: { path: { id } } })),
  version: (id: string, n: number) =>
    call(client.GET('/api/v1/apps/{id}/versions/{n}', { params: { path: { id, n } } })),
  restore: (id: string, n: number) =>
    call(client.POST('/api/v1/apps/{id}/versions/{n}/restore', { params: { path: { id, n } } })),
}
