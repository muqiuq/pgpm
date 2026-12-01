import type { RunEvent } from './types'

/** One server-sent event as the stream carries it: its id ('' without), its type, its data lines joined. */
export interface SseItem {
  id: string
  event: string
  data: string
}

/**
 * Server-sent events out of text that arrives in pieces, as the HTML standard reads them (PLM's `sseParser`). The pieces
 * are cut wherever the network cut them: mid-line, and between the CR and the LF of one line break. Comments – lines
 * that begin with a colon, how a server or a proxy keeps a connection warm – are skipped. `data` over several lines is
 * joined with newlines. An event is emitted at the blank line that ends it; one the stream ends in the middle of is
 * never emitted.
 */
export function sseParser(emit: (item: SseItem) => void) {
  let pending = ''
  let data: string[] = []
  let type = ''
  let id = ''

  const line = (text: string) => {
    if (text === '') {
      if (data.length) emit({ id, event: type || 'message', data: data.join('\n') })
      data = []
      type = ''
      id = ''
      return
    }
    if (text.startsWith(':')) return
    const colon = text.indexOf(':')
    const field = colon === -1 ? text : text.slice(0, colon)
    let value = colon === -1 ? '' : text.slice(colon + 1)
    if (value.startsWith(' ')) value = value.slice(1)
    if (field === 'data') data.push(value)
    else if (field === 'event') type = value
    else if (field === 'id' && !value.includes('\0')) id = value
  }

  return {
    push(text: string) {
      pending += text
      const breaks = /\r\n|\r|\n/g
      let from = 0
      for (let match = breaks.exec(pending); match; match = breaks.exec(pending)) {
        // A CR at the very end may be the first half of a CRLF still on its way.
        if (match[0] === '\r' && match.index === pending.length - 1) break
        line(pending.slice(from, match.index))
        from = match.index + match[0].length
      }
      pending = pending.slice(from)
    },
  }
}

/** One event, its data read as JSON; null for one that isn't (skipped). */
export function parseEvent(item: SseItem): RunEvent | null {
  try {
    const data = JSON.parse(item.data) as unknown
    return {
      seq: Number(item.id) || 0,
      type: item.event,
      data: data && typeof data === 'object' ? (data as Record<string, unknown>) : {},
    }
  } catch {
    return null
  }
}
