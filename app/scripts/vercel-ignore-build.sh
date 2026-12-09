#!/usr/bin/env bash
# Vercel's Ignored Build Step (app/vercel.json "ignoreCommand").
# Exit 1 = build, exit 0 = skip. Vercel runs this from app/, the project root.
#
# Builds:
#   - production (a push or merge to main)
#   - a branch whose name starts with preview/
#   - a commit whose message contains [preview]
# Everything else (Claude's working branches, PR pushes) is skipped, so each
# skipped push leaves a Canceled entry and no stored build.

env="${VERCEL_ENV:-}"
branch="${VERCEL_GIT_COMMIT_REF:-}"
message="${VERCEL_GIT_COMMIT_MESSAGE:-}"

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

case "$message" in
  *"[preview]"*)
    echo "Building: the commit asks for a preview."
    exit 1
    ;;
esac

echo "Skipping the preview build for $branch. Name a branch preview/... or put [preview] in the commit message to build one."
exit 0
