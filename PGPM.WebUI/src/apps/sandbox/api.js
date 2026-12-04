// The app API inside the engine: the one global an app's code sees, `pgpm` (docs/25-apps.md §5.3; PLM's
// js/script/api.js, `plm`, renamed and grown).
//
// `pgpmApi` is written as a function, like the driver, so that it reads and is checked like the rest of the code. It is
// never called out here: its source is part of the driver's (app.ts, source()), which calls it inside the engine, before
// the first line of the app, with the run's input, the driver's own tools and the screen's helpers generated from the
// element registry (elements/registry.ts). Everything it reads of the input it reads then, while nothing of the app has
// run; what it does later, when the code calls it, it does with references it took then, so an app that changes
// `Array.prototype` changes nothing here but its own view.
//
// It stays JavaScript: it is the engine's source, not the page's. No DOM and no fetching.

/**
 * The `pgpm` an app sees, built inside the engine.
 *
 * @param {object} given  the run's input, parsed (app.ts, stdin)
 * @param {object} kit  the driver's tools: `refuse`, `lineHere`, `json`, `parse`, `string`, `put`, `freeze`, `freezeDeep`,
 *   `keysOf`, `isArray`, `note`, `ask`, `offer`, and its `LIMITS`
 * @param {Function} elements  the generated helpers' factory (registry.ts, helpersSource)
 * @param {object} constants  the store's own fields, the AI's errors, DRAWING_SPEC, DOWNLOAD_SPEC, the datasets, the types
 *   an app may create, the link relations
 * @param {Function} drawingKit  what makes a drawing (recorder.js)
 * @returns {{pgpm: object, screen: () => string, proposals: () => string[], handler: (name: string) => Function|null,
 *   event: object, live: object|null}}
 *
 * A live app (docs/30-live-apps.md §6, `given.mode === 'live'`) is built once for its session: what changes from one
 * event to the next (the trigger, the inputs, the data, the time) is read through getters, and `live` is the driver's
 * handle on it – the events, the presses with their `ev`, the timers, the host calls, the step's parts. Its abilities
 * (proposals, downloads, the AI, confirmations) are only on a press's `ev`, and end with its handler.
 */
