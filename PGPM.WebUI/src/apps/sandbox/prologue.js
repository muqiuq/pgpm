// What every run starts with: trusted code that runs inside the engine before a line of an app's code (docs/25-apps.md
// §5.1; PLM's js/sandbox/prologue.js, as it is).
//
// It reads the input and takes away what was there only for that, closes the one way a stack hands out functions, and
// takes the driver's own references to what it needs while nothing of the app's has run, so that code redefining JSON,
// print or a prototype's method changes its own view, never the driver's. Then the tools the driver describes values and
// errors with.
//
// Written as a function, so that it reads and is checked like the rest of the code. It is never called out here: its
// source is one of the driver's arguments, and the driver calls it before anything else (app.ts, source()). It stays
// JavaScript: it is the engine's source, not the page's.
//
// No DOM and no fetching here: the driver imports this module, in the sandbox's worker and in the Node tests.

/**
 * The prologue: the input, and the tools, frozen.
 *
 * - `given`: the first line of standard input, parsed. It is read first, and `std`, `os` and
 *   `bjson`, which `--std` made globals for that alone, are deleted the moment it is, even
 *   should reading it fail; so is `execArgv`, the command line, which holds the driver's
 *   source and its mark.
 * - `nextLine`: the reader of standard input, bound now, for the lines after the first: the
 *   answers from the AI (engine.ts), which `parse` reads.
 * - `later`: the engine's own `os.setTimeout`, taken before `os` goes, or null in a build
 *   without it. Its callback runs only once the engine has no promise job left to run, which
 *   is how a run waits for the app's promises (driver.js).
 * - `Error.prepareStackTrace`, locked (below), and `Error.stackTraceLimit` deep enough that
 *   user code's frame is in the stack of what it threw.
 * - The driver's own references to the built-ins it uses, uncurried where they are methods.
 * - `fit`, `string`, `json`, `describe`, `shown`, `printed`, `errorText`, `messageOf`,
 *   `freezeDeep`, `stackOf` and `inputFrames`: values, errors and stacks, as the driver
 *   writes them.
 * - `hear(heard)`: print and the console's methods, from then on, are `heard(level)`'s.
 */
