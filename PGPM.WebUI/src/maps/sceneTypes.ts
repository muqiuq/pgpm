import type { CardModel, PersonCardModel } from './cards'
import type { ItemRow, MilestoneRow } from './types'

/** Types the map's components share. */

/**
 * How an uploaded video's file stands on this device (doc 13 §2.3), by the file's id: going up (with its progress), queued
 * (offline, or the sync hasn't taken the row yet), refused, still on the device it came from, or on the server.
 */
export type VideoUpload =
  | { kind: 'uploading'; progress: number }
  | { kind: 'queued' }
  | { kind: 'failed'; error: string }
  | { kind: 'elsewhere' }
  | { kind: 'ready' }

/** What the element components look up, one object for all of them (it changes when the rows behind it do). */
export interface SceneLookups {
  cards: ReadonlyMap<string, CardModel>
  items: ReadonlyMap<string, ItemRow>
  milestones: ReadonlyMap<string, MilestoneRow>
  milestonesByProject: ReadonlyMap<string, readonly MilestoneRow[]>
  /** File id → URL (images, covers, video posters – never a video's bytes). */
  images: ReadonlyMap<string, string | null>
  /** Person id → what its cards show. */
  persons: ReadonlyMap<string, PersonCardModel>
  /** The person cards the filter's assigned persons highlight (element ids). */
  highlighted: ReadonlySet<string>
  /** A video's file id → its upload's state. */
  videos: ReadonlyMap<string, VideoUpload>
  /** The server can be reached: videos play. */
  online: boolean
  /** Item id → quadrant label (matrix maps). */
  quadrants: ReadonlyMap<string, string> | null
  now: number
}

/** What the side panel shows: elements, an item of the matrix tray, or the map's properties. */
export type PanelContent = { kind: 'elements'; ids: string[] } | { kind: 'item'; itemId: string } | { kind: 'map' }

/** A choice in the filter bar. */
export interface Option<T = string> {
  value: T
  label: string
}

/** A line of a person's *Assigned on* (doc 13 §2.1): the item, as its card names it, and the role. */
export interface PersonAssignment {
  /** The assignment's id. */
  id: string
  itemId: string
  /** `I-42 Chatbot` */
  label: string
  icon: string
  role: string | null
}
