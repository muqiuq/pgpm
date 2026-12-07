import { allItemTypes, type ItemType } from '@/domain/itemTypeFacts'
import type { FieldConfig, FieldType } from '@/domain/score'
import type { View } from './panZoom'
import type { MatrixConfig, Quadrant } from './matrixLayout'

/**
 * The rows a map works with (data model §6–§9, §13), as the client stores them: snake_case columns, jsonb members as
 * nested objects. Only the columns the map UI reads are typed; a row may carry more (synced-row columns, other
 * columns), which the map keeps as they are.
 */

export type { ItemType }
export type Access = 'read' | 'edit' | 'manage'
export type ElementKind =
  | 'item'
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

export const ITEM_TYPES: readonly ItemType[] = allItemTypes

/** `maps.settings`. */
export interface MapSettings {
  background?: string | null
  grid?: boolean
  snap?: boolean
  gridSize?: number
  /**
   * What the item cards show as badges, in this order: field keys (scores, ratings, numbers) and `report:last`, the
   * item's last status report (doc 16 §2.6, cards.ts `LAST_REPORT_BADGE`).
   */
  cardBadges?: string[]
  /** The cards show projects' status lines (doc 10); absent: yes. */
  cardStatusLine?: boolean
  /** The cards show the items' traffic lights (doc 32 §5.1); absent: yes. */
  cardHealth?: boolean
}

/** `maps.matrix`: the layout's configuration and which items appear. */
export interface MatrixSettings extends MatrixConfig {
  filter?: {
    types?: ItemType[] | null
    statusIds?: string[] | null
    templateIds?: string[] | null
    /** Shared with these groups: applied by the data source (it knows the shares). */
    groupIds?: string[] | null
  } | null
}

export interface MapRow {
  id: string
  kind: 'canvas' | 'matrix'
  name: string
  description?: string | null
  owner_user_id?: string | null
  settings?: MapSettings | null
  matrix?: MatrixSettings | null
  default_view?: MapFilter | null
  is_template?: boolean
  template_source_id?: string | null
  access?: Access
  [column: string]: unknown
}

export interface LayerRow {
  id: string
  map_id: string
  name: string
  /** Fractional key: higher is on top. */
  sort_order: string
  is_visible: boolean
  is_locked: boolean
  /**
   * With `is_locked`: its elements can't be changed, but a click still selects them (doc 24 §4, *Locked, selectable*);
   * without, a click goes through them. Missing on rows a device got before: false.
   */
  locked_selectable?: boolean
  [column: string]: unknown
}

/** A layer's lock as the layer panel offers it (doc 24 §4.2). */
export type LockMode = 'unlocked' | 'locked' | 'selectable'

export function lockModeOf(layer: Pick<LayerRow, 'is_locked' | 'locked_selectable'>): LockMode {
  return !layer.is_locked ? 'unlocked' : layer.locked_selectable ? 'selectable' : 'locked'
}

/** Clicks go through its elements: locked, and not selectable. */
export function clicksGoThrough(layer: Pick<LayerRow, 'is_locked' | 'locked_selectable'>): boolean {
  return layer.is_locked && !layer.locked_selectable
}

export type StrokeStyle = 'solid' | 'dashed' | 'dotted'
export type ArrowHead = 'none' | 'arrow' | 'triangle' | 'dot'
export type TextAlign = 'left' | 'center' | 'right'
export type LineType = 'straight' | 'elbow'

/** `map_elements.style` (data model §9), every key optional. */
export interface ElementStyle {
  fill?: string | null
  stroke?: string | null
  strokeWidth?: number
  strokeStyle?: StrokeStyle
  opacity?: number
  radius?: number
  fontSize?: number
  bold?: boolean
  italic?: boolean
  textColor?: string | null
  align?: TextAlign
  arrowStart?: ArrowHead
  arrowEnd?: ArrowHead
  lineType?: LineType
  /** flag (doc 32 §10.1): its outline */
  shape?: 'rect' | 'rounded' | 'circle'
}

/** `map_elements.config` by kind. */
export interface ElementConfig {
  /** item, person */
  size?: 'compact' | 'expanded'
  /** timeline */
  orientation?: 'horizontal' | 'vertical'
  spacing?: 'even' | 'date'
  milestoneIds?: string[] | null
  showDates?: boolean
  showLabels?: boolean
  /** video (doc 13 §3): an upload (`file_id`) or a link (`url`) */
  source?: 'file' | 'link'
  url?: string | null
  /** A map image: made by the browser from an upload, or pasted on a link's tile. */
  posterFileId?: string | null
  durationS?: number | null
  title?: string | null
  /** icon (doc 21 §7): one of icons.ts' keys */
  icon?: string | null
  /** flag (doc 32 §10): a country's ISO 3166-1 alpha-2 code in lower case, `eu` or `un` */
  flag?: string | null
  /** file (doc 21 §5): a PDF's page shown – its picture, a map image –, and how many pages it has */
  previewFileId?: string | null
  page?: number | null
  pageCount?: number | null
  [member: string]: unknown
}

export type LinePoints = [number, number][]

