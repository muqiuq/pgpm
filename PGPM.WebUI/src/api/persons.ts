import type { ListQuery } from '@/composables/useServerTable'
import type { PersonRow } from '@/local/rows'
import { call, client } from './client'

/** The directory's filters (docs/18 §5): none set, every person. */
export interface PersonQuery extends ListQuery {
  source?: 'microsoft' | 'manual'
  /** true: active persons only, false: inactive ones only. */
  active?: boolean
  userType?: 'Member' | 'Guest'
  department?: string
  /** Only the persons of active users (the owner transfer). */
  users?: boolean
}

/** A page of the directory: rows as the pull delivers them (they can be stored on the device as they are). */
export interface PersonPage {
  items: PersonRow[]
  page: number
  pageSize: number
  totalCount: number
}

/** `POST /api/v1/persons/reconcile` (docs/18 §5). */
export interface ReconcileRequest {
  have?: string[]
  need?: string[]
  needUsers?: string[]
}

export interface ReconcileAnswer {
  /** Of `have`: no longer the user's to have on the device. */
  gone: string[]
  /** Of `need` and `needUsers`: the persons the user may have, as the pull delivers them. */
  rows: PersonRow[]
}

export const personKeys = {
  directory: ['persons', 'directory'] as const,
  person: (id: string) => ['persons', 'person', id] as const,
  departments: ['persons', 'departments'] as const,
}

/** The pickers' search (doc 22 §5): at least this many characters … */
export const SEARCH_MIN_LENGTH = 2

/** … and at most this many persons, without paging. */
export const SEARCH_MAX = 30

/**
 * The directory online (docs/18 §3.2, §5; doc 22). For every signed-in user: the search behind the pickers' *From the
 * directory* and the owner transfer (`search`), and the reconcile that keeps the device's persons to those of the user's
 * data (local/persons.ts). With *Persons: View*: the Persons page's list (at most 50 persons a page) and departments, and
 * a person by id.
 */
export const personsApi = {
  /** Active persons whose name, e-mail, job title, department or company has every word; `users`: those of active users. */
  search: async (text: string, options: { users?: boolean } = {}): Promise<PersonRow[]> =>
    (await call(
      client.GET('/api/v1/persons/search', { params: { query: { text, users: options.users || undefined } } }),
    )) as unknown as PersonRow[],
  list: async (query: PersonQuery): Promise<PersonPage> =>
    (await call(client.GET('/api/v1/persons', { params: { query } }))) as unknown as PersonPage,
  get: async (id: string): Promise<PersonRow> =>
    (await call(client.GET('/api/v1/persons/{id}', { params: { path: { id } } }))) as unknown as PersonRow,
  departments: (): Promise<string[]> => call(client.GET('/api/v1/persons/departments')),
  /**
   * *Create user* on a Microsoft person (doc 33): the colleague's user before their first sign-in; the person as the pull
   * delivers it, now with its `userId`.
   */
  createUser: async (id: string): Promise<PersonRow> =>
    (await call(client.POST('/api/v1/persons/{id}/user', { params: { path: { id } } }))) as unknown as PersonRow,
  reconcile: async (body: ReconcileRequest): Promise<ReconcileAnswer> =>
    (await call(client.POST('/api/v1/persons/reconcile', { body }))) as unknown as ReconcileAnswer,
}
