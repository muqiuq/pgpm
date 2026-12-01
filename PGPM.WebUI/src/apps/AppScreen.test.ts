import { flushPromises } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import { describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import { mountWithUi } from '@/test/mount'
import AppScreen from './AppScreen.vue'
import { AppRunner } from './runner'
import { MemoryScreenCache, MemoryValuesStore } from './stores'
import { nodeSandbox } from './testing/nodeSandbox'

/**
 * An app's screen (docs/25-apps.md §5.2, §5.4): PLM's elements drawn by PGPM's components, Run and the trailing buttons, the
 * Output, the failure strip with *Show in code* and *Fix with AI*.
 */

const router = createRouter({
  history: createMemoryHistory(),
  routes: [{ path: '/:p(.*)*', component: { template: '<div />' } }],
})

function runnerFor(code: string) {
  return new AppRunner(
    { id: 'a', code, datasets: [], flags: { write: false, saveNew: false, delete: false, ai: false }, timeLimit: 10 },
    {
      data: async () => ({}),
      screens: new MemoryScreenCache(),
      values: new MemoryValuesStore(),
      sandbox: nodeSandbox(),
      locale: () => ({ timeZone: 'UTC', language: 'en' }),
    },
  )
}

async function shown(code: string) {
  const runner = runnerFor(code)
  const wrapper = mountWithUi(AppScreen, {
    props: { runner, canFix: true },
    global: { plugins: [[PrimeVue, { unstyled: true }], router] },
  })
  await runner.open()
  await flushPromises()
  return { runner, wrapper }
}

describe('AppScreen', () => {
  it('draws the elements, its buttons where it declares them, and Run at the top', async () => {
    const { wrapper } = await shown(
      [
        "pgpm.ui([pgpm.heading('Portfolio'), pgpm.value('Projects', 3), pgpm.table([{ a: 1, b: { c: 'x' } }], ['a', 'b.c']),",
        " pgpm.pieChart('Split', [{ label: 'A', value: 1 }, { label: 'B', value: 3 }]), pgpm.button('go', 'Go')])",
        "pgpm.on('go', () => console.log('went'))",
      ].join('\n'),
    )
    expect(wrapper.find('h3').text()).toBe('Portfolio')
    expect(wrapper.find('.app-value').text()).toContain('3')
    expect(wrapper.find('[data-test="app-table"]').text()).toContain('x')
    expect(wrapper.find('[data-test="pie"]').attributes('aria-label')).toBe('Pie chart, Split: A 1, B 3')
    const run = wrapper.find('.run-row')
    expect(run.find('[data-button="run"]').exists()).toBe(true)
    // Run stands alone at the top right; the app's own buttons stay where the app put them.
    expect(run.find('[data-button="go"]').exists()).toBe(false)
    expect(wrapper.find('.elements [data-button="go"]').exists()).toBe(true)
    await wrapper.find('.elements [data-button="go"]').trigger('click')
    await vi.waitFor(async () => {
      await flushPromises()
      expect(wrapper.find('[data-test="app-output"]').text()).toContain('went')
    })
  })

  it('types into an input, and runs the app when it is left', async () => {
    const { wrapper } = await shown("pgpm.ui([pgpm.textInput('q', 'Search'), pgpm.text('q=' + (pgpm.inputs.q ?? ''))])")
    const box = wrapper.find('input#' + wrapper.find('label').attributes('for'))
    await box.setValue('pil')
    await box.trigger('change')
    await vi.waitFor(async () => {
      await flushPromises()
      expect(wrapper.find('.app-text').text()).toBe('q=pil')
    })
  })

  it('shows a failed run’s error over the last good screen, with Show in code and Fix with AI', async () => {
    const { runner, wrapper } = await shown("pgpm.ui([pgpm.heading('Good')])")
    await runner.update({ ...runner.app.value!, code: 'const x = 1\nnull.y' })
    await flushPromises()
    const strip = wrapper.find('[data-test="app-failure"]')
    expect(strip.text()).toContain('(line 2)')
    expect(wrapper.find('h3').text()).toBe('Good')
    const buttons = strip.findAll('button')
    await buttons.find((b) => b.text() === 'Show in code')!.trigger('click')
    await buttons.find((b) => b.text().includes('Fix with AI'))!.trigger('click')
    expect(wrapper.emitted('show-line')?.[0]).toEqual([2, expect.any(Number)])
    expect(wrapper.emitted('fix')?.[0]?.[0]).toMatchObject({ line: 2 })
  })
})
