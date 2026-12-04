import type { LiveCheck } from '@/apps/agentLive'
import { proposalLine, type AgentRunResult, type ProbeStep } from '@/apps/agent'
import { DEFAULT_COLUMNS, pathOf } from '@/apps/chat/clientTools'
import type { ClientAnswer, ClientCall, RunEvent } from '@/apps/chat/types'
import { uuidv7 } from '@/local/uuid'
import { fixtures } from './fixtures'
import { runApp } from './graders'

/**
 * The eval runner's side of a running PGPM (docs/25-apps.md §9.12): signed in as a user, it makes an app, starts the
 * apps' chat on it (`POST /api/v1/ai/runs?stream=false`), follows the run's events as JSON (`follow=false`) and answers
 * the browser's tools as the browser would – `sample_data` and `run_app`/`check` from the fixtures, in the Node sandbox,
 * so the model sees the data the graders grade against. The server and the model are real; only the device is not.
 */

const unsafe = (method: string) => !['GET', 'HEAD'].includes(method)

export class Pgpm {
  private readonly cookies = new Map<string, string>()

  constructor(readonly base: string) {}

  async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = { accept: 'application/json' }
    if (body !== undefined) headers['content-type'] = 'application/json'
    if (this.cookies.size) headers.cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ')
    const xsrf = this.cookies.get('XSRF-TOKEN')
    if (unsafe(method) && xsrf) headers['X-XSRF-TOKEN'] = decodeURIComponent(xsrf)
    const response = await fetch(new URL(path, this.base), {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'manual',
    })
    for (const cookie of response.headers.getSetCookie()) {
      const [pair] = cookie.split(';')
      const at = pair!.indexOf('=')
      if (at > 0) this.cookies.set(pair!.slice(0, at).trim(), pair!.slice(at + 1).trim())
    }
    const textBody = await response.text()
    if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${textBody.slice(0, 400)}`)
    return (textBody ? JSON.parse(textBody) : undefined) as T
  }

  async login(username: string, password: string): Promise<void> {
    const answer = await this.call<{ next: string }>('POST', '/api/v1/auth/login', { username, password })
    if (answer.next !== 'done') {
      throw new Error(
        `The eval user must sign in with a password only (the login asked for "${answer.next}"): use a user without two-factor.`,
      )
    }
    // The XSRF token comes with /me.
    await this.call('GET', '/api/v1/auth/me')
  }

  models(): Promise<
    { id: string; label: string; efforts: string[]; defaultEffort: string | null; isDefault: boolean }[]
  > {
    return this.call('GET', '/api/v1/ai/models/choices?use=app.chat')
  }

  private async sync(mutation: Record<string, unknown>): Promise<void> {
    const answer = await this.call<{ results: { status: string; error?: unknown }[] }>('POST', '/api/v1/sync', {
      clientId: '00000000-0000-4000-8000-0000000e7a15',
      appVersion: 'eval',
      since: 0,
      accessEpoch: null,
      limit: null,
      mutations: [
        {
          mutationId: uuidv7(),
          batch: uuidv7(),
          clientChangedAt: new Date().toISOString(),
          ...mutation,
        },
      ],
      resolved: [],
      pull: false,
    })
    const result = answer.results[0]
    if (result?.status !== 'accepted')
      throw new Error(`sync ${String(mutation.op)} ${String(mutation.table)}: ${JSON.stringify(result)}`)
  }

  async createApp(app: {
    name: string
    code: string
    datasets: readonly string[]
    mode?: 'run' | 'live'
    flags?: { write?: boolean; saveNew?: boolean; delete?: boolean; ai?: boolean }
  }): Promise<string> {
    const id = uuidv7()
    await this.sync({
      table: 'apps',
      id,
      op: 'insert',
      baseRev: null,
      changes: null,
      row: {
        id,
        name: app.name,
        description: 'Made by the app evals (tools/app-evals.sh).',
        icon: null,
        code: app.code,
        datasets: [...app.datasets],
        contexts: [],
        mode: app.mode ?? 'run',
        settings: {},
        write: app.flags?.write ?? false,
        saveNew: app.flags?.saveNew ?? false,
        delete: app.flags?.delete ?? false,
        ai: app.flags?.ai ?? false,
      },
    })
    return id
  }

  deleteApp(id: string): Promise<void> {
    return this.sync({ table: 'apps', id, op: 'delete', baseRev: null, changes: null, row: null })
  }

  async latest(appId: string): Promise<{
    n: number
    code: string
    datasets: string[]
    mode: 'run' | 'live'
    flags: Record<string, boolean>
  }> {
    const versions = await this.call<{ n: number }[]>('GET', `/api/v1/apps/${appId}/versions`)
    const n = Math.max(...versions.map((v) => v.n))
    return this.version(appId, n)
  }

  async version(appId: string, n: number) {
    const detail = await this.call<{
      version: { n: number }
      code: string
      datasets: string[]
      mode?: string
      flags: Record<string, boolean>
    }>('GET', `/api/v1/apps/${appId}/versions/${n}`)
    return {
      n: detail.version.n,
      code: detail.code,
      datasets: detail.datasets,
      mode: detail.mode === 'live' ? ('live' as const) : ('run' as const),
      flags: detail.flags,
    }
  }

  start(request: {
    appId: string
    chatId?: string
    text: string
    modelId?: string
    effort?: string
    answer?: boolean
  }) {
    return this.call<{ runId: string; chatId: string }>('POST', '/api/v1/ai/runs?stream=false', request)
  }

  events(runId: string, after: number) {
    return this.call<{ state: string; finished: boolean; events: RunEvent[] }>(
      'GET',
      `/api/v1/ai/runs/${runId}/events?after=${after}&follow=false`,
    )
  }

  answer(runId: string, callId: string, results: ClientAnswer[]) {
    return this.call('POST', `/api/v1/ai/runs/${runId}/tool-results`, { callId, results })
  }

  stop(runId: string) {
    return this.call('POST', `/api/v1/ai/runs/${runId}/stop`)
  }

  /** pgpm.ai through an app with the AI flag: the judge's question. */
  ask(appId: string, prompt: string, system: string, model?: string) {
    return this.call<{ ok: boolean; text: string | null; error: string | null }>('POST', '/api/v1/ai/complete', {
      appId,
      prompt,
      system,
      model,
      maxTokens: 800,
    })
  }
}

// --- the browser's tools, from the fixtures ---------------------------------------------------------------------------

const cut = (value: unknown, max: number): unknown => {
  if (typeof value === 'string') return value.length > max ? `${value.slice(0, max)}…` : value
  if (Array.isArray(value)) return value.map((v) => cut(v, max))
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, cut(v, max)]))
  return value
}

const cell = (value: unknown, max: number) => {
  if (value === null || value === undefined) return ''
  const text = typeof value === 'object' ? JSON.stringify(value) : String(value)
  return text.length > max ? `${text.slice(0, max)}…` : text
}

/** `sample_data` as clientTools.ts answers it, from the fixtures. */
export function sampleFixture(args: Record<string, unknown>): { text: string; rows: number } {
  const name = String(args.dataset ?? '')
  const all = (fixtures as unknown as Record<string, unknown>)[name]
  if (!Array.isArray(all) || !(name in DEFAULT_COLUMNS || name === 'history')) {
    throw new Error(`No dataset "${name}": ${Object.keys(DEFAULT_COLUMNS).join(', ')}.`)
  }
  const limit = Math.min(20, Math.max(1, Math.round(typeof args.limit === 'number' ? args.limit : 10)))
  const maxText = Math.max(20, Math.round(typeof args.maxTextChars === 'number' ? args.maxTextChars : 300))
  const where = args.where && typeof args.where === 'object' ? (args.where as Record<string, unknown>) : {}
  const columns =
    Array.isArray(args.columns) && args.columns.length
      ? args.columns.map(String).slice(0, 20)
      : (DEFAULT_COLUMNS[name] ?? Object.keys((all[0] as object) ?? {}))
  const rows = (all as Record<string, unknown>[]).filter((row) =>
    Object.entries(where).every(([path, wanted]) => {
      const value = pathOf(row, path)
      return value === wanted || (value !== null && value !== undefined && String(value) === String(wanted))
    }),
  )
  const shown = rows.slice(0, limit).map((row) => cut(row, maxText))
  return {
    text: [
      `${name}: ${shown.length} of ${rows.length} row${rows.length === 1 ? '' : 's'}`,
      columns.join(' | '),
      ...shown.map((row) => columns.map((c) => cell(pathOf(row, c), maxText)).join(' | ')),
    ].join('\n'),
    rows: shown.length,
  }
}

/** `check` and `run_app` as clientTools.ts answers them: the version the server has, run on the fixtures. */
export async function checkFixture(pgpm: Pgpm, appId: string, args: Record<string, unknown>) {
  const wanted = typeof args.version === 'number' ? args.version : 0
  const app = wanted ? await pgpm.version(appId, wanted).catch(() => pgpm.latest(appId)) : await pgpm.latest(appId)
  const probe = Array.isArray(args.probe) ? (args.probe as ProbeStep[]) : undefined
  // The Node sandbox has no time limit to pass (only a worker can stop a run): the app's own limit is moot here.
  const result: AgentRunResult = await runApp(
    { code: app.code, datasets: app.datasets, mode: app.mode, flags: { ...app.flags } },
    probe,
  )
  return {
    version: app.n,
    status: result.status,
    ms: result.ms,
    error: result.error,
    typeErrors: [],
    screenText: result.screenText,
    warnings: ['(The eval has no type check.)', ...result.warnings],
    proposals: result.proposals.map(proposalLine),
    steps: result.steps.map((s) => ({
      ...s,
      error: s.error ? `${s.error.message}${s.error.line ? ` (line ${s.error.line})` : ''}` : null,
    })),
    output: result.output.map((l) => `${l.level}: ${l.text}${l.line ? ` (line ${l.line})` : ''}`),
    elements: result.elements,
    ...liveFields(result),
  }
}

/** What a live app's check adds (docs/30-live-apps.md §8.5), as the browser's check sends it. */
function liveFields(result: AgentRunResult): Record<string, unknown> {
  const live = result as AgentRunResult & Partial<LiveCheck>
  if (live.mode !== 'live') return {}
  const { mode, timeline, timers, openCalls, slowSteps, memoryMiB } = live
  return { mode, engine: 'node', timeline, timers, openCalls, slowSteps, memoryMiB }
}

export async function answerFixture(pgpm: Pgpm, appId: string, calls: readonly ClientCall[]): Promise<ClientAnswer[]> {
  const answers: ClientAnswer[] = []
  for (const call of calls) {
    try {
      const args = call.arguments ?? {}
      if (call.name === 'sample_data') answers.push({ id: call.id, ok: true, result: sampleFixture(args) })
      else if (call.name === 'check' || call.name === 'run_app')
        answers.push({ id: call.id, ok: true, result: await checkFixture(pgpm, appId, args) })
      else answers.push({ id: call.id, ok: false, error: `This device has no tool called ${call.name}.` })
    } catch (e) {
      answers.push({ id: call.id, ok: false, error: e instanceof Error ? e.message : String(e) })
    }
  }
  return answers
}
