#!/bin/bash
cd "$(dirname "$0")" || exit 1
if ! command -v python3 >/dev/null; then echo 'Python 3 설치가 필요합니다.'; read -r; exit 1; fi
if command -v npm >/dev/null; then
  if [ ! -d node_modules/vite ]; then npm ci || exit 1; fi
  npm run build || exit 1
elif [ ! -f dist/index.html ]; then
  echo 'Vite 앱을 빌드하려면 Node.js가 필요합니다. 기존 HTML로 실행합니다.'
fi
python3 server.py
