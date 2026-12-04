import { liveQuery } from 'dexie'
import type { ConflictEntry } from '@/local/conflicts'
import type { PgpmDb, StoredRow } from '@/local/db'
import type { Repo } from '@/local/repo'
import { uuidv7 } from '@/local/uuid'
import {
  ALWAYS,
  STORAGE,
  type AppPermissions,
  type DatasetName,
  type StorageConflict,
  type StorageEntry,
  type StorageScope,
  type StorageSnapshot,
  type StoredWrite,
} from './sandbox/app'

/**
 * An app's storage on the device (docs/29-app-storage.md §4.2): the entries of `app_records` – shared ones (no user) and
 * this user's own – handed to a run as a snapshot, and a good run's writes applied after it, checked again here, in one
 * outbox batch. The server checks them once more (`AppRecordsTable`): the guard, the limits, compare-and-set.
 *
 * - **Reads come from a snapshot**: JSON text built from IndexedDB, kept until the app's entries or conflicts change.
 * - **Shared entries are compare-and-set** (§4.5): a write carries the value the run read; when the device's value is
 *   another one now, the write is refused here and named; when the server's is, the sync reports a conflict, which the
 *   next run gets as `pgpm.conflicts` – and the conflict dialog never shows (it is the app's to merge).
 * - **Own entries**: the later write wins.
 * - **The device's own writes are no data change** (§4.2): an app that writes on every run must not run itself again.
 */

/** What the storage needs of an app. */
export interface StorageApp {
  id: string
  datasets: readonly DatasetName[]
  flags: AppPermissions
}

/** A write the device didn't save, with why; `by`/`at`: who changed a shared entry first. */
export interface StorageRefusal {
  scope: StorageScope
  collection: string
  key: string
  reason: string
  by?: string | null
  at?: string | null
  line?: number | null
}

export interface StorageApplied {
  saved: number
  refused: StorageRefusal[]
}

/** The runner's storage (RunnerEnv.storage): the device's, or one in memory for the tests and the AI's checks. */
export interface AppStorage {
  /** The snapshot a run is handed, as JSON text. */
  snapshot(app: StorageApp): Promise<string>
  /**
   * A good run's writes (`press`: started by a press, so it may write shared entries), checked and saved together;
   * `fromPress` names a live app's writes that came through a press's `ev.shared`.
   */
  apply(app: StorageApp, writes: readonly StoredWrite[], how: { press: boolean }): Promise<StorageApplied>
  /** Follows the app's entries and conflicts: `onChange` when someone else's change arrived. Returns the unsubscribe. */
  watch?(appId: string, onChange: () => void): () => void
  /** The conflicts the last snapshot handed in were handed to a good run: done with. */
  conflictsTaken?(appId: string): Promise<void>
}

/** The datasets that carry no PGPM data (docs/29 §6): an app that reads only these writes shared entries with Use. */
const HARMLESS: readonly DatasetName[] = ALWAYS

/**
 * The guard of docs/29 §6: an app that reads PGPM data writes shared entries only with its Write flag, and only for
 * users with *Apps that write: Use* – so what one user may see never reaches everyone through the app.
 */
export function sharedGuard(
  app: Pick<StorageApp, 'datasets' | 'flags'>,
  appWritesUse: boolean,
): { canShare: boolean; why: string | null } {
  const reads = app.datasets.some((name) => !HARMLESS.includes(name))
  if (!reads) return { canShare: true, why: null }
  if (!app.flags.write) {
    return {
      canShare: false,
      why: 'saving to this app’s shared storage needs the app’s Write flag: the app reads PGPM data.',
    }
  }
  if (!appWritesUse) {
    return {
      canShare: false,
      why: 'saving to this app’s shared storage needs Apps that write: Use: the app reads PGPM data.',
    }
  }
  return { canShare: true, why: null }
}

/** An entry as the store holds it: a row of `app_records`. */
export interface StorageRow {
  id: string
  appId: string
  userId: string | null
  collection: string
  key: string
  value: unknown
  updatedAt?: string | null
  updatedBy?: string | null
  createdBy?: string | null
  deleted?: boolean
}

