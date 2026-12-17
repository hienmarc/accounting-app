#!/usr/bin/env bash
set -euo pipefail
PROJECT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$PROJECT_DIR/backend"
PYTHON_BIN=''
for candidate in "${PYTHON:-}" python3.14 python3.13 python3.12 python3.11 /opt/homebrew/bin/python3 /usr/local/bin/python3 python3; do
  if [[ -n "$candidate" ]] && command -v "$candidate" >/dev/null 2>&1 && "$candidate" -c 'import sys; assert sys.version_info >= (3, 11)' >/dev/null 2>&1; then
    PYTHON_BIN="$candidate"
    break
  fi
done
if [[ -z "$PYTHON_BIN" ]]; then
  printf 'Python 3.11+ requis. Vous pouvez préciser PYTHON=/chemin/vers/python3.\n'
  exit 1
fi
"$PYTHON_BIN" -m venv .venv
.venv/bin/python -m pip install -r requirements.lock
.venv/bin/python -m pip install -e '.[dev]'
.venv/bin/alembic upgrade head
cd "$PROJECT_DIR/frontend"
npm ci
printf '\nInstallation terminée. Lancez ./scripts/dev.sh à la racine du projet.\n'
