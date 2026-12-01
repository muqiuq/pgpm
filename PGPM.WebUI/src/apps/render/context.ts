import type { InjectionKey, Ref } from 'vue'
import type { Choice } from '@/local/appData'
import type { Point } from '../elements/drawing'
import type { Declaration } from '../elements/registry'
import type { FileInputState } from '../runner'
import type { FormData } from './formData'

/**
 * What an element on an app's screen may do (docs/25-apps.md §5.4): AppScreen provides it, each element's component
 * injects it. Nothing else of the runner reaches an element.
 */
export interface ScreenContext {
  /** A DOM id for a named element, unique on the page. */
  id(name: string): string
  /** An input's raw value: typed, kept, or its initial one. */
  raw(d: Declaration): unknown
  /** A value typed (`final` false) or left/chosen (`final` true). */
  change(name: string, raw: string | number | boolean, final: boolean): void
  /** A press: a button, a canvas's onClick, a row action. */
  press(name: string, extra?: { point?: Point | null; row?: unknown; selection?: unknown[] }): void
  file(name: string): FileInputState | undefined
  choose(d: Declaration, files: FileList | readonly File[]): void
  remove(name: string): void
  /** The rows of a type on the device matching a search, for the object picker. */
  choices(type: string, query: string): Promise<Choice[]>
  /** A row's title, for the picker's chosen value. */
  choice(type: string, id: string): Promise<Choice | null>
  /** An item's fields for a form (`pgpm.form`): the definitions, values and edit rules as the item page has them. */
  form(itemId: string, keys: readonly string[]): Promise<FormData | null>
  /** Opens a PGPM path in place. */
  navigate(path: string): void
  /** A run is under way: the controls are disabled. */
  disabled: Ref<boolean>
  /** The theme changed (light, dark): drawings paint again. */
  theme: Ref<number>
}

export const screenContextKey: InjectionKey<ScreenContext> = Symbol('appScreen')

/**
 * The chat beside the app (docs/25-apps.md §9.1, *From the app into the chat*): AppView provides it where its user may
 * chat; a card's ⋯ → *Ask AI about this card* fills the composer through it. Elsewhere (a Dashboard tab) nothing provides it.
 */
export interface AskAi {
  enabled: Ref<boolean>
  ask(text: string): void
}

export const askAiKey: InjectionKey<AskAi> = Symbol('askAi')
