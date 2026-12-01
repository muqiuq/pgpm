/**
 * The apps' chat as the browser sees it (docs/25-apps.md §9.1–§9.2): the server's chats, messages and run events
 * (PGPM/Apps/Harness/AppChats.cs, AppHarness.cs), typed for the panel. The JSON members the generated schema leaves
 * open (`JsonNode`) are typed here.
 */

/** A tool call the model made, as a stored message keeps it. */
export interface ToolCall {
  id: string
  name: string
  arguments: string
  kind?: string
}

/** A change's check (AppHarness `Summarise`): the browser's run of the new version. */
export interface StepCheck {
  status: string
  ms?: number | null
  error?: string | null
  line?: number | null
  warnings?: number
  types?: number
  elements?: Record<string, number> | null
}

/** What a tool's result says for the step line (AppHarness: `step`, the stored message's `checks`). */
export interface Step {
  ok: boolean
  summary?: string | null
  error?: string | null
  version?: number
  previous?: number
  added?: number
  removed?: number
  parse?: 'ok' | 'error'
  lint?: number
  check?: StepCheck
}

/** A stored message (AiChatMessageItem): the user's words, the model's text and calls, a tool's step. */
export interface ChatMessage {
  id: string
  seq: number
  turn: number
  role: 'user' | 'assistant' | 'tool'
  content: string | null
  reasoning: string | null
  toolCalls: ToolCall[] | null
  toolCallId: string | null
  toolName: string | null
  version: number | null
  checks: Step | null
  stopped: boolean
  error: string | null
  tokensIn: number
  tokensOut: number
  cost: number
  createdAt: string
}

/** One of one's own chats about an app (AiChatItem). */
export interface ChatItem {
  id: string
  appId: string
  title: string | null
  modelId: string | null
  effort: string | null
  createdAt: string
  updatedAt: string
  activeRunId: string | null
}

/** A model one may pick for the chat (AiModelChoiceItem). */
export interface ModelChoice {
  id: string
  label: string
  efforts: string[]
  defaultEffort: string | null
  vision: boolean
  isDefault: boolean
}

/** One event of a run: its number, type and data. */
export interface RunEvent {
  seq: number
  type: string
  data: Record<string, unknown>
}

/** One of the browser's tools the run waits for (`client_call`). */
export interface ClientCall {
  id: string
  name: string
  arguments: Record<string, unknown>
}

/** A tool's answer, as `tool-results` takes it. */
export interface ClientAnswer {
  id: string
  ok: boolean
  result?: unknown
  error?: string
}

/** What starts a run (AiRunRequest). */
export interface StartRequest {
  chatId?: string | null
  text: string
  modelId?: string | null
  effort?: string | null
  /** The answer to the model's question: the turn goes on. */
  answer?: boolean
  /** The last run of the app on this device, one line. */
  lastRun?: string | null
}

/** A version of an app (AppVersionDetail). */
export interface VersionDetail {
  version: { n: number; summary: string | null; createdAt: string }
  code: string
}
