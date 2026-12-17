#!/usr/bin/env bash
set -euo pipefail
PROJECT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
API_PORT="${COMPTA_API_PORT:-18765}"
if [[ ! -x "$PROJECT_DIR/backend/.venv/bin/python" || ! -d "$PROJECT_DIR/frontend/node_modules" ]]; then
  printf 'Exécutez ./scripts/setup.sh avant le premier démarrage.\n'
  exit 1
fi
API_PID=''
WEB_PID=''
cleanup() {
  trap - EXIT INT TERM
  [[ -z "$API_PID" ]] || kill "$API_PID" 2>/dev/null || true
  [[ -z "$WEB_PID" ]] || kill "$WEB_PID" 2>/dev/null || true
}
trap cleanup EXIT INT TERM
cd "$PROJECT_DIR/backend"
.venv/bin/alembic upgrade head
.venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port "$API_PORT" --reload &
API_PID=$!
cd "$PROJECT_DIR/frontend"
./node_modules/.bin/vite --host 127.0.0.1 --port 3000 --strictPort &
WEB_PID=$!
printf '\nCompta : http://127.0.0.1:3000 · API : http://127.0.0.1:%s/docs\n' "$API_PORT"
while kill -0 "$API_PID" 2>/dev/null && kill -0 "$WEB_PID" 2>/dev/null; do sleep 1; done
