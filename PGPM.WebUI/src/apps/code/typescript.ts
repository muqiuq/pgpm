import { localDb } from '@/local/db'
import { buildCatalogue } from '@/local/catalogue'
import type { FieldDefinitionRow, SectionRow } from '@/local/rows'
import { defineTheme, fontFamily, monaco } from '@/components/markdown/monacoSetup'
import type { AppMode } from '../api/members'
import { apiDeclarations, fieldDeclarations, type FieldType } from './appTypes'
import type { TypeProblem } from './typecheck'
// The TypeScript service and its worker (docs/25-apps.md §7.3, D11): loaded with the code view only.
import 'monaco-editor/languages/definitions/javascript/register'
import * as ts from 'monaco-editor/languages/features/typescript/register'
import TsWorker from 'monaco-editor/languages/features/typescript/ts.worker?worker'
import EditorWorker from 'monaco-editor/editor/editor.worker?worker'

/**
 * Monaco's TypeScript service for apps (docs/25-apps.md §7.3, §9.4 layer 3): JavaScript checked against the declarations
 * of appTypes.ts (`checkJs`), with the user's fields. The code view's editor uses it for suggestions and underlines; the
 * chat's checks use {@link checkTypes} on a model of their own. The worker is PGPM's own (worker-src 'self').
 */

self.MonacoEnvironment = {
  getWorker: (_id: string, label: string) =>
    label === 'typescript' || label === 'javascript' ? new TsWorker() : new EditorWorker(),
}

const defaults = ts.javascriptDefaults
defaults.setCompilerOptions({
  target: ts.ScriptTarget.ES2020,
  lib: ['es2023'],
  allowJs: true,
  checkJs: true,
  noEmit: true,
  strict: false,
  noImplicitAny: false,
  allowNonTsExtensions: true,
})
defaults.setDiagnosticsOptions({ noSemanticValidation: false, noSyntaxValidation: false, onlyVisible: false })
defaults.setEagerModelSync(true)

let apiLib: { dispose(): void } | null = null
let apiMode: AppMode | null = null
let fieldLib: { dispose(): void } | null = null
let fieldsKey = ''

/**
 * The API's declarations for an app's mode (docs/30-live-apps.md §8.4): a run app's `pgpm` has no timers, a live app's no
 * press abilities. The service has one set at a time: the editor's app's, or the check's.
 */
export function useMode(mode: AppMode = 'run') {
  if (apiLib && apiMode === mode) return
  apiLib?.dispose()
  apiMode = mode
  apiLib = defaults.addExtraLib(apiDeclarations(mode), 'file:///pgpm/app-api.d.ts')
}

/** The user's fields, from the device's catalogue (the sections they may see). */
export async function refreshFields(mode?: AppMode): Promise<void> {
  useMode(mode ?? apiMode ?? 'run')
  const db = localDb()
  const [sections, fields] = await Promise.all([
    db.synced('sections').toArray() as unknown as Promise<SectionRow[]>,
    db.synced('field_definitions').toArray() as unknown as Promise<FieldDefinitionRow[]>,
  ])
  const catalogue = buildCatalogue(sections, fields)
  const list: FieldType[] = catalogue.fields.map((f) => ({
    key: f.key,
    label: f.label,
    type: f.type,
    options: Array.isArray((f.config as { options?: { label?: string; id: string }[] })?.options)
      ? (f.config as { options: { label?: string; id: string }[] }).options.map((o) => o.label ?? o.id)
      : undefined,
  }))
  const text = fieldDeclarations(list)
  if (text === fieldsKey) return
  fieldsKey = text
  fieldLib?.dispose()
  fieldLib = defaults.addExtraLib(text, 'file:///pgpm/app-fields.d.ts')
}

let checks = 0

/** The code's problems as the type check sees them (at most 20): never throws, none when the service can't start. */
export async function checkTypes(code: string, mode: AppMode = 'run'): Promise<TypeProblem[]> {
  try {
    await refreshFields(mode)
    const uri = monaco.Uri.parse(`file:///pgpm/check-${++checks}.js`)
    const model = monaco.editor.createModel(code, 'javascript', uri)
    try {
      const worker = await (await ts.getJavaScriptWorker())(uri)
      const [syntax, semantic] = await Promise.all([
        worker.getSyntacticDiagnostics(uri.toString()),
        worker.getSemanticDiagnostics(uri.toString()),
      ])
      return [...syntax, ...semantic]
        .filter((d) => d.start !== undefined)
        .slice(0, 20)
        .map((d) => {
          const position = model.getPositionAt(d.start ?? 0)
          const message = typeof d.messageText === 'string' ? d.messageText : d.messageText.messageText
          return { line: position.lineNumber, column: position.column, message }
        })
    } finally {
      model.dispose()
    }
  } catch {
    return []
  }
}

export { defineTheme, fontFamily, monaco }
