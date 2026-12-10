#!/usr/bin/env bash
# Vercel's Ignored Build Step (app/vercel.json "ignoreCommand").
# Exit 1 = build, exit 0 = skip. Vercel runs this from app/, the project root.
#
# Builds:
#   - production (a push or merge to main)
#   - a branch whose name starts with preview/
#   - a commit whose first line (subject) contains [preview]; only the subject
#     counts, so a body that merely mentions the flag doesn't trigger a build
# Everything else is skipped, so each skipped push leaves a Canceled entry and no stored build.
# Claude's working branches (claude/...) never reach this script: vercel.json's
# git.deploymentEnabled turns their deployments off, so they don't count towards
# the Hobby plan's 100 deployments a day (hit on 9 and 10 Dec 2026). To preview
# Claude's work, push it to a preview/... branch.

env="${VERCEL_ENV:-}"
branch="${VERCEL_GIT_COMMIT_REF:-}"
message="${VERCEL_GIT_COMMIT_MESSAGE:-}"
subject="${message%%$'\n'*}"

if [ "$env" = "production" ]; then
  echo "Building: production ($branch)."
  exit 1
fi

case "$branch" in
  preview/*)
    echo "Building: preview branch $branch."
    exit 1
    ;;
esac

case "$subject" in
  *"[preview]"*)
    echo "Building: the commit asks for a preview."
    exit 1
    ;;
esac

echo "Skipping the preview build for $branch. Name a branch preview/... or put [preview] in the commit's first line to build one."
exit 0
