import { flushPromises, type VueWrapper } from '@vue/test-utils'
import MultiSelect from 'primevue/multiselect'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextTick, ref } from 'vue'
import { daysBefore } from '@/local/reports'
import { mountWithUi } from '@/test/mount'
import { daysSince, LAST_REPORT_BADGE, reportAge } from './cards'
import MapProperties from './chrome/MapProperties.vue'
import { SETTLE_MS } from './culling'
import MapCanvas from './MapCanvas.vue'
import { createMemorySource, type MemorySeed } from './memorySource'
import { createMapModel } from './model'
import type { View } from './panZoom'
import { IDEA, NOTE, P1, PROJECT, seed, setup, uid } from './testFixtures'
import type { ReportTypeRow, StatusReportRow } from './types'

/** The cards' *Last report* badge (doc 16 §2.6): the card model, how a card draws it, and the map's properties. */

vi.stubGlobal('matchMedia', (query: string) => ({
  matches: false,
  media: query,
  addEventListener: () => {},
  removeEventListener: () => {},
}))
vi.stubGlobal(
  'ResizeObserver',
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
)

/** The fixtures' clock (testFixtures.ts `setup`). */
const NOW = Date.parse('2026-11-27T12:00:00Z')
const DELAY: ReportTypeRow = {
  id: uid('7a1'),
  name: 'Delay',
  icon: 'pi-clock',
  color: '#d97706',
  needs_attention: true,
}
const PROGRESS: ReportTypeRow = {
  id: uid('7a2'),
  name: 'Progress update',
  icon: 'pi-chart-line',
  color: '#2563eb',
  needs_attention: false,
}

/** A report `days` days before `now`. */
function report(
  n: string,
  itemId: string,
  type: ReportTypeRow | string,
  days: number,
  extra: Partial<StatusReportRow> = {},
  now = NOW,
): StatusReportRow {
  return {
    id: uid(`7b${n}`),
    item_id: itemId,
    type_id: typeof type === 'string' ? type : type.id,
    title: `Report ${n}`,
    occurred_on: daysBefore(days, now),
    created_at: '2026-11-01T10:00:00Z',
    ...extra,
  }
}

/** The fixtures' map with these card badges, the two report types and the reports. */
function withBadges(cardBadges: string[], statusReports: StatusReportRow[], extra: Partial<MemorySeed> = {}) {
  return setup({
    map: { ...seed().map, settings: { cardBadges } },
    reportTypes: [DELAY, PROGRESS],
    statusReports,
    ...extra,
  })
}

describe('the card model’s Last report', () => {
  it('has none without a report, nor while the map doesn’t show it', () => {
    const s = withBadges([LAST_REPORT_BADGE, 'impact'], [report('1', PROJECT, PROGRESS, 3)])
    expect(s.model.cards.value.get(IDEA)!.badges.map((b) => b.key)).toEqual(['impact'])
    expect(s.model.cards.value.get(NOTE)!.badges).toEqual([])
    const hidden = withBadges(['impact'], [report('1', PROJECT, PROGRESS, 3)])
    expect(hidden.model.cards.value.get(PROJECT)!.badges.map((b) => b.key)).toEqual(['impact'])
  })

  it('shows the newest report’s type icon and age, in its place among the badges', () => {
    const s = withBadges(
      ['impact', LAST_REPORT_BADGE],
      [
        report('1', PROJECT, DELAY, 20),
        report('2', PROJECT, PROGRESS, 3),
        // The same day, written earlier: not the newest.
        report('3', PROJECT, DELAY, 3, { created_at: '2026-10-01T10:00:00Z' }),
        report('4', IDEA, uid('7a9'), 70),
      ],
    )
    expect(s.model.cards.value.get(PROJECT)!.badges).toEqual([
      { key: 'impact', label: 'Impact', text: '–' },
      {
        key: LAST_REPORT_BADGE,
        label: 'Last report',
        text: '3 d',
        icon: 'pi pi-chart-line',
        detail: 'Progress update, 3 days ago',
        warn: false,
      },
    ])
    // A type not on the device: a report all the same.
    expect(s.model.cards.value.get(IDEA)!.badges[1]).toMatchObject({
      text: '2 mo',
      icon: 'pi pi-megaphone',
      detail: 'Report, 2 months ago',
      warn: false,
    })
  })

  it('is in the warning colour for a type that needs attention, within 14 days', () => {
    const badge = (days: number) =>
      withBadges([LAST_REPORT_BADGE], [report('1', PROJECT, DELAY, days)]).model.cards.value.get(PROJECT)!.badges[0]
    expect(badge(0)).toMatchObject({ text: 'today', detail: 'Delay, today, needs attention', warn: true })
    expect(badge(14)).toMatchObject({ text: '2 wk', detail: 'Delay, 2 weeks ago, needs attention', warn: true })
    expect(badge(15)).toMatchObject({ text: '2 wk', detail: 'Delay, 2 weeks ago', warn: false })
  })

  it('keeps the card model while it shows the same; a new report and a new day change it', () => {
    const now = ref(NOW)
    const source = createMemorySource(
      seed({
        map: { ...seed().map, settings: { cardBadges: [LAST_REPORT_BADGE] } },
        reportTypes: [DELAY, PROGRESS],
        statusReports: [report('1', PROJECT, PROGRESS, 2)],
      }),
    )
    const model = createMapModel(source, { now })
    const before = model.cards.value.get(PROJECT)!
    expect(before.badges[0]!.text).toBe('2 d')
    source.put('status_reports', report('1', PROJECT, PROGRESS, 2))
    now.value = NOW + 60_000
    expect(model.cards.value.get(PROJECT)).toBe(before)
    now.value = NOW + 86_400_000
    expect(model.cards.value.get(PROJECT)!.badges[0]!.text).toBe('3 d')
    source.put('status_reports', report('2', PROJECT, DELAY, 0, {}, now.value))
    expect(model.cards.value.get(PROJECT)!.badges[0]).toMatchObject({ text: 'today', warn: true })
    expect(model.cards.value.get(IDEA)!.badges).toEqual([])
  })

  it('says the age short and long, cut at the same steps', () => {
    const days = [0, 1, 3, 13, 14, 59, 60, 364, 365, 800]
    expect(days.map((d) => reportAge(d).short)).toEqual([
      'today',
      '1 d',
      '3 d',
      '13 d',
      '2 wk',
      '8 wk',
      '2 mo',
      '12 mo',
      '1 y',
      '2 y',
    ])
    expect(days.map((d) => reportAge(d).long)).toEqual([
      'today',
      'yesterday',
      '3 days ago',
      '13 days ago',
      '2 weeks ago',
      '8 weeks ago',
      '2 months ago',
      '12 months ago',
      '1 year ago',
      '2 years ago',
    ])
    expect(daysSince(daysBefore(3, NOW), NOW)).toBe(3)
    expect(daysSince(daysBefore(-2, NOW), NOW)).toBe(0)
    expect(daysSince('not a day', NOW)).toBe(0)
  })
})

