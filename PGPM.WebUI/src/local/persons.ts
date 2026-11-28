import type { Eviction } from '@/api/sync'
import type { ReconcileAnswer, ReconcileRequest } from '@/api/persons'
import { applyChanges, syncScope } from './apply'
import { localDb, type PgpmDb } from './db'
import type { Row } from './outbox'
import type { PersonRow } from './rows'

/**
 * Only the persons one works with on the device (docs/18 §3.1, §6). The server knows which persons the user may have – those
 * of the data they see –, and `POST /api/v1/persons/reconcile` tells: `gone` of the persons the device has (`have`), `rows`
 * of those it misses (`need`, and by user `needUsers`). A person that becomes visible has an older row than the device's
 * cursor, so the pull alone never brings it: the device asks.
 *
 * - **After each applied page** of the pull or the live feed ({@link PersonsSync.noted}): the persons and users its rows name
 *   (assignments, person cards, person fields; owners, who created, changed, decided, checked) that aren't on the device are
 *   asked for, 0.2 s later, online only.
 * - **After a page with removals** (a tombstone, an eviction, a person field's new value), **once a day** and the first time
 *   after the upgrade: every person on the device goes as `have` too, and those `gone` leave it – locally, never pushed –,
 *   unless an outbox entry still names them. The daily round also asks for the persons and owners of the device's
 *   assignments, cards, items and maps.
 * - A person picked from the directory is stored at once ({@link storeDirectoryPerson}): its name shows offline too.
 * - Ids asked for and not given (a deleted user, someone of data the user doesn't see) are remembered until the next daily
 *   round (meta `personsUnknown`): their names fall back as offline ones do (lookups.ts), instead of waiting forever.
 *
 * One reconcile at a time; requests carry at most 2,000 `have` and 1,000 of each other (the server takes 5,000 and 1,000).
 */

export const DAY = 24 * 60 * 60 * 1000
const HAVE_CHUNK = 2000
const NEED_CHUNK = 1000
/** At most this many unknown ids are remembered. */
const UNKNOWN_LIMIT = 5000

/** What `meta.personsUnknown` keeps: ids the server didn't give, since the last daily round. */
export interface UnknownPersons {
  persons: string[]
  users: string[]
}

/** The tables of items and maps, whose rows name who created and changed them (shown as *Created by*, *Changed by*, …). */
const authoredTables = new Set([
  'items',
  'item_shares',
  'files',
  'item_sections',
  'field_values',
  'milestones',
  'dod_items',
  'assignments',
  'item_links',
  'maps',
  'map_shares',
  'map_layers',
  'map_elements',
  // doc 16: a report's author; doc 17: a request's requester.
  'status_reports',
  'form_requests',
])

/** What was noted and not asked yet (meta `personsPending`, kept across reloads). */
type PendingPersons = {
  persons: string[]
  users: string[]
  values: { fieldId: string; value: unknown }[]
  full: boolean
}

/** The members naming a user, per table (besides `createdBy` and `updatedBy`). */
const userMembers: Record<string, readonly string[]> = {
  items: ['ownerUserId', 'statusLineChangedBy'],
  maps: ['ownerUserId'],
  milestones: ['decidedBy'],
  dod_items: ['stateChangedBy'],
  form_requests: ['submittedBy'],
}

/** The members naming a person, per table. */
const personMembers: Record<string, readonly string[]> = {
  assignments: ['personId'],
  map_elements: ['personId'],
  form_requests: ['personId'],
}

const text = (value: unknown): value is string => typeof value === 'string' && value.length > 0

function chunks<T>(list: readonly T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size))
  return out
}

export interface PersonsSyncOptions {
  db?: () => PgpmDb
  post: (body: ReconcileRequest) => Promise<ReconcileAnswer>
  /** The server can be reached (the browser is online and the sync isn't offline). */
  online: () => boolean
  /** The pause after a page before the reconcile asks (default 0.2 s). */
  delay?: number
  now?: () => number
}

export class PersonsSync {
  private readonly options: PersonsSyncOptions
  private persons = new Set<string>()
  private users = new Set<string>()
  private values: { fieldId: string; value: unknown }[] = []
  private full = false
  private timer: ReturnType<typeof setTimeout> | undefined
  private running: Promise<void> | null = null
  private again = false

