"""Remote update checks use fabricated releases and temporary profiles only."""
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import zipfile

from test_web_updates import web_fixture
from web_release import SCHEMA, STATE_FILE, hash_document, select_web_root, sha256_file
from web_updater import WebUpdater, BASE_URL, attach
from types import SimpleNamespace


class RemoteWebUpdates(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.old = self.root / 'old'
        old_files = web_fixture(self.old, 'old')
        self.server = SimpleNamespace(web_root=self.old, web_version=hash_document(old_files))
        self.runtime = {'schema': SCHEMA, 'runtime_id': 'a' * 64, 'runtime_source_id': 'b' * 64,
                        'bundled_web_id': self.server.web_version}
        self.profile = self.root / 'profile'
        self.profile.mkdir()
        self.data = self.profile / 'gugudan_data.json'
        self.data.write_text('{"students":{"가상 학생":{"passed":[1],"crown":false}}}')
        self.original_data = self.data.read_bytes()
        self.new = self.root / 'new'
        new_files = web_fixture(self.new, 'new')
        self.archive = self.root / 'bundle.zip'
        with zipfile.ZipFile(self.archive, 'w') as archive:
            for p in self.new.rglob('*'):
                if p.is_file(): archive.write(p, p.relative_to(self.new))
        self.manifest = {'web_protocol': 1, 'bundle_url': BASE_URL + 'web-bundle.zip',
                         'sha256': sha256_file(self.archive), 'build_id': hash_document(new_files),
                         'commit': 'c' * 40, 'version': '1.1.3'}
        self.updater = WebUpdater(self.server, self.profile, self.runtime)

    def test_new_commit_same_version_is_offered_and_persists(self):
        with patch('web_updater.urllib.request.urlopen', return_value=io.BytesIO(json.dumps(self.manifest).encode())):
            self.updater.refresh()
        self.assertTrue(self.updater.status()['update_available'])
        with patch('web_updater.urllib.request.urlopen', return_value=io.BytesIO(self.archive.read_bytes())):
            self.updater.install(self.manifest)
        self.assertTrue(self.updater.status()['applied'])
        self.assertFalse(self.updater.status()['update_available'])
        self.assertEqual(select_web_root(self.profile, self.runtime, self.old), self.server.web_root)
        self.assertEqual(self.data.read_bytes(), self.original_data)

    def test_offline_keeps_running_release(self):
        with patch('web_updater.urllib.request.urlopen', side_effect=OSError('offline')):
            self.updater.refresh()
        self.assertFalse(self.updater.status()['update_available'])
        self.assertEqual(self.server.web_root, self.old)

    def test_bad_download_does_not_activate_or_touch_records(self):
        with patch('web_updater.urllib.request.urlopen', return_value=io.BytesIO(b'bad download')):
            self.updater.install(self.manifest)
        self.assertTrue(self.updater.error)
        self.assertEqual(self.server.web_root, self.old)
        self.assertFalse((self.profile / STATE_FILE).exists())
        self.assertEqual(self.data.read_bytes(), self.original_data)

    def test_zip_escape_is_rejected(self):
        with zipfile.ZipFile(self.archive, 'w') as archive:
            archive.writestr('../escape.txt', 'escape')
        self.manifest['sha256'] = sha256_file(self.archive)
        with patch('web_updater.urllib.request.urlopen', return_value=io.BytesIO(self.archive.read_bytes())):
            self.updater.install(self.manifest)
        self.assertTrue(self.updater.error)
        self.assertFalse((self.profile / 'escape.txt').exists())
        self.assertEqual(self.server.web_root, self.old)

    def test_unexpected_download_provider_is_ignored(self):
        self.manifest['bundle_url'] = 'https://example.invalid/bundle.zip'
        with patch('web_updater.urllib.request.urlopen', return_value=io.BytesIO(json.dumps(self.manifest).encode())):
            self.updater.refresh()
        self.assertIsNone(self.updater.manifest)

    def test_api_requires_local_same_origin_and_ignores_download_input(self):
        class Base:
            path = '/api/web-update/apply'
            headers = {'Host': '127.0.0.1:8765', 'Origin': 'http://127.0.0.1:8765'}
            authenticated = True
            is_local = True
            def auth(self): return self.authenticated
            def local(self): return self.is_local
            def reply(self, code, body): self.result = (code, body)
        self.server.RequestHandlerClass = Base
        attach(self.server, self.profile, self.runtime)
        handler = self.server.RequestHandlerClass()
        with patch.object(self.server.web_updater, 'begin') as begin:
            handler.is_local = False
            handler.do_POST()
            self.assertEqual(handler.result[0], 403)
            begin.assert_not_called()
            handler.is_local = True
            handler.headers = {**Base.headers, 'Origin': 'https://example.invalid'}
            handler.do_POST()
            self.assertEqual(handler.result[0], 403)
            begin.assert_not_called()
            handler.headers = Base.headers
            handler.do_POST()
            self.assertEqual(handler.result[0], 202)
            begin.assert_called_once_with()

    def test_check_does_not_wait_for_download(self):
        self.updater.manifest = self.manifest
        self.updater.checked = None
        with patch('web_updater.threading.Thread') as worker:
            status = self.updater.status()
        worker.return_value.start.assert_called_once()
        self.assertTrue(status['update_available'])
