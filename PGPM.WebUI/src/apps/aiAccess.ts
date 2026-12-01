import { readCookie } from '@/api/client'
import type { AiAccess } from './sandbox/ai'

/**
 * What a run's `pgpm.ai()` needs out in the worker (docs/25-apps.md §10): the CSRF token, which a worker can't read from
 * the cookie itself (api/client.ts sends it as X-XSRF-TOKEN), whether the page believes it is online, and where the API
 * is. Handed to the runner only for an app with the AI flag and a user with *AI: Use* (runner.ts `env.ai`).
 */
export function aiAccess(appId: string | null): AiAccess {
  return {
    csrf: readCookie('XSRF-TOKEN') ?? '',
    online: typeof navigator === 'undefined' ? false : navigator.onLine,
    appId,
    origin: typeof location === 'undefined' ? '' : location.origin,
  }
}
