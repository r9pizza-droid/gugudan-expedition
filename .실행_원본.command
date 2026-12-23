#!/bin/bash
cd "$(dirname "$0")" || exit 1
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
if ! command -v python3 >/dev/null; then echo 'Python 3 설치가 필요합니다.'; read -r; exit 1; fi

app_url='http://127.0.0.1:8765/'
if command -v npm >/dev/null && command -v node >/dev/null; then
  # The shared iCloud directory never supplies native Node packages or build output.
  GUGUDAN_WEB_ROOT="$(python3 local_web_build.py)" || { echo '웹앱 준비에 실패했습니다. 위 오류를 확인해 주세요.'; read -r; exit 1; }
  export GUGUDAN_WEB_ROOT
else
  echo 'Node.js가 없어 기존 웹앱을 실행합니다.'
fi
if curl -fsS --max-time 2 "$app_url" | grep -q '<title>구구단 원정대</title>'; then
  python3 - <<'PYVERSION'
import json, os, urllib.request
from pathlib import Path
from web_release import web_version
try:
    expected = web_version(Path(os.environ.get('GUGUDAN_WEB_ROOT', 'dist')))
    with urllib.request.urlopen('http://127.0.0.1:8765/api/version', timeout=3) as response:
        running = json.load(response).get('version')
    if running == expected:
        print('최신 웹앱 실행 중 · 버전 ' + expected[:12])
    else:
        print('새 웹앱이 준비되었습니다. 기존 서버 터미널에서 Ctrl+C 후 실행.command를 다시 실행하세요.')
except Exception:
    print('실행 중인 서버의 버전을 확인할 수 없습니다. 기존 서버를 종료하고 다시 실행하세요.')
PYVERSION
  open "$app_url"
  exit $?
fi
python3 server.py