const textOf = (value: unknown) => JSON.stringify(value ?? null)

/** A snapshot from the rows a user sees of one app, sorted by collection and key. */
export function buildSnapshot(
  rows: readonly StorageRow[],
  context: {
    me: { id: string; name: string } | null
    names: (userId: string | null | undefined) => string | null
    conflicts: StorageConflict[]
    guard: { canShare: boolean; why: string | null }
  },
): StorageSnapshot {
  const shared: Record<string, StorageEntry[]> = {}
  const mine: Record<string, StorageEntry[]> = {}
  const usage = { shared: { entries: 0, bytes: 0 }, mine: { entries: 0, bytes: 0 } }
  const sorted = [...rows].sort((a, b) =>
    a.collection === b.collection ? (a.key < b.key ? -1 : a.key > b.key ? 1 : 0) : a.collection < b.collection ? -1 : 1,
  )
  for (const row of sorted) {
    if (row.deleted) continue
    const scope: StorageScope = row.userId === null ? 'shared' : 'mine'
    if (scope === 'mine' && row.userId !== context.me?.id) continue
    const bytes = textOf(row.value).length
    const who = row.updatedBy ?? row.createdBy ?? null
    const entry: StorageEntry = {
      key: row.key,
      value: row.value ?? null,
      by: scope === 'shared' && who ? { id: who, name: context.names(who) ?? 'Someone' } : null,
      at: row.updatedAt ?? null,
      bytes,
    }
    ;((scope === 'shared' ? shared : mine)[row.collection] ??= []).push(entry)
    usage[scope].entries += 1
    usage[scope].bytes += bytes
  }
  return { shared, mine, usage, conflicts: context.conflicts, ...context.guard, me: context.me }
}

/** What changed for the app as its own runs don't: the content of every entry, and the conflicts. */
function signature(rows: readonly StorageRow[], conflicts: readonly { id: string }[]): string {
  return [
    ...rows
      .filter((r) => !r.deleted)
      .map((r) => `${r.userId ?? ''}\u0000${r.collection}\u0000${r.key}\u0000${textOf(r.value)}`)
      .sort(),
    ...conflicts.map((c) => `!${c.id}`).sort(),
  ].join('\n')
}

const isRow = (row: StoredRow): row is StoredRow & StorageRow =>
  typeof row.appId === 'string' && typeof row.collection === 'string' && typeof row.key === 'string'

/** The device's storage: IndexedDB `app_records`, written through the repository's outbox. */
export class DeviceAppStorage implements AppStorage {
  /** Per app: the last snapshot's text and what it was built from. */
  private readonly cache = new Map<string, { signature: string; guard: string; text: string; conflicts: string[] }>()
  /** Per app: the content the device last knew, so its own writes are no data change. */
  private readonly known = new Map<string, string>()
  /** Per app: a write being saved; the watch waits for it before it compares. */
  private readonly saving = new Map<string, Promise<unknown>>()

  constructor(
    private readonly options: {
      db: () => PgpmDb
      repo: Repo
      me: () => { id: string; name: string } | null
      /** Whether the user has *Apps that write: Use*. */
      appWritesUse: () => boolean
    },
  ) {}

  private async rows(appId: string): Promise<StorageRow[]> {
    const me = this.options.me()?.id ?? null
    const all = await this.options.db().synced('app_records').where('appId').equals(appId).toArray()
    return all.filter(isRow).filter((r) => r.deleted !== true && (r.userId === null || r.userId === me))
  }

  private async conflictEntries(rows: readonly StorageRow[]): Promise<ConflictEntry[]> {
    const ids = new Set(rows.map((r) => r.id))
    const all = await this.options
      .db()
      .conflicts.where('[table+rowId]')
      .between(['app_records', ''], ['app_records', '\uffff'])
      .toArray()
    return all.filter((c) => ids.has(c.rowId))
  }

