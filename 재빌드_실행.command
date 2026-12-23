#!/bin/bash
cd "$(dirname "$0")" || exit 1
lsof -ti :8765 | xargs kill 2>/dev/null
sleep 1
rm -rf dist
./실행.command
