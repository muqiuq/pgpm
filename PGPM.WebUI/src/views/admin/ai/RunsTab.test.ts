import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { until } from '@/test/memoryDb'
import { mountPage } from '@/test/mountPage'
import RunsTab from './RunsTab.vue'

const { aiAdminApi } = vi.hoisted(() => ({ aiAdminApi: { runs: vi.fn(), stopRun: vi.fn() } }))
vi.mock('@/api/aiAdmin', async (original) => ({ ...(await original<typeof import('@/api/aiAdmin')>()), aiAdminApi }))

const run = (id: string, state: string) => ({
  id,
  userId: 'u1',
  userName: 'Ana',
  appId: 'a1',
  appName: 'Portfolio',
  model: 'Claude',
  effort: 'medium',
  state,
  rounds: 2,
  tokensIn: 1200,
  tokensOut: 300,
  cacheRead: 800,
  cost: 0.012,
  escalated: state === 'Running',
  checked: 'clean',
  createdAt: '2026-11-30T10:00:00Z',
  startedAt: '2026-11-30T10:00:01Z',
  finishedAt: state === 'Running' ? null : '2026-11-30T10:00:20Z',
  error: null,
})

describe('AI → Runs (docs/25 §4.7)', () => {
  beforeEach(() => {
    aiAdminApi.runs.mockReset()
    aiAdminApi.stopRun.mockReset()
    aiAdminApi.runs.mockResolvedValue([run('r-open', 'Running'), run('r-done', 'Done')])
  })
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('lists the runs with their user, app, model and state, and Stop for an open one with AI: Manage', async () => {
    const wrapper = mountPage(RunsTab, {}, { rights: { Ai: 'Manage' } })
    await until(() => document.body.textContent!.includes('Portfolio'), 'the runs')
    const text = document.body.textContent!
    expect(text).toContain('Ana')
    expect(text).toContain('Running')
    expect(text).toContain('escalated')
    expect(text).toContain('$0.01')
    expect(document.body.querySelector('[data-testid="stop-r-open"]')).not.toBeNull()
    expect(document.body.querySelector('[data-testid="stop-r-done"]')).toBeNull()
    wrapper.unmount()
  })

  it('offers no Stop with AI: View only', async () => {
    const wrapper = mountPage(RunsTab, {}, { rights: { Ai: 'View' } })
    await until(() => document.body.textContent!.includes('Portfolio'), 'the runs')
    expect(document.body.querySelector('[data-testid^="stop-"]')).toBeNull()
    wrapper.unmount()
  })
})
