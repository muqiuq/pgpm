import { provide, toValue, type MaybeRefOrGetter } from 'vue'
import { useOnline } from '@/local/lookups'
import { announceEditing, useEditors } from '@/local/presence'
import { useSession } from '@/stores/session'
import { commentPresenceKey } from './commentPresence'

/**
 * *… is editing* for the comments of an item's fields below the calling component (ItemSections, the map's quick edit):
 * an open comment editor is announced while online (`comment:<key>`, docs/03 §18.6), and the others editing one are
 * named beside it.
 */
export function provideCommentPresence(itemId: MaybeRefOrGetter<string>) {
  const online = useOnline()
  const session = useSession()
  const editors = useEditors(itemId, {
    me: () => (session.user ? { id: session.user.id, name: session.user.displayName } : null),
  })
  provide(commentPresenceKey, {
    start: (key) => (online.value ? announceEditing(toValue(itemId), `comment:${key}`) : () => {}),
    editors: (key) => editors.value.filter((e) => e.target === `comment:${key}`).map((e) => e.userName),
  })
}
