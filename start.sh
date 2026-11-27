#!/usr/bin/env bash
# Launches CNSim (Factorio circuit network simulator).
set -euo pipefail

usage() {
  cat <<'EOF'
Usage: ./start.sh [options]

  --prod       build and serve the optimised version (default: dev server with hot reload)
  --port N     port to use (default: 3000; the next free one is taken if busy)
  --no-open    do not open the browser
  -h, --help   show this help

Stop with Ctrl+C.
EOF
}

mode=dev
port=3000
open=(--open)

while (($#)); do
  case $1 in
    --prod) mode=prod ;;
    --port)
      [[ ${2-} =~ ^[0-9]+$ ]] || { echo "--port needs a number" >&2; exit 2; }
      port=$2
      shift
      ;;
    --no-open) open=() ;;
    -h | --help) usage; exit 0 ;;
    *) echo "Unknown option: $1" >&2; usage >&2; exit 2 ;;
  esac
  shift
done

# run from the project folder, wherever the script is called from (symlinks included)
cd "$(dirname "$(readlink -f "$0")")"

for cmd in node npm; do
  command -v "$cmd" >/dev/null || { echo "$cmd is not installed (Node.js is required)" >&2; exit 1; }
done

# install dependencies on first run or after package-lock.json changes
if [[ ! -f node_modules/.package-lock.json || package-lock.json -nt node_modules/.package-lock.json ]]; then
  echo "Installing dependencies..."
  npm install
fi

# optional Factorio icons: the app works without them
if [[ ! -f public/factorio/manifest.json ]]; then
  echo "Importing icons from your Factorio installation..."
  npm run assets || echo "Icons not imported; continuing with text badges. (Set FACTORIO_PATH to point at the game.)"
fi

if [[ $mode == prod ]]; then
  npm run build
  exec npx vite preview --port "$port" "${open[@]}"
else
  exec npm run dev -- --port "$port" "${open[@]}"
fi
