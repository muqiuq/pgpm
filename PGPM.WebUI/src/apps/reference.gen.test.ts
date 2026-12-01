import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { apiReferenceJson, apiReferenceMarkdown } from './reference'

/**
 * The generated reference (docs/25-apps.md §7.4), as `check:api` does for openapi.json: the files the server embeds
 * (`generated/app-api.md`, `generated/app-api.json`) must be what the registry says. A stale file is written anew and
 * the test fails once, so the change shows in the working tree; the next run passes.
 */
const here = dirname(fileURLToPath(import.meta.url))
const files = {
  md: resolve(here, 'generated/app-api.md'),
  json: resolve(here, 'generated/app-api.json'),
}

function current(path: string): string | null {
  return existsSync(path) ? readFileSync(path, 'utf8') : null
}

describe('the generated app reference', () => {
  it('is what the registry says (written anew when stale)', () => {
    const wanted = { md: apiReferenceMarkdown(), json: apiReferenceJson() }
    const stale: string[] = []
    for (const key of ['md', 'json'] as const) {
      if (current(files[key]) !== wanted[key]) {
        mkdirSync(dirname(files[key]), { recursive: true })
        writeFileSync(files[key], wanted[key])
        stale.push(files[key])
      }
    }
    expect(stale, 'regenerated: run the tests again and commit the files').toEqual([])
  })

  it('names every API member and every element', () => {
    const md = apiReferenceMarkdown()
    expect(md).toContain('pgpm.ui(')
    expect(md).toContain('pgpm.countBy(')
    expect(md).toContain('## Datasets')
    const json = JSON.parse(apiReferenceJson()) as { names: string[]; datasets: Record<string, string> }
    expect(json.names).toContain('heading')
    expect(json.names).toContain('ui')
    expect(Object.keys(json.datasets)).toContain('items')
  })
})
