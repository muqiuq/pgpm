import { call, client, type Schemas } from './client'
import type { Area } from './rights'

export const shareAreas = ['Notes', 'Ideas', 'Leads', 'Projects', 'Initiatives', 'Maps', 'Apps'] as const
export type ShareKind = 'items' | 'maps' | 'apps'
export type ShareLevel = Schemas['ItemAccess']
export const levelOrder: ShareLevel[] = ['none', 'read', 'report', 'edit', 'manage']

export function shareLevels(area: Area) {
  return levelOrder.filter((level) => level !== 'report' || (area !== 'Maps' && area !== 'Apps'))
}

export function levelLabel(level: ShareLevel, app = false) {
  if (level === 'none') return 'Off'
  if (app && level === 'read') return 'Use'
  return level[0]!.toUpperCase() + level.slice(1)
}

export function sourceLabel(source: string) {
  return (
    {
      group: 'Group share',
      default: 'Default Share',
      manageAll: 'Manage All',
      configuration: 'Configuration',
      role: 'Role',
      direct: 'Direct share',
      owner: 'Owner',
      admin: 'Administrator',
    }[source] ?? ''
  )
}

/** One source of a person's access, as the Share dialog lists it: "Finance (Default Share)", "Direct share". */
export function sourceText(source: { source: string; label: string }) {
  if (['direct', 'owner', 'admin'].includes(source.source) || !source.label) return sourceLabel(source.source)
  const kind = { group: 'group', role: 'role' }[source.source] ?? sourceLabel(source.source)
  return kind ? `${source.label} (${kind})` : source.label
}

export const objectAccess = {
  audience: (kind: ShareKind, id: string, page: number, search: string) =>
    call(
      client.GET('/api/v1/sharing/{kind}/{id}/audience', {
        params: { path: { kind, id }, query: { page, pageSize: 15, search } },
      }),
    ),
  direct: (kind: ShareKind, id: string, userId: string, access: ShareLevel) =>
    call(
      client.PUT('/api/v1/sharing/{kind}/{id}/users/{userId}', {
        params: { path: { kind, id, userId } },
        body: { access },
      }),
    ),
  defaults: (id: string) => call(client.GET('/api/v1/groups/{id}/default-shares', { params: { path: { id } } })),
  /** The changed types' levels in one request: the members' devices reset once per save, not once per type (M12). */
  setDefaults: (id: string, levels: Partial<Record<Area, ShareLevel>>) =>
    call(client.PUT('/api/v1/groups/{id}/default-shares', { params: { path: { id } }, body: { levels } })),
  matrix: (axis: string, groupPage: number, columnPage: number, groupSearch: string, columnSearch: string) =>
    call(
      client.GET('/api/v1/groups/matrix', {
        params: { query: { axis, groupPage, columnPage, groupSearch, columnSearch } },
      }),
    ),
}