  constructor(options: PersonsSyncOptions) {
    this.options = options
  }

  private db(): PgpmDb {
    return (this.options.db ?? localDb)()
  }

  private now(): number {
    return this.options.now?.() ?? Date.now()
  }

  /**
   * A page of the pull or the live feed was applied (sync.ts): who its rows name, to ask for those not on the device; a
   * tombstone or an eviction may have taken someone's last reference away (`have`).
   */
  noted(changes: Record<string, Row[]> | null | undefined, evictions?: readonly Eviction[] | null) {
    if (evictions?.length) this.full = true
    for (const [table, rows] of Object.entries(changes ?? {})) {
      for (const row of rows) {
        if (row.deleted === true) {
          this.full = true
          continue
        }
        if (authoredTables.has(table)) {
          for (const key of ['createdBy', 'updatedBy', ...(userMembers[table] ?? [])]) {
            if (text(row[key])) this.users.add(row[key])
          }
        }
        for (const key of personMembers[table] ?? []) {
          if (text(row[key])) this.persons.add(row[key])
        }
        if (table === 'field_values' && text(row.fieldId) && Array.isArray(row.value)) {
          this.values.push({ fieldId: row.fieldId, value: row.value })
        }
      }
    }
    if (this.persons.size || this.users.size || this.values.length || this.full) {
      this.persist()
      this.schedule()
    }
  }

  /**
   * What is noted and not asked yet, kept on the device: a reload or a closed tab within the debounce (or while offline)
   * would lose it otherwise, and the pages that named those persons are applied already – nothing would name them again
   * before the daily round.
   */
  private persist() {
    const pending: PendingPersons = {
      persons: [...this.persons],
      users: [...this.users],
      values: this.values,
      full: this.full,
    }
    void this.db()
      .setMeta('personsPending', pending)
      .catch(() => undefined)
  }

