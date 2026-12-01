import { flushPromises } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import ToastService from 'primevue/toastservice'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import { darkClass } from '@/design/preset'
import { mountWithUi } from '@/test/mount'
import AppScreen from '../AppScreen.vue'
import { AppRunner } from '../runner'
import { MemoryScreenCache, MemoryValuesStore } from '../stores'
import { ref } from 'vue'
import { askAiKey } from './context'
import { nodeSandbox } from '../testing/nodeSandbox'

/**
 * P32's elements on a real screen (docs/25-apps.md §6): declared by an app's code in the engine, checked, drawn by their
 * components in light and dark, and acting – a chart's click and a table's picked rows reach the handler, a tab chosen is
 * kept.
 */

// jsdom has no matchMedia, which PrimeVue's Select and MultiSelect use when they mount.
vi.stubGlobal('matchMedia', (query: string) => ({
  matches: false,
  media: query,
  addEventListener: () => {},
  removeEventListener: () => {},
}))

const router = createRouter({
  history: createMemoryHistory(),
  routes: [{ path: '/:p(.*)*', component: { template: '<div />' } }],
})

async function shown(code: string, provide: Record<symbol, unknown> = {}, extra: Record<string, unknown> = {}) {
  const values = new MemoryValuesStore()
  const runner = new AppRunner(
    { id: 'a', code, datasets: [], flags: { write: false, saveNew: false, delete: false, ai: false }, timeLimit: 10 },
    {
      data: async () => ({}),
      screens: new MemoryScreenCache(),
      values,
      sandbox: nodeSandbox(),
      locale: () => ({ timeZone: 'UTC', language: 'en' }),
    },
  )
  const wrapper = mountWithUi(AppScreen, {
    props: { runner, canFix: false, ...extra },
    global: { plugins: [[PrimeVue, { unstyled: true }], ToastService, router], provide },
    attachTo: document.body,
  })
  await runner.open()
  await flushPromises()
  return { runner, wrapper }
}

const outputOf = async (wrapper: Awaited<ReturnType<typeof shown>>['wrapper'], text: string) =>
  vi.waitFor(async () => {
    await flushPromises()
    expect(wrapper.find('[data-test="app-output"]').text()).toContain(text)
  })

afterEach(() => document.documentElement.classList.remove(darkClass))

