#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
echo "Syncing Muse AI Auto Allow from GitHub (mdnazmulhv-xirus/muse-ai-auto-allow)..."
git fetch origin main
git reset --hard origin/main
echo "[DONE] Latest code synced! Open brave://extensions and click Reload."
