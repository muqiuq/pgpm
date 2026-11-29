import { ref } from 'vue'

/**
 * The icons a map takes (doc 21 §7.1): eleven symbols drawn in a 24 × 24 box as plain SVG – no font, no emoji, no file –,
 * the same everywhere, sharp at every zoom, offline. A coloured disc with a white symbol, the faces yellow with a dark
 * outline (3:1 against both themes' backgrounds), the heart on its own. Fixed in code (decision #24); the key is what
 * `map_elements.config.icon` stores and the server checks (`MapElementsTable`).
 */

export const ICON_KEYS = [
  'good',
  'bad',
  'to_review',
  'accepted',
  'declined',
  'check',
  'pending',
  'happy',
  'funny',
  'heart',
  'laughter',
] as const

export type IconKey = (typeof ICON_KEYS)[number]

/** One shape of a symbol, in the 24 × 24 box. `fill`/`stroke`: a colour, `bg` the icon's colour, `fg` white. */
export interface IconShape {
  d?: string
  circle?: { cx: number; cy: number; r: number }
  fill?: string
  stroke?: string
  width?: number
}

export interface IconInfo {
  key: IconKey
  label: string
  /** The icon's colour: the disc, the heart. */
  color: string
  /** A disc behind the symbol, in `color`; with `outline` an edge in that colour (the light faces). */
  disc: boolean
  outline?: string
  /** The symbol turned (degrees, about the centre). */
  rotate?: number
  shapes: IconShape[]
}

const WHITE = '#ffffff'
const DARK = '#1f2937'
const face = { disc: true, outline: '#92400e' }
const thumb =
  'M8 11.2h2.2v6.6H8zM10.2 11.2l2.7-4.6c.9 0 1.5.7 1.4 1.6l-.4 2.6h2.9c.9 0 1.6.8 1.4 1.7l-.9 4.1c-.2.8-.9 1.3-1.7 1.3h-5.4'

export const ICONS: readonly IconInfo[] = [
  { key: 'good', label: 'Good', color: '#15803d', disc: true, shapes: [{ d: thumb, stroke: WHITE, width: 1.6 }] },
  {
    key: 'bad',
    label: 'Bad',
    color: '#b91c1c',
    disc: true,
    // The thumb turned upside down.
    rotate: 180,
    shapes: [{ d: thumb, stroke: WHITE, width: 1.6 }],
  },
  {
    key: 'to_review',
    label: 'To review',
    color: '#1d4ed8',
    disc: true,
    shapes: [
      { d: 'M4.5 12s2.8-5 7.5-5 7.5 5 7.5 5-2.8 5-7.5 5-7.5-5-7.5-5z', stroke: WHITE, width: 1.6 },
      { circle: { cx: 12, cy: 12, r: 2.3 }, fill: WHITE },
    ],
  },
  {
    key: 'accepted',
    label: 'Accepted',
    color: '#15803d',
    disc: true,
    shapes: [{ d: 'M7 12.4l3.3 3.3L17 9', stroke: WHITE, width: 2.4 }],
  },
  {
    key: 'declined',
    label: 'Declined',
    color: '#b91c1c',
    disc: true,
    shapes: [{ d: 'M8.2 8.2l7.6 7.6M15.8 8.2l-7.6 7.6', stroke: WHITE, width: 2.4 }],
  },
  {
    key: 'check',
    label: 'Check',
    color: '#0f766e',
    disc: false,
    shapes: [{ d: 'M3.5 12.8l5.6 5.6L20.5 6', stroke: 'bg', width: 3.2 }],
  },
  {
    key: 'pending',
    label: 'Pending',
    color: '#b45309',
    disc: true,
    shapes: [
      { d: 'M8.2 6h7.6M8.2 18h7.6', stroke: WHITE, width: 1.6 },
      { d: 'M9 6c0 3.6 5.8 4 5.8 6S9 14.4 9 18M15 6c0 3.6-5.8 4-5.8 6S15 14.4 15 18', stroke: WHITE, width: 1.4 },
    ],
  },
  {
    key: 'happy',
    label: 'Happy',
    color: '#facc15',
    ...face,
    shapes: [
      { circle: { cx: 9, cy: 10, r: 1.3 }, fill: DARK },
      { circle: { cx: 15, cy: 10, r: 1.3 }, fill: DARK },
      { d: 'M8 14.2c1 1.8 2.4 2.7 4 2.7s3-.9 4-2.7', stroke: DARK, width: 1.6 },
    ],
  },
  {
    key: 'funny',
    label: 'Funny',
    color: '#fb923c',
    ...face,
    shapes: [
      { d: 'M7.6 10.2h2.8', stroke: DARK, width: 1.6 },
      { circle: { cx: 15, cy: 10, r: 1.3 }, fill: DARK },
      { d: 'M8 14h8', stroke: DARK, width: 1.6 },
      { d: 'M11 14v2.3a1.5 1.5 0 0 0 3 0V14z', fill: '#dc2626' },
    ],
  },
  {
    key: 'heart',
    label: 'Heart',
    color: '#db2777',
    disc: false,
    shapes: [
      {
        d: 'M12 20.5s-7.6-4.6-9.2-9.2C1.6 7.9 3.7 4.6 7 4.6c2 0 3.4 1.1 5 3 1.6-1.9 3-3 5-3 3.3 0 5.4 3.3 4.2 6.7-1.6 4.6-9.2 9.2-9.2 9.2z',
        fill: 'bg',
      },
    ],
  },
  {
    key: 'laughter',
    label: 'Laughter',
    color: '#facc15',
    ...face,
    shapes: [
      { d: 'M7.4 10.6c.6-1.1 2-1.1 2.6 0M14 10.6c.6-1.1 2-1.1 2.6 0', stroke: DARK, width: 1.5 },
      { d: 'M7.4 13.2h9.2c0 2.7-2 4.7-4.6 4.7s-4.6-2-4.6-4.7z', fill: DARK },
      { circle: { cx: 4.6, cy: 13.4, r: 1.3 }, fill: '#38bdf8' },
      { circle: { cx: 19.4, cy: 13.4, r: 1.3 }, fill: '#38bdf8' },
    ],
  },
]

const byKey = new Map(ICONS.map((i) => [i.key, i]))

/** An icon by its key; an unknown one (a newer server's) shows as *To review*'s disc without a symbol. */
export function iconOf(key: unknown): IconInfo {
  return byKey.get(key as IconKey) ?? { key: 'to_review', label: 'Icon', color: '#64748b', disc: true, shapes: [] }
}

export function isIconKey(key: unknown): key is IconKey {
  return byKey.has(key as IconKey)
}

/** The icon the toolbar's palette chose: the next click with the *Icon* tool places it. */
export const chosenIcon = ref<IconKey>('accepted')