function prologue() {
  'use strict'
  const G = globalThis
  const parse = JSON.parse
  let nextLine = null
  let later = null
  const given = (() => {
    try {
      const timer = G.os?.setTimeout
      later = typeof timer === 'function' ? timer : null
      const input = G.std.in
      nextLine = input.getline.bind(input)
      return parse(nextLine())
    } finally {
      // A delete that could not be done throws, so the run ends here rather than going on
      // with them in reach.
      delete G.std
      delete G.os
      delete G.bjson
    }
  })()
  try {
    delete G.execArgv
  } catch {
    // Not there in this build.
  }
  // V8's Error.prepareStackTrace, which QuickJS-NG has too, hands a stack's frames to a
  // function as CallSites, and their getFunction() answers strict functions as well: user code
  // could call the driver's own, and have its mark. Locked to nothing before user code runs:
  // data now, neither writable nor configurable, so it cannot be set again, through a subclass
  // neither, since the engine keeps what its setter was given and the setter is gone. Without
  // it Error.captureStackTrace gives text alone, and a function's `caller` is never anything
  // in QuickJS-NG.
  Object.defineProperty(Error, 'prepareStackTrace', { value: undefined, writable: false, configurable: false })
  try {
    Error.stackTraceLimit = 64
  } catch {
    // Read-only in this build.
  }

  const evaluate = G.eval
  const compile = G.Function
  const write = G.print
  const quote = JSON.stringify
  const freeze = Object.freeze
  const keysOf = Object.keys
  const ownProperty = Object.getOwnPropertyDescriptor
  const defineProperty = Object.defineProperty
  const isArray = Array.isArray
  const isFinite = Number.isFinite
  const ErrorType = Error
  const PromiseType = Promise
  const toText = String
  const uncurry = Function.prototype.bind.bind(Function.prototype.call)
  const hasOwn = uncurry(Object.prototype.hasOwnProperty)
  const slice = uncurry(String.prototype.slice)
  const codeAt = uncurry(String.prototype.charCodeAt)
  const splitText = uncurry(String.prototype.split)
  const swap = uncurry(String.prototype.replace)
  const trimStart = uncurry(String.prototype.trimStart)
  const find = uncurry(RegExp.prototype.exec)
  const time = uncurry(Date.prototype.getTime)
  const iso = uncurry(Date.prototype.toISOString)
  const mapSize = uncurry(ownProperty(Map.prototype, 'size').get)
  const setSize = uncurry(ownProperty(Set.prototype, 'size').get)

  /** A property set as data, past any setter user code put on a prototype. */
  const put = (object, key, value) => {
    defineProperty(object, key, { value, writable: true, enumerable: true, configurable: true })
  }

  /** Cut to `limit` characters, the last of them an ellipsis, never half a surrogate pair. */
  const fit = (text, limit) => {
    if (text.length <= limit) return text
    let end = limit - 1
    const last = codeAt(text, end - 1)
    if (last >= 0xd800 && last <= 0xdbff) end -= 1
    return slice(text, 0, end) + '…'
  }

  // A string as JSON, every character past ASCII as \uXXXX: so a run's answer's length is
  // its size in bytes, which is what its caps count. Those characters are found in runs by the
  // engine's own search rather than one by one, so text with few of them, a file an app
  // offers say, costs little more than JSON.stringify. Nothing of the app's runs while a
  // string is written, so the search's place is this function's alone.
  const HEX = '0123456789abcdef'
  const WIDE = /[\u007f-\uffff]+/g
  const string = (text) => {
    const quoted = quote(toText(text))
    let out = ''
    let from = 0
    WIDE.lastIndex = 0
    for (let found = find(WIDE, quoted); found !== null; found = find(WIDE, quoted)) {
      const run = found[0]
      out += slice(quoted, from, found.index)
      for (let i = 0; i < run.length; i++) {
        const c = codeAt(run, i)
        out += '\\u' + HEX[(c >> 12) & 15] + HEX[(c >> 8) & 15] + HEX[(c >> 4) & 15] + HEX[c & 15]
      }
      from = found.index + run.length
    }
    return from === 0 ? quoted : out + slice(quoted, from)
  }

  const brand = (test, value) => {
    try {
      test(value)
      return true
    } catch {
      return false
    }
  }

  /**
   * A value as JSON, within `room` characters, written here with that budget, so a
   * million-element array is not written whole only to be cut: `{ text, problem }`, the
   * problem what kept it from being all there, `large` (past the room; `text` as far as it
   * got), `deep` (nested more than 32 deep) or `unreadable` (a getter that threw). As JSON
   * writes it, besides: a cycle is "[Circular]", a date its ISO time.
   *
   * `shownAs` is how a person reads it, never parsed again: text as it is, a bigint with its
   * n, and what is nested too deep marked … in its place, the rest still written; what a
   * getter throws is the caller's to say. Otherwise it is JSON to be read again: every
   * character past ASCII as \uXXXX, a bigint its digits as text, and nothing past the problem.
   */
  const json = (value, room, shownAs = false) => {
    let out = ''
    let problem = null
    const ancestors = []
    const walk = (item, depth) => {
      if (out.length > room) problem = problem ?? 'large'
      if (out.length > room || (problem !== null && !shownAs)) return
      const type = typeof item
      if (item === null || item === undefined || type === 'function' || type === 'symbol') out += 'null'
      else if (type === 'string') {
        const kept = slice(item, 0, room + 1)
        out += shownAs ? quote(kept) : string(kept)
      } else if (type === 'number') out += isFinite(item) ? toText(item) : 'null'
      else if (type === 'boolean') out += item ? 'true' : 'false'
      else if (type === 'bigint') out += shownAs ? toText(item) + 'n' : '"' + toText(item) + '"'
      else if (brand(time, item)) out += time(item) === time(item) ? quote(iso(item)) : 'null'
      else {
        for (let i = 0; i < depth; i++) {
          if (ancestors[i] === item) {
            out += '"[Circular]"'
            return
          }
        }
        const list = isArray(item)
        if (depth === 32) {
          problem = problem ?? 'deep'
          if (shownAs) out += list ? '[…]' : '{…}'
          return
        }
        put(ancestors, depth, item)
        const more = () => out.length <= room && (problem === null || shownAs)
        if (list) {
          out += '['
          for (let i = 0; i < item.length && more(); i++) {
            if (i) out += ','
            walk(item[i], depth + 1)
          }
          out += ']'
        } else {
          out += '{'
          const keys = keysOf(item)
          let first = true
          for (let i = 0; i < keys.length && more(); i++) {
            const inner = item[keys[i]]
            const kind = typeof inner
            if (kind === 'undefined' || kind === 'function' || kind === 'symbol') continue
            out += (first ? '' : ',') + (shownAs ? quote(keys[i]) : string(keys[i])) + ':'
            first = false
            walk(inner, depth + 1)
          }
          out += '}'
        }
        put(ancestors, depth, undefined)
      }
    }
    try {
      walk(value, 0)
    } catch (thrown) {
      if (shownAs) throw thrown
      problem = problem ?? 'unreadable'
    }
    if (problem === null && out.length > room) problem = 'large'
    return { text: out, problem }
  }

  const freezeDeep = (value) => {
    if (value === null || typeof value !== 'object') return value
    const keys = keysOf(value)
    for (let i = 0; i < keys.length; i++) freezeDeep(value[keys[i]])
    return freeze(value)
  }

  /** An error as its name and message: "TypeError: x is not a function". */
  const errorText = (error) => {
    const name = toText(error.name)
    const message = toText(error.message)
    return message === '' ? name : name + ': ' + message
  }

  /** A type and a display text, and whether the text had to be cut to fit. */
  const clip = (type, text, limit) => {
    const kept = fit(text, limit)
    return { type, text: kept, cut: kept.length !== text.length }
  }

  /**
   * A value as a person reads it, within `limit` characters: `{ type, text, cut }`, the type
   * a value's type. It throws what a getter of the
   * value's throws: `shown` says that instead.
   */
  const describe = (value, limit) => {
    const type = typeof value
    if (type === 'string') return clip('text', value, limit)
    if (type === 'number' || type === 'boolean' || type === 'undefined') return clip(type, toText(value), limit)
    if (type === 'bigint') return clip(type, toText(value) + 'n', limit)
    if (type === 'symbol') return clip(type, toText(value), limit)
    if (value === null) return clip('null', 'null', limit)
    if (type === 'function') {
      const own = ownProperty(value, 'name')
      const name = own && typeof own.value === 'string' ? own.value : ''
      return clip(type, 'ƒ ' + name + '(…)', limit)
    }
    if (brand(time, value)) return clip('date', time(value) === time(value) ? iso(value) : 'Invalid Date', limit)
    if (value instanceof ErrorType) return clip('error', errorText(value), limit)
    if (brand(mapSize, value)) return clip('map', 'Map(' + mapSize(value) + ')', limit)
    if (brand(setSize, value)) return clip('set', 'Set(' + setSize(value) + ')', limit)
    if (value instanceof PromiseType) return clip('promise', 'Promise', limit)
    const written = json(value, limit, true)
    const described = clip(isArray(value) ? 'array' : 'object', written.text, limit)
    if (written.problem) described.cut = true
    return described
  }

  /** What a thrown value says, within `limit` characters: an error its name and message. */
  const messageOf = (thrown, limit) => {
    // What QuickJS throws when it has no memory left to make an error of.
    if (thrown === null) return 'null (out of memory, or the code threw null)'
    try {
      if (thrown instanceof ErrorType) return errorText(thrown)
      return typeof thrown === 'string' ? thrown : describe(thrown, limit).text
    } catch {
      return 'Error'
    }
  }

  /** As describe, and for a value that cannot be read, why not. */
  const shown = (value, limit) => {
    try {
      return describe(value, limit)
    } catch (thrown) {
      return { type: 'object', text: fit('(not shown: ' + messageOf(thrown, limit) + ')', limit), cut: false }
    }
  }

  /** What print and the console are handed, as one line of at most `limit` characters: text as it is. */
  const printed = (parts, limit) => {
    let line = ''
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]
      line += (i ? ' ' : '') + (typeof part === 'string' ? part : shown(part, limit).text)
      if (line.length > limit) break
    }
    return fit(line, limit)
  }

  /** A thrown value's stack, as text; '' for none, or one that cannot be read. */
  const stackOf = (thrown) => {
    try {
      return thrown !== null && typeof thrown === 'object' ? toText(thrown.stack ?? '') : ''
    } catch {
      return ''
    }
  }

  // A frame of user code, which runs as `<input>`, and the one eval itself makes.
  const INPUT_FRAME = /<input>:(\d+):(\d+)/
  const EVAL_FRAME = /^\s*at eval \(native\)/

  /**
   * The frames of user code in a stack, innermost first: `{ line, column, text, fromEval }`,
   * `fromEval` when eval itself called it, which makes it the top of a piece of code the
   * driver ran.
   */
  const inputFrames = (stack) => {
    const lines = splitText(stack, '\n')
    const frames = []
    for (let i = 0; i < lines.length; i++) {
      const found = find(INPUT_FRAME, lines[i])
      if (found === null) continue
      put(frames, frames.length, {
        line: +found[1],
        column: +found[2],
        text: lines[i],
        fromEval: i + 1 < lines.length && find(EVAL_FRAME, lines[i + 1]) !== null,
      })
    }
    return frames
  }

  /**
   * What user code prints, from now on: print and console.log, info and debug are
   * `heard('log')`, console.warn `heard('warn')`, console.error `heard('error')`. Never
   * standard output, which is the driver's alone.
   */
  const hear = (heard) => {
    G.print = heard('log')
    const console = G.console
    if (console !== null && typeof console === 'object') {
      console.log = heard('log')
      console.info = heard('log')
      console.debug = heard('log')
      console.warn = heard('warn')
      console.error = heard('error')
    }
  }

  return freeze({
    given,
    nextLine,
    later,
    parse,
    evaluate,
    compile,
    write,
    quote,
    freeze,
    keysOf,
    ownProperty,
    defineProperty,
    isArray,
    isFinite,
    ErrorType,
    toText,
    hasOwn,
    slice,
    codeAt,
    swap,
    trimStart,
    find,
    put,
    fit,
    string,
    brand,
    json,
    freezeDeep,
    errorText,
    describe,
    messageOf,
    shown,
    printed,
    stackOf,
    inputFrames,
    hear,
  })
}

/** The prologue's source, for a driver's: the driver calls it first. */
export const prologueSource = () => `${prologue}`
