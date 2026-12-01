import { LIMITS } from './sandbox/app'
import { MAX_DEPTH } from './elements/layout'
import {
  acceptParts,
  checkElement,
  describeElement,
  elementEntry,
  elementValue,
  flattenScreen,
  initialValue,
  isEmptyValue,
  type Declaration,
} from './elements/registry'

/**
 * The screen a run declared, and the values on it (docs/25-apps.md §5.2, §5.4; PLM's `js/script.js`): each element checked
 * against its entry, the inputs' values collected for a run, the values kept, the files chosen and read. No DOM: the
 * tests and the agent's runs (agent.ts) use it too.
 */

export interface Problem {
  text: string
  line: number | null
}

/**
 * The screen as it is drawn: each element checked, only its known keys kept, and the problems found, each with its line.
 * An element with a problem is left out; so is a name used twice among the inputs, buttons, drawings and kept values,
 * and whatever is past the screen's room, or its drawings'.
 */
export function checkScreen(
  ui: unknown,
  limits: { screenBytes: number; drawingBytes: number } = LIMITS,
): { screen: Declaration[]; problems: Problem[]; notes: Problem[] } {
  const problems: Problem[] = []
  const notes: Problem[] = []
  const names = new Set<string>()
  let size = 2
  let drawings = 0
  let full = false

  /** One list of elements – the screen, or a container's children (P32) – checked; deeper lists the same way. */
  const check = (list: readonly unknown[], depth: number): Declaration[] => {
    const out: Declaration[] = []
    for (const raw of list) {
      if (full) break
      // `cond && pgpm.x()` and `cond ? pgpm.x() : null`: nothing, not a mistake (the reference says so).
      if (raw === null || raw === undefined || raw === false) continue
      const lineOf = (raw as { line?: unknown } | null)?.line
      const line = Number.isInteger(lineOf) && (lineOf as number) > 0 ? (lineOf as number) : null
      const checked = checkElement(raw)
      let declaration = checked.declaration
      const found = checked.problems
      const entry = elementEntry(declaration?.kind)
      const named = !!(declaration && entry && (entry.input || entry.press || entry.named))
      if (named && names.has(declaration!.name as string)) {
        found.push(`the name ${declaration!.name as string} is used twice on this screen.`)
      }
      if (declaration && entry?.nest && !found.length) {
        if (depth >= MAX_DEPTH) found.push(`containers may go at most ${MAX_DEPTH} deep.`)
        else {
          if (named) names.add(declaration.name as string)
          declaration = entry.nest.withLists(
            declaration,
            entry.nest.lists(declaration).map((children) => check(children, depth + 1)),
          )
        }
      }
      if (found.length || !declaration) {
        problems.push({ text: `${describeElement(raw)}: ${found[0]} It is left out of the screen.`, line })
        continue
      }
      if (depth === 0) {
        const bytes = JSON.stringify(declaration).length + 1
        if (declaration.kind === 'canvas') drawings += bytes
        else size += bytes
        if (size > limits.screenBytes || drawings > limits.drawingBytes) {
          problems.push({
            text:
              size > limits.screenBytes
                ? `The screen is more than ${limits.screenBytes >> 10} KiB, so it ends there.`
                : `The screen’s drawings are more than ${limits.drawingBytes >> 10} KiB, so it ends there.`,
            line,
          })
          full = true
          break
        }
      }
      if (named) names.add(declaration.name as string)
      for (const text of checked.notes) notes.push({ text: `${describeElement(raw)}: ${text}`, line })
      out.push({ ...declaration, line })
    }
    return out
  }

  const screen = check(Array.isArray(ui) ? ui : [], 0)
  return { screen, problems, notes }
}

/** The values typed on a screen, by input name: text, numbers and flags. Not keyed by anything a prototype has. */
export function normaliseValues(value: unknown): Record<string, string | number | boolean> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  // A list or a range (P32's multiSelect, dateRange …) is kept as its JSON text.
  return Object.fromEntries(
    Object.entries(value)
      .filter(
        ([name, raw]) =>
          name !== '__proto__' && ['string', 'number', 'boolean', 'object'].includes(typeof raw) && raw !== null,
      )
      .map(([name, raw]) => [name, typeof raw === 'object' ? JSON.stringify(raw) : raw]),
  ) as Record<string, string | number | boolean>
}

/** An input's raw value: what was typed into it, or what it starts with. */
export const rawValue = (d: Declaration, values: Record<string, unknown>) =>
  Object.hasOwn(values, d.name as string) ? values[d.name as string] : initialValue(d)

/** The inputs of a screen, in order. */
export const screenInputs = (screen: readonly Declaration[]) =>
  flattenScreen(screen).filter((d) => elementEntry(d?.kind)?.input)

/** The values a run carries to the next with pgpm.keep(): its screen's `keep` declarations. */
export const keptValues = (screen: readonly Declaration[] | null | undefined) =>
  flattenScreen(screen ?? []).filter((d) => elementEntry(d?.kind)?.kept)

/**
 * What a run is handed, `inputs` by name, from the screen and the values on it, and the values kept with pgpm.keep();
 * and the required inputs left empty, by their labels, which stop a press before anything runs. A file input's value is
 * the file chosen on the screen, never anything in `values`.
 */
export function collectInputs(
  screen: readonly Declaration[],
  values: Record<string, unknown>,
  kept: Record<string, unknown>,
  files: ReadonlyMap<string, unknown> = new Map(),
): { inputs: Record<string, unknown>; missing: string[] } {
  const typed = normaliseValues(values)
  const inputs: Record<string, unknown> = {}
  const missing: string[] = []
  for (const d of screenInputs(screen)) {
    const entry = elementEntry(d.kind)!
    const value = entry.file
      ? elementValue(d, files.get(d.name as string) ?? null)
      : elementValue(d, rawValue(d, typed))
    inputs[d.name as string] = value
    if (d.required && isEmptyValue(value)) missing.push(String(d.label ?? '') || (d.name as string))
  }
  for (const [name, value] of Object.entries(kept)) {
    if (name !== '__proto__' && !Object.hasOwn(inputs, name)) inputs[name] = value
  }
  return { inputs, missing }
}

