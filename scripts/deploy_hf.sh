#!/usr/bin/env bash
# Pushes the current commit to a Hugging Face Space with the Space README (front-matter) swapped in.
# Usage: scripts/deploy_hf.sh https://huggingface.co/spaces/<user>/<space>
# Needs `huggingface-cli login` (or a token in the git credential store) beforehand.
set -euo pipefail
SPACE_URL="${1:?space git url}"
cd "$(dirname "$0")/.."
BRANCH="hf-deploy-$(date +%s)"
git branch -f "$BRANCH" HEAD
git worktree add --detach .hf-deploy "$BRANCH" >/dev/null
trap 'git worktree remove --force .hf-deploy; git branch -D "$BRANCH" >/dev/null' EXIT
cp deploy/README.hf.md .hf-deploy/README.md
(
  cd .hf-deploy
  git add README.md
  git -c user.name="deploy" -c user.email="deploy@local" commit -q -m "Space README"
  git push --force "$SPACE_URL" HEAD:main
)
echo "pushed to $SPACE_URL"
