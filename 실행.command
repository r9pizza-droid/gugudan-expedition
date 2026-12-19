#!/bin/bash
cd "$(dirname "$0")" || exit 1
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
if ! command -v python3 >/dev/null; then echo 'Python 3 설치가 필요합니다.'; read -r; exit 1; fi
if command -v npm >/dev/null; then
  if [ ! -d node_modules/vite ]; then npm ci || exit 1; fi
  npm run build || exit 1
elif [ ! -f dist/index.html ]; then
  echo 'Vite 앱을 빌드하려면 Node.js가 필요합니다. 기존 HTML로 실행합니다.'
fi
# Reopen the existing local app if its server is already running.
app_url='http://127.0.0.1:8765/'
if curl -fsS --max-time 2 "$app_url" | grep -q '<title>구구단 원정대</title>'; then
  echo '구구단 원정대가 이미 실행 중입니다. 브라우저에서 엽니다.'
  open "$app_url"
  exit $?
fi
python3 server.py
