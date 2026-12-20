#!/bin/bash
cd "$(dirname "$0")" || exit 1
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
if ! command -v python3 >/dev/null; then echo 'Python 3 설치가 필요합니다.'; read -r; exit 1; fi

# Do not rebuild or replace a server that is already in use.
app_url='http://127.0.0.1:8765/'
if curl -fsS --max-time 2 "$app_url" | grep -q '<title>구구단 원정대</title>'; then
  echo '구구단 원정대가 이미 실행 중입니다. 브라우저에서 엽니다.'
  open "$app_url"
  exit $?
fi

if command -v npm >/dev/null && command -v node >/dev/null; then
  # The shared iCloud directory never supplies native Node packages or build output.
  GUGUDAN_WEB_ROOT="$(python3 local_web_build.py)" || { echo '웹앱 준비에 실패했습니다. 위 오류를 확인해 주세요.'; read -r; exit 1; }
  export GUGUDAN_WEB_ROOT
else
  echo 'Node.js가 없어 기존 웹앱을 실행합니다.'
fi
python3 server.py
