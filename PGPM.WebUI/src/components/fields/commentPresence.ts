import type { InjectionKey } from 'vue'

/**
 * *… is editing* on a field's comment (docs/08 §2.2, docs/03 §18.6: the target `comment:<key>`), provided by the page that
 * shows an item's sections (ItemSections): `FieldComment` announces its open editor and shows who else edits the same
 * comment. Without a provider (a test, a page without presence) there is none.
 */
export interface CommentPresence {
  /** Announces that this user edits the field's comment; answers the stop. */
  start(fieldKey: string): () => void
  /** The names of the others editing the field's comment now. */
  editors(fieldKey: string): readonly string[]
}

export const commentPresenceKey: InjectionKey<CommentPresence> = Symbol('commentPresence')