// --- a file chosen on the screen (PLM docs/34 "F") ----------------------------------------------------------------------

/** How much of a file is looked at for a zero byte, to tell text from bytes. */
const SNIFF_BYTES = 8 * 1024

const MIB = 1024 * 1024
const mib = (bytes: number) => `${(bytes / MIB).toFixed(1)} MiB`

/** What Windows-1252 makes of the bytes 0x80 to 0x9F (the Encoding Standard's table). */
const WINDOWS_1252_C1 = [
  0x20ac, 0x81, 0x201a, 0x192, 0x201e, 0x2026, 0x2020, 0x2021, 0x2c6, 0x2030, 0x160, 0x2039, 0x152, 0x8d, 0x17d, 0x8f,
  0x90, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x2dc, 0x2122, 0x161, 0x203a, 0x153, 0x9d, 0x17e, 0x178,
]

/** Bytes read as Windows-1252, which never fails, the same wherever it is read. */
export const windows1252 = (bytes: Uint8Array) =>
  new TextDecoder('windows-1252')
    .decode(bytes)
    .replace(/[\u0080-\u009f]/g, (c) => String.fromCharCode(WINDOWS_1252_C1[c.charCodeAt(0) - 0x80]!))

/** Whether a file is one an `accept` takes: by its extension, or by its MIME type. */
export function accepts(accept: unknown, file: { name?: string; type?: string }): boolean {
  const parts = acceptParts(accept)
  if (!parts.length) return true
  const name = String(file?.name ?? '').toLowerCase()
  const mime = String(file?.type ?? '')
    .split(';')[0]!
    .trim()
    .toLowerCase()
  return parts.some((part) => {
    if (part.startsWith('.')) return name.endsWith(part)
    if (part.endsWith('/*')) return mime.startsWith(part.slice(0, -1))
    return mime === part
  })
}

function base64Of(bytes: Uint8Array): string {
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(text)
}

export interface ReadFile {
  name: string
  mime: string
  size: number
  encoding?: 'utf-8' | 'windows-1252'
  text?: string
  base64?: string
}

async function readOne(file: File, d: Declaration): Promise<ReadFile | { problem: string }> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const about = { name: String(file.name ?? ''), mime: String(file.type ?? ''), size: bytes.length }
  if (d?.as === 'base64') return { ...about, base64: base64Of(bytes) }
  if (bytes.subarray(0, SNIFF_BYTES).includes(0)) {
    return { problem: `${about.name} is not text: read it with as: 'base64'.` }
  }
  const wanted = (d?.encoding as string | undefined) ?? 'auto'
  if (wanted !== 'windows-1252') {
    try {
      return { ...about, encoding: 'utf-8', text: new TextDecoder('utf-8', { fatal: true }).decode(bytes) }
    } catch {
      if (wanted === 'utf-8') return { problem: `${about.name} is not UTF-8: read it with encoding: 'windows-1252'.` }
    }
  }
  const mark = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0
  return { ...about, encoding: 'windows-1252', text: windows1252(bytes.subarray(mark)) }
}

/**
 * A file chosen for a file input, read as its declaration says, on the device and offline: the value the code gets, or
 * `{ problem }`. With `multiple`, a list in the order chosen.
 */
export async function readFile(
  file: File | readonly File[] | FileList,
  d: Declaration,
  limit = LIMITS.fileBytes,
): Promise<ReadFile | ReadFile[] | { problem: string }> {
  const chosen = d?.multiple ? [...(file as Iterable<File>)] : [file as File]
  const list = chosen.filter((one) => one && typeof one.arrayBuffer === 'function')
  if (!list.length) return { problem: 'No file was chosen.' }
  const total = list.reduce((sum, one) => sum + one.size, 0)
  if (total > limit) {
    const most = `${limit / MIB} MiB`
    return {
      problem:
        list.length === 1
          ? `${list[0]!.name} is ${mib(total)}; a file may be at most ${most}.`
          : `These ${list.length} files are ${mib(total)} together; together they may be at most ${most}.`,
    }
  }
  const refused = list.find((one) => !accepts(d?.accept, one))
  if (refused) {
    return { problem: `${refused.name} is not a file this input takes: ${acceptParts(d.accept).join(', ')}.` }
  }
  const read: ReadFile[] = []
  for (const one of list) {
    const value = await readOne(one, d)
    if ('problem' in value) return value
    read.push(value)
  }
  return d?.multiple ? read : read[0]!
}

const readsAs = (d: Declaration) =>
  JSON.stringify([d.multiple === true, d.as ?? 'text', d.encoding ?? 'auto', acceptParts(d.accept)])

/** The files chosen that stay once a run has declared the next screen: same name, read alike. */
export function declaredFiles<T>(
  files: ReadonlyMap<string, T>,
  before: readonly Declaration[],
  after: readonly Declaration[],
): Map<string, T> {
  const fileInputs = (screen: readonly Declaration[]) =>
    new Map(
      screenInputs(screen)
        .filter((d) => elementEntry(d.kind)?.file)
        .map((d) => [d.name as string, d]),
    )
  const was = fileInputs(before)
  const now = fileInputs(after)
  return new Map(
    [...files].filter(
      ([name]) => was.has(name) && now.has(name) && readsAs(was.get(name)!) === readsAs(now.get(name)!),
    ),
  )
}
