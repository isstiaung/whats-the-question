#!/usr/bin/env bash
# Build and deploy the committed code (HEAD) from a clean checkout.
#
# Why a clean checkout: the OpenNext build copies every value in the project's
# .env files into the Worker bundle (process.env falls back to them for any
# key the Worker has no secret for). Building next to your local .env would
# ship your dev settings to production. A fresh worktree has no .env, exactly
# like a CI build, and your own .env is never read, moved or changed.
#
# Deploys go out from main only, and only when it matches origin/main: with
# no deploy branch any more, what's live must always be finished, pushed work.
# Each Cloudflare version is tagged with the commit it was built from.
#
#   npm run deploy               build main and deploy it
#   npm run deploy -- --build-only
#                                build HEAD (any branch) and check the bundle,
#                                deploy nothing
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

if ! $build_only; then
  branch="$(git branch --show-current)"
  if [ "$branch" != "main" ]; then
    echo "Refusing to deploy: you're on '${branch:-a detached HEAD}', and only main is deployed." >&2
    echo "Run: git checkout main && git pull" >&2
    exit 1
  fi
  git fetch --quiet origin main
  if [ "$(git rev-parse HEAD)" != "$(git rev-parse origin/main)" ]; then
    echo "Refusing to deploy: local main doesn't match origin/main." >&2
    echo "Pull to catch up, or push your commits through a pull request first." >&2
    exit 1
  fi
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

# Tag only, never commit text: the OpenNext deploy runs wrangler through a
# shell, so free text would be split into words (and could run as a command).
# A short sha is hex only.
case "$sha" in *[!0-9a-f]*) echo "Unexpected commit id: $sha" >&2; exit 1 ;; esac
npm run deploy:worker -- --tag "$sha"
echo "Deployed $sha. Cloudflare's version list shows it as tag $sha."
