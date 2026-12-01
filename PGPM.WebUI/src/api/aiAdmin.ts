import { call, client, type Schemas } from './client'
import type { ListQuery } from '@/composables/useServerTable'

export type AiStatus = Schemas['AiStatus']
export type AiRequestItem = Schemas['AiRequestItem']
export type AiRequestDetail = Schemas['AiRequestDetail']
export type AiModelItem = Schemas['AiModelItem']
export type AiModelInput = Schemas['AiModelInput']
export type AiModelOptions = Schemas['AiModelOptions']
export type AiModelTestResult = Schemas['AiModelTestResult']
export type AiRunItem = Schemas['AiRunItem']
export type AiRunState = Schemas['AiRunState']
export type AiOutcome = Schemas['AiOutcome']
export type AiRole = Schemas['AiRole']
export type AiApi = Schemas['AiApi']
export type AiEditFormat = Schemas['AiEditFormat']
export type AiUsageReport = Schemas['AiUsageReport']
export type AiProviderItem = Schemas['AiProviderItem']
export type AiRequestQuery = ListQuery & {
  purpose?: string
  role?: AiRole
  model?: string
  outcome?: AiOutcome
  userId?: string
  runId?: string
}

/** The query keys of Administration → AI and one's own usage (vue-query): one prefix, so a change refreshes them all. */
export const aiKeys = {
  all: ['ai'] as const,
  status: ['ai', 'status'] as const,
  requests: ['ai', 'requests'] as const,
  request: (id: number) => ['ai', 'request', id] as const,
  runs: ['ai', 'runs'] as const,
  models: ['ai', 'models'] as const,
  modelOptions: ['ai', 'models', 'options'] as const,
  usage: ['ai', 'usage'] as const,
}

/**
 * *Administration → AI* (docs/25 §4.7, PNMTD's `api.ai`): the status and the request log with *AI: View*, the runs of 24 hours,
 * the models and their test with *AI: Manage*; one's own usage with *AI: Use* (Account → AI usage, docs/25 §4.4).
 */
export const aiAdminApi = {
  status: () => call(client.GET('/api/v1/ai/status')),
  requests: (query: AiRequestQuery) => call(client.GET('/api/v1/ai/requests', { params: { query } })),
  request: (id: number) => call(client.GET('/api/v1/ai/requests/{id}', { params: { path: { id } } })),
  runs: () => call(client.GET('/api/v1/ai/runs')),
  /** Another user's run, stopped (AI: Manage). */
  stopRun: (id: string) => call(client.POST('/api/v1/ai/runs/{id}/stop-any', { params: { path: { id } } })),
  models: () => call(client.GET('/api/v1/ai/models')),
  modelOptions: () => call(client.GET('/api/v1/ai/models/options')),
  createModel: (body: AiModelInput) => call(client.POST('/api/v1/ai/models', { body })),
  updateModel: (id: string, body: AiModelInput) =>
    call(client.PUT('/api/v1/ai/models/{id}', { params: { path: { id } }, body })),
  deleteModel: (id: string) => call(client.DELETE('/api/v1/ai/models/{id}', { params: { path: { id } } })),
  /** One short question over the model's own transport, with one tool to call (`ai.test`, audited). */
  testModel: (id: string) => call(client.POST('/api/v1/ai/models/{id}/test', { params: { path: { id } } })),
  usage: () => call(client.GET('/api/v1/ai/usage')),
}
