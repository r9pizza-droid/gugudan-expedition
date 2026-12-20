"""Desktop entry point. The web app and its server are bundled together."""
import errno
import html
import json
import os
from pathlib import Path
import sys
import threading

import server
from web_release import read_runtime, select_web_root


APP_NAME = '구구단 원정대'
APP_FOLDER = 'Gugudan Expedition'


def profile_directory():
    override = os.environ.get('GUGUDAN_DESKTOP_PROFILE')
    if override:
        return Path(override).expanduser().resolve()
    if sys.platform == 'darwin':
        return Path.home() / 'Library' / 'Application Support' / APP_FOLDER
    if sys.platform == 'win32':
        return Path(os.environ.get('LOCALAPPDATA', str(Path.home()))) / APP_FOLDER
    raise RuntimeError('macOS 또는 Windows에서 실행하세요.')


def application_directory():
    if not getattr(sys, 'frozen', False):
        return server.ROOT
    executable = Path(sys.executable).resolve()
    if sys.platform == 'darwin':
        return executable.parents[2].parent
    return executable.parent


def data_directory(profile):
    override = os.environ.get('GUGUDAN_DATA_DIR')
    if override:
        return Path(override).expanduser().resolve()
    location = profile / 'data-location.json'
    if location.is_file():
        selected = Path(json.loads(location.read_text(encoding='utf-8'))['directory'])
        if not selected.is_dir():
            raise RuntimeError('기존 데이터 폴더를 찾을 수 없습니다. 원래 위치를 복원한 후 다시 실행하세요.')
        return selected

    app_dir = application_directory()
    candidates = [app_dir]
    if app_dir.name == 'release':
        candidates.append(app_dir.parent)
    for candidate in candidates:
        if (candidate / 'gugudan_data.json').is_file() or ((candidate / 'server.py').is_file() and (candidate / 'package.json').is_file()):
            selected = candidate
            break
    else:
        selected = profile / 'data'
    selected.mkdir(parents=True, exist_ok=True)
    server.atomic(location, json.dumps({'directory': str(selected)}, ensure_ascii=False).encode())
    return selected


def show_error(message):
    import webview
    webview.create_window(APP_NAME, html=f'''<!doctype html><html lang="ko"><meta charset="utf-8"><style>
    body{{font:16px/1.5 system-ui,sans-serif;padding:32px;background:Canvas;color:CanvasText;color-scheme:light dark}}
    h1{{font-size:24px;margin:0 0 16px}}p{{margin:0}}
    </style><h1>앱을 시작할 수 없습니다</h1><p>{html.escape(message)}</p></html>''', width=480, height=240)
    webview.start()


def protect_pending_records(window):
    """Check the page from a worker, leaving the native UI thread responsive."""
    checking = threading.Event()
    can_close = threading.Event()

    def finish_close():
        try:
            saved = window.evaluate_js("typeof window.gugudanPrepareClose === 'function' && window.gugudanPrepareClose()")
            if saved or window.create_confirmation_dialog(APP_NAME, '검사 진행 중이거나 저장 대기 중인 기록이 있을 수 있습니다. 종료할까요?'):
                can_close.set()
                window.destroy()
        finally:
            checking.clear()

    def closing():
        if can_close.is_set() or not window.events.loaded.is_set():
            return True
        if not checking.is_set():
            checking.set()
            threading.Thread(target=finish_close, daemon=True).start()
        return False

    window.events.closing += closing


def main():
    import webview
    # A windowed Windows executable has no standard streams by default.
    for stream in ('stdout', 'stderr'):
        if getattr(sys, stream) is None:
            setattr(sys, stream, open(os.devnull, 'w'))
    try:
        profile = profile_directory()
        profile.mkdir(parents=True, exist_ok=True)
        server.configure_data_dir(data_directory(profile))
        runtime = read_runtime(server.ROOT / 'runtime.json') if getattr(sys, 'frozen', False) else None
        server.configure_web_root(select_web_root(profile, runtime, server.ROOT / 'dist'))
        httpd, _ = server.create_server()
    except OSError as error:
        if error.errno==errno.EADDRINUSE or getattr(error,'winerror',None)==10048:
            show_error('구구단 원정대 서버가 이미 실행 중입니다. 기존 앱 또는 실행 창을 종료한 후 다시 실행하세요.')
        else:
            show_error('저장 폴더 또는 네트워크 연결을 확인한 후 다시 실행하세요.')
        return
    except (RuntimeError, ValueError, KeyError):
        show_error('기존 데이터 폴더를 확인한 후 다시 실행하세요.')
        return

    worker = threading.Thread(target=httpd.serve_forever, daemon=True)
    worker.start()
    try:
        webview.settings['ALLOW_DOWNLOADS'] = True
        window = webview.create_window(APP_NAME, 'http://127.0.0.1:8765/', width=1100, height=800, min_size=(360, 480))
        protect_pending_records(window)
        webview.start(private_mode=False, storage_path=str(profile / 'webview'))
    finally:
        httpd.shutdown()
        httpd.server_close()
        worker.join()


if __name__ == '__main__':
    main()
