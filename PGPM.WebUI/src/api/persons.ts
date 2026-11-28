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

/**
 * The directory online (docs/18 §3.2, §5), for every signed-in user: the search behind the pickers' *From the directory*,
 * the Persons page and the owner transfer; a person by id; the reconcile that keeps the device's persons to those of the
 * user's data (local/persons.ts). At most 50 persons a page.
 */
export const personsApi = {
  list: async (query: PersonQuery): Promise<PersonPage> =>
    (await call(client.GET('/api/v1/persons', { params: { query } }))) as unknown as PersonPage,
  get: async (id: string): Promise<PersonRow> =>
    (await call(client.GET('/api/v1/persons/{id}', { params: { path: { id } } }))) as unknown as PersonRow,
  departments: (): Promise<string[]> => call(client.GET('/api/v1/persons/departments')),
  reconcile: async (body: ReconcileRequest): Promise<ReconcileAnswer> =>
    (await call(client.POST('/api/v1/persons/reconcile', { body }))) as unknown as ReconcileAnswer,
}