function pgpmApi(given, kit, elements, constants, drawingKit) {
  'use strict'
  const { refuse, lineHere, json, parse, string, put, freeze, freezeDeep, keysOf, isArray, note, ask, offer, LIMITS } =
    kit

  const PERMISSIONS = { write: 'Write', delete: 'Delete', ai: 'AI' }
  // What kit.json found wrong with a value, as a sentence goes on.
  const PROBLEMS = { large: 'too large', deep: 'nested more than 32 deep', unreadable: 'not readable' }
  const object = (value) => value !== null && typeof value === 'object' && !isArray(value)
  const permissions = object(given.permissions) ? given.permissions : {}
  const allowed = {
    write: permissions.write === true,
    saveNew: permissions.write === true && permissions.saveNew === true,
    delete: permissions.delete === true,
    ai: permissions.ai === true,
  }

  /** A word as a message quotes it: what an app passed may be anything at all. */
  const named = (value) => (typeof value === 'string' ? '“' + value + '”' : string(typeof value))
  /** Membership without Array.prototype, which the app may have changed by the time it asks. */
  const among = (list, value) => {
    for (let i = 0; i < list.length; i++) if (list[i] === value) return true
    return false
  }
  const owned = { __proto__: null }
  for (let i = 0; i < constants.storeOwned.length; i++) owned[constants.storeOwned[i]] = true

  const isLive = given.mode === 'live'

  // --- why the run runs (docs/25 §5.2) ---

  const TRIGGERS = ['open', 'input', 'data', 'press']
  // A live app's steps (docs/30 §6.4): what started the step it is in.
  const STEPS = ['open', 'press', 'input', 'data', 'timer', 'reply', 'visible', 'hidden', 'online', 'stop']
  let trigger = among(TRIGGERS, given.trigger) ? given.trigger : 'open'
  const BECAUSE = {
    open: 'by opening the app',
    input: 'by a change of an input',
    data: 'by a change of the data',
  }
  /** Writes, downloads and the AI happen only in a press: opening an app never changes or costs anything. */
  const pressOnly = (call) => {
    if (trigger !== 'press') {
      refuse(call + ' only works when a button is pressed: this run was started ' + BECAUSE[trigger] + '.')
    }
  }

  // --- the data (docs/25 §5.5) ---

  const datasetNames = constants.datasets
  const relations = constants.relations
  let data = { __proto__: null }
  let byId = { __proto__: null }
  let datasetOf = { __proto__: null }
  let dataView = null
  // Each link as its two ends have it: pgpm.links(id) is the ones from id, worded from its side.
  let linksFrom = { __proto__: null }

  /** The datasets handed in: at the start, and again with each data change of a live app (docs/30 §6.9). */
  const loadData = (handedIn, unavailableNow) => {
    data = { __proto__: null }
    byId = { __proto__: null }
    datasetOf = { __proto__: null }
    for (let i = 0; i < datasetNames.length; i++) {
      const name = datasetNames[i]
      if (!Object.prototype.hasOwnProperty.call(handedIn, name)) continue
      const rows = handedIn[name]
      freezeDeep(rows)
      data[name] = rows
      if (!isArray(rows)) continue
      for (let r = 0; r < rows.length; r++) {
        const row = rows[r]
        if (object(row) && typeof row.id === 'string' && !byId[row.id]) {
          byId[row.id] = row
          datasetOf[row.id] = name
        }
      }
    }
    const declared = freeze(data)
    // A server's dataset that couldn't be had (offline): the run stops where the app reads it, not before (doc 28 M4).
    const unavailable = isArray(unavailableNow) ? unavailableNow : []
    // pgpm.data.reports without the dataset is a mistake worth a sentence, not an undefined three lines later.
    dataView = new Proxy(declared, {
      get(target, key) {
        if (typeof key === 'string' && !(key in target) && among(unavailable, key)) {
          refuse(
            'pgpm.data.' +
              key +
              ' needs a connection: ' +
              key +
              ' is read from the server, which could not be reached.',
          )
        }
        if (typeof key === 'string' && !(key in target) && among(datasetNames, key)) {
          refuse('pgpm.data.' + key + ': this app does not read ' + key + '; add it to its datasets.')
        }
        return target[key]
      },
    })
    linksFrom = { __proto__: null }
    const linkRows = isArray(data.links) ? data.links : []
    for (let i = 0; i < linkRows.length; i++) {
      const link = linkRows[i]
      if (!object(link) || !object(link.from) || !object(link.to)) continue
      const kind = typeof link.kind === 'string' ? link.kind : 'related'
      const words = relations[kind] || { label: kind, inverse: kind }
      ;(linksFrom[link.from.id] ??= []).push(freeze({ to: link.to.id, kind, label: words.label }))
      ;(linksFrom[link.to.id] ??= []).push(freeze({ to: link.from.id, kind, label: words.inverse }))
    }
    for (const key of keysOf(linksFrom)) freeze(linksFrom[key])
  }
  loadData(object(given.data) ? given.data : {}, given.unavailable)

  let inputs = freezeDeep(object(given.inputs) ? given.inputs : {})
  const pressed = typeof given.button === 'string' && given.button ? given.button : 'run'
  // A click on a drawing or a chart: where, and in which region; null for any other press.
  const clicked = given.point
  const point = object(clicked) ? freezeDeep(clicked) : null
  const row = given.row === undefined ? null : freezeDeep(given.row)
  const selection = isArray(given.selection) ? freezeDeep(given.selection) : freeze([])
  const context = object(given.context) ? freezeDeep(given.context) : null
  let changed = typeof given.changed === 'string' ? given.changed : null

  // --- refusing at once ---

  const need = (what, call) => {
    if (!allowed[what]) refuse(call + ' needs the app’s ' + PERMISSIONS[what] + ' flag, which is off.')
  }
  /**
   * What one run proposes, offers and asks, or one press of a live app (docs/30 §6.4): its proposals, the provisional ids
   * its create() gave out with their types, its files and its questions.
   */
  const newBatch = (press) => ({
    press,
    proposals: [],
    bytes: 0,
    provisional: 0,
    created: { __proto__: null },
    offered: 0,
    offeredBytes: 0,
    offeredNames: { __proto__: null },
    questions: 0,
  })
  const runBatch = newBatch(null)
  /** The dataset of a row the app may name: one it reads, or one this run (this press) proposes. */
  const known = (batch, id, call) => {
    if (typeof id === 'string' && byId[id]) return datasetOf[id]
    if (typeof id === 'string' && batch.created[id]) return 'new'
    return refuse(
      call +
        ': ' +
        named(id) +
        ' is not a row this app reads (or one this ' +
        (isLive ? 'press' : 'run') +
        ' created).',
    )
  }
  /** Fields, as JSON: a plain object, none of the store's own. */
  const fieldsJson = (value, call) => {
    if (!object(value)) refuse(call + ' takes an object of fields, such as { title: ‘Pilot’ }.')
    const keys = keysOf(value)
    for (let i = 0; i < keys.length; i++) {
      if (owned[keys[i]]) refuse(call + ': ' + named(keys[i]) + ' belongs to the store, and no app can set it.')
    }
    const written = json(value, LIMITS.proposalBytes)
    if (written.problem) refuse(call + ': the fields are ' + PROBLEMS[written.problem] + '.')
    return written.text
  }

  // --- proposals: staged here, checked and shown after the run, saved only when approved (P34) ---

  const unit = isLive ? 'press' : 'run'
  const stage = (batch, text) => {
    if (batch.proposals.length >= LIMITS.proposals) {
      refuse('A ' + unit + ' may propose at most ' + LIMITS.proposals + ' changes.')
    }
    if (batch.bytes + text.length > LIMITS.proposalBytes) {
      refuse('The changes this ' + unit + ' proposes are more than ' + (LIMITS.proposalBytes >> 20) + ' MiB.')
    }
    put(batch.proposals, batch.proposals.length, text)
    batch.bytes += text.length + 1
  }
  const at = () => {
    const line = lineHere()
    return line === null ? 'null' : '' + line
  }
  const relationOf = (kind, call, otherwise) => {
    if (kind === undefined || kind === null) return otherwise
    if (typeof kind !== 'string' || !relations[kind]) {
      refuse(call + ': the relation is one of ' + keysOf(relations).join(', ') + '.')
    }
    return string(kind)
  }

  const pgpm = {}

  // The screen's elements, pgpm.heading() and the rest, first: the API's own names come after, and a test holds the two
  // apart.
  const declare = (kind, fields, settings, keys) => {
    const declaration = { kind }
    const fieldKeys = keysOf(fields)
    for (let i = 0; i < fieldKeys.length; i++) put(declaration, fieldKeys[i], fields[fieldKeys[i]])
    if (settings !== undefined && settings !== null) {
      if (typeof settings !== 'object' || isArray(settings)) {
        refuse('pgpm.' + kind + '(): its last argument is an object of settings, such as { default: 1 }.')
      }
      const given = keysOf(settings)
      for (let i = 0; i < given.length; i++) {
        if (!among(keys, given[i])) {
          refuse(
            'pgpm.' +
              kind +
              '(): ' +
              named(given[i]) +
              ' is not one of its settings (' +
              (keys.length ? keys.join(', ') : 'it has none') +
              ').',
          )
        }
        put(declaration, given[i], settings[given[i]])
      }
    }
    // Where it was declared, so a problem the page finds in it can name the line.
    put(declaration, 'line', lineHere())
    return declaration
  }
  const helpers = elements(declare)
  for (const key of keysOf(helpers)) pgpm[key] = helpers[key]

  // --- drawings (recorder.js) ---

  const drawings = drawingKit(kit, constants.drawing)
  pgpm.drawing = function drawing(width, height) {
    return drawings.make(width, height)
  }
  // The canvas declares what its drawing recorded, never the drawing itself, whose methods are no data.
  const canvasHelper = helpers.canvas
  pgpm.canvas = function canvas(name, made, settings) {
    const recorded = drawings.dataOf(made)
    if (recorded === null) {
      refuse('pgpm.canvas(): its drawing must be one pgpm.drawing() made, such as pgpm.canvas(‘plan’, g).')
    }
    return canvasHelper(name, recorded, settings)
  }

  // --- the screen ---

  let screen = 'null'
  const handlers = { __proto__: null }

  // The drawings have room of their own beside the rest of the screen.
  pgpm.ui = function ui(list) {
    if (!isArray(list)) refuse('pgpm.ui() takes a list of elements, such as [pgpm.text(‘Hello’)].')
    let text = ''
    let room = LIMITS.screenBytes - 2
    let drawingRoom = LIMITS.drawingBytes
    for (let i = 0; i < list.length; i++) {
      const element = list[i]
      const drawn = object(element) && element.kind === 'canvas'
      const one = json(element, drawn ? drawingRoom : room)
      if (one.problem === 'large') {
        note(
          'warn',
          (drawn
            ? 'The screen’s drawings are more than ' + (LIMITS.drawingBytes >> 10)
            : 'The screen is more than ' + (LIMITS.screenBytes >> 10)) +
            ' KiB, so it ends before element ' +
            (i + 1) +
            ' of ' +
            list.length +
            '.',
        )
        break
      }
      if (one.problem) refuse('pgpm.ui(): element ' + (i + 1) + ' is ' + PROBLEMS[one.problem] + '.')
      text += (text ? ',' : '') + one.text
      if (drawn) drawingRoom -= one.text.length + 1
      else room -= one.text.length + 1
    }
    screen = '[' + text + ']'
  }

  pgpm.on = function on(name, handler) {
    if (typeof name !== 'string' || !name || typeof handler !== 'function') {
      refuse(
        isLive
          ? 'pgpm.on() takes a button’s name and a function: pgpm.on(‘save’, async (ev) => { … }).'
          : 'pgpm.on() takes a button’s name and a function: pgpm.on(‘review’, ({ inputs }) => { … }).',
      )
    }
    handlers[name] = handler
  }

  /** What changes from one event to the next is read when it is read: a live app's values are the step's. */
  const getter = (key, get) => Object.defineProperty(pgpm, key, { get, enumerable: true, configurable: false })

  getter('inputs', () => inputs)
  if (!isLive) {
    pgpm.pressed = pressed
    pgpm.point = point
    pgpm.row = row
    pgpm.selection = selection
  }
  getter('trigger', () => trigger)
  getter('changed', () => changed)
  pgpm.context = context
  pgpm.mode = isLive ? 'live' : 'run'

  // --- reading ---

  getter('data', () => dataView)
  getter('catalogue', () => (data.catalogue === undefined ? null : data.catalogue))
  getter('me', () => (data.me === undefined ? null : data.me))
  /**
   * pgpm.get(id): a row the app reads, by its id, or null. pgpm.get(object, 'a.b'): a value by its path, null where the
   * path ends; a path is text with dots, or a list of keys.
   */
  pgpm.get = function get(target, path) {
    if (path === undefined) return typeof target === 'string' && byId[target] ? byId[target] : null
    return valueAt(target, path)
  }
  pgpm.links = function links(id) {
    if (data.links === undefined) refuse('pgpm.links() needs the dataset links: add it to the app’s datasets.')
    return (typeof id === 'string' && linksFrom[id]) || freeze([])
  }

  // --- the time and the user's formats (docs/25 §5.3: no Intl in the engine, its clock UTC) ---

  let today = typeof given.today === 'string' ? given.today : null
  let now = typeof given.now === 'string' ? given.now : null
  getter('today', () => today)
  getter('now', () => now)
  pgpm.timeZone = typeof given.timeZone === 'string' ? given.timeZone : 'UTC'
  pgpm.language = typeof given.language === 'string' ? given.language : 'en'
  const rules = object(given.format) ? given.format : {}

  // --- helpers: pure JavaScript, frozen ---

  const floor = Math.floor
  const abs = Math.abs
  const toText = String
  const keyOf = (key, call) => {
    if (typeof key === 'function') return key
    if (typeof key === 'string' || isArray(key)) return (item) => valueAt(item, key)
    return refuse(call + ': the key is a function or a path, such as (p) => p.status.name or ‘status.name’.')
  }
  const listOf = (list, call) => {
    if (!isArray(list)) refuse(call + ' takes a list, such as pgpm.data.items.')
    return list
  }
  function valueAt(target, path) {
    const parts = isArray(path) ? path : toText(path).split('.')
    let at = target
    for (let i = 0; i < parts.length; i++) {
      if (at === null || at === undefined || typeof at !== 'object') return null
      at = at[parts[i]]
    }
    return at === undefined ? null : at
  }
  const numbersOf = (list, key, call) => {
    const pick = key === undefined ? (item) => item : keyOf(key, call)
    const out = []
    for (let i = 0; i < list.length; i++) {
      const value = pick(list[i], i)
      if (typeof value === 'number' && value === value && value !== Infinity && value !== -Infinity)
        put(out, out.length, value)
    }
    return out
  }

  /** { key: [items] }, in the order the keys first appear. */
  pgpm.groupBy = function groupBy(list, key) {
    const items = listOf(list, 'pgpm.groupBy()')
    const pick = keyOf(key, 'pgpm.groupBy()')
    const groups = {}
    for (let i = 0; i < items.length; i++) {
      const name = toText(pick(items[i], i))
      if (!Object.prototype.hasOwnProperty.call(groups, name)) put(groups, name, [])
      groups[name].push(items[i])
    }
    return groups
  }
  /** [{ label, value }] for a chart: how many there are of each key, the most first. */
  pgpm.countBy = function countBy(list, key) {
    const items = listOf(list, 'pgpm.countBy()')
    const pick = keyOf(key, 'pgpm.countBy()')
    const counts = { __proto__: null }
    const order = []
    for (let i = 0; i < items.length; i++) {
      const name = pick(items[i], i)
      const label = name === null || name === undefined || name === '' ? '(none)' : toText(name)
      if (counts[label] === undefined) {
        counts[label] = 0
        put(order, order.length, label)
      }
      counts[label] += 1
    }
    const out = []
    for (let i = 0; i < order.length; i++) put(out, out.length, { label: order[i], value: counts[order[i]] })
    return out.sort((a, b) => b.value - a.value)
  }
  pgpm.sum = function sum(list, key) {
    const values = numbersOf(listOf(list, 'pgpm.sum()'), key, 'pgpm.sum()')
    let total = 0
    for (let i = 0; i < values.length; i++) total += values[i]
    return total
  }
  pgpm.avg = function avg(list, key) {
    const values = numbersOf(listOf(list, 'pgpm.avg()'), key, 'pgpm.avg()')
    if (!values.length) return null
    let total = 0
    for (let i = 0; i < values.length; i++) total += values[i]
    return total / values.length
  }
  pgpm.min = function min(list, key) {
    const values = numbersOf(listOf(list, 'pgpm.min()'), key, 'pgpm.min()')
    let least = null
    for (let i = 0; i < values.length; i++) if (least === null || values[i] < least) least = values[i]
    return least
  }
  pgpm.max = function max(list, key) {
    const values = numbersOf(listOf(list, 'pgpm.max()'), key, 'pgpm.max()')
    let most = null
    for (let i = 0; i < values.length; i++) if (most === null || values[i] > most) most = values[i]
    return most
  }
  /** Each value once, in the order first seen; null and undefined left out. */
  pgpm.unique = function unique(list, key) {
    const items = listOf(list, 'pgpm.unique()')
    const pick = key === undefined ? (item) => item : keyOf(key, 'pgpm.unique()')
    const seen = new Set()
    const out = []
    for (let i = 0; i < items.length; i++) {
      const value = pick(items[i], i)
      if (value === null || value === undefined || seen.has(value)) continue
      seen.add(value)
      put(out, out.length, value)
    }
    return out
  }
  /** A new list in the key's order, 'asc' (the default) or 'desc'; empty values last either way. */
  pgpm.sortBy = function sortBy(list, key, direction) {
    const items = listOf(list, 'pgpm.sortBy()')
    const pick = keyOf(key, 'pgpm.sortBy()')
    if (direction !== undefined && direction !== 'asc' && direction !== 'desc') {
      refuse('pgpm.sortBy(): the direction is ‘asc’ or ‘desc’.')
    }
    const sign = direction === 'desc' ? -1 : 1
    const keyed = []
    for (let i = 0; i < items.length; i++) put(keyed, i, { item: items[i], key: pick(items[i], i), i })
    keyed.sort((a, b) => {
      const empty = (v) => v === null || v === undefined || v === ''
      if (empty(a.key) || empty(b.key)) return empty(a.key) === empty(b.key) ? a.i - b.i : empty(a.key) ? 1 : -1
      if (a.key < b.key) return -sign
      if (a.key > b.key) return sign
      return a.i - b.i
    })
    const out = []
    for (let i = 0; i < keyed.length; i++) put(out, i, keyed[i].item)
    return out
  }

  // Days are YYYY-MM-DD (the leading ten characters of an ISO time), counted on the calendar, never across a time zone.
  const DAY_MS = 86400000
  const dayNumber = (day, call) => {
    const text = typeof day === 'string' ? day.slice(0, 10) : null
    const parts = text === null ? null : /^(\d{4})-(\d{2})-(\d{2})$/.exec(text)
    if (!parts) refuse(call + ': a day is text like ‘2026-11-30’, such as pgpm.today.')
    return floor(Date.UTC(+parts[1], +parts[2] - 1, +parts[3]) / DAY_MS)
  }
  const dayText = (n) => new Date(n * DAY_MS).toISOString().slice(0, 10)
  pgpm.daysBetween = function daysBetween(from, to) {
    return dayNumber(to, 'pgpm.daysBetween()') - dayNumber(from, 'pgpm.daysBetween()')
  }
  pgpm.addDays = function addDays(day, days) {
    if (typeof days !== 'number' || days % 1 !== 0) refuse('pgpm.addDays(): the days are a whole number.')
    return dayText(dayNumber(day, 'pgpm.addDays()') + days)
  }
  /** The Monday of the day's week. */
  pgpm.startOfWeek = function startOfWeek(day) {
    const n = dayNumber(day, 'pgpm.startOfWeek()')
    // 1970-01-01 was a Thursday: day 0 is weekday 3 counted from Monday.
    return dayText(n - ((n + 3) % 7))
  }
  pgpm.startOfMonth = function startOfMonth(day) {
    dayNumber(day, 'pgpm.startOfMonth()')
    return day.slice(0, 8) + '01'
  }

  // --- formats, by the user's rules (format.ts hands them in) ---

  const grouped = (digits) => {
    const group = typeof rules.group === 'string' ? rules.group : ','
    let out = ''
    for (let i = 0; i < digits.length; i++) {
      if (i > 0 && (digits.length - i) % 3 === 0) out += group
      out += digits[i]
    }
    return out
  }
  const numberText = (value, decimals) => {
    if (typeof value !== 'number' || value !== value) return ''
    const places = typeof decimals === 'number' && decimals >= 0 && decimals <= 10 ? floor(decimals) : null
    const fixed = places === null ? toText(Math.round(abs(value) * 100) / 100) : abs(value).toFixed(places)
    const dot = fixed.indexOf('.')
    const whole = dot < 0 ? fixed : fixed.slice(0, dot)
    const part = dot < 0 ? '' : fixed.slice(dot + 1)
    const decimal = typeof rules.decimal === 'string' ? rules.decimal : '.'
    return (value < 0 && fixed !== '0' && +fixed !== 0 ? '-' : '') + grouped(whole) + (part ? decimal + part : '')
  }
  const options = (given, call) => {
    if (given === undefined || given === null) return {}
    if (!object(given)) refuse(call + ': its options are an object, such as { decimals: 1 }.')
    return given
  }
  const monthNames = isArray(rules.months)
    ? rules.months
    : [
        'January',
        'February',
        'March',
        'April',
        'May',
        'June',
        'July',
        'August',
        'September',
        'October',
        'November',
        'December',
      ]
  const format = {
    number(value, settings) {
      const o = options(settings, 'pgpm.format.number()')
      return numberText(value, o.decimals)
    },
    money(value, settings) {
      const o = options(settings, 'pgpm.format.money()')
      const currency =
        typeof o.currency === 'string' ? o.currency : typeof rules.currency === 'string' ? rules.currency : ''
      const text = numberText(value, o.decimals === undefined ? 0 : o.decimals)
      return text === '' ? '' : currency ? currency + '\u00a0' + text : text
    },
    percent(value, settings) {
      const o = options(settings, 'pgpm.format.percent()')
      if (typeof value !== 'number' || value !== value) return ''
      return numberText(value * 100, o.decimals === undefined ? 0 : o.decimals) + '\u00a0%'
    },
    date(day, settings) {
      const o = options(settings, 'pgpm.format.date()')
      if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(day)) return ''
      const y = day.slice(0, 4)
      const m = day.slice(5, 7)
      const d = day.slice(8, 10)
      if (o.style === 'long') return +d + ' ' + monthNames[+m - 1] + ' ' + y
      const sep = typeof rules.dateSeparator === 'string' ? rules.dateSeparator : '-'
      const order = rules.dateOrder === 'dmy' || rules.dateOrder === 'mdy' ? rules.dateOrder : 'ymd'
      if (order === 'dmy') return d + sep + m + sep + y
      if (order === 'mdy') return m + sep + d + sep + y
      return y + sep + m + sep + d
    },
    duration(value, settings) {
      const o = options(settings, 'pgpm.format.duration()')
      if (typeof value !== 'number' || value !== value) return ''
      const unit = o.unit === undefined ? 'ms' : o.unit
      const scale = { ms: 1, seconds: 1000, minutes: 60000, hours: 3600000, days: 86400000 }[unit]
      if (scale === undefined) refuse('pgpm.format.duration(): unit is ms, seconds, minutes, hours or days.')
      let ms = abs(value * scale)
      const parts = []
      const days = floor(ms / 86400000)
      ms -= days * 86400000
      const hours = floor(ms / 3600000)
      ms -= hours * 3600000
      const minutes = floor(ms / 60000)
      ms -= minutes * 60000
      const seconds = floor(ms / 1000)
      if (days) put(parts, parts.length, days + '\u00a0d')
      if (hours) put(parts, parts.length, hours + '\u00a0h')
      if (minutes && !days) put(parts, parts.length, minutes + '\u00a0min')
      if (seconds && !days && !hours) put(parts, parts.length, seconds + '\u00a0s')
      return (value < 0 ? '-' : '') + (parts.length ? parts.slice(0, 2).join(' ') : '0\u00a0s')
    },
  }
  pgpm.format = freeze(format)

  // --- proposing (P34): a run writes nothing; what it proposes is listed after it ---

  const creatable = (type, call) => {
    if (typeof type !== 'string' || !among(constants.creatable, type)) {
      refuse(
        call + ': ' + named(type) + ' is not something an app can create (' + constants.creatable.join(', ') + ').',
      )
    }
  }
  const proposeCreate = (batch, call, type, fields) => {
    need('write', call)
    creatable(type, call)
    const text = fieldsJson(fields, call)
    batch.provisional += 1
    const id = 'new:' + (batch.press === null ? '' : batch.press + ':') + batch.provisional
    stage(
      batch,
      '{"kind":"create","type":' +
        string(type) +
        ',"temp_id":' +
        string(id) +
        ',"fields":' +
        text +
        ',"line":' +
        at() +
        '}',
    )
    batch.created[id] = type
    return id
  }
  const proposeUpdate = (batch, call, id, patch) => {
    need('write', call)
    known(batch, id, call)
    const text = fieldsJson(patch, call)
    stage(batch, '{"kind":"update","id":' + string(id) + ',"patch":' + text + ',"line":' + at() + '}')
  }
  const proposeDelete = (batch, call, id) => {
    need('delete', call)
    if (typeof id === 'string' && batch.created[id]) {
      refuse(call + ': ' + id + ' is proposed by this ' + unit + '; leave out its create() instead.')
    }
    known(batch, id, call)
    stage(batch, '{"kind":"delete","id":' + string(id) + ',"line":' + at() + '}')
  }
  const proposeLink = (batch, call, a, b, relation) => {
    need('write', call)
    known(batch, a, call)
    known(batch, b, call)
    if (a === b) refuse(call + ': an item cannot be linked to itself.')
    stage(
      batch,
      '{"kind":"link","a":' +
        string(a) +
        ',"b":' +
        string(b) +
        ',"relation":' +
        relationOf(relation, call, '"related"') +
        ',"line":' +
        at() +
        '}',
    )
  }
  // Without a relation, whichever link joins the two.
  const proposeUnlink = (batch, call, a, b, relation) => {
    need('delete', call)
    known(batch, a, call)
    known(batch, b, call)
    stage(
      batch,
      '{"kind":"unlink","a":' +
        string(a) +
        ',"b":' +
        string(b) +
        ',"relation":' +
        relationOf(relation, call, 'null') +
        ',"line":' +
        at() +
        '}',
    )
  }

  if (!isLive) {
    pgpm.create = function create(type, fields) {
      pressOnly('pgpm.create()')
      return proposeCreate(runBatch, 'pgpm.create()', type, fields)
    }
    pgpm.update = function update(id, patch) {
      pressOnly('pgpm.update()')
      proposeUpdate(runBatch, 'pgpm.update()', id, patch)
    }
    pgpm.delete = function remove(id) {
      pressOnly('pgpm.delete()')
      proposeDelete(runBatch, 'pgpm.delete()', id)
    }
    pgpm.link = function link(a, b, relation) {
      pressOnly('pgpm.link()')
      proposeLink(runBatch, 'pgpm.link()', a, b, relation)
    }
    pgpm.unlink = function unlink(a, b, relation) {
      pressOnly('pgpm.unlink()')
      proposeUnlink(runBatch, 'pgpm.unlink()', a, b, relation)
    }
  }

  // --- files out (PLM docs/34, "O: a file out") ---

  const uncurry = Function.prototype.bind.bind(Function.prototype.call)
  const findIn = uncurry(RegExp.prototype.exec)
  const forbidden = new RegExp(constants.download.forbidden)
  const mimeType = new RegExp(constants.download.mime)
  const nameChars = constants.download.nameChars
  const mimeChars = constants.download.mimeChars
  const ceil = Math.ceil
  const Bytes = Uint8Array
  const typedArray = Object.getPrototypeOf(Bytes.prototype)
  const toBase64 = uncurry(Bytes.prototype.toBase64)
  const arrayKind = uncurry(Object.getOwnPropertyDescriptor(typedArray, Symbol.toStringTag).get)
  const arrayLength = uncurry(Object.getOwnPropertyDescriptor(typedArray, 'length').get)
  const bufferLength = uncurry(Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, 'byteLength').get)
  const DOWNLOAD_OPTIONS = ['mime']

  const bytesOf = (content) => {
    if (arrayKind(content) === 'Uint8Array') return content
    try {
      bufferLength(content)
    } catch {
      return null
    }
    return new Bytes(content)
  }

  const offerFile = (batch, call, name, content, settings) => {
    if (typeof name !== 'string' || name.length === 0 || name.length > nameChars) {
      refuse(call + ': the name is text of 1 to ' + nameChars + ' characters, such as ‘projects.csv’.')
    }
    if (name[0] === '.' || findIn(forbidden, name) !== null) {
      refuse(
        call +
          ': ' +
          named(name) +
          ' cannot be a file’s name: it may not start with a dot, nor have ' +
          '/ \\ : * ? " < > | or a control character in it.',
      )
    }
    if (batch.offeredNames[name])
      refuse(call + ': ' + named(name) + ' is offered already; a ' + unit + ' offers each name once.')
    const none = settings === undefined || settings === null
    if (!none && !object(settings)) refuse(call + ': its options are an object, such as { mime: ‘text/csv’ }.')
    const keys = none ? [] : keysOf(settings)
    for (let i = 0; i < keys.length; i++) {
      if (!among(DOWNLOAD_OPTIONS, keys[i])) refuse(call + ': ' + named(keys[i]) + ' is not one of its options (mime).')
    }
    const mime = none ? undefined : settings.mime
    const ownMime = mime !== undefined && mime !== null
    if (ownMime && (typeof mime !== 'string' || mime.length > mimeChars || findIn(mimeType, mime) === null)) {
      refuse(call + ': mime is a MIME type, such as ‘text/csv’.')
    }
    const text = typeof content === 'string'
    const bytes = text ? null : bytesOf(content)
    if (!text && bytes === null) {
      refuse(
        call +
          ' takes text or a Uint8Array of bytes as its content, such as ' +
          call.slice(0, -1) +
          '‘projects.csv’, text).',
      )
    }
    if (batch.offered >= LIMITS.downloads) refuse('A ' + unit + ' may offer at most ' + LIMITS.downloads + ' files.')
    const room = LIMITS.downloadBytes - batch.offeredBytes
    const tooLarge = () =>
      refuse('The files this ' + unit + ' offers are more than ' + (LIMITS.downloadBytes >> 20) + ' MiB together.')
    if ((text ? content.length : ceil(arrayLength(bytes) / 3) * 4) + 2 > room) tooLarge()
    const written = text ? string(content) : '"' + toBase64(bytes) + '"'
    const line =
      '{' +
      (batch.press === null ? '' : '"press":' + batch.press + ',') +
      '"name":' +
      string(name) +
      ',"mime":' +
      (ownMime ? string(mime) : 'null') +
      ',"' +
      (text ? 'text' : 'base64') +
      '":' +
      written +
      '}'
    if (line.length > room) tooLarge()
    offer(line)
    batch.offeredNames[name] = true
    batch.offered += 1
    batch.offeredBytes += line.length
  }
  if (!isLive) {
    pgpm.download = function download(name, content, settings) {
      pressOnly('pgpm.download()')
      offerFile(runBatch, 'pgpm.download()', name, content, settings)
    }
  }

  // --- the AI (P36) ---

  const hostErrors = { __proto__: null }
  for (let i = 0; i < constants.aiErrors.length; i++) {
    if (constants.aiErrors[i] !== 'denied') hostErrors[constants.aiErrors[i]] = true
  }
  const AI_OPTIONS = ['system', 'model', 'maxTokens']
  const blank = (text) => {
    for (let i = 0; i < text.length; i++) if (text[i] > ' ') return false
    return true
  }
  const absent = (value) => value === undefined || value === null

  const questionOf = (prompt, settings) => {
    if (typeof prompt !== 'string' || blank(prompt)) return { problem: 'the prompt must be text, and not empty.' }
    if (!absent(settings) && !object(settings))
      return { problem: 'its options are an object, such as { maxTokens: 500 }.' }
    const keys = absent(settings) ? [] : keysOf(settings)
    for (let i = 0; i < keys.length; i++) {
      if (!among(AI_OPTIONS, keys[i]))
        return { problem: named(keys[i]) + ' is not one of its options (system, model, maxTokens).' }
    }
    const system = absent(settings) ? null : settings.system
    const model = absent(settings) ? null : settings.model
    const maxTokens = absent(settings) ? null : settings.maxTokens
    if (!absent(system) && typeof system !== 'string') return { problem: 'system must be text.' }
    if (prompt.length + (typeof system === 'string' ? system.length : 0) > LIMITS.promptChars) {
      return {
        problem:
          'the prompt and system message are longer than the ' + (LIMITS.promptChars >> 10) + ' KiB a question may be.',
      }
    }
    if (!absent(model) && (typeof model !== 'string' || model.length === 0 || model.length > 200)) {
      return { problem: 'model must be the name of a model.' }
    }
    if (
      !absent(maxTokens) &&
      !(typeof maxTokens === 'number' && maxTokens % 1 === 0 && maxTokens >= 1 && maxTokens <= 2147483647)
    ) {
      return { problem: 'maxTokens must be a whole number of tokens, 1 or more.' }
    }
    const text = (value) => (typeof value === 'string' ? string(value) : 'null')
    return {
      question:
        '{"prompt":' +
        string(prompt) +
        ',"system":' +
        text(system) +
        ',"model":' +
        text(model) +
        ',"max_tokens":' +
        (absent(maxTokens) ? 'null' : '' + maxTokens) +
        '}',
    }
  }

  // A question to the AI, answered while the engine waits. It never throws: whatever goes wrong is its answer, and a
  // note in the Output at the line that asked.
  if (!isLive)
    pgpm.ai = function ai(prompt, settings) {
      const line = lineHere()
      const failed = (error, why) => {
        note('note', 'pgpm.ai(): ' + error + ' — ' + why, line)
        return freeze({ ok: false, text: null, error })
      }
      if (trigger !== 'press') {
        return failed('denied', 'it only asks when a button is pressed: this run was started ' + BECAUSE[trigger] + '.')
      }
      if (!allowed.ai) return failed('denied', 'this app does not have the AI flag, so nothing was sent.')
      let asking
      try {
        asking = questionOf(prompt, settings)
      } catch {
        return failed('failed', 'its options could not be read.')
      }
      if (asking.problem) return failed('failed', asking.problem)
      if (runBatch.questions >= LIMITS.questions) {
        return failed(
          'failed',
          'a run asks the AI at most ' + LIMITS.questions + ' questions, and this one is past them.',
        )
      }
      runBatch.questions += 1
      const answer = ask(asking.question)
      if (answer !== null && typeof answer === 'object' && answer.ok === true && typeof answer.text === 'string') {
        return freeze({ ok: true, text: answer.text, error: null })
      }
      const error =
        answer !== null && typeof answer === 'object' && hostErrors[answer.error] === true ? answer.error : 'failed'
      const why =
        answer !== null && typeof answer === 'object' && typeof answer.message === 'string' && answer.message
          ? answer.message
          : 'no answer could be read.'
      return failed(error, why)
    }
  let online = given.online === true
  getter('online', () => online)
  pgpm.permissions = freeze(allowed)

  // --- storage (docs/29-app-storage.md §4.3): the app's own entries, shared by its users and per user ---

  const STORE = constants.storage
  const SCOPES = ['shared', 'mine']
  const handedStore = object(given.storage) ? given.storage : {}
  /** Whether this user may write the shared entries (the guard of docs/29 §6), and why not. */
  const canShare = handedStore.canShare === true
  const shareWhy =
    typeof handedStore.why === 'string' && handedStore.why
      ? handedStore.why
      : 'Saving to this app’s shared storage isn’t allowed here.'
  const writer = object(handedStore.me) ? freeze({ id: handedStore.me.id, name: handedStore.me.name }) : null
  /** Per scope: collection → key → { value, by, at, bytes }; and what the scope holds. */
  let stores = { shared: { __proto__: null }, mine: { __proto__: null } }
  let usage = { shared: { entries: 0, bytes: 0 }, mine: { entries: 0, bytes: 0 } }
  let conflicts = freeze([])
  /** The writes not handed out yet, by scope, collection and key, in the order first made. */
  let pending = { __proto__: null }
  let pendingOrder = []
  let writeCount = 0
  let writeBytes = 0

  /** The snapshot handed in: at the start, and again with each data change of a live app. */
  const loadStorage = (handed) => {
    stores = { shared: { __proto__: null }, mine: { __proto__: null } }
    usage = { shared: { entries: 0, bytes: 0 }, mine: { entries: 0, bytes: 0 } }
    for (let s = 0; s < SCOPES.length; s++) {
      const scope = SCOPES[s]
      const collections = object(handed[scope]) ? handed[scope] : {}
      const names = keysOf(collections)
      for (let c = 0; c < names.length; c++) {
        const list = isArray(collections[names[c]]) ? collections[names[c]] : []
        const col = { __proto__: null }
        let n = 0
        for (let i = 0; i < list.length; i++) {
          const entry = list[i]
          if (!object(entry) || typeof entry.key !== 'string') continue
          col[entry.key] = {
            value: freezeDeep(entry.value === undefined ? null : entry.value),
            by: object(entry.by) ? freeze({ id: entry.by.id ?? null, name: entry.by.name ?? null }) : null,
            at: typeof entry.at === 'string' ? entry.at : null,
            bytes: typeof entry.bytes === 'number' ? entry.bytes : null,
          }
          n++
        }
        if (n) stores[scope][names[c]] = col
      }
      const used = object(handed.usage) && object(handed.usage[scope]) ? handed.usage[scope] : {}
      usage[scope] = {
        entries: typeof used.entries === 'number' ? used.entries : 0,
        bytes: typeof used.bytes === 'number' ? used.bytes : 0,
      }
    }
    conflicts = isArray(handed.conflicts) ? freezeDeep(handed.conflicts) : freeze([])
  }
  loadStorage(handedStore)

  /** A collection's name: 1 to 64 of a–z, 0–9, _ and -, checked without RegExp, which the app may have changed. */
  const collectionName = (name, call) => {
    let fine = typeof name === 'string' && name.length >= 1 && name.length <= STORE.collectionChars
    for (let i = 0; fine && i < name.length; i++) {
      const c = name.charCodeAt(i)
      fine = (c >= 97 && c <= 122) || (c >= 48 && c <= 57) || c === 95 || c === 45
    }
    if (!fine) {
      refuse(
        call +
          ': ' +
          named(name) +
          ' is no collection’s name: 1 to ' +
          STORE.collectionChars +
          ' of a–z, 0–9, _ and -, such as ‘votes’.',
      )
    }
    return name
  }
  const keyName = (key, call) => {
    if (typeof key !== 'string' || key.length < 1 || key.length > STORE.keyChars) {
      refuse(call + ': the key is text of 1 to ' + STORE.keyChars + ' characters, such as ‘question’.')
    }
    return key
  }

  /** A value as JSON, or a sentence at its line: only what JSON says comes back as it went in. */
  const storable = (value, call) => {
    const seen = []
    const check = (item, depth) => {
      if (item === null || typeof item === 'string' || typeof item === 'boolean') return
      if (typeof item === 'number') {
        if (!isFinite(item)) refuse(call + ': ' + item + ' can’t be stored: store a finite number, or null.')
        return
      }
      if (item === undefined) refuse(call + ': undefined can’t be stored: store null, or leave the key out.')
      if (typeof item !== 'object') refuse(call + ': a ' + typeof item + ' can’t be stored: only JSON values can.')
      if (item instanceof Date) {
        refuse(call + ': a Date can’t be stored: store pgpm.format.date(d) or d.toISOString().')
      }
      const proto = Object.getPrototypeOf(item)
      if (!isArray(item) && proto !== Object.prototype && proto !== null) {
        refuse(call + ': only plain objects, lists, text, numbers, true, false and null can be stored.')
      }
      if (depth >= 32) refuse(call + ': the value is nested more than 32 deep.')
      for (let i = 0; i < seen.length; i++) {
        if (seen[i] === item) refuse(call + ': the value contains itself, which JSON can’t say.')
      }
      put(seen, seen.length, item)
      const keys = keysOf(item)
      for (let i = 0; i < keys.length; i++) {
        const inner = item[keys[i]]
        if (inner === undefined && !isArray(item)) continue
        if (typeof inner === 'function') refuse(call + ': ' + named(keys[i]) + ' is a function, which can’t be stored.')
        check(inner, depth + 1)
      }
      seen.length -= 1
    }
    check(value, 0)
    const written = json(value, STORE.valueBytes)
    if (written.problem === 'large' || written.text.length > STORE.valueBytes) {
      refuse(call + ': the value is more than the ' + (STORE.valueBytes >> 10) + ' KiB one entry may be.')
    }
    if (written.problem) refuse(call + ': the value is ' + PROBLEMS[written.problem] + '.')
    return written.text
  }
  const entryBytes = (entry) => {
    if (entry.bytes === null) entry.bytes = json(entry.value, Infinity).text.length
    return entry.bytes
  }
  const full = (scope, what) =>
    refuse(
      (scope === 'shared' ? 'The app’s shared storage is full (' : 'Your storage in this app is full (') +
        what +
        '): delete entries first.',
    )
  const thousands = (n) => {
    const digits = '' + n
    let out = ''
    for (let i = 0; i < digits.length; i++) out += (i && (digits.length - i) % 3 === 0 ? ',' : '') + digits[i]
    return out
  }
  const megabytes = (bytes) => (bytes >= 1048576 ? (bytes >> 20) + ' MB' : (bytes >> 10) + ' KB')

  /** One write: checked against the limits, applied here at once (a run reads its own writes), handed out later. */
  const record = (scope, name, key, op, value, call) => {
    const col = stores[scope][name]
    const old = col ? col[key] : undefined
    if (op === 'delete' && !old) return false
    const text = op === 'set' ? storable(value, call) : null
    const room = scope === 'shared' ? STORE.shared : STORE.mine
    const oldBytes = old ? entryBytes(old) : 0
    if (op === 'set') {
      if (!col && keysOf(stores[scope]).length >= STORE.collections) {
        refuse(call + ': an app keeps at most ' + STORE.collections + ' collections per scope.')
      }
      if (!old && usage[scope].entries + 1 > room.entries) full(scope, thousands(room.entries) + ' entries')
      if (usage[scope].bytes - oldBytes + text.length > room.bytes) full(scope, megabytes(room.bytes))
    }
    const id = scope + '\u0000' + name + '\u0000' + key
    let write = pending[id]
    const adds = text === null ? 0 : text.length
    if (!write) {
      if (writeCount >= STORE.writes) refuse(call + ': a ' + unit + ' may write at most ' + STORE.writes + ' entries.')
      write = {
        scope,
        name,
        key,
        // What the write was made on, for shared entries' compare-and-set (docs/29 §4.5).
        existed: old !== undefined,
        old: scope === 'shared' && old ? json(old.value, Infinity).text : null,
      }
      pending[id] = write
      put(pendingOrder, pendingOrder.length, id)
      writeCount += 1
    }
    if (writeBytes + adds > STORE.writeBytes) {
      refuse(
        call + ': the entries this ' + unit + ' writes are more than ' + (STORE.writeBytes >> 20) + ' MiB together.',
      )
    }
    writeBytes += adds
    write.op = op
    write.text = text
    write.line = lineHere()
    if (op === 'set') {
      const into = col ?? (stores[scope][name] = { __proto__: null })
      into[key] = {
        value: freezeDeep(parse(text)),
        by: scope === 'shared' ? writer : null,
        at: now,
        bytes: text.length,
      }
      if (!old) usage[scope].entries += 1
      usage[scope].bytes += text.length - oldBytes
    } else {
      delete col[key]
      if (!keysOf(col).length) delete stores[scope][name]
      usage[scope].entries -= 1
      usage[scope].bytes -= oldBytes
    }
    return true
  }

  /** A list of JSON texts, joined without Array.prototype.join, which the app may have changed. */
  const joined = (list) => {
    let out = ''
    for (let i = 0; i < list.length; i++) out += (i ? ',' : '') + list[i]
    return out
  }

  /** The writes since the last time, as JSON, and none after. */
  const takeWrites = () => {
    const list = []
    for (let i = 0; i < pendingOrder.length; i++) {
      const w = pending[pendingOrder[i]]
      put(
        list,
        list.length,
        '{"scope":' +
          string(w.scope) +
          ',"collection":' +
          string(w.name) +
          ',"key":' +
          string(w.key) +
          ',"op":' +
          string(w.op) +
          ',"value":' +
          (w.text === null ? 'null' : w.text) +
          ',"existed":' +
          (w.existed ? 'true' : 'false') +
          ',"old":' +
          (w.old === null ? 'null' : w.old) +
          ',"line":' +
          (w.line === null ? 'null' : '' + w.line) +
          '}',
      )
    }
    pending = { __proto__: null }
    pendingOrder = []
    writeCount = 0
    writeBytes = 0
    return list
  }

  let keyCount = 0
  /** A new entry's key: the time, so entries() lists them in the order added, and enough chance never to meet another. */
  const newKey = () => {
    keyCount += 1
    let stamp = Date.now().toString(36)
    while (stamp.length < 9) stamp = '0' + stamp
    let tail = ''
    for (let i = 0; i < 10; i++) tail += Math.floor(Math.random() * 36).toString(36)
    return stamp + '-' + tail + (keyCount % 1296).toString(36)
  }

  /**
   * A collection as the app sees it. `allow(call)` refuses a write that isn't allowed here and now; reads always work.
   */
  const collection = (scope, name, allow, label) => {
    const call = label + "('" + name + "')"
    const entryOf = (key) => {
      const col = stores[scope][name]
      return col ? col[key] : undefined
    }
    const sortedKeys = () => {
      const col = stores[scope][name]
      return col ? keysOf(col).sort() : []
    }
    const handle = {
      get(key) {
        const entry = entryOf(keyName(key, call + '.get()'))
        return entry === undefined ? null : entry.value
      },
      has(key) {
        return entryOf(keyName(key, call + '.has()')) !== undefined
      },
      keys() {
        return freeze(sortedKeys())
      },
      values() {
        const keys = sortedKeys()
        const col = stores[scope][name]
        const out = []
        for (let i = 0; i < keys.length; i++) put(out, i, col[keys[i]].value)
        return freeze(out)
      },
      entries() {
        const keys = sortedKeys()
        const col = stores[scope][name]
        const out = []
        for (let i = 0; i < keys.length; i++) {
          const e = col[keys[i]]
          put(out, i, freeze({ key: keys[i], value: e.value, by: e.by, at: e.at }))
        }
        return freeze(out)
      },
      get size() {
        const col = stores[scope][name]
        return col ? keysOf(col).length : 0
      },
      set(key, value) {
        allow(call + '.set()')
        record(scope, name, keyName(key, call + '.set()'), 'set', value, call + '.set()')
        return value
      },
      add(value) {
        allow(call + '.add()')
        const key = newKey()
        record(scope, name, key, 'set', value, call + '.add()')
        return key
      },
      delete(key) {
        allow(call + '.delete()')
        return record(scope, name, keyName(key, call + '.delete()'), 'delete', null, call + '.delete()')
      },
    }
    return freeze(handle)
  }

  const shareAllowed = (call) => {
    if (!canShare) refuse(call + ': ' + shareWhy)
  }
  /** pgpm.shared and pgpm.mine: a function of the collection's name, with the scope's collections and usage on it. */
  const scopeFunction = (scope, allow) => {
    const label = 'pgpm.' + scope
    const fn = function storage(name) {
      return collection(scope, collectionName(name, label + '()'), allow, label)
    }
    fn.collections = function collections() {
      return freeze(keysOf(stores[scope]).sort())
    }
    const room = scope === 'shared' ? STORE.shared : STORE.mine
    Object.defineProperty(fn, 'usage', {
      get: () =>
        freeze({
          entries: usage[scope].entries,
          bytes: usage[scope].bytes,
          maxEntries: room.entries,
          maxBytes: room.bytes,
        }),
      enumerable: true,
    })
    return freeze(fn)
  }
  pgpm.mine = scopeFunction('mine', () => {})
  pgpm.shared = scopeFunction(
    'shared',
    isLive
      ? (call) =>
          refuse(
            call +
              ': in a live app, shared storage is written in a press, through its ev: ' +
              'pgpm.on(‘vote’, async (ev) => { ev.shared(‘votes’).add({ … }) }).',
          )
      : (call) => {
          pressOnly(call)
          shareAllowed(call)
        },
  )
  getter('conflicts', () => conflicts)

  const live = isLive ? liveParts() : null

  return {
    pgpm: freeze(pgpm),
    screen: () => screen,
    proposals: () => runBatch.proposals,
    stored: takeWrites,
    handler: (name) => handlers[name] ?? null,
    event: freeze({ inputs, button: pressed, point, row, selection, trigger, changed, context }),
    live,
  }

  // --- a live app's session (docs/30 §6): timers, presses with their ev, host calls, the step's parts ---

  function liveParts() {
    const RESERVED = ['data', 'input', 'visible', 'hidden', 'stop']
    const MIN_MS = constants.live.minTimerMs
    const MAX_TIMERS = constants.live.maxTimers
    const MAX_CALLS = constants.live.maxCalls
    const NOTICE_CHARS = constants.live.noticeChars
    const MAX_MESSAGES = constants.live.maxMessages

    /** Timers by id: what they call, and whether they repeat. Fired by the page's `timer` events. */
    const timers = { __proto__: null }
    let timerCount = 0
    let nextTimer = 0
    let timerSet = []
    let timerCleared = []
    /** Host calls by id, waiting for their replies; and the ones made in this step, to tell the page. */
    const calls = { __proto__: null }
    let callCount = 0
    let nextCall = 0
    let newCalls = []
    let cancelled = []
    let notices = []
    /** Presses whose handlers ended in this step. */
    let ended = []
    let render = null
    let steps = 0
    const startedAt = typeof given.now === 'string' ? given.now : null
    const engine = typeof given.engine === 'string' ? given.engine : null

    const msOf = (ms, call) => {
      if (typeof ms !== 'number' || !(ms >= 0) || ms === Infinity) {
        refuse(call + ': the time is a number of milliseconds, such as 30000 for 30 s.')
      }
      if (ms < MIN_MS) {
        note(
          'warn',
          call +
            ': ' +
            ms +
            ' ms is less than the ' +
            MIN_MS +
            ' ms a timer waits at the least; it waits ' +
            MIN_MS +
            '.',
          lineHere(),
        )
        return MIN_MS
      }
      return Math.round(ms)
    }
    const addTimer = (ms, fn, repeat, call) => {
      const wait = msOf(ms, call)
      if (timerCount >= MAX_TIMERS)
        refuse(call + ': an app has at most ' + MAX_TIMERS + ' timers at once; cancel one first.')
      nextTimer += 1
      timers[nextTimer] = { fn, repeat }
      timerCount += 1
      put(
        timerSet,
        timerSet.length,
        '{"id":' + nextTimer + ',"ms":' + wait + ',"repeat":' + (repeat ? 'true' : 'false') + '}',
      )
      return nextTimer
    }
    const dropTimer = (id) => {
      if (!timers[id]) return false
      delete timers[id]
      timerCount -= 1
      put(timerCleared, timerCleared.length, '' + id)
      return true
    }

    pgpm.every = function every(ms, fn) {
      if (typeof fn !== 'function')
        refuse('pgpm.every() takes the milliseconds and a function: pgpm.every(30000, () => { … }).')
      return addTimer(ms, fn, true, 'pgpm.every()')
    }
    pgpm.after = function after(ms, fn) {
      if (typeof fn !== 'function')
        refuse('pgpm.after() takes the milliseconds and a function: pgpm.after(5000, () => { … }).')
      return addTimer(ms, fn, false, 'pgpm.after()')
    }
    pgpm.sleep = function sleep(ms) {
      return new Promise((resolve) => {
        addTimer(ms, () => resolve(undefined), false, 'pgpm.sleep()')
      })
    }
    pgpm.cancel = function cancel(id) {
      return dropTimer(id)
    }
    pgpm.render = function renderWith(fn) {
      if (typeof fn !== 'function')
        refuse('pgpm.render() takes a function that returns the screen: pgpm.render(() => [pgpm.text(‘Hi’)]).')
      render = fn
    }
    pgpm.notify = function notify(text) {
      if (typeof text !== 'string' || !text.trim())
        refuse('pgpm.notify() takes a short text, such as ‘3 gates are due’.')
      put(notices, notices.length, string(text.length > NOTICE_CHARS ? text.slice(0, NOTICE_CHARS - 1) + '…' : text))
    }
    getter('session', () => freeze({ startedAt, steps, engine }))

    /** A call the page answers: its id, and a promise the reply settles (never rejected). */
    const hostCall = (kind, body, press, onReply) => {
      if (callCount >= MAX_CALLS) return null
      nextCall += 1
      const id = nextCall
      calls[id] = onReply
      callCount += 1
      put(newCalls, newCalls.length, '{"id":' + id + ',"kind":' + string(kind) + ',"press":' + press + ',' + body + '}')
      return id
    }
    const settleCall = (id) => {
      if (!calls[id]) return
      delete calls[id]
      callCount -= 1
    }

    // --- a press: its ev, with the abilities a click gives (docs/30 §6.4) ---

    const pressEv = (event) => {
      const id = typeof event.press === 'number' ? event.press : 0
      const batch = newBatch(id)
      const press = { id, button: typeof event.button === 'string' ? event.button : 'run', batch, active: true }
      const alive = (call) => {
        if (!press.active) {
          refuse(
            call +
              ': this press has ended – its handler returned before this line. Await what comes before it, ' +
              'so the handler ends after it.',
          )
        }
      }
      const failedAnswer = (call, error, why) => {
        note('note', call + ': ' + error + ' — ' + why, lineHere())
        return freeze({ ok: false, text: null, error })
      }
      const settled = (value) => new Promise((resolve) => resolve(value))

      /** A question, as JSON: a prompt with options, or a dialogue in its options' messages. */
      const asked = (call, promptOrSettings, maybeSettings) => {
        if (object(promptOrSettings)) {
          const settings = promptOrSettings
          const messages = settings.messages
          if (!isArray(messages) || messages.length === 0 || messages.length > MAX_MESSAGES) {
            return {
              problem: 'messages is a list of 1 to ' + MAX_MESSAGES + ' { role, text }, the conversation so far.',
            }
          }
          let size = 0
          let list = ''
          for (let i = 0; i < messages.length; i++) {
            const m = messages[i]
            if (!object(m) || (m.role !== 'user' && m.role !== 'assistant') || typeof m.text !== 'string') {
              return { problem: 'message ' + (i + 1) + ' is not { role: ‘user’ or ‘assistant’, text }.' }
            }
            size += m.text.length
            list += (i ? ',' : '') + '{"role":' + string(m.role) + ',"text":' + string(m.text) + '}'
          }
          if (messages[messages.length - 1].role !== 'user') return { problem: 'the last message must be the user’s.' }
          const rest = {}
          const keys = keysOf(settings)
          for (let i = 0; i < keys.length; i++) if (keys[i] !== 'messages') rest[keys[i]] = settings[keys[i]]
          const head = questionOf('-', rest)
          if (head.problem) return head
          if (size > LIMITS.promptChars) {
            return {
              problem: 'the conversation is longer than the ' + (LIMITS.promptChars >> 10) + ' KiB a question may be.',
            }
          }
          return { question: '{"messages":[' + list + '],' + head.question.slice('{"prompt":"-",'.length) }
        }
        return questionOf(promptOrSettings, maybeSettings)
      }
      const canAsk = () => {
        if (!allowed.ai) return 'this app does not have the AI flag, so nothing was sent.'
        if (batch.questions >= LIMITS.questions) {
          return 'a press asks the AI at most ' + LIMITS.questions + ' questions, and this one is past them.'
        }
        return null
      }
      const answerOf = (reply) =>
        reply !== null && typeof reply === 'object' && reply.ok === true && typeof reply.text === 'string'
          ? freeze({ ok: true, text: reply.text, error: null })
          : null

      const ask = function ask(promptOrSettings, settings) {
        const call = 'ev.ai.ask()'
        alive(call)
        const line = lineHere()
        const no = canAsk()
        if (no) return settled(failedAnswer(call, 'denied', no))
        let asking
        try {
          asking = asked(call, promptOrSettings, settings)
        } catch {
          return settled(failedAnswer(call, 'failed', 'its options could not be read.'))
        }
        if (asking.problem) return settled(failedAnswer(call, 'failed', asking.problem))
        batch.questions += 1
        return new Promise((resolve) => {
          const id = hostCall('ai', '"stream":false,"question":' + asking.question, press.id, (reply) => {
            settleCall(id)
            const good = answerOf(reply)
            if (good) return resolve(good)
            const error =
              reply && hostErrors[reply.error] === true
                ? reply.error
                : reply && reply.error === 'denied'
                  ? 'denied'
                  : 'failed'
            note(
              'note',
              call +
                ': ' +
                error +
                ' — ' +
                (reply && typeof reply.message === 'string' && reply.message
                  ? reply.message
                  : 'no answer could be read.'),
              line,
            )
            resolve(freeze({ ok: false, text: null, error }))
          })
          if (id === null) resolve(failedAnswer(call, 'failed', 'too many calls are waiting; await some first.'))
        })
      }

      /** A streamed answer: an async iterable of its parts; after it, `ok`, `text` and `error` say how it ended. */
      const stream = function stream(promptOrSettings, settings) {
        const call = 'ev.ai.stream()'
        alive(call)
        const line = lineHere()
        const parts = []
        let waiting = null
        let done = false
        const result = { ok: false, text: '', error: null }
        const finish = (ok, error, why) => {
          if (done) return
          done = true
          result.ok = ok
          result.error = error
          if (!ok) note('note', call + ': ' + error + ' — ' + why, line)
          if (waiting) {
            const w = waiting
            waiting = null
            w({ value: undefined, done: true })
          }
        }
        let id = null
        const no = canAsk()
        let asking = null
        if (!no) {
          try {
            asking = asked(call, promptOrSettings, settings)
          } catch {
            asking = { problem: 'its options could not be read.' }
          }
        }
        if (no) finish(false, 'denied', no)
        else if (asking.problem) finish(false, 'failed', asking.problem)
        else {
          batch.questions += 1
          id = hostCall('ai', '"stream":true,"question":' + asking.question, press.id, (reply) => {
            if (reply && typeof reply.part === 'string') {
              result.text += reply.part
              if (waiting) {
                const w = waiting
                waiting = null
                w({ value: reply.part, done: false })
              } else put(parts, parts.length, reply.part)
              return
            }
            settleCall(id)
            if (reply && reply.done === true && reply.ok === true) {
              if (typeof reply.text === 'string') result.text = reply.text
              finish(true, null, '')
            } else {
              const error =
                reply && hostErrors[reply.error] === true
                  ? reply.error
                  : reply && reply.error === 'denied'
                    ? 'denied'
                    : 'failed'
              finish(
                false,
                error,
                reply && typeof reply.message === 'string' && reply.message
                  ? reply.message
                  : 'no answer could be read.',
              )
            }
          })
          if (id === null) finish(false, 'failed', 'too many calls are waiting; await some first.')
        }
        const iterator = {
          next() {
            if (parts.length) return new Promise((resolve) => resolve({ value: parts.shift(), done: false }))
            if (done) return new Promise((resolve) => resolve({ value: undefined, done: true }))
            return new Promise((resolve) => {
              waiting = resolve
            })
          },
          return() {
            // Left early (break): the answer is no longer wanted.
            if (!done && id !== null) {
              settleCall(id)
              put(cancelled, cancelled.length, '' + id)
              finish(false, 'failed', 'the loop left before the answer ended.')
            }
            return new Promise((resolve) => resolve({ value: undefined, done: true }))
          },
        }
        const iterable = {
          [Symbol.asyncIterator]: () => iterator,
        }
        Object.defineProperty(iterable, 'ok', { get: () => result.ok, enumerable: true })
        Object.defineProperty(iterable, 'text', { get: () => result.text, enumerable: true })
        Object.defineProperty(iterable, 'error', { get: () => result.error, enumerable: true })
        return freeze(iterable)
      }

      const CONFIRM_OPTIONS = ['ok', 'cancel', 'danger']
      const confirm = function confirm(text, settings) {
        const call = 'ev.confirm()'
        alive(call)
        if (typeof text !== 'string' || !text.trim())
          refuse(call + ' takes the question to ask, such as ‘Send 12 reminders?’.')
        const none = settings === undefined || settings === null
        if (!none && !object(settings)) refuse(call + ': its options are an object, such as { ok: ‘Send’ }.')
        const keys = none ? [] : keysOf(settings)
        for (let i = 0; i < keys.length; i++) {
          if (!among(CONFIRM_OPTIONS, keys[i]))
            refuse(call + ': ' + named(keys[i]) + ' is not one of its options (ok, cancel, danger).')
        }
        const label = (key) =>
          !none && typeof settings[key] === 'string' && settings[key] ? string(settings[key].slice(0, 40)) : 'null'
        const body =
          '"text":' +
          string(text.slice(0, 500)) +
          ',"ok":' +
          label('ok') +
          ',"cancel":' +
          label('cancel') +
          ',"danger":' +
          (!none && settings.danger === true ? 'true' : 'false')
        return new Promise((resolve) => {
          const id = hostCall('confirm', body, press.id, (reply) => {
            settleCall(id)
            resolve(reply !== null && typeof reply === 'object' && reply.value === true)
          })
          if (id === null) resolve(false)
        })
      }

      const clickedNow = event.point
      const ev = freeze({
        button: press.button,
        point: object(clickedNow) ? freezeDeep(clickedNow) : null,
        row: event.row === undefined ? null : freezeDeep(event.row),
        selection: isArray(event.selection) ? freezeDeep(event.selection) : freeze([]),
        changed: typeof event.changed === 'string' ? event.changed : null,
        inputs,
        create(type, fields) {
          alive('ev.create()')
          return proposeCreate(batch, 'ev.create()', type, fields)
        },
        update(id, patch) {
          alive('ev.update()')
          proposeUpdate(batch, 'ev.update()', id, patch)
        },
        delete(id) {
          alive('ev.delete()')
          proposeDelete(batch, 'ev.delete()', id)
        },
        link(a, b, relation) {
          alive('ev.link()')
          proposeLink(batch, 'ev.link()', a, b, relation)
        },
        unlink(a, b, relation) {
          alive('ev.unlink()')
          proposeUnlink(batch, 'ev.unlink()', a, b, relation)
        },
        download(name, content, settings) {
          alive('ev.download()')
          offerFile(batch, 'ev.download()', name, content, settings)
        },
        ai: freeze({ ask, stream }),
        confirm,
        /** The shared storage, written in this press (docs/29 §4.3, docs/30 §7.3). */
        shared(name) {
          return collection(
            'shared',
            collectionName(name, 'ev.shared()'),
            (call) => {
              alive(call)
              shareAllowed(call)
            },
            'ev.shared',
          )
        },
      })
      return { press, ev }
    }

    return {
      /** The step's event: what it changes of what the app reads. */
      load(event) {
        steps += 1
        trigger = among(STEPS, event.type) ? event.type : trigger
        if (typeof event.now === 'string') now = event.now
        if (typeof event.today === 'string') today = event.today
        if (typeof event.online === 'boolean') online = event.online
        if (object(event.inputs)) inputs = freezeDeep(event.inputs)
        changed = typeof event.changed === 'string' ? event.changed : null
        if (event.type === 'data' && object(event.data)) loadData(event.data, event.unavailable)
        if (event.type === 'data' && object(event.storage)) loadStorage(event.storage)
      },
      reserved: (name) => among(RESERVED, name),
      press: pressEv,
      /** The press's handler ended (or failed): its abilities end, its proposals go to the page with the step. */
      endPress(press, status) {
        press.active = false
        let list = ''
        for (let i = 0; i < press.batch.proposals.length; i++) list += (i ? ',' : '') + press.batch.proposals[i]
        put(
          ended,
          ended.length,
          '{"id":' +
            press.id +
            ',"button":' +
            string(press.button) +
            ',"status":' +
            string(status) +
            ',"proposals":[' +
            list +
            ']}',
        )
      },
      reply(event) {
        const handle = calls[event.id]
        if (handle) handle(event)
      },
      /** A timer came due: its function, or null when it was cancelled meanwhile. */
      fire(id) {
        const timer = timers[id]
        if (!timer) return null
        if (!timer.repeat) {
          delete timers[id]
          timerCount -= 1
        }
        return timer.fn
      },
      /** The screen, drawn again from pgpm.render() when the app has one. */
      draw() {
        if (render === null) return
        const list = render()
        if (list !== undefined) pgpm.ui(list)
      },
      /** The step's parts, as JSON members, and the next step starts with none. */
      flush() {
        const parts =
          '"presses":[' +
          ended.join(',') +
          '],"calls":[' +
          newCalls.join(',') +
          '],"cancel":[' +
          cancelled.join(',') +
          '],"timers":{"set":[' +
          timerSet.join(',') +
          '],"clear":[' +
          timerCleared.join(',') +
          ']},"notify":[' +
          notices.join(',') +
          '],"stored":[' +
          joined(takeWrites()) +
          '],"open":{"calls":' +
          callCount +
          ',"timers":' +
          timerCount +
          '}'
        ended = []
        newCalls = []
        cancelled = []
        timerSet = []
        timerCleared = []
        notices = []
        return parts
      },
    }
  }
}

/** The API's source, for the driver to call inside the engine. */
export const apiSource = () => `${pgpmApi}`
