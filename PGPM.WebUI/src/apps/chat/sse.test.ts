import { describe, expect, it } from 'vitest'
import { parseEvent, sseParser, type SseItem } from './sse'

/** Server-sent events out of pieces the network cut anywhere (docs/25-apps.md §9.2; PLM's sseParser). */
describe('sseParser', () => {
  const parse = (pieces: string[]) => {
    const items: SseItem[] = []
    const parser = sseParser((item) => items.push(item))
    for (const piece of pieces) parser.push(piece)
    return items
  }

  it('reads events cut mid-line and between CR and LF, skipping comments', () => {
    const items = parse([
      ': OPENROUTER PROCESSING\n\nid: 1\nev',
      'ent: text\ndata: {"del',
      'ta":"Hi"}\r',
      '\n\r\nid: 2\nevent: done\ndata: {}\n\n',
    ])
    expect(items).toEqual([
      { id: '1', event: 'text', data: '{"delta":"Hi"}' },
      { id: '2', event: 'done', data: '{}' },
    ])
  })

  it('joins data lines, defaults the type, and never emits an event the stream ended in', () => {
    const items = parse(['data: a\ndata: b\n\n', 'id: 3\nevent: text\ndata: half'])
    expect(items).toEqual([{ id: '', event: 'message', data: 'a\nb' }])
  })

  it('reads an event as JSON, its number from the id; not JSON is skipped', () => {
    expect(parseEvent({ id: '7', event: 'round', data: '{"n":2,"of":16}' })).toEqual({
      seq: 7,
      type: 'round',
      data: { n: 2, of: 16 },
    })
    expect(parseEvent({ id: '8', event: 'text', data: 'not json' })).toBeNull()
  })
})
