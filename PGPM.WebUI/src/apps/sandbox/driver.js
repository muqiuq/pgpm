// The app's driver inside the engine: an app's code, run in the sandbox (docs/25-apps.md §5.2; PLM's
// js/sandbox/drivers/script.js, its driver function).
//
// What the engine is handed is one JSON document, the first line of standard input: the code, why it runs, the press, the
// screen's values, the flags and the datasets (app.ts, stdin). The driver below reads it before the first line of the app,
// builds `pgpm` (api.js) and the screen's helpers (registry.ts), runs the code and, for a press, the button's handler,
// waiting for either's promise, and prints what came of it as one marked line once nothing is left to run: the screen, the
// proposals, the output and the error. Each pgpm.ai() question is a marked line too, and its answer the next line of
// standard input (engine.ts).
//
// A live app (docs/30-live-apps.md §6.2) doesn't end there: its driver writes a `step` line once nothing is left to run,
// then reads the next event from standard input – the engine waits there without blocking (wasi.ts) – runs what it
// calls for, draws the screen again from pgpm.render(), and writes the next step. `stop` ends it with its answer.
//
// It stays JavaScript: it is the engine's source. No DOM and no fetching.

/**
 * The driver, never called out here: its source is what the engine runs, with the run's mark, the caps on its answer, the
 * shared prologue, the API, the screen's helpers, the drawings' recorder and the API's constants as its arguments.
 *
 * Lines it prints, each starting with the mark: `started` as the app's code is about to run, `ask <json>` for each
 * question pgpm.ai() puts, its answer then read from standard input, `file <json>` for each file pgpm.download() offers,
 * and `answer <json>` at the end. The answer is JSON written by hand, from strings, never with a serialiser the app could
 * have reached.
 */
