"""Consent-based web updates. Downloads run off the classroom HTTP thread."""
import json
import os
from pathlib import Path
import tempfile
import threading
import time
import urllib.request
import zipfile

from web_release import (SCHEMA, STATE_FILE, hash_document, inspect_web_tree,
                         release_directory, sha256_file, validate_release, write_json_atomic)

REPO = 'r9pizza-droid/gugudan-expedition'
BASE_URL = f'https://github.com/{REPO}/releases/download/web-latest/'
MANIFEST_URL = BASE_URL + 'manifest.json'


class WebUpdater:
    def __init__(self, httpd, profile, runtime):
        self.httpd, self.profile, self.runtime = httpd, Path(profile), runtime
        self.lock = threading.Lock()
        self.checked = None
        self.checking = False
        self.applying = False
        self.manifest = None
        self.error = ''
        self.applied = False

    def status(self):
        with self.lock:
            if not self.checking and (self.checked is None or time.monotonic() - self.checked > 60):
                self.checking = True
                threading.Thread(target=self.refresh, daemon=True).start()
            m = self.manifest or {}
            return {'update_available': bool(m and m.get('build_id') != self.httpd.web_version),
                    'latest_version': m.get('version', ''), 'commit': m.get('commit', ''),
                    'applying': self.applying, 'applied': self.applied, 'error': self.error}

    def refresh(self):
        try:
            request = urllib.request.Request(MANIFEST_URL, headers={'User-Agent': 'Gugudan-Web-Updater', 'Cache-Control': 'no-cache'})
            with urllib.request.urlopen(request, timeout=8) as response:
                m = json.loads(response.read(65536))
            if m.get('web_protocol') != 1 or m.get('bundle_url') != BASE_URL + 'web-bundle.zip':
                raise ValueError('앱을 새 설치 파일로 업데이트해야 합니다.')
            for key in ('sha256', 'build_id', 'commit'):
                value = m.get(key, '')
                lengths = (40, 64) if key == 'commit' else (64,)
                if not isinstance(value, str) or len(value) not in lengths or any(c not in '0123456789abcdef' for c in value):
                    raise ValueError('업데이트 정보가 올바르지 않습니다.')
            with self.lock:
                self.manifest = m
                self.error = ''
        except Exception:
            # Offline use must keep the current classroom screen working.
            pass
        finally:
            with self.lock:
                self.checked = time.monotonic()
                self.checking = False

    def begin(self):
        with self.lock:
            if self.applying:
                return
            if not self.manifest:
                raise ValueError('새 버전을 확인한 뒤 다시 시도하세요.')
            self.applying = True
            self.applied = False
            self.error = ''
            manifest = dict(self.manifest)
        threading.Thread(target=self.install, args=(manifest,), daemon=True).start()

    def install(self, manifest):
        try:
            self.profile.mkdir(parents=True, exist_ok=True)
            with tempfile.TemporaryDirectory(prefix='web-update-', dir=self.profile) as folder:
                temp = Path(folder)
                archive = temp / 'bundle.zip'
                request = urllib.request.Request(manifest['bundle_url'], headers={'User-Agent': 'Gugudan-Web-Updater'})
                with urllib.request.urlopen(request, timeout=60) as response, archive.open('wb') as target:
                    total = 0
                    while chunk := response.read(65536):
                        total += len(chunk)
                        if total > 256 * 1024 * 1024:
                            raise ValueError('업데이트 파일이 너무 큽니다.')
                        target.write(chunk)
                if sha256_file(archive) != manifest['sha256']:
                    raise ValueError('업데이트 파일 검증에 실패했습니다.')
                web = temp / 'web'
                web.mkdir()
                with zipfile.ZipFile(archive) as zipped:
                    if sum(i.file_size for i in zipped.infolist()) > 768 * 1024 * 1024:
                        raise ValueError('업데이트 압축 크기가 너무 큽니다.')
                    for item in zipped.infolist():
                        path = (web / item.filename).resolve()
                        if web.resolve() not in path.parents or (item.external_attr >> 16) & 0o170000 == 0o120000:
                            raise ValueError('업데이트에 허용되지 않은 경로가 있습니다.')
                    zipped.extractall(web)
                files = inspect_web_tree(web)
                build_id = hash_document(files)
                if build_id != manifest['build_id']:
                    raise ValueError('업데이트 버전이 일치하지 않습니다.')
                runtime_id = self.runtime['runtime_id']
                release = release_directory(self.profile, runtime_id, build_id)
                for path in (self.profile / 'web-releases', release.parent, release):
                    if path.is_symlink():
                        raise ValueError('업데이트 저장 경로를 사용할 수 없습니다.')
                if not release.exists():
                    release.parent.mkdir(parents=True, exist_ok=True)
                    write_json_atomic(temp / 'release.json', {'schema': SCHEMA, 'runtime_id': runtime_id,
                                      'build_id': build_id, 'files': files})
                    # Move the complete validated release atomically on this filesystem.
                    os.replace(temp, release)
                selected = validate_release(self.profile, runtime_id, build_id)
                write_json_atomic(self.profile / STATE_FILE, {'schema': SCHEMA, 'runtime_id': runtime_id, 'active_web': build_id})
                self.httpd.web_root = selected
                self.httpd.web_version = build_id
                with self.lock:
                    self.applied = True
        except Exception as exc:
            with self.lock:
                self.error = str(exc)
        finally:
            with self.lock:
                self.applying = False


def attach(httpd, profile, runtime):
    if not runtime:
        return
    updater = WebUpdater(httpd, profile, runtime)
    original = httpd.RequestHandlerClass

    class Handler(original):
        def do_GET(self):
            if self.path.split('?')[0] == '/api/web-update/check':
                if not self.auth(): return
                status = updater.status()
                status['can_apply'] = self.local()
                return self.reply(200, json.dumps(status).encode())
            return super().do_GET()

        def do_POST(self):
            if self.path.split('?')[0] == '/api/web-update/apply':
                if not self.auth(): return
                origin = self.headers.get('Origin')
                if not self.local() or origin != 'http://' + self.headers.get('Host', ''):
                    return self.reply(403, b'{}')
                try:
                    updater.begin()
                    return self.reply(202, b'{"ok":true}')
                except ValueError as exc:
                    return self.reply(400, json.dumps({'error': str(exc)}).encode())
            return super().do_POST()

    httpd.RequestHandlerClass = Handler
    httpd.web_updater = updater