describe('a card’s Last report badge', () => {
  let wrapper: VueWrapper | null = null
  afterEach(() => {
    wrapper?.unmount()
    wrapper = null
    document.body.innerHTML = ''
  })

  const settled = () => new Promise((resolve) => setTimeout(resolve, SETTLE_MS + 20))

  /** The canvas runs on the real clock. */
  async function mountCanvas(statusReports: StatusReportRow[]) {
    const source = createMemorySource(
      seed({
        map: { ...seed().map, settings: { cardBadges: ['impact', LAST_REPORT_BADGE] } },
        reportTypes: [DELAY, PROGRESS],
        statusReports,
      }),
    )
    wrapper = mountWithUi(MapCanvas, { props: { source }, attachTo: document.body })
    await flushPromises()
    ;(wrapper.vm as unknown as { setView: (view: View) => void }).setView({ x: 0, y: 0, k: 1 })
    await settled()
    await nextTick()
    return { source, card: () => wrapper!.find(`[data-element-id="${P1}"]`) }
  }

  it('shows the type’s icon and the age, in the warning colour while it needs attention, said in the label', async () => {
    const { source, card } = await mountCanvas([report('1', PROJECT, DELAY, 3, {}, Date.now())])
    const badge = () => card().find('.badge.report')
    expect(badge().text()).toBe('3 d')
    expect(badge().find('i').classes()).toEqual(['pi', 'pi-clock'])
    expect(badge().classes()).toContain('warn')
    expect(badge().attributes('title')).toBe('Last report: Delay, 3 days ago, needs attention')
    expect(card().attributes('aria-label')).toBe(
      'P-3 Website (overdue), last report: Delay, 3 days ago, needs attention',
    )
    // The field badge before it, as configured.
    expect(
      card()
        .findAll('.badge')
        .map((b) => b.classes()[1]),
    ).toEqual(['score', 'report'])

    source.put('status_reports', report('2', PROJECT, PROGRESS, 0, {}, Date.now()))
    await nextTick()
    expect(badge().text()).toBe('today')
    expect(badge().classes()).not.toContain('warn')
    expect(badge().find('i').classes()).toContain('pi-chart-line')
    expect(card().attributes('aria-label')).toBe('P-3 Website (overdue), last report: Progress update, today')
  })

  it('isn’t there without a report', async () => {
    const { card } = await mountCanvas([])
    expect(card().find('.badge.report').exists()).toBe(false)
    expect(card().attributes('aria-label')).toBe('P-3 Website (overdue)')
  })
})

describe('the map’s properties', () => {
  it('offer Last report among the card badges on every map, also without badge fields', async () => {
    const map = { ...seed().map!, settings: {} }
    const properties = mountWithUi(MapProperties, { props: { map, canEdit: true, badgeFields: [] } })
    expect(properties.text()).toContain('Badges on cards')
    const select = properties.findComponent(MultiSelect)
    expect(select.props('options')).toEqual([{ value: LAST_REPORT_BADGE, label: 'Last report' }])
    select.vm.$emit('update:modelValue', [LAST_REPORT_BADGE])
    expect(properties.emitted('patch')).toEqual([[{ 'settings.cardBadges': [LAST_REPORT_BADGE] }]])
    await properties.setProps({ badgeFields: [{ value: 'impact', label: 'Impact' }] })
    expect(properties.findComponent(MultiSelect).props('options')).toEqual([
      { value: LAST_REPORT_BADGE, label: 'Last report' },
      { value: 'impact', label: 'Impact' },
    ])
    properties.unmount()
  })
})
