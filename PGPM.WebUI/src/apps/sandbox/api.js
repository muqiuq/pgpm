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
 * @param {object} kit  the driver's tools: `refuse`, `lineHere`, `json`, `string`, `put`, `freeze`, `freezeDeep`,
 *   `keysOf`, `isArray`, `note`, `ask`, `offer`, and its `LIMITS`
 * @param {Function} elements  the generated helpers' factory (registry.ts, helpersSource)
 * @param {object} constants  the store's own fields, the AI's errors, DRAWING_SPEC, DOWNLOAD_SPEC, the datasets, the types
 *   an app may create, the link relations
 * @param {Function} drawingKit  what makes a drawing (recorder.js)
 * @returns {{pgpm: object, screen: () => string, proposals: () => string[], handler: (name: string) => Function|null,
 *   event: object}}
 */
function pgpmApi(given, kit, elements, constants, drawingKit) {
  'use strict'
  const { refuse, lineHere, json, string, put, freeze, freezeDeep, keysOf, isArray, note, ask, offer, LIMITS } = kit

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

  // --- why the run runs (docs/25 §5.2) ---

  const TRIGGERS = ['open', 'input', 'data', 'press']
  const trigger = among(TRIGGERS, given.trigger) ? given.trigger : 'open'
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
  const handedIn = object(given.data) ? given.data : {}
  const data = { __proto__: null }
  const byId = { __proto__: null }
  const datasetOf = { __proto__: null }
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
  const unavailable = isArray(given.unavailable) ? given.unavailable : []
  // pgpm.data.reports without the dataset is a mistake worth a sentence, not an undefined three lines later.
  const dataView = new Proxy(declared, {
    get(target, key) {
      if (typeof key === 'string' && !(key in target) && among(unavailable, key)) {
        refuse(
          'pgpm.data.' + key + ' needs a connection: ' + key + ' is read from the server, which could not be reached.',
        )
      }
      if (typeof key === 'string' && !(key in target) && among(datasetNames, key)) {
        refuse('pgpm.data.' + key + ': this app does not read ' + key + '; add it to its datasets.')
      }
      return target[key]
    },
  })

  // Each link as its two ends have it: pgpm.links(id) is the ones from id, worded from its side.
  const linksFrom = { __proto__: null }
  const linkRows = isArray(data.links) ? data.links : []
  const relations = constants.relations
  for (let i = 0; i < linkRows.length; i++) {
    const link = linkRows[i]
    if (!object(link) || !object(link.from) || !object(link.to)) continue
    const kind = typeof link.kind === 'string' ? link.kind : 'related'
    const words = relations[kind] || { label: kind, inverse: kind }
    ;(linksFrom[link.from.id] ??= []).push(freeze({ to: link.to.id, kind, label: words.label }))
    ;(linksFrom[link.to.id] ??= []).push(freeze({ to: link.from.id, kind, label: words.inverse }))
  }
  for (const key of keysOf(linksFrom)) freeze(linksFrom[key])

  const inputs = freezeDeep(object(given.inputs) ? given.inputs : {})
  const pressed = typeof given.button === 'string' && given.button ? given.button : 'run'
  // A click on a drawing or a chart: where, and in which region; null for any other press.
  const clicked = given.point
  const point = object(clicked) ? freezeDeep(clicked) : null
  const row = given.row === undefined ? null : freezeDeep(given.row)
  const selection = isArray(given.selection) ? freezeDeep(given.selection) : freeze([])
  const context = object(given.context) ? freezeDeep(given.context) : null
  const changed = typeof given.changed === 'string' ? given.changed : null

  // --- refusing at once ---

  const need = (what, call) => {
    if (!allowed[what]) refuse(call + ' needs the app’s ' + PERMISSIONS[what] + ' flag, which is off.')
  }
  /** The provisional ids this run's pgpm.create() gave out, with their types. */
  const created = { __proto__: null }
  /** The dataset of a row the app may name: one it reads, or one this run proposes. */
  const known = (id, call) => {
    if (typeof id === 'string' && byId[id]) return datasetOf[id]
    if (typeof id === 'string' && created[id]) return 'new'
    return refuse(call + ': ' + named(id) + ' is not a row this app reads (or one this run created).')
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

  const proposals = []
  let proposalBytes = 0
  let provisional = 0
  const stage = (text) => {
    if (proposals.length >= LIMITS.proposals) refuse('A run may propose at most ' + LIMITS.proposals + ' changes.')
    if (proposalBytes + text.length > LIMITS.proposalBytes) {
      refuse('The changes this run proposes are more than ' + (LIMITS.proposalBytes >> 20) + ' MiB.')
    }
    put(proposals, proposals.length, text)
    proposalBytes += text.length + 1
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
      refuse('pgpm.on() takes a button’s name and a function: pgpm.on(‘review’, ({ inputs }) => { … }).')
    }
    handlers[name] = handler
  }

  pgpm.inputs = inputs
  pgpm.pressed = pressed
  pgpm.point = point
  pgpm.trigger = trigger
  pgpm.changed = changed
  pgpm.row = row
  pgpm.selection = selection
  pgpm.context = context

  // --- reading ---

  pgpm.data = dataView
  pgpm.catalogue = data.catalogue === undefined ? null : data.catalogue
  pgpm.me = data.me === undefined ? null : data.me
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

  pgpm.today = typeof given.today === 'string' ? given.today : null
  pgpm.now = typeof given.now === 'string' ? given.now : null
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

  pgpm.create = function create(type, fields) {
    pressOnly('pgpm.create()')
    need('write', 'pgpm.create()')
    if (typeof type !== 'string' || !among(constants.creatable, type)) {
      refuse(
        'pgpm.create(): ' +
          named(type) +
          ' is not something an app can create (' +
          constants.creatable.join(', ') +
          ').',
      )
    }
    const text = fieldsJson(fields, 'pgpm.create()')
    provisional += 1
    const id = 'new:' + provisional
    stage(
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
    created[id] = type
    return id
  }
  pgpm.update = function update(id, patch) {
    pressOnly('pgpm.update()')
    need('write', 'pgpm.update()')
    known(id, 'pgpm.update()')
    const text = fieldsJson(patch, 'pgpm.update()')
    stage('{"kind":"update","id":' + string(id) + ',"patch":' + text + ',"line":' + at() + '}')
  }
  pgpm.delete = function remove(id) {
    pressOnly('pgpm.delete()')
    need('delete', 'pgpm.delete()')
    if (typeof id === 'string' && created[id]) {
      refuse('pgpm.delete(): ' + id + ' is proposed by this run; leave out its pgpm.create() instead.')
    }
    known(id, 'pgpm.delete()')
    stage('{"kind":"delete","id":' + string(id) + ',"line":' + at() + '}')
  }
  pgpm.link = function link(a, b, relation) {
    pressOnly('pgpm.link()')
    need('write', 'pgpm.link()')
    known(a, 'pgpm.link()')
    known(b, 'pgpm.link()')
    if (a === b) refuse('pgpm.link(): an item cannot be linked to itself.')
    stage(
      '{"kind":"link","a":' +
        string(a) +
        ',"b":' +
        string(b) +
        ',"relation":' +
        relationOf(relation, 'pgpm.link()', '"related"') +
        ',"line":' +
        at() +
        '}',
    )
  }
  // Without a relation, whichever link joins the two.
  pgpm.unlink = function unlink(a, b, relation) {
    pressOnly('pgpm.unlink()')
    need('delete', 'pgpm.unlink()')
    known(a, 'pgpm.unlink()')
    known(b, 'pgpm.unlink()')
    stage(
      '{"kind":"unlink","a":' +
        string(a) +
        ',"b":' +
        string(b) +
        ',"relation":' +
        relationOf(relation, 'pgpm.unlink()', 'null') +
        ',"line":' +
        at() +
        '}',
    )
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
  const offeredNames = { __proto__: null }
  let offered = 0
  let offeredBytes = 0

  const bytesOf = (content) => {
    if (arrayKind(content) === 'Uint8Array') return content
    try {
      bufferLength(content)
    } catch {
      return null
    }
    return new Bytes(content)
  }

  pgpm.download = function download(name, content, settings) {
    pressOnly('pgpm.download()')
    if (typeof name !== 'string' || name.length === 0 || name.length > nameChars) {
      refuse('pgpm.download(): the name is text of 1 to ' + nameChars + ' characters, such as ‘projects.csv’.')
    }
    if (name[0] === '.' || findIn(forbidden, name) !== null) {
      refuse(
        'pgpm.download(): ' +
          named(name) +
          ' cannot be a file’s name: it may not start with a dot, nor have ' +
          '/ \\ : * ? " < > | or a control character in it.',
      )
    }
    if (offeredNames[name])
      refuse('pgpm.download(): ' + named(name) + ' is offered already; a run offers each name once.')
    const none = settings === undefined || settings === null
    if (!none && !object(settings)) refuse('pgpm.download(): its options are an object, such as { mime: ‘text/csv’ }.')
    const keys = none ? [] : keysOf(settings)
    for (let i = 0; i < keys.length; i++) {
      if (!among(DOWNLOAD_OPTIONS, keys[i]))
        refuse('pgpm.download(): ' + named(keys[i]) + ' is not one of its options (mime).')
    }
    const mime = none ? undefined : settings.mime
    const ownMime = mime !== undefined && mime !== null
    if (ownMime && (typeof mime !== 'string' || mime.length > mimeChars || findIn(mimeType, mime) === null)) {
      refuse('pgpm.download(): mime is a MIME type, such as ‘text/csv’.')
    }
    const text = typeof content === 'string'
    const bytes = text ? null : bytesOf(content)
    if (!text && bytes === null) {
      refuse(
        'pgpm.download() takes text or a Uint8Array of bytes as its content, such as pgpm.download(‘projects.csv’, text).',
      )
    }
    if (offered >= LIMITS.downloads) refuse('A run may offer at most ' + LIMITS.downloads + ' files.')
    const room = LIMITS.downloadBytes - offeredBytes
    const tooLarge = () =>
      refuse('The files this run offers are more than ' + (LIMITS.downloadBytes >> 20) + ' MiB together.')
    if ((text ? content.length : ceil(arrayLength(bytes) / 3) * 4) + 2 > room) tooLarge()
    const written = text ? string(content) : '"' + toBase64(bytes) + '"'
    const line =
      '{"name":' +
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
    offeredNames[name] = true
    offered += 1
    offeredBytes += line.length
  }

  // --- the AI (P36) ---

  const hostErrors = { __proto__: null }
  for (let i = 0; i < constants.aiErrors.length; i++) {
    if (constants.aiErrors[i] !== 'denied') hostErrors[constants.aiErrors[i]] = true
  }
  const AI_OPTIONS = ['system', 'model', 'maxTokens']
  let questions = 0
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
    if (questions >= LIMITS.questions) {
      return failed(
        'failed',
        'a run asks the AI at most ' + LIMITS.questions + ' questions, and this one is past them.',
      )
    }
    questions += 1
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
  pgpm.online = given.online === true
  pgpm.permissions = freeze(allowed)

  return {
    pgpm: freeze(pgpm),
    screen: () => screen,
    proposals: () => proposals,
    handler: (name) => handlers[name] ?? null,
    event: freeze({ inputs, button: pressed, point, row, selection, trigger, changed, context }),
  }
}

/** The API's source, for the driver to call inside the engine. */
export const apiSource = () => `${pgpmApi}`
