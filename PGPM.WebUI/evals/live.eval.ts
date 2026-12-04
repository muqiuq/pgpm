import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ClientCall, RunEvent } from '@/apps/chat/types'
import { grade, type Graded } from './graders'
import { answerFixture, Pgpm } from './server'
import { TASKS, type EvalTask } from './tasks'

/**
 * The app evals against a running PGPM and a real model (docs/25-apps.md §9.12, D-N6) – tools/app-evals.sh runs this.
 * Each task: an app made for it (its starting code, its flags), the chat asked the task's words with the model and level
 * chosen, the browser's tools answered from the fixtures, a question back answered once with the task's answer; then the
 * final version graded by the deterministic graders and, with EVAL_JUDGE, a model's 1–5 for what no grader can see.
 * The report (JSON and Markdown) lands in evals/results/<time>/: pass rate by kind, cost, rounds, time, repairs.
 *
 *   EVAL_BASE_URL     PGPM's address (required; without it the suite is skipped)
 *   EVAL_USER, EVAL_PASSWORD
 *                     a user without two-factor, with Apps: Create, Apps that write: Create and AI: Use; the instance
 *                     holds the core and innovation-ai packages (describe_data reads its catalogue)
 *   EVAL_MODEL        a model's label or id (default: the chat's default); EVAL_EFFORT its level
 *   EVAL_TASKS        a pattern of task ids (default: all); EVAL_REPEAT runs each n times
 *   EVAL_TIMEOUT      seconds per attempt (default 600)
 *   EVAL_JUDGE=1      a judge too (through pgpm.ai, the model EVAL_JUDGE_MODEL or the default of app.ai)
 *   EVAL_KEEP=1       keep the apps afterwards (otherwise they go to the Trash)
 */

const env = process.env
const here = dirname(fileURLToPath(import.meta.url))
const pattern = new RegExp(env.EVAL_TASKS ?? '.')
const repeat = Math.max(1, Number(env.EVAL_REPEAT ?? 1))
const timeoutMs = Math.max(60, Number(env.EVAL_TIMEOUT ?? 600)) * 1000
const tasks = TASKS.filter((t) => pattern.test(t.id)).flatMap((t) =>
  Array.from({ length: repeat }, (_, i) => ({ task: t, n: i + 1 })),
)

interface Attempt {
  task: string
  kind: EvalTask['kind']
  n: number
  pass: boolean
  graders: Graded[]
  reason: string
  seconds: number
  rounds: number
  cost: number
  tokensIn: number
  tokensOut: number
  cacheRead: number
  versions: number
  toolCalls: Record<string, number>
  failedSteps: number
  escalated: boolean
  asked: boolean
  judge: { score: number; reason: string } | null
  screen: string
  error: string | null
}