  private async names(): Promise<(id: string | null | undefined) => string | null> {
    const persons = (await this.options.db().synced('persons').toArray()) as unknown as {
      userId?: string | null
      displayName?: string
      deleted?: boolean
    }[]
    const byUser = new Map(persons.filter((p) => p.userId && !p.deleted).map((p) => [p.userId!, p.displayName ?? null]))
    return (id) => (id ? (byUser.get(id) ?? null) : null)
  }

  async snapshot(app: StorageApp): Promise<string> {
    await this.saving.get(app.id)
    const rows = await this.rows(app.id)
    const conflicts = await this.conflictEntries(rows)
    const sig = signature(rows, conflicts)
    const guard = sharedGuard(app, this.options.appWritesUse())
    const guardKey = JSON.stringify(guard)
    const cached = this.cache.get(app.id)
    if (cached && cached.signature === sig && cached.guard === guardKey) return cached.text
    const names = await this.names()
    const byId = new Map(rows.map((r) => [r.id, r]))
    const handed: StorageConflict[] = conflicts.flatMap((c) => {
      const row = byId.get(c.rowId)
      const field = c.fields.value
      if (!row) return []
      return [
        {
          collection: row.collection,
          key: row.key,
          yours: field?.mine ?? null,
          theirs: c.kind === 'deleted_by_other' ? null : (field?.theirs ?? row.value ?? null),
          by: names(field?.by ?? row.updatedBy) ?? null,
          at: field?.at ?? row.updatedAt ?? null,
        },
      ]
    })
    const text = JSON.stringify(buildSnapshot(rows, { me: this.options.me(), names, conflicts: handed, guard }))
    this.cache.set(app.id, { signature: sig, guard: guardKey, text, conflicts: conflicts.map((c) => c.id) })
    this.known.set(app.id, sig)
    return text
  }

  async apply(app: StorageApp, writes: readonly StoredWrite[], how: { press: boolean }): Promise<StorageApplied> {
    if (!writes.length) return { saved: 0, refused: [] }
    const work = this.save(app, writes, how)
    this.saving.set(app.id, work)
    try {
      return await work
    } finally {
      if (this.saving.get(app.id) === work) this.saving.delete(app.id)
    }
  }