export interface ElementRow {
  id: string
  map_id: string
  layer_id: string
  kind: ElementKind
  /** Fractional key within the layer. */
  z: string
  x: number
  y: number
  width: number
  height: number
  item_id?: string | null
  milestone_id?: string | null
  project_id?: string | null
  person_id?: string | null
  file_id?: string | null
  text?: string | null
  /** line: `[[x1,y1],[x2,y2]]` relative to x, y (the fallback for connected ends). */
  points?: LinePoints | null
  start_element_id?: string | null
  end_element_id?: string | null
  style?: ElementStyle | null
  config?: ElementConfig | null
  [column: string]: unknown
}

export interface ItemRow {
  id: string
  type: ItemType
  number?: number | null
  title: string
  description?: string | null
  color?: string | null
  image_file_id?: string | null
  status_id?: string | null
  status_changed_at?: string | null
  project_template_id?: string | null
  /** A project's status line (doc 10), who wrote it when (a user id). */
  status_line?: string | null
  status_line_changed_at?: string | null
  status_line_changed_by?: string | null
  /** The traffic light (doc 32 §5), switched off per item. */
  health?: 'green' | 'yellow' | 'red' | null
  health_off?: boolean
  /** A meeting note's start (doc 32 §9). */
  meeting_start?: string | null
  access?: Access
  [column: string]: unknown
}

export interface StatusRow {
  id: string
  item_type: ItemType
  name: string
  color: string
  icon?: string | null
  category: 'open' | 'active' | 'closed'
  sort_order: number
  max_days?: number | null
  is_archived?: boolean
  [column: string]: unknown
}

export type MilestoneStatus = 'planned' | 'in_progress' | 'done' | 'cancelled'
export type GateDecision = 'pending' | 'go' | 'no_go' | 'iterate' | 'pivot' | 'park'

export interface MilestoneRow {
  id: string
  item_id: string
  kind: 'milestone' | 'gate'
  title: string
  description?: string | null
  due_date?: string | null
  status: MilestoneStatus
  completed_at?: string | null
  decision?: GateDecision | null
  decision_note?: string | null
  color?: string | null
  sort_order: string
  [column: string]: unknown
}

export interface DodItemRow {
  id: string
  milestone_id: string
  text: string
  state: 'open' | 'done' | 'na'
  note?: string | null
  sort_order: string
  [column: string]: unknown
}

export type LinkRelation = 'contributes_to' | 'learning_of' | 'depends_on' | 'related'

export interface LinkRow {
  id: string
  from_item_id: string
  to_item_id: string
  relation: LinkRelation
  [column: string]: unknown
}

export interface AssignmentRow {
  id: string
  item_id?: string | null
  milestone_id?: string | null
  person_id: string
  role?: string | null
  [column: string]: unknown
}

export interface PersonRow {
  id: string
  display_name: string
  email?: string | null
  job_title?: string | null
  department?: string | null
  company_name?: string | null
  phone?: string | null
  mobile_phone?: string | null
  /** `Member` or `Guest` (Entra). */
  user_type?: string | null
  is_active?: boolean
  notes?: string | null
  [column: string]: unknown
}

export interface FieldDefinitionRow {
  id: string
  key: string
  label: string
  type: FieldType
  config?: FieldConfig | null
  is_archived?: boolean
  [column: string]: unknown
}

export interface FieldValueRow {
  id: string
  item_id: string
  field_id: string
  value: unknown
  [column: string]: unknown
}

/** `report_types` (doc 16 §3) as a card's *Last report* badge shows it. `icon`: a PrimeIcons name (`pi-clock`). */
export interface ReportTypeRow {
  id: string
  name: string
  icon?: string | null
  needs_attention: boolean
  [column: string]: unknown
}

/** `status_reports` (doc 16 §3): an item's report, as a card's *Last report* badge reads it. */
export interface StatusReportRow {
  id: string
  item_id: string
  type_id: string
  /** When it happened (`YYYY-MM-DD`). */
  occurred_on: string
  created_at?: string | null
  [column: string]: unknown
}

/**
 * What the visibility filter can hide by type (doc 01 §12.7): the item types, milestones (and timelines), person cards,
 * drawings (videos too).
 */
export type FilterType = ItemType | 'milestone' | 'person' | 'drawing'
export const FILTER_TYPES: readonly FilterType[] = [
  'note',
  'idea',
  'lead',
  'project',
  'initiative',
  'milestone',
  'person',
  'drawing',
]

/** A score (or number, rating) range: items without a value in it are hidden. */
export interface ScoreRange {
  field: string
  min?: number | null
  max?: number | null
}

/** The visibility filter (doc 01 §12.7); null or a missing member: no restriction. Also `maps.default_view`. */
export interface MapFilter {
  types?: FilterType[] | null
  statusIds?: string[] | null
  personIds?: string[] | null
  colors?: string[] | null
  templateIds?: string[] | null
  quadrants?: Quadrant[] | null
  score?: ScoreRange | null
}

/** `user_settings` `map:<id>` (data model §13): the personal view of a map. */
export interface MapViewSettings extends MapFilter {
  hiddenLayerIds?: string[]
  showLinks?: boolean
  /** Dashed connectors from person cards to the cards of the items they are assigned to (doc 13 §2.1). */
  showAssignments?: boolean
  showMinimap?: boolean
  viewport?: View | null
}
