#!/bin/bash
# Lands the committed work of a worktree on main: merges origin/main in, runs the tests, pushes the
# branch, opens a pull request (or reuses the open one), merges it, then updates this branch and the
# main checkout. Agents run it themselves when a change is done (CLAUDE.md, "Worktree i zmiany w kodzie").
#
#   scripts/land.sh --title "feat(x): …" --body "…"      # or --body-file <path>
#
# Safe to run again after any failure. It stops before pushing when there is something to fix.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

die() {
    echo "❌ $1" >&2
    exit 1
}

usage='Usage: scripts/land.sh --title "<type>(<scope>): <summary>" --body "<what and why>" | --body-file <path>'
title=""
body=""
while [ $# -gt 0 ]; do
    [ $# -ge 2 ] || die "$usage"
    case "$1" in
        --title) title=$2 ;;
        --body) body=$2 ;;
        --body-file) body=$(cat "$2") ;;
        *) die "$usage" ;;
    esac
    shift 2
done
[ -n "$title" ] && [ -n "$body" ] || die "$usage"

branch=$(git branch --show-current)
[ -n "$branch" ] || die "Detached HEAD: switch to a branch first."
[ "$branch" != main ] || die "You are on main: move the commits to a branch first."
[ -z "$(git status --porcelain)" ] || die "Uncommitted changes: commit them first (or leave them out on purpose with .gitignore)."

git fetch --quiet origin main
if ! git merge --quiet --no-edit origin/main; then
    git merge --abort 2> /dev/null || true
    die "Conflict with origin/main: run 'git merge origin/main', resolve it, commit and run this again."
fi

if git diff --quiet origin/main HEAD; then
    echo "Nothing to land: $branch does not differ from origin/main."
    scripts/sync-main.sh
    exit 0
fi

bun install --frozen-lockfile > /dev/null
bun test

git push --quiet -u origin "HEAD:refs/heads/$branch"

pr=$(gh pr list --head "$branch" --base main --state open --json number --jq '.[0].number // empty')
if [ -n "$pr" ]; then
    gh pr edit "$pr" --title "$title" --body "$body" > /dev/null
else
    gh pr create --head "$branch" --base main --title "$title" --body "$body" > /dev/null
    pr=$(gh pr list --head "$branch" --base main --state open --json number --jq '.[0].number')
fi

# GitHub works out mergeability in the background, so a merge right after the push can be refused.
# No --delete-branch: gh would try to check out main, which another worktree holds.
head=$(git rev-parse HEAD)
merged=0
for attempt in 1 2 3 4 5; do
    if gh pr merge "$pr" --merge --match-head-commit "$head"; then
        merged=1
        break
    fi
    sleep $((attempt * 2))
done
[ "$merged" = 1 ] || die "PR #$pr is open but was not merged: see the message above."
echo "✅ Merged: $(gh pr view "$pr" --json url --jq .url)"

git fetch --quiet origin main
git merge --ff-only --quiet origin/main
scripts/sync-main.sh
