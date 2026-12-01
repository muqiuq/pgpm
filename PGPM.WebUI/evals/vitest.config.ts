import { mergeConfig } from 'vitest/config'
import base from '../vite.config'

/**
 * The live app evals (live.eval.ts, docs/25-apps.md §9.12): Node, not jsdom; an attempt may take minutes; EVAL_CONCURRENCY
 * attempts at once (default 2 – the server lets a user run Ai:RunsPerUser runs at a time).
 */
const config = mergeConfig(base, {
  test: {
    environment: 'node',
    testTimeout: 30 * 60 * 1000,
    hookTimeout: 60 * 1000,
    maxConcurrency: Math.max(1, Number(process.env.EVAL_CONCURRENCY ?? 2)),
    reporters: ['verbose'],
  },
})
// mergeConfig joins lists: only the evals.
config.test!.include = ['evals/**/*.eval.ts']
export default config