const attempts: Attempt[] = []
const pgpm = new Pgpm(env.EVAL_BASE_URL ?? 'http://localhost:7330')
let model: { id: string; label: string; effort: string | undefined } | null = null
let judgeApp: string | null = null

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function attempt(task: EvalTask, n: number): Promise<Attempt> {
  const began = Date.now()
  const result: Attempt = {
    task: task.id,
    kind: task.kind,
    n,
    pass: false,
    graders: [],
    reason: '',
    seconds: 0,
    rounds: 0,
    cost: 0,
    tokensIn: 0,
    tokensOut: 0,
    cacheRead: 0,
    versions: 0,
    toolCalls: {},
    failedSteps: 0,
    escalated: false,
    asked: false,
    judge: null,
    screen: '',
    error: null,
  }
  const appId = await pgpm.createApp({
    name: `Eval · ${task.id}${repeat > 1 ? ` #${n}` : ''}`,
    code: task.start?.code ?? '',
    datasets: task.start?.datasets ?? [],
    flags: task.flags,
  })
  try {
    let run = await pgpm.start({ appId, text: task.prompt, modelId: model!.id, effort: model!.effort })
    let after = 0
    let rounds = 0
    follow: for (;;) {
      if (Date.now() - began > timeoutMs) {
        await pgpm.stop(run.runId).catch(() => undefined)
        result.reason = 'timeout'
        break
      }
      const page = await pgpm.events(run.runId, after)
      for (const event of page.events as RunEvent[]) {
        after = event.seq
        const data = event.data
        switch (event.type) {
          case 'round':
            result.rounds = rounds + Number(data.n ?? 0)
            break
          case 'usage':
            result.cost += Number(data.cost ?? 0)
            result.tokensIn += Number(data.in ?? 0)
            result.tokensOut += Number(data.out ?? 0)
            result.cacheRead += Number(data.cacheRead ?? 0)
            break
          case 'tool_result': {
            const name = String(data.name)
            result.toolCalls[name] = (result.toolCalls[name] ?? 0) + 1
            if ((data.step as { ok?: boolean } | undefined)?.ok === false) result.failedSteps += 1
            break
          }
          case 'code':
            result.versions += 1
            break
          case 'escalated':
            result.escalated = true
            break
          case 'client_call':
            await pgpm.answer(run.runId, String(data.id), await answerFixture(pgpm, appId, data.calls as ClientCall[]))
            break
          case 'ask_user':
            if (result.asked) {
              result.reason = 'asked twice'
              break follow
            }
            result.asked = true
            rounds = result.rounds
            run = await pgpm.start({
              appId,
              chatId: run.chatId,
              text: task.answer ?? 'Whatever you think fits best – go ahead.',
              modelId: model!.id,
              effort: model!.effort,
              answer: true,
            })
            after = 0
            continue follow
          case 'done':
            result.reason = String(data.reason ?? 'done')
            break follow
          case 'failed':
            result.reason = 'failed'
            result.error = String(data.error ?? data.message ?? JSON.stringify(data))
            break follow
          case 'stopped':
            result.reason = 'stopped'
            break follow
        }
      }
      if (page.finished && !page.events.length) {
        result.reason ||= page.state
        break
      }
      if (!page.events.length) await sleep(400)
    }

    const final = await pgpm.latest(appId)
    const graded = await grade(
      { code: final.code, datasets: final.datasets, mode: final.mode, flags: final.flags },
      task.graders,
    )
    result.graders = graded.results
    result.pass = graded.results.every((g) => g.pass)
    result.screen = graded.open.screenText
    if (judgeApp) result.judge = await judge(task, final.code, graded.open.screenText)
  } catch (e) {
    result.error = e instanceof Error ? e.message : String(e)
  } finally {
    result.seconds = Math.round((Date.now() - began) / 1000)
    if (env.EVAL_KEEP !== '1') await pgpm.deleteApp(appId).catch(() => undefined)
  }
  return result
}

const JUDGE_SYSTEM = `You judge a small dashboard app that an AI wrote for a user's request. You see the request, the app's
screen as text, and its code. Score 1-5: 5 = does exactly what was asked, reads well, sensible labels and formats; 3 =
does it with flaws a user would notice; 1 = misses the request. Answer only JSON: {"score": n, "reason": "one sentence"}.`

async function judge(task: EvalTask, code: string, screen: string): Promise<Attempt['judge']> {
  const prompt = `Request: ${task.prompt}${task.answer ? `\n(Asked back, the user said: ${task.answer})` : ''}\n\nScreen:\n${screen.slice(0, 6000)}\n\nCode:\n${code.slice(0, 12000)}`
  const answer = await pgpm
    .ask(judgeApp!, prompt, JUDGE_SYSTEM, env.EVAL_JUDGE_MODEL)
    .catch((e: Error) => ({ ok: false, text: null, error: e.message }))
  const match = answer.text?.match(/\{[\s\S]*\}/)
  try {
    const parsed = JSON.parse(match?.[0] ?? '') as { score: number; reason: string }
    return { score: Number(parsed.score), reason: String(parsed.reason ?? '') }
  } catch {
    return { score: 0, reason: `no verdict: ${answer.error ?? answer.text ?? ''}`.slice(0, 200) }
  }
}