const DASHBOARD = `
const months = [{ label: 'Jan', open: 3, done: 1 }, { label: 'Feb', open: 2, done: 4 }]
pgpm.ui([
  pgpm.columns([
    pgpm.stat({ label: 'Open', value: 5, delta: 2, trend: [1, 3, 5], link: '/projects' }),
    pgpm.stat({ label: 'Budget', value: 0.42, format: 'percent', tone: 'warn' }),
  ], { spans: [6, 6] }),
  pgpm.card('Load', [
    pgpm.columnChart('Per month', months, { y: ['open', 'done'], stacked: true, marks: [{ y: 4, label: 'Cap' }] }),
    pgpm.donut('Split', [{ label: 'A', value: 1 }, { label: 'B', value: 3 }]),
  ], { actions: [{ name: 'refresh', label: 'Refresh' }] }),
  pgpm.tabs('view', [
    { label: 'Plan', children: [pgpm.gantt('Plan', [{ id: 't', label: 'Build', start: '2026-11-02', end: '2026-11-20' }, { id: 'm', label: 'Live', start: '2026-11-25', kind: 'milestone', dependsOn: ['t'] }])] },
    { label: 'Links', children: [pgpm.network('Links', [{ id: 'a' }, { id: 'b' }], [{ from: 'a', to: 'b' }])] },
  ]),
  pgpm.accordion('more', [{ label: 'Details', open: true, children: [pgpm.callout('Mind the **gap**', { tone: 'warn' })] }]),
  pgpm.progress('Done', 40), pgpm.progressRing('Ring', 0.5, { max: 1 }), pgpm.meters([{ label: 'Seats', value: 4, max: 5 }]),
  pgpm.badge('Late', 'danger'), pgpm.tagList(['a', 'b']), pgpm.linkTo('Docs', 'https://example.org/docs'),
  pgpm.itemCards([{ id: 'p1', key: 'P-1', type: 'project', title: 'Pilot', url: '/projects/p1', status: { name: 'Open' }, owner: { name: 'Anna Muster' } }]),
  pgpm.personChip({ name: 'Anna Muster' }, { role: 'Owner' }), pgpm.avatars(['Anna Muster', 'Ben Bauer']),
  pgpm.activity([{ at: '2026-11-29T10:00:00Z', who: 'Anna', what: 'closed P-1' }]), pgpm.empty('Nothing late.'), pgpm.spacer(),
  pgpm.scatter('Matrix', [{ a: 1, b: 2, t: 'x' }, { a: 3, b: 1, t: 'y' }], { x: 'a', y: 'b', label: 't', quadrants: { x: 2, y: 1.5 }, trend: true }),
  pgpm.sparkline([1, 4, 2, 5], { label: 'Trend' }), pgpm.histogram('Scores', [1, 2, 2, 3, 5]),
  pgpm.boxPlot('Spread', [{ label: 'A', values: [1, 2, 3, 9] }]), pgpm.heatmap('Heat', [{ x: 'Mon', y: 'A', value: 2 }]),
  pgpm.calendarHeatmap('Days', [{ date: '2026-11-02', value: 2 }], { from: '2026-11-01', to: '2026-11-30' }),
  pgpm.timeline('Events', [{ date: '2026-11-02', label: 'Kick-off' }]), pgpm.gauge('Health', 72, { target: 80 }),
  pgpm.bullet('Spend', 60, { target: 80, max: 100 }), pgpm.funnel('Funnel', [{ label: 'Ideas', value: 40 }, { label: 'Projects', value: 8 }]),
  pgpm.waterfall('Budget', [{ label: 'Start', value: 100, total: true }, { label: 'Cut', value: -20 }]),
  pgpm.radar('Ratings', [{ label: 'A', value: 3 }, { label: 'B', value: 4 }, { label: 'C', value: 2 }]),
  pgpm.treemap('Value', [{ label: 'A', value: 3 }, { label: 'B', value: 1 }]),
  pgpm.sankey('Flow', [{ from: 'Ideas', to: 'Projects', value: 3 }]), pgpm.rankedBars('Top', months, { y: 'open' }),
  pgpm.areaChart('Area', months, { y: ['open', 'done'], stacked: true }), pgpm.lineChart('Line', months, { y: 'open' }),
  pgpm.comboChart('Combo', months, { series: [{ key: 'open' }, { key: 'done', axis: 'right' }] }),
  pgpm.bubble('Bubbles', [{ a: 1, b: 2, s: 5 }], { x: 'a', y: 'b', size: 's' }),
  pgpm.multiSelect('m', 'Phases', ['Idea', 'PoC'], { default: ['Idea'] }), pgpm.segmented('seg', 'View', ['List', 'Board']),
  pgpm.toggle('all', 'All'), pgpm.slider('s', 'Score', { range: true }), pgpm.dateRange('d', 'When', { default: '30d' }),
  pgpm.time('t', 'Time'), pgpm.datetime('dt', 'At'), pgpm.search('q', 'Search'), pgpm.rating('r', 'Rating', { na: true }),
  pgpm.person('who', 'Who'), pgpm.item('it', 'Item', { types: ['project'] }), pgpm.tags('tg', 'Tags', { suggestions: ['x'] }),
])
`

