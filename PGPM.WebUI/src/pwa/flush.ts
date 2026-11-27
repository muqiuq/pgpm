import { wipeLocalData } from '@/local/db'

/** The steps of {@link flushLocalCache} that belong to the app: the session, the router and the page. */
export interface FlushSteps {
  /** Ends the session at the server and wipes the local data (session.logout). */
  signOut(): Promise<void>
  /** Closes the open page (the router to the sign-in): an editor writes its draft on the way out. */
  leave(): Promise<unknown>
  /** Loads the sign-in from the server: no service worker answers it any more. */
  load(): void
}

/**
 * *Flush local cache* (the Synchronisation dialog, docs/01 §14.5): PGPM removed from this browser, for when the
 * version stored here misbehaves, and loaded from the server again. In this order:
 *
 * 1. the stored app: every service worker of the origin unregistered, all of Cache Storage deleted, the precached
 *    shell too – a tab that reloads from here on (the database's deletion reloads the other tabs) gets the server's;
 * 2. signed out: the session ends at the server, the local data goes (wipeLocalData);
 * 3. the open page closed, then the database once more (what an editor wrote while closing) and the origin's
 *    localStorage and sessionStorage: the device's preferences and the session's offline copy;
 * 4. the sign-in loaded from the server, which installs the current version afresh.
 *
 * The caller asked first (the changes not sent and the conflicts go with it).
 */
export async function flushLocalCache(steps: FlushSteps): Promise<void> {
  await removeStoredApp()
  await steps.signOut()
  try {
    await steps.leave()
  } catch {
    // The page stays open: the reload closes it.
  }
  await wipeLocalData()
  clearStorage()
  steps.load()
}

/** Every service worker of the origin unregistered, then all of Cache Storage. */
export async function removeStoredApp(): Promise<void> {
  try {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const registrations = await navigator.serviceWorker.getRegistrations()
      await Promise.all(registrations.map((r) => r.unregister()))
    }
  } catch {
    // No service worker here (an insecure context, Vite's dev server): nothing installed.
  }
  try {
    if (typeof caches !== 'undefined') {
      await Promise.all((await caches.keys()).map((name) => caches.delete(name)))
    }
  } catch {
    // Cache Storage unavailable: nothing cached.
  }
}

/** The origin's localStorage and sessionStorage emptied. */
export function clearStorage(): void {
  for (const storage of [() => localStorage, () => sessionStorage]) {
    try {
      storage().clear()
    } catch {
      // Blocked storage: nothing kept there.
    }
  }
}
