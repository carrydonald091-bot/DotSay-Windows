#!/usr/bin/env bash
set -euo pipefail

# One-command GitHub publish script for DotSay-Windows.
# Usage:
#   ./scripts/publish_to_github.sh https://github.com/<your-username>/DotSay-Windows.git [v0.1.0]

REPO_URL="${1:-}"
TAG="${2:-v0.1.0}"

if [[ -z "$REPO_URL" ]]; then
  echo "用法: ./scripts/publish_to_github.sh <YOUR_GITHUB_REPO_URL> [TAG]"
  echo "示例: ./scripts/publish_to_github.sh https://github.com/yourname/DotSay-Windows.git v0.1.0"
  exit 1
fi

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

if git remote get-url origin >/dev/null 2>&1; then
  git remote set-url origin "$REPO_URL"
else
  git remote add origin "$REPO_URL"
fi

echo "[1/3] Pushing main branch to $REPO_URL ..."
git push -u origin main

echo "[2/3] Creating/pushing release tag $TAG (triggers GitHub Actions windows-latest build + Release) ..."
if ! git rev-parse "$TAG" >/dev/null 2>&1; then
  git tag -a "$TAG" -m "Release $TAG"
fi
git push origin "$TAG"

echo "[3/3] Done! Check GitHub Actions & Releases on: $REPO_URL"