describe('P32’s elements on a screen', () => {
  for (const theme of ['light', 'dark']) {
    it(`draws every kind without a problem (${theme})`, async () => {
      if (theme === 'dark') document.documentElement.classList.add(darkClass)
      const { runner, wrapper } = await shown(DASHBOARD)
      expect(runner.output.value.filter((line) => line.level === 'error')).toEqual([])
      expect(runner.failure.value).toBeNull()
      expect(wrapper.find('[data-test="app-failure"]').exists()).toBe(false)
      for (const test of [
        'app-columns',
        'app-card',
        'app-tabs',
        'app-accordion',
        'app-stat',
        'app-progress',
        'app-ring',
      ]) {
        expect(wrapper.find(`[data-test="${test}"]`).exists(), test).toBe(true)
      }
      for (const kind of ['columnChart', 'donut', 'gantt', 'scatter', 'sparkline', 'histogram', 'boxPlot', 'heatmap']) {
        expect(wrapper.find(`[data-test="chart-${kind}"]`).exists(), kind).toBe(true)
      }
      for (const kind of [
        'calendarHeatmap',
        'timeline',
        'gauge',
        'bullet',
        'funnel',
        'waterfall',
        'radar',
        'treemap',
        'sankey',
      ]) {
        expect(wrapper.find(`[data-test="chart-${kind}"]`).exists(), kind).toBe(true)
      }
      expect(wrapper.find('[data-test="app-stat"]').attributes('href')).toBe('/projects')
      expect(wrapper.find('[data-test="app-link"]').text()).toContain('example.org')
      expect(wrapper.find('[data-test="app-link"]').attributes('rel')).toContain('noopener')
      expect(wrapper.find('[data-test="app-itemCards"]').text()).toContain('Pilot')
      expect(wrapper.find('[data-test="app-avatars"]').text()).toContain('AM')
      expect(wrapper.find('[data-button="refresh"]').exists()).toBe(true)
      // The accordion's open part is drawn; the tabs show their first.
      expect(wrapper.find('[data-test="app-callout"]').text()).toContain('Mind the')
      expect(wrapper.find('[data-test="chart-gantt"]').exists()).toBe(true)
      expect(wrapper.find('[data-test="chart-network"]').exists()).toBe(false)
      wrapper.unmount()
    })
  }

  it('shows a chart as a table, and presses onClick with pgpm.point', async () => {
    const { wrapper } = await shown(`
      pgpm.ui([pgpm.columnChart('Load', [{ label: 'Jan', value: 3, id: 'j' }], { onClick: 'drill' })])
      pgpm.on('drill', () => console.log(JSON.stringify(pgpm.point)))
    `)
    const chart = wrapper.find('[data-test="chart-columnChart"]')
    await chart.find('[data-test="chart-table-toggle"]').trigger('click')
    expect(wrapper.find('[data-test="chart-table"]').text()).toContain('Jan')
    await chart.find('[data-test="chart-table-toggle"]').trigger('click')
    await wrapper.find('.hit').trigger('click')
    await outputOf(wrapper, '{"chart":"Load","series":"value","label":"Jan","value":3,"id":"j"}')
  })

  it('sorts a table by its header, picks rows for pgpm.selection, and presses a row’s action with pgpm.row', async () => {
    const { wrapper } = await shown(`
      const rows = [{ id: 'a', n: 2 }, { id: 'b', n: 10 }, { id: 'c', n: 1 }]
      pgpm.ui([pgpm.table(rows, ['id', 'n'], { select: 'many', actions: [{ name: 'open', label: 'Open' }], totals: { n: 'sum' }, pageSize: 2 }), pgpm.button('bulk', 'Bulk')])
      pgpm.on('open', () => console.log('row ' + pgpm.row.id + ' with ' + pgpm.selection.length))
      pgpm.on('bulk', () => console.log('picked ' + pgpm.selection.map((r) => r.id).join(',')))
    `)
    const table = () => wrapper.find('[data-test="app-table"]')
    const ids = () =>
      table()
        .findAll('tbody tr')
        .map((tr) => tr.findAll('td')[1]!.text())
    expect(ids()).toEqual(['a', 'b'])
    expect(wrapper.find('[data-test="table-pager"]').text()).toContain('1–2 of 3')
    expect(wrapper.find('[data-test="table-totals"]').text()).toContain('13')
    await table().find('[data-sort="n"]').trigger('click')
    expect(ids()).toEqual(['c', 'a'])
    await table().find('[data-sort="n"]').trigger('click')
    expect(ids()).toEqual(['b', 'a'])
    const boxes = table().findAll('tbody input[type="checkbox"]')
    await boxes[0]!.setValue(true)
    expect(wrapper.find('[data-test="table-picked"]').text()).toBe('1 picked')
    await wrapper.find('.elements [data-button="bulk"]').trigger('click')
    await outputOf(wrapper, 'picked b')
    await table().findAll('[data-button="open"]')[1]!.trigger('click')
    await outputOf(wrapper, 'row a with 1')
  })

  it('keeps the tab chosen as the user’s, and runs nothing for it', async () => {
    const { runner, wrapper } = await shown(`
      console.log('ran')
      pgpm.ui([pgpm.tabs('view', [{ label: 'One', children: [pgpm.text('first')] }, { label: 'Two', children: [pgpm.text('second')] }])])
    `)
    const runs = runner.output.value.length
    await wrapper.findAll('[role="tab"]')[1]!.trigger('click')
    await flushPromises()
    expect(wrapper.find('[role="tabpanel"]').text()).toBe('second')
    expect(runner.values.value.view).toBe(1)
    expect(runner.output.value.length).toBe(runs)
  })

  it('runs a search 300 ms after typing stops', async () => {
    const { runner, wrapper } = await shown("pgpm.ui([pgpm.search('q', 'Search'), pgpm.text('q=' + pgpm.inputs.q)])")
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const run = vi.spyOn(runner, 'run').mockResolvedValue()
      const box = wrapper.find('input[type="search"]')
      await box.setValue('pi')
      await vi.advanceTimersByTimeAsync(200)
      await box.setValue('pil')
      await vi.advanceTimersByTimeAsync(200)
      expect(run).not.toHaveBeenCalled()
      expect(runner.values.value.q).toBe('pil')
      await vi.advanceTimersByTimeAsync(100)
      await flushPromises()
      expect(run).toHaveBeenCalledTimes(1)
      expect(run.mock.calls[0]![0]).toMatchObject({ trigger: 'input', changed: 'q' })
    } finally {
      vi.useRealTimers()
    }
  })

  it('offers ⋯ → Ask AI about this card where the chat is, naming the card and its line', async () => {
    const code = "pgpm.ui([pgpm.card('Late milestones', [pgpm.text('x')], { fullscreen: false })])"
    const asked = vi.fn()
    const { wrapper } = await shown(code, { [askAiKey as symbol]: { enabled: ref(true), ask: asked } })
    await wrapper.find('[data-test="card-more"]').trigger('click')
    await flushPromises()
    const item = [...document.querySelectorAll('[role="menuitem"]')].find((e) => e.textContent?.includes('Ask AI'))
    expect(item).toBeDefined()
    expect(document.body.textContent).not.toContain('Full screen')
    ;(item!.querySelector('a, div') as HTMLElement | null)?.click()
    await flushPromises()
    expect(asked).toHaveBeenCalledWith('About the card “Late milestones” (line 1): ')
    wrapper.unmount()
    const plain = await shown(code)
    expect(plain.wrapper.find('[data-test="card-more"]').exists()).toBe(false)
    plain.wrapper.unmount()
  })

  it('draws pgpm.form with PGPM’s field widgets; Save presses the form with { item, patch } of what changed', async () => {
    const field = (key: string, label: string, type: string, readonly: string | null = null) => ({
      key,
      field: { id: key, sectionId: 's', key, label, helpText: null, type, config: null, required: false } as never,
      value: type === 'text' ? 'Old line' : 3,
      readonly,
    })
    const form = vi.fn(async () => ({
      item: { id: 'p1', key: 'P-0001', type: 'project' as const, title: 'Chatbot', url: '/projects/p1' },
      fields: [
        field('next_step', 'Next step', 'text'),
        field('impact_score', 'Impact', 'score', 'Computed from other fields.'),
      ],
    }))
    const code = `pgpm.on('edit', ({ inputs }) => console.log(JSON.stringify(inputs.edit)))
pgpm.ui([pgpm.form('edit', { item: 'p1', fields: ['next_step', 'impact_score'], submit: 'Propose' })])`
    const { wrapper } = await shown(code, {}, { form })
    await vi.waitFor(async () => {
      await flushPromises()
      expect(wrapper.find('[data-test="app-form"]').text()).toContain('Next step')
    })
    expect(form).toHaveBeenCalledWith('p1', ['next_step', 'impact_score'])
    const propose = wrapper.findAll('button').find((b) => b.text().includes('Propose'))!
    expect(propose.attributes('disabled')).toBeDefined()
    await wrapper.find('[data-test="app-form"] input').setValue('Call the vendor')
    await flushPromises()
    await propose.trigger('click')
    await outputOf(wrapper, '{"item":"p1","patch":{"fields":{"next_step":"Call the vendor"}}}')
    wrapper.unmount()
  })
})
