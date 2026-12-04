import { createWasi, type WaitMode } from './wasi'

/**
 * The sandbox's engine: one run of an app's code in a fresh QuickJS-NG instance (docs/25-apps.md §5.1; PLM's
 * `js/sandbox/engine.js`).
 *
 * The engine is the published `qjs` command, compiled to WebAssembly. What differs between kinds of run is only the
 * driver: the trusted code that prepares the engine before any user code runs, and reads what it did. PGPM has one, the
 * app's (`app.ts`), but the protocol is PLM's and stays general:
 *
 * - In: the driver's source is the command line's script (`-e`, under `--std`), and the run's input is JSON on standard
 *   input. The driver reads it with `std.in` before the first line of user code, then deletes `std`, `os` and `bjson`.
 * - Out: the driver prints its answer as one marked line of JSON on standard output, and the run ends the moment that
 *   line is out.
 * - A question: the driver prints `<mark> ask <json>` and reads the next line of standard input, which the host writes
 *   once the run's `ask` has answered. That is how `pgpm.ai()` returns like any function.
 * - A file: `<mark> file <json>` for each file an app offers (`pgpm.download`), kept beside the answer.
 * - A session (docs/30-live-apps.md §6.2, {@link runSession}): the engine does not end after its first part. Each step
 *   ends with `<mark> step <json>`, and the driver then reads the next line of standard input, the next event, which
 *   the engine waits for without blocking (JSPI, or the Asyncify build: wasi.ts). `answer` still ends it.
 *
 * No DOM and no fetching here: the worker compiles the module and hands it in, and so do the Node tests, from the vendored
 * file.
 */

/** The limits every driver has; a driver adds its own. */
export interface EngineLimits {
  memoryKiB: number
  stackKiB: number
  inputBytes: number
  streamBytes?: number
  questions?: number
  downloads?: number
  downloadBytes?: number
}

/** What runDriver saw of a run, handed to the driver's `outcome`. */
export type Ran =
  | { answer: unknown; questions: number; files: string[] }
  | { died: string; progress: string | null; questions: number }
  | { refused: 'input' | 'size' | 'engine' | 'answer'; message: string; detail?: string }

/** A question to the AI, as the driver wrote it, and its answer. */
export interface Question {
  prompt: string
  system: string | null
  model: string | null
  max_tokens: number | null
}

export interface Answer {
  ok: boolean
  text: string | null
  error: string | null
  message?: string
}

export type Ask = (question: Question) => Answer

/** A driver: its limits, what goes in on standard input, its source, and what a run comes to. */
export interface Driver<Input, Limits extends EngineLimits, Outcome> {
  LIMITS: Limits
  stdin(input: Input): string
  source(mark: string, limits: Limits): string
  outcome(ran: Ran, input: Input, limits: Limits): Outcome
}

/** qjs's command line: the driver as a script, not a module, run with the driver's limits. */
function engineArgs(source: string, limits: EngineLimits): string[] {
  return [
    'qjs',
    '--std',
    '--script',
    '--memory-limit',
    String(limits.memoryKiB),
    '--stack-size',
    String(limits.stackKiB),
    '-e',
    source,
  ]
}

/**
 * A mark no user code can print: it is only in the command line, which the driver hides, and the driver keeps standard
 * output to itself.
 */
function newMark(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12))
  return `@pgpm-${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`
}

const firstLine = (text: string) =>
  String(text ?? '')
    .split('\n')
    .map((line) => line.trim())
    .find(Boolean) ?? ''

const notAnswered = (message: string): Answer => ({ ok: false, text: null, error: 'failed', message })

/** A question's answer as the line the driver reads: `{ ok, text, error, message }`, JSON on one line. */
function answerLine(answer: Answer | null | undefined): Uint8Array {
  const said =
    answer?.ok === true && typeof answer.text === 'string'
      ? { ok: true, text: answer.text, error: null }
      : {
          ok: false,
          text: null,
          error: typeof answer?.error === 'string' ? answer.error : 'failed',
          message: String(answer?.message ?? ''),
        }
  return new TextEncoder().encode(`${JSON.stringify(said)}\n`)
}