  /** After a sync run (boot.ts): what was noted, and the daily round when it is due. */
  schedule() {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      this.timer = undefined
      void this.run()
    }, this.options.delay ?? 200)
  }

  /** Stops the timer (sign-out, the tests). */
  stop() {
    clearTimeout(this.timer)
    this.timer = undefined
    this.persons.clear()
    this.users.clear()
    this.values = []
    this.full = false
  }

  /** One reconcile; another one asked for meanwhile runs right after it. Never throws. */
  run(): Promise<void> {
    if (this.running) {
      this.again = true
      return this.running
    }
    this.running = this.reconcile()
      .catch(() => undefined)
      .finally(() => {
        this.running = null
        if (this.again) {
          this.again = false
          void this.run()
        }
      })
    return this.running
  }

  private async reconcile(): Promise<void> {
    if (!this.options.online()) return
    const db = this.db()
    // What an earlier page of this device noted and didn't ask yet (persist).
    const saved = await db.getMeta<PendingPersons | null>('personsPending', null)
    if (saved) {
      for (const id of saved.persons) this.persons.add(id)
      for (const id of saved.users) this.users.add(id)
      this.values.push(
        ...saved.values.filter((v) => !this.values.some((w) => w.fieldId === v.fieldId && w.value === v.value)),
      )
      this.full ||= saved.full
    }
    const now = this.now()
    const last = await db.getMeta<number>('personsReconciledAt', 0)
    const daily = now - last >= DAY
    const persons = this.persons
    const users = this.users
    const values = this.values
    const full = this.full || daily
    this.persons = new Set()
    this.users = new Set()
    this.values = []
    this.full = false
    try {
      await this.ask(db, persons, users, values, full, daily, now)
    } catch (error) {
      // Not reached (offline, an error): asked again after the next sync (a daily round is still due then).
      for (const id of persons) this.persons.add(id)
      for (const id of users) this.users.add(id)
      this.values.push(...values)
      this.full ||= full
      this.persist()
      throw error
    }
    // Asked: what is still pending is only what was noted meanwhile.
    this.persist()
  }

  private async ask(
    db: PgpmDb,
    persons: Set<string>,
    users: Set<string>,
    values: { fieldId: string; value: unknown }[],
    full: boolean,
    daily: boolean,
    now: number,
  ) {
    const store = db.synced('persons')
    // A person field's value names persons; a new one may also have dropped someone (have).
    if (values.length) {
      const fields = await db.synced('field_definitions').bulkGet([...new Set(values.map((v) => v.fieldId))])
      const personFields = new Set(fields.filter((f) => f?.type === 'person').map((f) => f!.id))
      for (const { fieldId, value } of values) {
        if (!personFields.has(fieldId)) continue
        full = true
        for (const id of value as unknown[]) if (text(id)) persons.add(id)
      }
    }
    if (daily) {
      // The device's own references, by their indexes (deleted rows' too: the server answers what counts).
      for (const id of await db.synced('assignments').orderBy('personId').uniqueKeys()) if (text(id)) persons.add(id)
      for (const id of await db.synced('map_elements').orderBy('personId').uniqueKeys()) if (text(id)) persons.add(id)
      for (const id of await db.synced('items').orderBy('ownerUserId').uniqueKeys()) if (text(id)) users.add(id)
      for (const id of await db.synced('maps').orderBy('ownerUserId').uniqueKeys()) if (text(id)) users.add(id)
    }
    const unknown: UnknownPersons = daily
      ? { persons: [], users: [] }
      : await db.getMeta<UnknownPersons>('personsUnknown', { persons: [], users: [] })
    const skipPersons = new Set(unknown.persons)
    const skipUsers = new Set(unknown.users)
    const wanted = [...persons].filter((id) => !skipPersons.has(id))
    const stored = wanted.length ? await store.bulkGet(wanted) : []
    const need = wanted.filter((_, i) => !stored[i] || stored[i]!.deleted === true)
    const askedUsers = [...users].filter((id) => !skipUsers.has(id))
    const found = askedUsers.length
      ? new Set(
          ((await store.where('userId').anyOf(askedUsers).toArray()) as unknown as PersonRow[])
            .filter((p) => !p.deleted)
            .map((p) => p.userId),
        )
      : new Set<string | null>()
    const needUsers = askedUsers.filter((id) => !found.has(id))
    const have = full ? ((await store.toCollection().primaryKeys()) as string[]) : []
    if (!need.length && !needUsers.length && !have.length) {
      if (daily) await db.setMeta('personsReconciledAt', now)
      return
    }

    const rows: PersonRow[] = []
    const gone: string[] = []
    const haves = chunks(have, HAVE_CHUNK)
    const needs = chunks(need, NEED_CHUNK)
    const byUsers = chunks(needUsers, NEED_CHUNK)
    for (let i = 0; i < Math.max(haves.length, needs.length, byUsers.length); i++) {
      const answer = await this.options.post({
        have: haves[i] ?? [],
        need: needs[i] ?? [],
        needUsers: byUsers[i] ?? [],
      })
      rows.push(...answer.rows)
      gone.push(...answer.gone)
    }

    await db.transaction('rw', syncScope(db), async () => {
      if (rows.length) await applyChanges(db, { persons: rows as unknown as Row[] }, [])
      const given = new Set(rows.map((r) => r.id))
      const leaving = gone.filter((id) => !given.has(id))
      if (leaving.length) {
        // What still waits to go out keeps the persons it names: a pick from the directory not pushed yet above all.
        const waiting = (await db.outbox.toArray()).map((e) => JSON.stringify(e))
        await store.bulkDelete(leaving.filter((id) => !waiting.some((entry) => entry.includes(id))))
      }
      const givenUsers = new Set(rows.map((r) => r.userId))
      const next: UnknownPersons = {
        persons: [...new Set([...unknown.persons, ...need.filter((id) => !given.has(id))])].slice(-UNKNOWN_LIMIT),
        users: [...new Set([...unknown.users, ...needUsers.filter((id) => !givenUsers.has(id))])].slice(-UNKNOWN_LIMIT),
      }
      await db.setMeta('personsUnknown', next)
      if (daily) await db.setMeta('personsReconciledAt', now)
    })
  }
}

/**
 * A person picked from the directory (the pickers' *From the directory*, docs/18 §3.2): stored on the device at once, as the
 * pull would store it – the assignment shows the name right away, offline too. Local only: the server has the row.
 */
export async function storeDirectoryPerson(row: PersonRow, db: PgpmDb = localDb()): Promise<void> {
  await db.transaction('rw', syncScope(db), () => applyChanges(db, { persons: [row as unknown as Row] }, []))
}
