import type { AiModelInput, AiModelItem, AiModelOptions } from '@/api/aiAdmin'

/** The uses a model may be picked for (docs/25 §4.1), as people read them. */
export const useLabels: Record<string, string> = {
  'app.chat': 'The apps’ chat',
  'app.ai': 'AI inside apps (pgpm.ai)',
}

export const useLabel = (use: string) => useLabels[use] ?? use

/** A new model's form: the first provider, the chat transport, string replacement, for the apps' chat. */
export function emptyModel(options?: AiModelOptions | null): AiModelInput {
  return {
    label: '',
    providerId: options?.providers[0]?.id ?? 'default',
    model: '',
    family: 'other',
    efforts: [],
    defaultEffort: null,
    maxTokens: 16_000,
    contextTokens: null,
    temperature: null,
    stream: true,
    tools: true,
    vision: false,
    cacheControl: false,
    zdr: false,
    api: 'chat',
    editFormat: 'replace',
    strongerModelId: null,
    uses: ['app.chat'],
    defaultFor: [],
    enabled: true,
    sortOrder: 0,
  }
}

/** A model's form from its row. */
export function fromItem(m: AiModelItem): AiModelInput {
  return {
    label: m.label,
    providerId: m.providerId,
    model: m.model,
    family: m.family,
    efforts: [...m.efforts],
    defaultEffort: m.defaultEffort,
    maxTokens: m.maxTokens,
    contextTokens: m.contextTokens,
    temperature: m.temperature,
    stream: m.stream,
    tools: m.tools,
    vision: m.vision,
    cacheControl: m.cacheControl,
    zdr: m.zdr,
    api: m.api,
    editFormat: m.editFormat,
    strongerModelId: m.strongerModelId,
    uses: [...m.uses],
    defaultFor: [...m.defaultFor],
    enabled: m.enabled,
    sortOrder: m.sortOrder,
  }
}

/** apply_patch is OpenRouter's Responses API's (D-N5): with Chat Completions, a model edits by string replacement. */
export const patchAllowed = (input: Pick<AiModelInput, 'api'>) => input.api === 'responses'

/**
 * The form as the server takes it (docs/25 §4.1): the levels in the catalogue's order, the default level one of them (or
 * none), patch only over the Responses API, the defaults only among the uses.
 */
export function normalise(input: AiModelInput, efforts: readonly string[] = []): AiModelInput {
  const order = (e: string) => (efforts.indexOf(e) < 0 ? efforts.length : efforts.indexOf(e))
  const levels = [...new Set(input.efforts)].sort((a, b) => order(a) - order(b))
  return {
    ...input,
    label: input.label.trim(),
    model: input.model.trim(),
    efforts: levels,
    defaultEffort: input.defaultEffort && levels.includes(input.defaultEffort) ? input.defaultEffort : null,
    editFormat: patchAllowed(input) ? input.editFormat : 'replace',
    defaultFor: input.defaultFor.filter((u) => input.uses.includes(u)),
    contextTokens: input.contextTokens || null,
    temperature: input.temperature === undefined ? null : input.temperature,
  }
}

/** What is wrong with the form, by field (the server checks the same and more). */
export function problems(input: AiModelInput): Partial<Record<keyof AiModelInput, string>> {
  const found: Partial<Record<keyof AiModelInput, string>> = {}
  if (!input.label.trim() || input.label.trim().length > 100) found.label = '1 to 100 characters.'
  if (!input.model.trim()) found.model = 'The provider’s name of the model, e.g. anthropic/claude-sonnet-4.5.'
  if (!input.providerId) found.providerId = 'A provider of .env.'
  if (!Number.isInteger(input.maxTokens) || input.maxTokens < 256 || input.maxTokens > 1_000_000)
    found.maxTokens = '256 to 1,000,000.'
  if (input.contextTokens !== null && (input.contextTokens < 1_000 || input.contextTokens > 10_000_000))
    found.contextTokens = '1,000 to 10,000,000, or empty.'
  if (input.temperature !== null && (input.temperature < 0 || input.temperature > 2))
    found.temperature = '0 to 2, or empty (not sent).'
  if (input.editFormat === 'patch' && !patchAllowed(input))
    found.editFormat = 'apply_patch needs OpenRouter’s Responses API (api: responses).'
  if (input.defaultEffort && !input.efforts.includes(input.defaultEffort))
    found.defaultEffort = 'One of the levels offered.'
  if (input.defaultFor.some((u) => !input.uses.includes(u))) found.defaultFor = 'Only uses it is for.'
  return found
}
