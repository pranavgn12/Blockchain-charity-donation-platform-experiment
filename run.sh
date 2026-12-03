#!/usr/bin/env bash
set -euo pipefail

SCRIPTS=("node1" "node2" "node3")
URLS=("http://localhost:3001" "http://localhost:3002" "http://localhost:3003")
PIDS=()

cleanup() {
  echo "Stopping npm processes..."
  for pid in "${PIDS[@]}"; do
    if kill -0 "$pid" 2>/dev/null; then
      kill "$pid" 2>/dev/null || true
    fi
  done
  wait 2>/dev/null || true
}

trap cleanup EXIT INT TERM

open_url() {
  local url="$1"
  if command -v xdg-open >/dev/null 2>&1; then
    xdg-open "$url" >/dev/null 2>&1 &
  elif command -v open >/dev/null 2>&1; then
    open "$url" >/dev/null 2>&1 &
  elif command -v start >/dev/null 2>&1; then
    start "$url" >/dev/null 2>&1 &
  else
    echo "Please open $url manually."
  fi
}

for script in "${SCRIPTS[@]}"; do
  echo "Starting: npm run $script"
  npm run "$script" &
  PIDS+=($!)
done

# Give servers a moment to start listening
sleep 3

# Open 3001, then 3002, then 3003 in sequence
for url in "${URLS[@]}"; do
  open_url "$url"
  sleep 1
done

# Keep the script running while background npm processes are active
wait
