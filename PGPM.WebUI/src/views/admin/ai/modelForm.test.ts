import { describe, expect, it } from 'vitest'
import type { AiModelItem, AiModelOptions } from '@/api/aiAdmin'
import { emptyModel, fromItem, normalise, patchAllowed, problems, useLabel } from './modelForm'

const options: AiModelOptions = {
  providers: [
    { id: 'default', label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', keySet: true, isOpenRouter: true },
    { id: 'local', label: 'gpu', baseUrl: 'http://gpu:1234/v1', keySet: false, isOpenRouter: false },
  ],
  families: ['anthropic', 'openai', 'google', 'deepseek', 'qwen', 'other'],
  efforts: ['none', 'minimal', 'low', 'medium', 'high', 'xhigh'],
  uses: ['app.chat', 'app.ai'],
}

describe('a model’s form (docs/25 §4.1)', () => {
  it('starts with the first provider, Chat Completions, string replacement, for the apps’ chat', () => {
    const m = emptyModel(options)
    expect(m.providerId).toBe('default')
    expect(m.api).toBe('chat')
    expect(m.editFormat).toBe('replace')
    expect(m.uses).toEqual(['app.chat'])
    expect(m.temperature).toBeNull()
    expect(useLabel('app.ai')).toBe('AI inside apps (pgpm.ai)')
  })

  it('takes apply_patch only over the Responses API (D-N5)', () => {
    const chat = { ...emptyModel(options), label: 'GPT', model: 'openai/gpt-5', editFormat: 'patch' as const }
    expect(patchAllowed(chat)).toBe(false)
    expect(problems(chat).editFormat).toContain('Responses API')
    expect(normalise(chat).editFormat).toBe('replace')
    const responses = { ...chat, api: 'responses' as const }
    expect(patchAllowed(responses)).toBe(true)
    expect(problems(responses).editFormat).toBeUndefined()
    expect(normalise(responses).editFormat).toBe('patch')
  })

  it('keeps the default level among the levels offered, in the catalogue’s order', () => {
    const m = {
      ...emptyModel(options),
      label: 'Claude',
      model: 'anthropic/claude',
      efforts: ['high', 'low'],
      defaultEffort: 'medium',
    }
    expect(problems(m).defaultEffort).toBe('One of the levels offered.')
    const saved = normalise(m, options.efforts)
    expect(saved.efforts).toEqual(['low', 'high'])
    expect(saved.defaultEffort).toBeNull()
    expect(normalise({ ...m, defaultEffort: 'high' }, options.efforts).defaultEffort).toBe('high')
  })

  it('wants a label, a model name and sensible limits; the defaults only among the uses', () => {
    const m = { ...emptyModel(options), maxTokens: 10, temperature: 3, contextTokens: 50, defaultFor: ['app.ai'] }
    const found = problems(m)
    expect(Object.keys(found).sort()).toEqual([
      'contextTokens',
      'defaultFor',
      'label',
      'maxTokens',
      'model',
      'temperature',
    ])
    expect(normalise({ ...m, uses: ['app.chat', 'app.ai'], defaultFor: ['app.ai', 'app.chat'] }).defaultFor).toEqual([
      'app.ai',
      'app.chat',
    ])
    expect(normalise(m).defaultFor).toEqual([])
  })

  it('reads a model back into the form, without sharing its lists', () => {
    const item: AiModelItem = {
      ...emptyModel(options),
      id: 'm1',
      label: 'Claude',
      model: 'anthropic/claude',
      efforts: ['medium'],
      providerFound: true,
      updatedAt: '2026-11-30T10:00:00Z',
    }
    const form = fromItem(item)
    form.efforts.push('high')
    expect(item.efforts).toEqual(['medium'])
    expect(form.label).toBe('Claude')
  })
})
