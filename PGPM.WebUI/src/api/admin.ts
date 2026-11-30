import { call, client, type Schemas } from './client'
import type { Area, Level } from './rights'
import type { ListQuery } from '@/composables/useServerTable'

export type UserItem = Schemas['UserItem']
export type CreatedUser = Schemas['CreatedUser']
export type TemporaryPassword = Schemas['TemporaryPassword']
export type GroupItem = Schemas['GroupItem']
export type GroupDetail = Schemas['GroupDetail']
/** An item a group is shared with (doc 24 §7): key, title, status, the group's access. */
export type GroupShareItem = Schemas['GroupShareItem']
export type GroupCandidate = Schemas['GroupCandidate']
export type GroupMembersResolved = Schemas['GroupMembersResolved']
export type AuditEntryItem = Schemas['AuditEntryItem']
export type AuditEventInfo = Schemas['AuditEventInfo']
export type AuditQuery = ListQuery & {
  event?: string
  prefix?: string
  actor?: Schemas['AuditActor']
  outcome?: Schemas['AuditOutcome']
  userId?: string
  subjectId?: string
  from?: string
  to?: string
}
export type Rights = Partial<Record<Area, Level>>

/** The query keys of the online-only admin lists (vue-query). */
export const adminKeys = {
  users: ['users'] as const,
  groups: ['groups'] as const,
  rights: ['rights'] as const,
  audit: ['audit'] as const,
}

const id = (value: string) => ({ params: { path: { id: value } } })

/** Users, groups and rights (admins only) and the audit log (Audit log: View), docs/03 §4.5. */
export const adminApi = {
  users: {
    list: (query: ListQuery & { groupId?: string }) => call(client.GET('/api/v1/users', { params: { query } })),
    get: (userId: string) => call(client.GET('/api/v1/users/{id}', id(userId))),
    access: (userId: string) => call(client.GET('/api/v1/users/{id}/access', id(userId))),
    create: (body: {
      username: string
      displayName?: string | null
      email?: string | null
      isAdmin: boolean
      groupIds: string[]
    }) => call(client.POST('/api/v1/users', { body })),
    update: (
      userId: string,
      body: { displayName: string; email?: string | null; isAdmin?: boolean; isActive: boolean; groupIds?: string[] },
    ) => call(client.PUT('/api/v1/users/{id}', { ...id(userId), body })),
    remove: (userId: string) => call(client.DELETE('/api/v1/users/{id}', id(userId))),
    resetPassword: (userId: string) => call(client.POST('/api/v1/users/{id}/reset-password', id(userId))),
    resetTotp: (userId: string) => call(client.POST('/api/v1/users/{id}/reset-totp', id(userId))),
    unlock: (userId: string) => call(client.POST('/api/v1/users/{id}/unlock', id(userId))),
    linkMicrosoft: (userId: string, objectId: string, tenantId: string | null) =>
      call(client.PUT('/api/v1/users/{id}/microsoft-account', { ...id(userId), body: { objectId, tenantId } })),
    unlinkMicrosoft: (userId: string) => call(client.DELETE('/api/v1/users/{id}/microsoft-account', id(userId))),
  },
  groups: {
    /** A page: search name, description, Entra app role; sort name, members, created, clearance (docs/12 §3.4, docs/14). */
    list: (query: ListQuery) => call(client.GET('/api/v1/groups', { params: { query } })),
    get: (groupId: string) => call(client.GET('/api/v1/groups/{id}', id(groupId))),
    create: (body: {
      name: string
      description?: string | null
      entraAppRole?: string | null
      preselectForNewItems?: boolean
      /** The confidentiality level its members are cleared for (docs/14 §2.2), 1–3. */
      clearance?: number
      rights: Rights
    }) => call(client.POST('/api/v1/groups', { body: body as Schemas['GroupRequest'] })),
    update: (
      groupId: string,
      body: {
        name: string
        description?: string | null
        entraAppRole?: string | null
        preselectForNewItems?: boolean
        clearance?: number
        rights?: Rights
      },
    ) => call(client.PUT('/api/v1/groups/{id}', { ...id(groupId), body: body as Schemas['GroupRequest'] })),
    rights: (groupId: string, rights: Rights) =>
      call(
        client.PUT('/api/v1/groups/{id}/rights', { ...id(groupId), body: { rights } as Schemas['GroupRightsRequest'] }),
      ),
    members: (groupId: string, userIds: string[]) =>
      call(client.PUT('/api/v1/groups/{id}/members', { ...id(groupId), body: { userIds } })),
    /** Several members at once; members already stay. */
    addMembers: (groupId: string, userIds: string[]) =>
      call(client.POST('/api/v1/groups/{id}/members', { ...id(groupId), body: { userIds } })),
    removeMember: (groupId: string, userId: string) =>
      call(client.DELETE('/api/v1/groups/{id}/members/{userId}', { params: { path: { id: groupId, userId } } })),
    /** The users pasted usernames or e-mail addresses name, and the lines that name nobody. */
    resolveMembers: (groupId: string, text: string) =>
      call(client.POST('/api/v1/groups/{id}/members/resolve', { ...id(groupId), body: { text } })),
    remove: (groupId: string) => call(client.DELETE('/api/v1/groups/{id}', id(groupId))),
    /**
     * The live items of a type (default projects) the group is shared with, with its access (doc 24 §7): search the key's
     * number or the title; sort key (default), title, access, updated.
     */
    items: (groupId: string, query: ListQuery & { type?: GroupShareItem['type'] }) =>
      call(client.GET('/api/v1/groups/{id}/items', { params: { path: { id: groupId }, query } })),
  },
  audit: {
    list: (query: AuditQuery) => call(client.GET('/api/v1/audit', { params: { query } })),
    events: () => call(client.GET('/api/v1/audit/events')),
  },
}
