import app_updater
"""Desktop entry point. The web app and its server are bundled together."""
import errno
import html
import json
import os
from pathlib import Path
import sys
import threading

import server
import hashlib
import shutil
import tempfile
import urllib.error
import urllib.request
import zipfile

from web_release import (
    SCHEMA,
    STATE_FILE,
    hash_document,
    inspect_web_tree,
    read_runtime,
    release_directory,
    select_web_root,
    sha256_file,
    validate_release,
    write_json_atomic,
)

MANIFEST_URL = (
    'https://github.com/r9pizza-droid/gugudan-expedition/releases/download/web-latest/manifest.json'
)
SYNC_TIMEOUT_SEC = 8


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
    # GUGUDAN_DATA_FALLBACK_GUARD
    proj_root = Path(__file__).resolve().parent
    if (proj_root / 'gugudan_data.json').is_file():
        return proj_root
    location = profile / 'data-location.json'
    if location.is_file():
        selected = Path(json.loads(location.read_text(encoding='utf-8'))['directory'])
        if not selected.is_dir():
            fallback = Path(__file__).resolve().parent
            if (fallback / 'gugudan_data.json').is_file():
                server.atomic(location, json.dumps({'directory': str(fallback)}, ensure_ascii=False).encode())
                return fallback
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


def _safe_extract_zip(zip_path, target_dir):
    target_resolved = target_dir.resolve()
    with zipfile.ZipFile(zip_path) as archive:
        for member in archive.infolist():
            member_path = (target_dir / member.filename).resolve()
            if member_path != target_resolved and target_resolved not in member_path.parents:
                raise ValueError('압축 파일에 허용되지 않은 경로가 포함되어 있습니다.')
            if member.create_system == 3 and (member.external_attr >> 16) & 0o170000 == 0o120000:
                raise ValueError('압축 파일에 심볼릭 링크가 포함되어 있습니다.')
        archive.extractall(target_dir)


def _fetch_json(url, timeout=SYNC_TIMEOUT_SEC):
    request = urllib.request.Request(url, headers={'User-Agent': 'GugudanExpedition-Desktop/1.0'})
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return json.loads(response.read().decode('utf-8'))


def _download_file(url, destination, timeout=SYNC_TIMEOUT_SEC):
    request = urllib.request.Request(url, headers={'User-Agent': 'GugudanExpedition-Desktop/1.0'})
    with urllib.request.urlopen(request, timeout=timeout) as response, destination.open('wb') as out:
        shutil.copyfileobj(response, out)


def sync_web_bundle(profile, runtime):
    """Download, verify, and register a release bundle without touching user data."""
    if not runtime:
        return
    runtime_id = runtime['runtime_id']
    try:
        manifest = _fetch_json(MANIFEST_URL)
        bundle_url = manifest.get('bundle_url', '')
        expected_sha256 = (manifest.get('sha256') or '').strip().lower()
        if not bundle_url.startswith('https://') or len(expected_sha256) != 64:
            return

        with tempfile.TemporaryDirectory(prefix='gugudan-sync-', dir=profile) as tmp_name:
            tmp_dir = Path(tmp_name)
            archive_path = tmp_dir / 'web-bundle.zip'
            extracted_web = tmp_dir / 'web'
            extracted_web.mkdir(parents=True, exist_ok=True)

            _download_file(bundle_url, archive_path)
            if sha256_file(archive_path).lower() != expected_sha256:
                return

            _safe_extract_zip(archive_path, extracted_web)
            files = inspect_web_tree(extracted_web)
            build_id = hash_document(files)

            release_dir = release_directory(profile, runtime_id, build_id)
            if not (release_dir / 'release.json').is_file():
                stage_dir = release_dir.parent / f'.stage-{build_id}-{os.getpid()}'
                if stage_dir.exists():
                    shutil.rmtree(stage_dir, ignore_errors=True)
                shutil.copytree(extracted_web, stage_dir / 'web')
                write_json_atomic(
                    stage_dir / 'release.json',
                    {
                        'schema': SCHEMA,
                        'runtime_id': runtime_id,
                        'build_id': build_id,
                        'version': manifest.get('version', ''),
                        'files': files,
                    },
                )
                if release_dir.exists():
                    shutil.rmtree(release_dir, ignore_errors=True)
                os.replace(stage_dir, release_dir)

            validate_release(profile, runtime_id, build_id)
            write_json_atomic(
                profile / STATE_FILE,
                {
                    'schema': SCHEMA,
                    'runtime_id': runtime_id,
                    'active_web': build_id,
                },
            )
    except (OSError, ValueError, KeyError, TypeError, json.JSONDecodeError, zipfile.BadZipFile, urllib.error.URLError) as exc:
        # === GUGUDAN_SYNC_LOG_PATCH ===
        try:
            log_path = profile / 'sync-update.log'
            with log_path.open('a', encoding='utf-8') as lf:
                from datetime import datetime
                lf.write(f"[{datetime.now().isoformat()}] sync_web_bundle skipped/failed: {exc}\n")
        except OSError:
            pass
        return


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
        if os.environ.get('GUGUDAN_ENABLE_REMOTE_SYNC') == '1':
            sync_web_bundle(profile, runtime)
        server.configure_web_root(select_web_root(profile, runtime, server.ROOT / 'dist'))
        httpd, _ = server.create_server()
        app_updater.attach(httpd)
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


import threading
try:
    from app_updater import run_update_popup_flow
    threading.Thread(target=lambda: run_update_popup_flow(), daemon=True).start()
except Exception:
    pass
