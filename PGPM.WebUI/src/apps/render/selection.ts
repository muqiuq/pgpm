import { shallowRef, type ShallowRef } from 'vue'
import type { Point } from '../elements/drawing'
import type { ScreenContext } from './context'

/**
 * The rows picked in the screen's tables (`select: 'many'`, docs/25-apps.md §6.3), which the next press carries as
 * `pgpm.selection` – whichever button, card action, chart or row it is. Kept by screen (its context), each table's
 * picks under its own key, in the order the tables were picked in.
 */
const byScreen = new WeakMap<ScreenContext, ShallowRef<Map<symbol, unknown[]>>>()

function picks(ctx: ScreenContext): ShallowRef<Map<symbol, unknown[]>> {
  let found = byScreen.get(ctx)
  if (!found) {
    found = shallowRef(new Map())
    byScreen.set(ctx, found)
  }
  return found
}

/** A table's picked rows; an empty list takes its picks away. */
export function setSelection(ctx: ScreenContext, table: symbol, rows: readonly unknown[]): void {
  const next = new Map(picks(ctx).value)
  if (rows.length) next.set(table, [...rows])
  else next.delete(table)
  picks(ctx).value = next
}

/** Every row picked on the screen. */
export function selectionOf(ctx: ScreenContext): unknown[] {
  return [...picks(ctx).value.values()].flat()
}

/** A press with the screen's picked rows. */
export function pressWith(ctx: ScreenContext, name: string, extra: { point?: Point | null; row?: unknown } = {}): void {
  ctx.press(name, { ...extra, selection: selectionOf(ctx) })
}