  private async save(
    app: StorageApp,
    writes: readonly StoredWrite[],
    how: { press: boolean },
  ): Promise<StorageApplied> {
    const me = this.options.me()
    const refused: StorageRefusal[] = []
    if (!me) return { saved: 0, refused: writes.map((w) => refusal(w, 'Nobody is signed in.')) }
    const guard = sharedGuard(app, this.options.appWritesUse())
    const rows = await this.rows(app.id)
    const names = await this.names()
    const index = new Map(rows.map((r) => [`${r.userId ?? ''}\u0000${r.collection}\u0000${r.key}`, r]))
    const usage = { shared: { entries: 0, bytes: 0 }, mine: { entries: 0, bytes: 0 } }
    const collections = { shared: new Set<string>(), mine: new Set<string>() }
    for (const r of rows) {
      const scope = r.userId === null ? 'shared' : 'mine'
      usage[scope].entries += 1
      usage[scope].bytes += textOf(r.value).length
      collections[scope].add(r.collection)
    }
    // What is saved, in the order written: each checked against what the device holds now.
    const todo: { write: StoredWrite; row: StorageRow | undefined }[] = []
    for (const write of writes) {
      const userId = write.scope === 'shared' ? null : me.id
      const row = index.get(`${userId ?? ''}\u0000${write.collection}\u0000${write.key}`)
      if (write.scope === 'shared') {
        if (!how.press) {
          refused.push(refusal(write, 'Shared entries are written only in a press.'))
          continue
        }
        if (!guard.canShare) {
          refused.push(refusal(write, capital(guard.why ?? 'Not allowed.')))
          continue
        }
        // Compare-and-set: the entry as the run read it.
        const now = row ? textOf(row.value) : null
        const then = write.existed ? textOf(write.old) : null
        if (now !== then) {
          const who = row ? names(row.updatedBy ?? row.createdBy) : null
          refused.push({
            ...refusal(write, row ? `${who ?? 'Someone'} changed it first.` : 'Someone deleted it first.'),
            by: who,
            at: row?.updatedAt ?? null,
          })
          continue
        }
      }
      const room = write.scope === 'shared' ? STORAGE.shared : STORAGE.mine
      const used = usage[write.scope]
      const oldBytes = row ? textOf(row.value).length : 0
      if (write.op === 'set') {
        const bytes = textOf(write.value).length
        if (
          !row &&
          !collections[write.scope].has(write.collection) &&
          collections[write.scope].size >= STORAGE.collections
        ) {
          refused.push(refusal(write, `At most ${STORAGE.collections} collections.`))
          continue
        }
        if ((!row && used.entries + 1 > room.entries) || used.bytes - oldBytes + bytes > room.bytes) {
          refused.push(
            refusal(
              write,
              write.scope === 'shared' ? 'The app’s shared storage is full.' : 'Your storage in this app is full.',
            ),
          )
          continue
        }
        if (!row) used.entries += 1
        used.bytes += bytes - oldBytes
        collections[write.scope].add(write.collection)
      } else if (row) {
        used.entries -= 1
        used.bytes -= oldBytes
      }
      todo.push({ write, row })
      // A later write of the same key in this list builds on this one.
      const key = `${userId ?? ''}\u0000${write.collection}\u0000${write.key}`
      if (write.op === 'delete') index.delete(key)
      else
        index.set(key, {
          ...(row ?? { id: '', appId: app.id, userId, collection: write.collection, key: write.key }),
          value: write.value,
        })
    }
    let saved = 0
    if (todo.length) {
      await this.options.repo.transaction(async (tx) => {
        for (const { write, row } of todo) {
          if (write.op === 'delete') {
            if (row?.id) await tx.remove('app_records', row.id)
          } else if (row?.id) {
            await tx.patch(
              'app_records',
              row.id,
              { value: write.value },
              write.scope === 'shared' ? { old: { value: row.value } } : {},
            )
          } else {
            await tx.create('app_records', {
              id: uuidv7(),
              appId: app.id,
              userId: write.scope === 'shared' ? null : me.id,
              collection: write.collection,
              key: write.key,
              value: write.value,
            })
          }
          saved++
        }
      })
    }
    // What the device holds now is its own doing: no data change.
    const after = await this.rows(app.id)
    this.known.set(app.id, signature(after, await this.conflictEntries(after)))
    return { saved, refused }
  }

  watch(appId: string, onChange: () => void): () => void {
    let first = true
    const subscription = liveQuery(async () => {
      const rows = await this.rows(appId)
      return signature(rows, await this.conflictEntries(rows))
    }).subscribe({
      next: async (sig) => {
        await this.saving.get(appId)
        const before = this.known.get(appId)
        this.known.set(appId, sig)
        if (first) {
          first = false
          if (before === undefined || before === sig) return
        }
        if (sig === before) return
        onChange()
      },
      error: () => undefined,
    })
    return () => subscription.unsubscribe()
  }

  async conflictsTaken(appId: string): Promise<void> {
    const ids = this.cache.get(appId)?.conflicts ?? []
    if (!ids.length) return
    const db = this.options.db()
    await db.transaction('rw', db.conflicts, db.meta, async () => {
      const resolved = await db.getMeta<{ table: string; id: string; field: string | null; resolution: string }[]>(
        'resolved',
        [],
      )
      for (const id of ids) {
        const c = await db.conflicts.get(id)
        if (!c) continue
        await db.conflicts.delete(id)
        resolved.push({ table: c.table, id: c.rowId, field: 'value', resolution: 'theirs' })
      }
      await db.setMeta('resolved', resolved)
    })
  }
}

/**
 * Storage in memory: the tests', and the AI's checks' (docs/29 §5): seeded with a snapshot, its writes kept here and
 * listed – never saved.
 */
export class MemoryAppStorage implements AppStorage {
  /** Every write applied, in order: what the AI's checks list. */
  readonly written: StoredWrite[] = []
  readonly me: { id: string; name: string }
  private rows: StorageRow[]
  private conflicts: StorageConflict[]
  private readonly guardFor: (app: StorageApp) => { canShare: boolean; why: string | null }

