import type { PgpmDb, StoredRow } from '@/local/db'
import { repo } from '@/local/repo'
import { DeviceAppStorage } from './storage'
import { emptyValues, type AppValues, type AppValuesStore, type LastRun, type ScreenCache } from './stores'

/**
 * Where an app's state is kept on a real device (docs/25-apps.md §5.2), the stores of `stores.ts` wired:
 *
 * - the last screen in the local store `app_screens` (Dexie version 9), per device and never synced: it shows the
 *   viewer's data;
 * - the input and `keep` values in the user's own `user_settings` row `app:<id>`: synced, so they follow the user to
 *   their other devices, never another user's.
 */

interface ScreenRow {
  appId: string
  run: LastRun
}

export class DeviceScreenCache implements ScreenCache {
  constructor(private readonly db: () => PgpmDb) {}

  async get(appId: string): Promise<LastRun | null> {
    const row = (await this.db().table('app_screens').get(appId)) as ScreenRow | undefined
    return row?.run ?? null
  }

  async set(appId: string, run: LastRun): Promise<void> {
    await this.db()
      .table('app_screens')
      .put({ appId, run: JSON.parse(JSON.stringify(run)) as LastRun })
  }

  /** Forgets an app's screen (the app was deleted, or the user lost it). */
  async forget(appId: string): Promise<void> {
    await this.db().table('app_screens').delete(appId)
  }
}

/** The key of an app's values in `user_settings`. */
export const valuesKey = (appId: string) => `app:${appId}`

export class UserSettingsValuesStore implements AppValuesStore {
  constructor(private readonly db: () => PgpmDb) {}

  private async row(appId: string): Promise<StoredRow | undefined> {
    return this.db()
      .synced('user_settings')
      .filter((r) => r.key === valuesKey(appId) && r.deleted !== true)
      .first()
  }

  async load(appId: string): Promise<AppValues> {
    const value = (await this.row(appId))?.value as Partial<AppValues> | undefined
    return { ...emptyValues(), ...(value ?? {}) }
  }

  async save(appId: string, values: AppValues): Promise<void> {
    const value = { values: values.values, kept: values.kept }
    const row = await this.row(appId)
    if (!row) {
      await repo.create('user_settings', { key: valuesKey(appId), value })
    } else if (JSON.stringify(row.value) !== JSON.stringify(value)) {
      await repo.patch('user_settings', row.id, { value })
    }
  }
}

/**
 * The app's storage on this device (docs/29-app-storage.md §4.2), for the signed-in user: `app_records` in IndexedDB,
 * written through the repository.
 */
export function deviceAppStorage(
  db: () => PgpmDb,
  session: { user: { id: string; displayName: string } | null; allows(right: ['AppWrites', 'Use']): boolean },
): DeviceAppStorage {
  return new DeviceAppStorage({
    db,
    repo,
    me: () => (session.user ? { id: session.user.id, name: session.user.displayName } : null),
    appWritesUse: () => session.allows(['AppWrites', 'Use']),
  })
}
