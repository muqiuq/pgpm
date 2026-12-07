import type { Point } from './geometry'
import type { ItemType } from './types'

/** The toolbar's tools (doc 01 §12.4) and what the canvas asks its host for when a tool places something. */

export type Tool =
  | 'select'
  | 'hand'
  | 'note'
  | 'idea'
  | 'lead'
  | 'project'
  | 'milestone'
  | 'timeline'
  | 'rect'
  | 'ellipse'
  | 'line'
  | 'text'
  | 'image'
  | 'person'
  | 'video'
  | 'icon'
  | 'flag'
  | 'file'

export interface ToolInfo {
  tool: Tool
  label: string
  icon: string
}

export const TOOL_INFO: readonly ToolInfo[] = [
  { tool: 'select', label: 'Select', icon: 'pi pi-arrow-up-left' },
  { tool: 'hand', label: 'Hand (pan)', icon: 'pi pi-arrows-alt' },
  { tool: 'note', label: 'Note', icon: 'pi pi-file-edit' },
  { tool: 'idea', label: 'Idea', icon: 'pi pi-lightbulb' },
  { tool: 'lead', label: 'Lead', icon: 'pi pi-flag' },
  { tool: 'project', label: 'Project', icon: 'pi pi-briefcase' },
  { tool: 'milestone', label: 'Milestone or gate', icon: 'pi pi-bullseye' },
  { tool: 'timeline', label: 'Milestone timeline', icon: 'pi pi-sliders-h' },
  { tool: 'rect', label: 'Rectangle', icon: 'pi pi-stop' },
  { tool: 'ellipse', label: 'Ellipse', icon: 'pi pi-circle' },
  { tool: 'line', label: 'Line / arrow', icon: 'pi pi-arrow-up-right' },
  { tool: 'text', label: 'Text', icon: 'pi pi-align-left' },
  { tool: 'image', label: 'Image', icon: 'pi pi-image' },
  { tool: 'person', label: 'Person', icon: 'pi pi-user' },
  { tool: 'video', label: 'Video', icon: 'pi pi-video' },
  { tool: 'icon', label: 'Icon', icon: 'pi pi-face-smile' },
  // doc 32 §10: country flags.
  { tool: 'flag', label: 'Flag', icon: 'pi pi-globe' },
  { tool: 'file', label: 'File', icon: 'pi pi-paperclip' },
]

export const CANVAS_TOOLS: readonly Tool[] = TOOL_INFO.map((t) => t.tool)
/** On a matrix map the items place themselves: free elements only (doc 01 §12.8), person cards among them. */
export const MATRIX_TOOLS: readonly Tool[] = [
  'select',
  'hand',
  'rect',
  'ellipse',
  'line',
  'text',
  'image',
  'person',
  'video',
  'icon',
  'flag',
  'file',
]

/** A tool that places an item card (initiatives are submitted with a form, doc 20 §6.3: no tool). */
export function isItemTool(tool: Tool): tool is Extract<Tool, ItemType> {
  return tool === 'note' || tool === 'idea' || tool === 'lead' || tool === 'project'
}

/** A tool that places or draws something (not Select or Hand). */
export function isPlacingTool(tool: Tool): boolean {
  return tool !== 'select' && tool !== 'hand'
}

/**
 * What a placing tool asks the host for (`requestItem`, `requestMilestone`, `requestProject`, `requestImage`,
 * `requestPerson`, `requestVideo`): the host offers *Create new* / *Add existing* (or a picker, an upload) and calls
 * `place` with the chosen id – the canvas then adds the element where the user clicked – or `cancel`.
 */
export interface PlaceRequest<Extra = object> {
  at: Point
  place: (id: string, options?: { width?: number; height?: number }) => void
  cancel: () => void
  /** Items already on the map (Add existing marks them). */
  onMap: ReadonlySet<string>
  extra: Extra
}

export type ItemRequest = PlaceRequest<{ type: ItemType }>
/** An image to store: picked by the host, or pasted (`file`). */
export type ImageRequest = PlaceRequest<{ file: File | null }>
/** A person of the directory (`place` with the person's id). */
export type PersonRequest = PlaceRequest

/** What a video element is (doc 13 §3): its upload or its link, the poster, the duration, the title. */
export interface VideoChoice {
  fileId: string | null
  url: string | null
  posterFileId: string | null
  durationS: number | null
  title: string
  /** The video's size in pixels (the element keeps its aspect). */
  width?: number | null
  height?: number | null
}

/** A video to place: picked or linked in the host's dialog, or dropped or pasted (`file`, `url`). */
/** A map's file, stored (doc 21 §5): its id, a PDF's preview and page, the preview's size, the title. */
export interface FileChoice {
  fileId: string
  previewFileId: string | null
  page: number | null
  pageCount: number | null
  width: number | null
  height: number | null
  title: string
  /** The file's name and size, for its tile (no lookup while drawing). */
  fileName: string
  sizeBytes: number
}

/** A file to put on the map: dropped or pasted (`file`), or to be picked (the *File* tool). */
export interface FileRequest extends Omit<PlaceRequest<{ file: File | null }>, 'place'> {
  place: (file: FileChoice) => void
}

export interface VideoRequest extends Omit<PlaceRequest<{ file: File | null; url: string | null }>, 'place'> {
  place: (video: VideoChoice) => void
}

/** Default sizes of new elements. */
export const SIZES = {
  card: { width: 220, height: 92 },
  cardExpanded: { width: 260, height: 220 },
  milestone: { width: 180, height: 36 },
  timeline: { width: 520, height: 110 },
  rect: { width: 180, height: 110 },
  ellipse: { width: 160, height: 110 },
  text: { width: 200, height: 40 },
  image: { width: 240, height: 160 },
  line: { width: 160, height: 0 },
  /** An expanded person card (the MCP's add_person_to_map uses the same); compact: the name only. */
  person: { width: 240, height: 76 },
  personCompact: { width: 200, height: 44 },
  video: { width: 320, height: 180 },
  icon: { width: 48, height: 48 },
  /** A flag (doc 32 §10.1): 4:3. */
  flag: { width: 64, height: 48 },
  /** A file (doc 21 §5.2): A4 portrait for a PDF's page; another file's tile. */
  file: { width: 240, height: 340 },
  fileTile: { width: 240, height: 120 },
} as const