  constructor(
    seed: {
      rows?: StorageRow[]
      me?: { id: string; name: string } | null
      appWritesUse?: boolean
      conflicts?: StorageConflict[]
    } = {},
  ) {
    this.rows = [...(seed.rows ?? [])]
    this.me = seed.me ?? { id: 'me', name: 'Me' }
    this.conflicts = seed.conflicts ?? []
    this.guardFor = (app) => sharedGuard(app, seed.appWritesUse ?? true)
  }

  /** A copy of a snapshot's entries (the device's, for the AI's runs on a copy). */
  static fromSnapshot(text: string, appId: string): MemoryAppStorage {
    const snap = JSON.parse(text) as StorageSnapshot
    const rows: StorageRow[] = []
    const me = snap.me ?? { id: 'me', name: 'Me' }
    for (const scope of ['shared', 'mine'] as const) {
      for (const [collection, entries] of Object.entries(snap[scope] ?? {})) {
        for (const e of entries) {
          rows.push({
            id: uuidv7(),
            appId,
            userId: scope === 'shared' ? null : me.id,
            collection,
            key: e.key,
            value: e.value,
            updatedBy: e.by?.id ?? null,
            updatedAt: e.at,
          })
        }
      }
    }
    return new MemoryAppStorage({ rows, me, conflicts: snap.conflicts, appWritesUse: snap.canShare })
  }

  snapshot(app: StorageApp): Promise<string> {
    return Promise.resolve(
      JSON.stringify(
        buildSnapshot(
          this.rows.filter((r) => r.appId === app.id || r.appId === ''),
          {
            me: this.me,
            names: (id) => (id === this.me.id ? this.me.name : id ? 'Someone' : null),
            conflicts: this.conflicts,
            guard: this.guardFor(app),
          },
        ),
      ),
    )
  }

  apply(app: StorageApp, writes: readonly StoredWrite[], how: { press: boolean }): Promise<StorageApplied> {
    const refused: StorageRefusal[] = []
    let saved = 0
    for (const write of writes) {
      if (write.scope === 'shared' && (!how.press || !this.guardFor(app).canShare)) {
        refused.push(refusal(write, 'Shared entries are written only in a press, as the guard allows.'))
        continue
      }
      this.written.push(write)
      const userId = write.scope === 'shared' ? null : this.me.id
      const at = this.rows.findIndex(
        (r) => r.appId === app.id && r.userId === userId && r.collection === write.collection && r.key === write.key,
      )
      if (write.op === 'delete') {
        if (at >= 0) this.rows.splice(at, 1)
      } else if (at >= 0) {
        this.rows[at] = { ...this.rows[at]!, value: write.value, updatedBy: this.me.id }
      } else {
        this.rows.push({
          id: uuidv7(),
          appId: app.id,
          userId,
          collection: write.collection,
          key: write.key,
          value: write.value,
          updatedBy: this.me.id,
        })
      }
      saved++
    }
    return Promise.resolve({ saved, refused })
  }

  conflictsTaken(): Promise<void> {
    this.conflicts = []
    return Promise.resolve()
  }
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

function refusal(write: StoredWrite, reason: string): StorageRefusal {
  return { scope: write.scope, collection: write.collection, key: write.key, reason, line: write.line }
}

/** A write as one line for the AI and the Output: `shared votes: add k…` */
export function writeLine(write: StoredWrite): string {
  const value = write.op === 'set' ? ` = ${JSON.stringify(write.value).slice(0, 120)}` : ''
  return `${write.scope} ${write.collection}: ${write.op} ${write.key}${value}`
}

/** The strip's sentence for writes that weren't saved: "1 change to shared storage wasn't saved: Anna changed …". */
export function refusedLine(refused: readonly StorageRefusal[]): string {
  if (!refused.length) return ''
  const first = refused[0]!
  const count =
    refused.length === 1 ? '1 change to storage wasn’t saved' : `${refused.length} changes to storage weren’t saved`
  const shared = refused.every((r) => r.scope === 'shared') ? count.replace('storage', 'shared storage') : count
  return `${shared}: “${first.key}” in ${first.collection} – ${first.reason}`
}
