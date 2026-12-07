#!/usr/bin/env bash
# Setup script for Claude Code cloud sessions.
# Paste the single line below into the environment's "Setup script" field:
#   bash scripts/cloud-setup.sh
# It is safe to run before milestone 1 exists: every step is skipped when its input is missing.
set -euo pipefail

if command -v corepack >/dev/null 2>&1; then
  corepack enable || true
fi

if [ -f package.json ]; then
  if [ -f pnpm-lock.yaml ]; then
    pnpm install --frozen-lockfile
  elif [ -f pnpm-workspace.yaml ]; then
    pnpm install
  else
    npm install
  fi
fi

# Headless browser for extension and reader tests (added in milestone 3 and 4).
if [ -f package.json ] && grep -q '"@playwright/test"\|"playwright"' package.json $(ls apps/*/package.json packages/*/package.json 2>/dev/null); then
  npx playwright install --with-deps chromium || npx playwright install chromium
fi
