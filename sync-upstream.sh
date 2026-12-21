#!/usr/bin/env bash
# Pull santifer/career-ops (upstream) into the current branch.
# Usage: ./sync-upstream.sh          fetch, list new commits, merge upstream/main
#        ./sync-upstream.sh --dry    fetch and list only
# On conflicts: keep the fork's web/ and job-radar/ changes, take upstream for
# system-layer files. User-layer files (cv.md, config/, data/, reports/, ...)
# are not tracked upstream, so they are never touched.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

git remote get-url upstream >/dev/null 2>&1 ||
  git remote add upstream https://github.com/santifer/career-ops.git
git fetch upstream --tags

new=$(git rev-list --count HEAD..upstream/main)
echo "$new new upstream commit(s) on $(git branch --show-current):"
git log --oneline --no-merges HEAD..upstream/main | head -50
[ "$new" -gt 50 ] && echo "... and $((new - 50)) more"
[ "$new" -eq 0 ] || [ "${1:-}" = "--dry" ] && exit 0

git diff --quiet && git diff --cached --quiet ||
  { echo "Working tree not clean; commit or stash first." >&2; exit 1; }

if git merge --no-ff upstream/main -m "Merge upstream santifer/career-ops main"; then
  echo "Merged. Run: node test-all.mjs"
else
  echo; echo "Conflicts to resolve:"; git diff --name-only --diff-filter=U
  echo "Fix them, then: git add <files> && git commit   (or git merge --abort)"
  exit 1
fi
