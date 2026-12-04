<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { usePreferences } from '@/stores/preferences'
import type { AppMode } from '../api/members'
import { defineTheme, fontFamily, monaco, refreshFields, useMode } from './typescript'

/**
 * An app's code (docs/25-apps.md §7.3): Monaco with JavaScript and the TypeScript service (suggestions from the API and
 * the user's field keys, problems underlined while typing), PGPM's theme, JetBrains Mono, minimap on. A run's error is a
 * marker at its line; lines a change of the AI touched are highlighted for 3 s. Read-only when the user can't change it,
 * and while the AI changes it (`readonlyMessage` says why). Ctrl/⌘S saves, Ctrl/⌘Enter runs the text unsaved.
 */
const props = withDefaults(
  defineProps<{
    modelValue: string
    appId: string
    readonly?: boolean
    readonlyMessage?: string
    /** A run's error, drawn as a marker. */
    problem?: { line: number; column: number; message: string } | null
    /** Lines to highlight for a moment (the AI's change). */
    highlight?: { from: number; to: number } | null
    /** The app's mode: its `pgpm` is typed as that mode has it (docs/30-live-apps.md §8.4). */
    mode?: AppMode
  }>(),
  { readonly: false, readonlyMessage: '', problem: null, highlight: null, mode: 'run' },
)
const emit = defineEmits<{ 'update:modelValue': [code: string]; save: []; run: [] }>()

const preferences = usePreferences()
const host = ref<HTMLElement | null>(null)
const editor = shallowRef<monaco.editor.IStandaloneCodeEditor | null>(null)
let model: monaco.editor.ITextModel | null = null
let decorations: monaco.editor.IEditorDecorationsCollection | null = null
let fade: ReturnType<typeof setTimeout> | undefined

onMounted(async () => {
  await refreshFields(props.mode)
  model = monaco.editor.createModel(
    props.modelValue,
    'javascript',
    monaco.Uri.parse(`file:///pgpm/app-${props.appId}.js`),
  )
  const created = monaco.editor.create(host.value!, {
    model,
    theme: defineTheme(preferences.isDark(), preferences.highContrast),
    ariaLabel: 'App code',
    automaticLayout: true,
    minimap: { enabled: true },
    fontFamily,
    fontSize: 13,
    lineHeight: 20,
    tabSize: 2,
    insertSpaces: true,
    lineNumbers: 'on',
    folding: true,
    stickyScroll: { enabled: true },
    scrollBeyondLastLine: false,
    renderWhitespace: 'selection',
    bracketPairColorization: { enabled: true },
    fixedOverflowWidgets: true,
    readOnly: props.readonly,
    readOnlyMessage: { value: props.readonlyMessage || 'You can’t change this app’s code.' },
    lightbulb: { enabled: monaco.editor.ShowLightbulbIconMode.Off },
  })
  created.onDidChangeModelContent(() => {
    const value = created.getValue()
    if (value !== props.modelValue) emit('update:modelValue', value)
  })
  created.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => emit('save'))
  created.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => emit('run'))
  decorations = created.createDecorationsCollection()
  editor.value = created
  showProblem()
})

onBeforeUnmount(() => {
  clearTimeout(fade)
  editor.value?.dispose()
  model?.dispose()
})

/** A value from outside (the AI's change, a restore) replaces the text, keeping the undo stack and the view. */
watch(
  () => props.modelValue,
  (value) => {
    const e = editor.value
    if (!e || !model || e.getValue() === value) return
    const view = e.saveViewState()
    model.pushEditOperations([], [{ range: model.getFullModelRange(), text: value }], () => null)
    if (view) e.restoreViewState(view)
  },
)

watch(
  () => props.mode,
  (mode) => useMode(mode),
)

watch(
  () => [props.readonly, props.readonlyMessage] as const,
  ([readonly, message]) =>
    editor.value?.updateOptions({
      readOnly: readonly,
      readOnlyMessage: { value: message || 'You can’t change this app’s code.' },
    }),
)

watch([preferences.isDark, () => preferences.highContrast], ([dark, highContrast]) =>
  monaco.editor.setTheme(defineTheme(dark, highContrast)),
)

function showProblem() {
  if (!model) return
  const p = props.problem
  monaco.editor.setModelMarkers(
    model,
    'pgpm-run',
    p && p.line > 0
      ? [
          {
            severity: monaco.MarkerSeverity.Error,
            message: p.message,
            startLineNumber: p.line,
            startColumn: Math.max(1, p.column),
            endLineNumber: p.line,
            endColumn: model.getLineMaxColumn(Math.min(p.line, model.getLineCount())),
          },
        ]
      : [],
  )
}
watch(() => props.problem, showProblem)

watch(
  () => props.highlight,
  (range) => {
    if (!range || !decorations) return
    decorations.set([
      {
        range: new monaco.Range(range.from, 1, Math.max(range.from, range.to), 1),
        options: {
          isWholeLine: true,
          className: 'app-code-changed',
          linesDecorationsClassName: 'app-code-changed-gutter',
        },
      },
    ])
    editor.value?.revealLinesInCenterIfOutsideViewport(range.from, range.to)
    clearTimeout(fade)
    fade = setTimeout(() => decorations?.clear(), 3000)
  },
)

/** Puts the cursor at a line (an Output error, a proposal's "line N"). */
function goTo(line: number, column = 1) {
  const e = editor.value
  if (!e) return
  e.revealLineInCenter(line)
  e.setPosition({ lineNumber: line, column })
  e.focus()
}

defineExpose({ goTo })
</script>

<template>
  <div ref="host" class="app-code-editor" data-testid="app-code-editor" />
</template>

<style scoped>
.app-code-editor {
  min-height: 24rem;
  height: 100%;
  border: 1px solid var(--pgpm-border);
  border-radius: var(--p-border-radius-md, 6px);
  overflow: hidden;
}

:deep(.app-code-changed) {
  background: color-mix(in srgb, var(--p-primary-color) 14%, transparent);
}

:deep(.app-code-changed-gutter) {
  border-left: 3px solid var(--p-primary-color);
}
</style>
