import type { InjectionKey } from 'vue'

/**
 * A user's display name, for what a card says about someone (who wrote a project's status line, doc 10): the map's host
 * provides the lookup (the app: the persons on the device), the cards inject it; without one they name nobody.
 */
export type UserName = (userId: string) => string | undefined

export const userNameKey: InjectionKey<UserName> = Symbol('pgpm.maps.userName')
