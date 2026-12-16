#!/usr/bin/env bash
# Build and deploy the committed code (HEAD) from a clean checkout.
#
# Why a clean checkout: the OpenNext build copies every value in the project's
# .env files into the Worker bundle (process.env falls back to them for any
# key the Worker has no secret for). Building next to your local .env would
# ship your dev settings to production. A fresh worktree has no .env, exactly
# like a CI build, and your own .env is never read, moved or changed.
#
#   npm run deploy               build HEAD and deploy it
#   npm run deploy -- --build-only
#                                build HEAD and check the bundle, deploy nothing
set -euo pipefail

build_only=false
case "${1:-}" in
  "") ;;
  --build-only) build_only=true ;;
  *) echo "usage: npm run deploy [-- --build-only]" >&2; exit 2 ;;
esac

repo="$(git rev-parse --show-toplevel)"
cd "$repo"

if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  echo "Refusing to deploy: you have uncommitted changes, and only committed code is deployed." >&2
  echo "Commit or stash them first." >&2
  exit 1
fi

sha="$(git rev-parse --short HEAD)"
work="$(mktemp -d "${TMPDIR:-/tmp}/wtq-deploy.XXXXXX")"
cleanup() {
  git -C "$repo" worktree remove --force "$work" >/dev/null 2>&1 || rm -rf "$work"
  git -C "$repo" worktree prune
}
trap cleanup EXIT

echo "Building $sha in a clean checkout: $work"
git worktree add --detach --quiet "$work" HEAD
cd "$work"

for f in .env .env.local .env.production .env.production.local .dev.vars; do
  if [ -e "$f" ]; then
    echo "Refusing to deploy: $f is committed. Env files must stay out of the repo." >&2
    exit 1
  fi
done

npm ci --no-audit --no-fund
npm run build:worker

# The bundle's env fallback must be empty in every mode.
envfile=".open-next/cloudflare/next-env.mjs"
if [ ! -f "$envfile" ]; then
  echo "Build check failed: $envfile is missing (OpenNext changed its output?)." >&2
  exit 1
fi
if [ "$(grep -cE '^export const (production|development|test) = \{\};$' "$envfile")" != 3 ] \
  || grep -vqE '^export const (production|development|test) = \{\};$' "$envfile"; then
  echo "Build check failed: $envfile carries env values. Not deploying." >&2
  exit 1
fi
echo "Build check passed: no .env values in the bundle."

if $build_only; then
  echo "Built $sha. --build-only: nothing deployed."
  exit 0
fi

npm run deploy:worker
echo "Deployed $sha."