function report(): void {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const folder = resolve(here, 'results', stamp)
  mkdirSync(folder, { recursive: true })
  const sum = (f: (a: Attempt) => number) => attempts.reduce((s, a) => s + f(a), 0)
  const rate = (list: Attempt[]) =>
    list.length ? `${Math.round((100 * list.filter((a) => a.pass).length) / list.length)} %` : '–'
  const kinds = [...new Set(attempts.map((a) => a.kind))]
  const judged = attempts.filter((a) => a.judge && a.judge.score > 0)
  const summary = {
    model: model?.label,
    effort: model?.effort ?? null,
    attempts: attempts.length,
    passRate: rate(attempts),
    byKind: Object.fromEntries(kinds.map((k) => [k, rate(attempts.filter((a) => a.kind === k))])),
    cost: Math.round(sum((a) => a.cost) * 10000) / 10000,
    meanSeconds: attempts.length ? Math.round(sum((a) => a.seconds) / attempts.length) : 0,
    meanRounds: attempts.length ? Math.round((10 * sum((a) => a.rounds)) / attempts.length) / 10 : 0,
    cacheShare: sum((a) => a.tokensIn) ? Math.round((100 * sum((a) => a.cacheRead)) / sum((a) => a.tokensIn)) : 0,
    escalated: attempts.filter((a) => a.escalated).length,
    judge: judged.length
      ? Math.round((10 * judged.reduce((s, a) => s + a.judge!.score, 0)) / judged.length) / 10
      : null,
  }
  writeFileSync(resolve(folder, 'report.json'), `${JSON.stringify({ summary, attempts }, null, 2)}\n`)
  const lines = [
    `# App evals ${stamp}`,
    '',
    `${summary.model} (${summary.effort ?? 'default level'}): **${summary.passRate}** of ${summary.attempts} attempts pass every grader; ` +
      `cost $${summary.cost}, ${summary.meanSeconds} s and ${summary.meanRounds} rounds on average, ${summary.cacheShare} % of the input from the cache, ` +
      `${summary.escalated} escalated${summary.judge ? `, the judge's mean ${summary.judge}` : ''}.`,
    '',
    `By kind: ${kinds.map((k) => `${k} ${summary.byKind[k]}`).join(' · ')}`,
    '',
    '| Task | Pass | Ended | Rounds | Versions | Failed steps | $ | s | Judge | Failed graders |',
    '|---|---|---|---|---|---|---|---|---|---|',
    ...attempts.map(
      (a) =>
        `| ${a.task}${repeat > 1 ? ` #${a.n}` : ''} | ${a.pass ? '✓' : '✗'} | ${a.reason}${a.error ? `: ${a.error.slice(0, 80)}` : ''} | ${a.rounds} | ${a.versions} | ${a.failedSteps} | ${a.cost.toFixed(4)} | ${a.seconds} | ${a.judge?.score ?? ''} | ${a.graders
          .filter((g) => !g.pass)
          .map((g) => `${g.name}${g.detail ? ` (${g.detail.slice(0, 120)})` : ''}`)
          .join('; ')
          .replaceAll('|', '/')} |`,
    ),
  ]
  writeFileSync(resolve(folder, 'report.md'), `${lines.join('\n')}\n`)
  console.log(`\n${lines.slice(0, 5).join('\n')}\n\nThe report: evals/results/${stamp}/report.md`)
}

describe.skipIf(!env.EVAL_BASE_URL)('the app evals', () => {
  beforeAll(async () => {
    await pgpm.login(env.EVAL_USER ?? '', env.EVAL_PASSWORD ?? '')
    const choices = await pgpm.models()
    const wanted = env.EVAL_MODEL
    const chosen = wanted
      ? choices.find((m) => m.id === wanted || m.label === wanted)
      : (choices.find((m) => m.isDefault) ?? choices[0])
    if (!chosen)
      throw new Error(
        `No model ${wanted ?? ''} for the apps' chat: ${choices.map((m) => m.label).join(', ') || 'none configured'}.`,
      )
    model = { id: chosen.id, label: chosen.label, effort: env.EVAL_EFFORT ?? chosen.defaultEffort ?? undefined }
    if (env.EVAL_JUDGE === '1') {
      judgeApp = await pgpm.createApp({ name: 'Eval · judge', code: 'pgpm.ui([])', datasets: [], flags: { ai: true } })
    }
  })

  afterAll(async () => {
    if (judgeApp && env.EVAL_KEEP !== '1') await pgpm.deleteApp(judgeApp).catch(() => undefined)
    if (attempts.length) report()
  })

  for (const { task, n } of tasks) {
    it.concurrent(`${task.id}${repeat > 1 ? ` #${n}` : ''}`, async () => {
      const result = await attempt(task, n)
      attempts.push(result)
      expect(result.error, result.error ?? '').toBeNull()
      expect(result.graders.filter((g) => !g.pass).map((g) => `${g.name}: ${g.detail ?? ''}`)).toEqual([])
    })
  }
})
