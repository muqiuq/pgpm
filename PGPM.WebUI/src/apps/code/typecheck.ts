import type { AppMode } from '../api/members'

/** A problem the type check found in an app's code (docs/25 §9.4 layer 3): its 1-based line and the checker's words. */
export interface TypeProblem {
  line: number
  column: number
  message: string
}

/**
 * The type check of an app's code (docs/25 §9.4 layer 3, D11): Monaco's TypeScript service with the generated
 * `app-api.d.ts` and this user's field lib. Loaded lazily; the code view and the chat's checks share it.
 */
export async function typeCheck(code: string, mode: AppMode = 'run'): Promise<TypeProblem[]> {
  const { checkTypes } = await import('./typescript')
  return checkTypes(code, mode)
}
