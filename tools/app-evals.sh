#!/usr/bin/env bash
# The app evals (docs/25-apps.md §9.12): the apps' chat asked ~40 tasks on a running PGPM with a real model, the browser's
# tools answered from fixtures in the Node sandbox, each result graded – PGPM.WebUI/evals/live.eval.ts, in a node
# container as tools/npm.sh. The report lands in PGPM.WebUI/evals/results/<time>/report.md.
#
#   EVAL_USER=eval EVAL_PASSWORD=… tools/app-evals.sh
#   EVAL_TASKS='^chart-' EVAL_MODEL='Fable 5.2' EVAL_EFFORT=high tools/app-evals.sh
#   EVAL_REPEAT=3 EVAL_JUDGE=1 tools/app-evals.sh
#
# EVAL_BASE_URL is PGPM's address as the container sees it (default: the debugging stack of ./start.sh on this machine,
# http://host.containers.internal:7330). The user needs Apps: Create, Apps that write: Create and AI: Use and no
# two-factor; the instance the core and innovation-ai packages and an AI model for the apps' chat. More settings in
# live.eval.ts. The tasks' own test (that every task can be solved) runs with the unit tests: tools/npm.sh test.
set -euo pipefail
cd "$(dirname "$0")/.."

ENGINE="${ENGINE:-podman}"
NODE_IMAGE="${NODE_IMAGE:-docker.io/library/node:24-slim}"
WEB_MODULES_VOLUME="${WEB_MODULES_VOLUME:-pgpm-web-node-modules}"
export EVAL_BASE_URL="${EVAL_BASE_URL:-http://host.containers.internal:7330}"
[[ -n "${EVAL_USER:-}" && -n "${EVAL_PASSWORD:-}" ]] || { echo "EVAL_USER and EVAL_PASSWORD: the eval user's sign-in." >&2; exit 2; }

# node_modules as tools/npm.sh keeps them: installed if the lock changed.
tools/npm.sh exec -- vitest --version >/dev/null

envs=()
for name in EVAL_BASE_URL EVAL_USER EVAL_PASSWORD EVAL_MODEL EVAL_EFFORT EVAL_TASKS EVAL_REPEAT EVAL_TIMEOUT EVAL_JUDGE EVAL_JUDGE_MODEL EVAL_KEEP EVAL_CONCURRENCY; do
  # The values stay out of the command line: -e NAME takes them from this environment.
  [[ -n "${!name:-}" ]] && envs+=(-e "$name")
done
exec "$ENGINE" run --rm -v "$PWD/PGPM.WebUI:/web" -v "${WEB_MODULES_VOLUME}:/web/node_modules" -w /web \
  "${envs[@]}" "$NODE_IMAGE" node_modules/.bin/vitest run --config evals/vitest.config.ts "$@"
