#!/bin/bash
set -e
cd "$(dirname "$0")"

LATEST_ZIP=$(ls -t "$HOME/Downloads"/gugudan*.zip 2>/dev/null | head -n 1 || true)
MARKER_FILE=".last_applied_zip"

if [ -n "$LATEST_ZIP" ]; then
  ZIP_SIG="$(basename "$LATEST_ZIP")|$(stat -f '%m' "$LATEST_ZIP" 2>/dev/null || echo 0)"
  LAST_SIG="$(cat "$MARKER_FILE" 2>/dev/null || true)"
  if [ "$ZIP_SIG" != "$LAST_SIG" ]; then
    echo "-> 새 업데이트 자동 적용: $(basename "$LATEST_ZIP")"
    unzip -o "$LATEST_ZIP"
    echo "$ZIP_SIG" > "$MARKER_FILE"
  fi
fi

PIDS=$(lsof -ti :8765 2>/dev/null || true)
if [ -n "$PIDS" ]; then
  kill $PIDS 2>/dev/null || true
  sleep 0.5
fi

rm -rf dist
chmod +x ./.실행_원본.command 2>/dev/null || true
exec ./.실행_원본.command
