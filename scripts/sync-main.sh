#!/bin/bash
# Brings the local `main` up to origin/main, in the checkout that holds it, and reinstalls its
# dependencies when the update changed them. The morning run works from that checkout, so a merged
# change reaches it only this way. Called by setup.sh (new worktree) and scripts/land.sh (after a merge).
#
# Never touches uncommitted work: git refuses a fast-forward that would overwrite a changed file, and
# the script then says so and exits 1.
set -uo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.." || exit 1

fail() {
    echo "⚠️  $1" >&2
    exit 1
}

git fetch --quiet origin main || fail "Could not fetch origin/main (offline?)."

holder=$(git worktree list --porcelain \
    | awk '/^worktree /{wt=substr($0, 10)} $0 == "branch refs/heads/main" {print wt; exit}')

if [ -z "$holder" ]; then
    git fetch --quiet origin main:main || fail "Local main has diverged from origin/main."
    exit 0
fi

before=$(git -C "$holder" rev-parse HEAD)
git -C "$holder" merge --ff-only --quiet origin/main \
    || fail "Local main not updated: uncommitted changes in $holder overlap, or it has diverged from origin/main."

if ! git diff --quiet "$before" origin/main -- package.json bun.lock; then
    bun install --frozen-lockfile --cwd "$holder" > /dev/null \
        || fail "Local main updated, but 'bun install' failed in $holder."
fi
echo "✅ $holder is at origin/main"
