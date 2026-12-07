#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../.." && pwd)"
cd "$ROOT_DIR"

echo "=== CrateFlow Workspace Check ==="
echo "Root: $ROOT_DIR"
echo "Node: $(node -v 2>/dev/null || echo 'NOT FOUND')"
echo "npm:  $(npm -v 2>/dev/null || echo 'NOT FOUND')"
echo ""

STATUS=0

# 1. Check dependencies
if [ -d "node_modules" ]; then
  echo "[OK]   node_modules/ is installed."
else
  echo "[WARN] node_modules/ is missing. Run 'npm install'."
  STATUS=1
fi

# 2. Check entry point & src directory
if [ -f "src/main.tsx" ]; then
  echo "[OK]   src/main.tsx entry point exists."
else
  echo "[FAIL] src/main.tsx is missing! index.html references /src/main.tsx."
  echo "       Sync the src/ directory from AI Studio or scaffold it before running Vite."
  STATUS=2
fi

# 3. Check environment configuration (key names only, never print values)
if [ -f ".env.local" ]; then
  echo "[OK]   .env.local exists."
  for KEY in VITE_SPOTIFY_CLIENT_ID VITE_LASTFM_API_KEY GEMINI_API_KEY; do
    if grep -qE "^${KEY}=.+" .env.local; then
      echo "       - $KEY: configured"
    else
      echo "       - $KEY: empty or unset (optional)"
    fi
  done
else
  echo "[INFO] .env.local not found (optional; copy from .env.example if needed)."
fi

# 4. Run TypeScript check if dependencies and src exist
if [ -d "node_modules" ] && [ -f "src/main.tsx" ]; then
  echo ""
  echo "Running TypeScript validation (npm run lint)..."
  npm run lint
  echo "[OK]   TypeScript check passed."
fi

exit "$STATUS"