export interface RunHooks {
  /** Answers a question while the engine waits; without it every question fails. */
  ask?: Ask | null
  /** Once, at the first marked progress line: the input is read and user code is about to run. */
  onStarted?: (() => void) | null
}

/**
 * Run `driver` on `input` in `module`, the compiled qjs-wasi.wasm, in an instance of its own, and answer what the driver
 * makes of it: `driver.outcome(ran, input, limits)`, `ran` being one of {@link Ran}. The driver's own limits hold unless
 * `given` overrides one of them.
 */
export async function runDriver<Input, Limits extends EngineLimits, Outcome>(
  module: WebAssembly.Module,
  driver: Driver<Input, Limits, Outcome>,
  input: Input,
  given: Partial<Limits> | null = null,
  { ask = null, onStarted = null }: RunHooks = {},
): Promise<Outcome> {
  const limits = { ...driver.LIMITS, ...given } as Limits
  const refused = (reason: 'input' | 'size' | 'engine' | 'answer', message: string, detail = '') =>
    driver.outcome({ refused: reason, message, detail }, input, limits)

  let text: string
  try {
    text = driver.stdin(input)
  } catch (err) {
    const detail = String((err as Error)?.message ?? err)
    return refused('input', `The input could not be handed to the engine: ${detail}`, detail)
  }
  // UTF-8 is never fewer bytes than the text has code units, so a text that is already too long is not encoded.
  const bytes = text.length > limits.inputBytes ? null : new TextEncoder().encode(text)
  if (!bytes || bytes.length > limits.inputBytes)
    return refused('size', 'The input is too large to hand to the engine.')

  const mark = newMark()
  const prefix = `${mark} `
  let progress: string | null = null
  let answer: string | null = null
  /** The question the driver asked, until it reads standard input for the answer. */
  let question: string | null = null
  let questions = 0
  const files: string[] = []
  let offered = 0

  function answerQuestion(): Uint8Array | null {
    if (question === null) return null
    const asked = question
    question = null
    if (questions >= (limits.questions ?? 0)) {
      return answerLine(notAnswered(`A run asks at most ${limits.questions ?? 0} questions.`))
    }
    questions += 1
    let parsed: Question
    try {
      parsed = JSON.parse(asked) as Question
    } catch {
      return answerLine(notAnswered('The question could not be read.'))
    }
    if (!ask) return answerLine(notAnswered('Nothing out here can ask the AI.'))
    try {
      return answerLine(ask(parsed))
    } catch (err) {
      return answerLine(notAnswered(String((err as Error)?.message ?? err)))
    }
  }

  const host = createWasi({
    args: engineArgs(driver.source(mark, limits), limits),
    stdin: bytes,
    cap: limits.streamBytes,
    onLine(line) {
      if (!line.startsWith(prefix)) return false
      const said = line.slice(prefix.length)
      if (said.startsWith('answer ')) {
        answer = said.slice('answer '.length)
        return true
      }
      // Answered when the driver reads for it, not here: the line is out before the read.
      if (said.startsWith('ask ')) question = said.slice('ask '.length)
      else if (said.startsWith('file ')) {
        // Kept within the driver's limits whatever ran inside: nothing past them is held.
        const file = said.slice('file '.length)
        offered += file.length
        if (files.length < (limits.downloads ?? 0) && offered <= (limits.downloadBytes ?? 0)) files.push(file)
      } else {
        if (progress === null) {
          try {
            onStarted?.()
          } catch (err) {
            console.error(err)
          }
        }
        progress = said
      }
      return false
    },
    more: answerQuestion,
  })

  let instance: WebAssembly.Instance
  try {
    instance = await WebAssembly.instantiate(module, host.imports)
  } catch (err) {
    return refused('engine', `The engine could not be started: ${(err as Error)?.message ?? err}`)
  }
  const ended = host.start(instance)

  if (answer !== null) {
    let parsed: unknown
    try {
      parsed = JSON.parse(answer)
    } catch {
      return refused('answer', "The engine's answer could not be read.")
    }
    return driver.outcome({ answer: parsed, questions, files }, input, limits)
  }
  const died = ended.crash
    ? `${ended.crash.name}: ${ended.crash.message}`
    : firstLine(ended.stderr) || `The engine ended with exit code ${ended.code}.`
  return driver.outcome({ died, progress, questions }, input, limits)
}