function driver(MARK, LIMITS, prologue, api, elements, drawing, constants) {
  'use strict'
  const {
    given,
    nextLine,
    later,
    parse,
    evaluate,
    write,
    quote,
    freeze,
    keysOf,
    isArray,
    defineProperty,
    ErrorType,
    toText,
    hasOwn,
    swap,
    trimStart,
    put,
    fit,
    string,
    json,
    freezeDeep,
    messageOf,
    printed,
    stackOf,
    inputFrames,
    hear,
  } = prologue()
  const G = globalThis

  // What the app prints goes into the output, never onto standard output, which is the driver's alone. The last line,
  // when there were too many, says how many were left out.
  let output = []
  let dropped = 0
  const line = (entry) => {
    if (output.length >= LIMITS.outputLines - 1) dropped++
    else put(output, output.length, entry)
  }
  /** A line of the output; `at`, the app's line it is about, when there is one. */
  const note = (level, text, at) =>
    line(
      at === undefined
        ? { level, text: fit(toText(text), LIMITS.outputChars) }
        : { level, text: fit(toText(text), LIMITS.outputChars), line: at, column: null },
    )
  hear(
    (level) =>
      (...parts) =>
        note(level, printed(parts, LIMITS.outputChars)),
  )

  // Where in the app something happened: the first frame of its own code in a stack.
  const position = (stack) => {
    const frames = inputFrames(stack)
    return frames.length ? { line: frames[0].line, column: frames[0].column } : { line: null, column: null }
  }
  /** The app's own frames, `at f (line 2:14)`: the driver's are no help to whoever wrote it. */
  const ownStack = (stack) => {
    const frames = inputFrames(stack)
    let kept = ''
    for (let i = 0; i < frames.length; i++) {
      kept += (kept ? '\n' : '') + swap(swap(trimStart(frames[i].text), '<input>:', 'line '), '<eval>', 'top level')
    }
    return kept
  }
  const lineHere = () => position(stackOf(new ErrorType())).line
  const refuse = (message) => {
    throw new ErrorType(message)
  }

  /** A question for the world outside, as JSON: out as a marked line, and its answer the next line in. */
  const ask = (question) => {
    write(MARK + ' ask ' + question)
    try {
      const answer = nextLine()
      return answer === null ? null : parse(answer)
    } catch {
      return null
    }
  }

  /** A file the run offers, as JSON: out as a marked line of its own, beside the answer. */
  const offer = (file) => write(MARK + ' file ' + file)

  const kit = freeze({
    refuse,
    lineHere,
    json,
    parse,
    string,
    put,
    freeze,
    freezeDeep,
    keysOf,
    isArray,
    note,
    ask,
    offer,
    LIMITS,
  })
  const made = api(given, kit, elements, constants, drawing)
  defineProperty(G, 'pgpm', { value: made.pgpm, writable: false, enumerable: false, configurable: false })

  let failure = null
  const fail = (thrown) => {
    const stack = stackOf(thrown)
    const at = position(stack)
    failure = {
      message: fit(messageOf(thrown, LIMITS.outputChars), LIMITS.outputChars),
      line: at.line,
      column: at.column,
    }
    line({
      level: 'error',
      text: failure.message,
      line: at.line,
      column: at.column,
      stack: fit(ownStack(stack), LIMITS.outputChars),
    })
  }

  const pressed = made.event.button
  /** What is still waiting for a promise of the app's, should the run end with it waiting. */
  let waiting = null

  /** After a part of the run, what comes next: at once, or, when the part handed back a promise, once that settles. */
  const settle = (value, part, next) => {
    try {
      if (
        value === null ||
        (typeof value !== 'object' && typeof value !== 'function') ||
        typeof value.then !== 'function'
      ) {
        next()
        return
      }
      waiting = part
      let settled = false
      value.then(
        () => {
          if (settled) return
          settled = true
          waiting = null
          next()
        },
        (thrown) => {
          if (settled) return
          settled = true
          waiting = null
          fail(thrown)
        },
      )
    } catch (thrown) {
      waiting = null
      fail(thrown)
    }
  }

  // For a press, the handler of the button pressed, once the top level is done. Run's is 'run', and without one the top
  // level alone was the run. A run started by opening, an input or the data runs the top level alone.
  const handle = () => {
    if (failure !== null || made.event.trigger !== 'press') return
    const handler = made.handler(pressed)
    if (handler === null) {
      if (pressed === 'run') return
      failure = {
        message: 'Nothing handles the button “' + pressed + '”: pgpm.on(' + quote(pressed) + ', …) was never called.',
        line: null,
        column: null,
      }
      line({ level: 'error', text: failure.message, line: null, column: null })
      return
    }
    let result
    try {
      result = handler(made.event)
    } catch (thrown) {
      fail(thrown)
      return
    }
    settle(result, 'the handler for “' + pressed + '”', () => {})
  }

  if (made.live !== null) {
    session()
    return
  }

  write(MARK + ' started')
  // The top level, which declares the screen; indirect eval, so its `var`s and functions are globals and its `let`s stay
  // its own. What it comes to is its last statement's value: main() called last hands back main's promise.
  let completion
  try {
    completion = evaluate(toText(given.code ?? ''))
  } catch (thrown) {
    fail(thrown)
  }
  if (failure === null) settle(completion, 'the code', handle)

  /** The answer: once nothing is left to run (the engine runs its timer only when it has no promise job left). */
  const answer = () => {
    if (waiting !== null && failure === null) {
      failure = {
        message: 'The run ended with ' + waiting + ' still waiting: it awaits a promise that nothing settles.',
        line: null,
        column: null,
      }
      line({ level: 'error', text: failure.message, line: null, column: null })
    }
    finish()
  }

  // Declared, not assigned: a live app's session reaches them before the run's code below would.
  function number(value) {
    return value === null ? 'null' : '' + value
  }

  /** The output's lines as JSON, in `room` characters, with a line saying what it lost. */
  function outputJson(room) {
    let lines = ''
    let kept = 0
    let lost = dropped
    for (let i = 0; i < output.length; i++) {
      const entry = output[i]
      let one = '{"level":' + string(entry.level) + ',"text":' + string(entry.text)
      if (hasOwn(entry, 'line')) one += ',"line":' + number(entry.line) + ',"column":' + number(entry.column)
      if (hasOwn(entry, 'stack') && entry.stack) one += ',"stack":' + string(entry.stack)
      one += '}'
      if (one.length + 1 > room) {
        lost += output.length - i
        break
      }
      lines += (kept ? ',' : '') + one
      kept++
      room -= one.length + 1
    }
    if (lost) {
      lines +=
        (kept ? ',' : '') +
        '{"level":"note","text":' +
        string(lost + ' more line' + (lost === 1 ? '' : 's') + ' of output left out.') +
        '}'
    }
    return lines
  }

  /**
   * A live app's session: the top level once, then a step per event, each ended by the engine's own timer – which fires
   * only once no promise job is left – with its `step` line, after which the driver waits in the read for the next event.
   */
  function session() {
    const live = made.live
    let fatal = false
    let stopping = false
    let stepFailure = null
    let lastScreen = ''
    let event = 'open'
    let n = 0
    const failStep = (thrown) => {
      const stack = stackOf(thrown)
      const at = position(stack)
      const message = fit(messageOf(thrown, LIMITS.outputChars), LIMITS.outputChars)
      if (stepFailure === null) stepFailure = { message, line: at.line, column: at.column }
      line({
        level: 'error',
        text: message,
        line: at.line,
        column: at.column,
        stack: fit(ownStack(stack), LIMITS.outputChars),
      })
    }
    /** A handler's outcome: at once, or once its promise settles; a failure is the step's, and the session goes on. */
    const after = (value, done) => {
      try {
        if (
          value === null ||
          (typeof value !== 'object' && typeof value !== 'function') ||
          typeof value.then !== 'function'
        ) {
          done('ok')
          return
        }
        let over = false
        value.then(
          () => {
            if (over) return
            over = true
            done('ok')
          },
          (thrown) => {
            if (over) return
            over = true
            failStep(thrown)
            done('error')
          },
        )
      } catch (thrown) {
        failStep(thrown)
        done('error')
      }
    }
    const call = (fn, arg, done) => {
      let result
      try {
        result = fn(arg)
      } catch (thrown) {
        failStep(thrown)
        if (done) done('error')
        return
      }
      after(result, done || (() => {}))
    }

    const dispatch = (ev) => {
      event = typeof ev.type === 'string' ? ev.type : 'unknown'
      live.load(ev)
      if (ev.type === 'press') {
        const made_ = live.press(ev)
        const handler = made.handler(made_.press.button)
        if (handler === null || live.reserved(made_.press.button)) {
          const text =
            'Nothing handles the button “' +
            made_.press.button +
            '”: pgpm.on(' +
            quote(made_.press.button) +
            ', async (ev) => { … }) was never called.'
          if (stepFailure === null) stepFailure = { message: text, line: null, column: null }
          line({ level: 'error', text, line: null, column: null })
          live.endPress(made_.press, 'error')
          return
        }
        call(handler, made_.ev, (status) => live.endPress(made_.press, status))
        return
      }
      if (ev.type === 'timer') {
        const fn = live.fire(ev.id)
        if (fn !== null) call(fn, undefined, null)
        return
      }
      if (ev.type === 'reply') {
        try {
          live.reply(ev)
        } catch (thrown) {
          failStep(thrown)
        }
        return
      }
      if (ev.type === 'stop') stopping = true
      const name =
        ev.type === 'input' || ev.type === 'data' || ev.type === 'visible' || ev.type === 'hidden' || ev.type === 'stop'
          ? ev.type
          : null
      const handler = name === null ? null : made.handler(name)
      if (handler !== null) call(handler, ev.type === 'input' ? ev.changed : undefined, null)
    }

    const stepLine = () => {
      if (!fatal) {
        try {
          live.draw()
        } catch (thrown) {
          failStep(thrown)
        }
      }
      const ui = made.screen()
      const drawn = ui !== lastScreen
      lastScreen = ui
      const parts = live.flush()
      const errorJson =
        stepFailure === null
          ? 'null'
          : '{"message":' +
            string(stepFailure.message) +
            ',"line":' +
            number(stepFailure.line) +
            ',"column":' +
            number(stepFailure.column) +
            '}'
      const head =
        '{"n":' +
        n +
        ',"event":' +
        string(event) +
        ',"fatal":' +
        (fatal ? 'true' : 'false') +
        ',"error":' +
        errorJson +
        ',' +
        parts +
        ',"ui":' +
        (drawn ? ui : 'null')
      const room = LIMITS.answerBytes - 256 - head.length
      if (room < 0) {
        write(
          MARK +
            ' step {"n":' +
            n +
            ',"event":' +
            string(event) +
            ',"fatal":true,"error":{"message":"The step’s screen and parts are more than its line may be.","line":null,"column":null},"presses":[],"calls":[],"cancel":[],"timers":{"set":[],"clear":[]},"notify":[],"stored":[],"open":{"calls":0,"timers":0},"ui":null,"output":[]}',
        )
        fatal = true
        return
      }
      write(MARK + ' step ' + head + ',"output":[' + outputJson(room) + ']}')
      output = []
      dropped = 0
      stepFailure = null
      n += 1
    }

    const step = () => {
      stepLine()
      if (fatal || stopping) {
        finish()
        return
      }
      let next
      try {
        const text = nextLine()
        if (text === null) return
        next = parse(text)
      } catch {
        return
      }
      dispatch(next !== null && typeof next === 'object' ? next : {})
      later(step, 0)
    }

    write(MARK + ' started')
    let completion
    try {
      completion = evaluate(toText(given.code ?? ''))
    } catch (thrown) {
      fail(thrown)
      fatal = true
    }
    if (!fatal) {
      after(completion, (status) => {
        if (status === 'error') fatal = true
      })
    }
    if (fatal) stepFailure = failure
    if (later !== null) later(step, 0)
    else {
      fatal = true
      if (stepFailure === null)
        stepFailure = { message: 'This engine has no timer: a live app cannot run in it.', line: null, column: null }
      stepLine()
      finish()
    }
  }

  function finish() {
    try {
      const errorJson =
        failure === null
          ? 'null'
          : '{"message":' +
            string(failure.message) +
            ',"line":' +
            number(failure.line) +
            ',"column":' +
            number(failure.column) +
            '}'
      const ui = made.screen()
      const staged = made.proposals()
      let proposals = ''
      for (let i = 0; i < staged.length; i++) proposals += (i ? ',' : '') + staged[i]
      // A failed run writes nothing (docs/29 §3): its writes are dropped here, never handed out.
      const written = made.stored()
      let stored = ''
      for (let i = 0; failure === null && i < written.length; i++) stored += (i ? ',' : '') + written[i]
      // The output has what the rest leaves of the answer's room, and a line saying what it lost.
      const room = LIMITS.answerBytes - 256 - errorJson.length - ui.length - proposals.length - stored.length
      const lines = outputJson(room)
      write(
        MARK +
          ' answer {"ui":' +
          ui +
          ',"proposals":[' +
          proposals +
          '],"stored":[' +
          stored +
          '],"output":[' +
          lines +
          '],"error":' +
          errorJson +
          '}',
      )
    } catch {
      write(
        MARK +
          ' answer {"ui":null,"proposals":[],"output":[],"error":{"message":' +
          '"The run\'s answer could not be written, for want of memory.","line":null,"column":null}}',
      )
    }
  }

  if (later !== null) later(answer, 0)
  else answer()
}

/** The driver's source, for app.ts to call with its arguments. */
export const driverSource = () => `${driver}`
