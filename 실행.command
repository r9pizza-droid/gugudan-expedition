#!/bin/bash
cd "$(dirname "$0")" || exit 1
if ! command -v python3 >/dev/null; then echo 'Python 3 설치가 필요합니다.'; read -r; exit 1; fi
python3 server.py