/** What a session tells as it goes (docs/30 §6.2). */
export interface SessionHooks {
  /** How the engine waits: JSPI with the pinned file, or the Asyncify file (wasi.ts). */
  mode: WaitMode
  /** The next event, as one line of JSON, once there is one; null ends standard input, and with it the session. */
  next: () => Promise<string | null>
  /** Once, as the app's code is about to run. */
  onStarted?: (() => void) | null
  /** Each step's line, and the engine's memory after it, in bytes. */
  onStep?: ((json: string, memoryBytes: number) => void) | null
  /** Each file a press offers (`ev.download`). */
  onFile?: ((json: string) => void) | null
}

/**
 * Run `driver` on `input` as a session (docs/30 §6): the engine keeps running, step by step, as {@link SessionHooks.next}
 * hands it events, until the driver answers (it was told to stop), standard input ends, or it dies. Resolves with what
 * the driver makes of its end, `driver.outcome(ran, …)`, as {@link runDriver} does; never rejects.
 */
export async function runSession<Input, Limits extends EngineLimits, Outcome>(
  module: WebAssembly.Module,
  driver: Driver<Input, Limits, Outcome>,
  input: Input,
  given: Partial<Limits> | null,
  hooks: SessionHooks,
): Promise<Outcome> {
  const limits = { ...driver.LIMITS, ...given } as Limits
  const refused = (reason: 'input' | 'size' | 'engine' | 'answer', message: string, detail = '') =>
    driver.outcome({ refused: reason, message, detail }, input, limits)

  let text: string
  try {
    text = driver.stdin(input)
  } catch (err) {
    const detail = String((err as Error)?.message ?? err)
    return refused('input', `The input could not be handed to the engine: ${detail}`, detail)
  }
  const bytes = text.length > limits.inputBytes ? null : new TextEncoder().encode(text)
  if (!bytes || bytes.length > limits.inputBytes)
    return refused('size', 'The input is too large to hand to the engine.')

  const encoder = new TextEncoder()
  const mark = newMark()
  const prefix = `${mark} `
  let started = false
  let answer: string | null = null
  let progress: string | null = null
  const tell = <A extends unknown[]>(callback: ((...args: A) => void) | null | undefined, ...args: A) => {
    try {
      callback?.(...args)
    } catch (err) {
      console.error(err)
    }
  }

  const host = createWasi({
    args: engineArgs(driver.source(mark, limits), limits),
    stdin: bytes,
    cap: limits.streamBytes,
    onLine(line) {
      if (!line.startsWith(prefix)) return false
      const said = line.slice(prefix.length)
      if (said.startsWith('answer ')) {
        answer = said.slice('answer '.length)
        return true
      }
      if (said.startsWith('step ')) tell(hooks.onStep, said.slice('step '.length), host.memoryBytes())
      else if (said.startsWith('file ')) tell(hooks.onFile, said.slice('file '.length))
      else {
        if (!started) {
          started = true
          tell(hooks.onStarted)
        }
        progress = said
      }
      return false
    },
    wait: {
      mode: hooks.mode,
      next: async () => {
        const line = await hooks.next()
        return line === null ? null : encoder.encode(`${line}\n`)
      },
    },
  })

  let instance: WebAssembly.Instance
  try {
    instance = await WebAssembly.instantiate(module, host.imports)
  } catch (err) {
    return refused('engine', `The engine could not be started: ${(err as Error)?.message ?? err}`)
  }
  const ended = await host.startWaiting(instance)
  if (answer !== null) {
    let parsed: unknown
    try {
      parsed = JSON.parse(answer)
    } catch {
      return refused('answer', "The engine's answer could not be read.")
    }
    return driver.outcome({ answer: parsed, questions: 0, files: [] }, input, limits)
  }
  const died = ended.crash
    ? `${ended.crash.name}: ${ended.crash.message}`
    : firstLine(ended.stderr) || `The engine ended with exit code ${ended.code}.`
  return driver.outcome({ died, progress, questions: 0 }, input, limits)
}
