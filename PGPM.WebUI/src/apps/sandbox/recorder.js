// An app's drawings inside the engine: pgpm.drawing(width, height) (docs/25-apps.md §5.6; PLM's js/script/drawing.js,
// the recorder as it is).
//
// Inside the engine there are no pixels and no DOM, so a drawing records: each call, checked at once at the app's line,
// becomes one short command, ['fr', 20, 20, 160, 110], its numbers rounded to hundredths. The commands are the browser's
// own CanvasRenderingContext2D, the part of it that needs no pixels. Out here they are checked again and played back onto
// a real <canvas> (elements/drawing.ts). It stays JavaScript: it is the engine's source.

/**
 * What makes a drawing, inside the engine: written as a function, as the API is, and handed in
 * as source. Called before the first line of the app, so what it takes of the language, it
 * takes before the app's code can change it. Answers `make(width, height)`, a new drawing, and
 * `dataOf(drawing)`, what one recorded, `{ width, height, commands, regions }`, or null for
 * anything pgpm.drawing() did not make.
 *
 * @param {object} kit   the driver's tools: `refuse`, `put`, `freeze`
 * @param {object} spec  DRAWING_SPEC (elements/drawing.ts)
 */
function drawingRecorder(kit, spec) {
  'use strict'
  const { refuse, put, freeze } = kit
  const defineProperty = Object.defineProperty
  const round = Math.round
  const finite = Number.isFinite
  const isList = Array.isArray
  const toText = String
  const limits = spec.limits
  const made = []

  const among = (list, value) => {
    for (let i = 0; i < list.length; i++) if (list[i] === value) return true
    return false
  }
  /** The words a property may be, without Array.prototype.join, which the app may have changed. */
  const listed = (list) => {
    let out = ''
    for (let i = 0; i < list.length; i++) out += (i ? ', ' : '') + list[i]
    return out
  }
  const number = (value, call, which) => {
    if (typeof value !== 'number' || !finite(value) || value > 1e7 || value < -1e7) {
      refuse(call + ': ' + which + ' must be a number.')
    }
    return round(value * 100) / 100
  }
  const text = (value, call, which, most) => {
    const said = typeof value === 'number' && finite(value) ? toText(value) : value
    if (typeof said !== 'string') refuse(call + ': ' + which + ' must be text.')
    if (said.length > most) refuse(call + ': ' + which + ' may be at most ' + most + ' characters.')
    return said
  }
  const dash = (value, call) => {
    if (!isList(value) || value.length > limits.dash)
      refuse(call + ': its dash is a list of at most ' + limits.dash + ' numbers.')
    const kept = []
    for (let i = 0; i < value.length; i++) {
      const one = number(value[i], call, 'each length')
      if (one < 0) refuse(call + ': a length may not be less than 0.')
      put(kept, i, one)
    }
    return kept
  }
  const ordinal = (i) =>
    ['the first', 'the second', 'the third', 'the fourth', 'the fifth', 'the sixth', 'the seventh', 'the eighth'][i] +
    ' argument'

  const make = (width, height) => {
    if (made.length >= limits.drawings)
      refuse('pgpm.drawing(): a run may make at most ' + limits.drawings + ' drawings.')
    const sized = (value) => typeof value === 'number' && finite(value) && value >= 1 && value <= limits.size
    if (!sized(width) || !sized(height)) {
      refuse(
        'pgpm.drawing(width, height): each is a number of units from 1 to ' +
          limits.size +
          ', such as pgpm.drawing(400, 300).',
      )
    }
    const commands = []
    const regions = []
    const data = { width: round(width * 100) / 100, height: round(height * 100) / 100, commands, regions }
    const record = (command) => {
      if (commands.length >= limits.commands) refuse('A drawing may have at most ' + limits.commands + ' commands.')
      put(commands, commands.length, command)
    }
    const drawing = {}

    const method = (name, code, kinds) =>
      function () {
        const call = name + '()'
        const command = [code]
        for (let i = 0; i < kinds.length; i++) {
          const kind = kinds[i]
          const optional = kind.length === 2
          const value = arguments[i]
          if (optional && value === undefined) break
          const base = kind[0]
          if (base === 'n') put(command, command.length, number(value, call, ordinal(i)))
          else if (base === 't') put(command, command.length, text(value, call, ordinal(i), limits.text))
          else if (base === 'd') put(command, command.length, dash(value, call))
          else if (typeof value === 'boolean') put(command, command.length, value)
          else refuse(call + ': ' + ordinal(i) + ' must be true or false.')
        }
        record(command)
      }
    for (let i = 0; i < spec.methods.length; i++) {
      const one = spec.methods[i]
      put(drawing, one[0], method(one[0], one[1], one[2]))
    }
    for (let i = 0; i < spec.refused.length; i++) {
      const name = spec.refused[i][0]
      const why = spec.refused[i][1]
      put(drawing, name, function refused() {
        refuse(name + '(): ' + why)
      })
    }

    const state = {}
    for (let i = 0; i < spec.properties.length; i++) {
      const name = spec.properties[i][0]
      const code = spec.properties[i][1]
      const kind = spec.properties[i][2]
      put(state, name, spec.properties[i][3])
      defineProperty(drawing, name, {
        enumerable: true,
        get: () => state[name],
        set: (value) => {
          let kept
          if (kind === 'n') kept = number(value, name, 'it')
          else if (kind === 'colour' || kind === 'font') kept = text(value, name, 'it', limits.style)
          else if (typeof value === 'string' && among(kind, value)) kept = value
          else refuse(name + ' must be one of ' + listed(kind) + '.')
          put(state, name, kept)
          record([code, kept])
        },
      })
    }

    // A place to click: what a click in it is called, and what the keyboard and a screen reader
    // reach it by.
    put(drawing, 'region', function region(name, x, y, width, height, label) {
      const call = 'region()'
      if (regions.length >= limits.regions)
        refuse(call + ': a drawing may have at most ' + limits.regions + ' regions.')
      const named = text(name, call, 'its name', limits.name)
      if (named.length === 0) refuse(call + ': its name must not be empty.')
      const area = {
        name: named,
        x: number(x, call, 'x'),
        y: number(y, call, 'y'),
        width: number(width, call, 'its width'),
        height: number(height, call, 'its height'),
        label: label === undefined || label === null ? named : text(label, call, 'its label', limits.label),
      }
      if (area.width <= 0 || area.height <= 0) refuse(call + ': its width and height must be more than 0.')
      put(regions, regions.length, area)
    })
    defineProperty(drawing, 'width', { enumerable: true, get: () => data.width })
    defineProperty(drawing, 'height', { enumerable: true, get: () => data.height })
    freeze(drawing)
    put(made, made.length, { drawing, data })
    return drawing
  }

  const dataOf = (drawing) => {
    for (let i = 0; i < made.length; i++) if (made[i].drawing === drawing) return made[i].data
    return null
  }
  return { make, dataOf }
}

/** The recorder's source, for the driver to hand the API inside the engine. */
export const recorderSource = () => `${drawingRecorder}`
