#!/usr/bin/env bash
# Commit whatever the pipeline wrote under data/ and push it to main.
set -euo pipefail
msg="$1"
git config user.name "${GIT_NAME:-github-actions[bot]}"
git config user.email "${GIT_EMAIL:-41898282+github-actions[bot]@users.noreply.github.com}"
git add data/
if git diff --staged --quiet; then
  echo "no changes"
  exit 0
fi
git commit -q -m "$msg"
for attempt in 1 2 3; do
  if git push origin HEAD:main; then exit 0; fi
  git pull --rebase origin main
done
echo "could not push after 3 attempts" >&2
exit 1
