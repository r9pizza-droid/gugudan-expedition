from http.client import HTTPConnection
import importlib.util
import json
from pathlib import Path
import tempfile
import threading
import unittest
from unittest.mock import patch

import server
from web_release import (SCHEMA, STATE_FILE, hash_document, inspect_web_tree, select_web_root,
                         write_json_atomic)

spec = importlib.util.spec_from_file_location('desktop_update', Path(__file__).resolve().parents[1] / 'packaging' / 'update.py')
update = importlib.util.module_from_spec(spec)
spec.loader.exec_module(update)

RUNTIME = {'runtime_id': 'a' * 64, 'runtime_source_id': 'b' * 64, 'bundled_web_id': 'c' * 64}
SNAPSHOT = {'native_files': {'server.py': 'old'}, 'web_files': {'src/main.js': 'old'},
            'runtime_source_id': RUNTIME['runtime_source_id'], 'web_source_id': 'd' * 64}


def web_fixture(directory, marker):
    files = {
        'index.html': f'<html><title>{marker}</title><script src="/assets/main-abcdefgh.js"></script><link rel="stylesheet" href="/assets/main-abcdefgh.css"></html>',
        'pair.html': f'{marker} pair', 'assets/reconnect.html': f'{marker} reconnect',
        'assets/app.webmanifest': json.dumps({'icons': [{'src': '/assets/rewards/app-icon-192.png'}]}),
        'assets/main-abcdefgh.js': marker, 'assets/main-abcdefgh.css': 'body{}',
        'assets/asset_manifest.json': '{}', 'assets/maps/checkpoint_coordinates.json': '{}',
        'assets/characters/outfits.json': '{}', 'assets/rewards/app-icon-192.png': 'icon',
        'assets/rewards/app-icon-512.png': 'icon',
    }
    for relative, content in files.items():
        path = directory / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content)
    return inspect_web_tree(directory)


class WebReleaseTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.profile = self.root / 'profile'
        self.profile.mkdir()
        self.bundled = self.root / 'bundled'
        web_fixture(self.bundled, 'bundled')

    def install(self, marker):
        source = self.root / marker
        files = web_fixture(source, marker)
        version = hash_document(files)
        selected = update.install_web_release(self.profile, RUNTIME['runtime_id'], version, source, files)
        return version, selected

    def activate(self, version):
        state = update.deployment_state(SNAPSHOT, RUNTIME, active_web=version)
        write_json_atomic(self.profile / STATE_FILE, state)
        return state

    def test_corrupted_or_incompatible_release_falls_back_to_bundled(self):
        version, selected = self.install('first')
        state = self.activate(version)
        self.assertEqual(select_web_root(self.profile, RUNTIME, self.bundled), selected)
        self.assertEqual(select_web_root(self.profile, {**RUNTIME, 'runtime_id': 'e' * 64}, self.bundled), self.bundled)
        (selected / 'assets' / 'main-abcdefgh.js').write_text('corrupted')
        self.assertEqual(select_web_root(self.profile, RUNTIME, self.bundled), self.bundled)
        self.assertEqual(update.choose_update('auto', SNAPSHOT, RUNTIME, state, self.profile), 'web')
        # Reinstalling the same content quarantines a damaged release instead of changing its files in place.
        source = self.root / 'first'
        restored = update.install_web_release(self.profile, RUNTIME['runtime_id'], version, source, inspect_web_tree(source))
        self.assertEqual(select_web_root(self.profile, RUNTIME, self.bundled), restored)
        (restored / 'pair.html').unlink()
        self.assertEqual(select_web_root(self.profile, RUNTIME, self.bundled), self.bundled)

    def test_reject_private_or_symlink_files(self):
        directory = self.root / 'bad'
        web_fixture(directory, 'bad')
        private = directory / 'assets' / 'characters' / 'gugudan_data.json'
        private.write_text('fake private record')
        with self.assertRaises(ValueError): inspect_web_tree(directory)
        private.unlink()
        (directory / 'assets' / 'characters' / 'other.json').symlink_to(self.root / 'missing.json')
        with self.assertRaises(ValueError): inspect_web_tree(directory)

    def test_automatic_decisions_use_runtime_and_successful_state(self):
        version, _ = self.install('first')
        state = self.activate(version)
        self.assertIsNone(update.choose_update('auto', SNAPSHOT, RUNTIME, state, self.profile))
        web_change = {**SNAPSHOT, 'web_files': {'src/main.js': 'new'}}
        self.assertEqual(update.choose_update('auto', web_change, RUNTIME, state, self.profile), 'web')
        native_change = {**SNAPSHOT, 'runtime_source_id': 'f' * 64}
        self.assertEqual(update.choose_update('auto', native_change, RUNTIME, state, self.profile), 'mac')
        self.assertEqual(update.choose_update('auto', SNAPSHOT, RUNTIME, None, self.profile), 'mac')
        with self.assertRaises(RuntimeError): update.choose_update('web', native_change, RUNTIME, state, self.profile)

    def test_server_pins_web_root_and_keeps_authentication(self):
        first, selected = self.install('first')
        second, next_root = self.install('second')
        self.activate(first)
        http = server.HTTPServer(('127.0.0.1', 0), server.Handler)
        http.hosts = {'localhost:8765', 'school.test:8765'}
        http.web_root = select_web_root(self.profile, RUNTIME, self.bundled)
        http.record = server.password_record('fake-only')
        http.devices = server.DeviceRegistry(self.root / 'fake-devices.json')
        thread = threading.Thread(target=http.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(http.server_close)
        self.addCleanup(http.shutdown)

        def get(path, host='localhost:8765'):
            connection = HTTPConnection('127.0.0.1', http.server_port)
            try:
                connection.request('GET', path, headers={'Host': host})
                response = connection.getresponse()
                return response.status, response.read()
            finally:
                connection.close()
        self.assertIn(b'first', get('/')[1])
        version_status, version_raw = get('/api/version')
        self.assertEqual(version_status, 200)
        original_version = json.loads(version_raw)['version']
        self.assertEqual(len(original_version), 64)
        self.assertEqual(get('/api/version', 'school.test:8765')[0], 401)
        self.activate(second)
        self.assertEqual(select_web_root(self.profile, RUNTIME, self.bundled), next_root)
        self.assertIn(b'first', get('/')[1])
        self.assertEqual(json.loads(get('/api/version')[1])['version'], original_version)
        self.assertEqual(get('/pair'), (200, b'first pair'))
        self.assertEqual(get('/assets/main-abcdefgh.js'), (200, b'first'))
        self.assertEqual(get('/', 'school.test:8765'), (200, b'first reconnect'))
        self.assertEqual(get('/assets/main-abcdefgh.js', 'school.test:8765')[0], 401)
        self.assertEqual(get('/assets/app.webmanifest', 'school.test:8765')[0], 200)
        self.assertEqual(get('/assets/../index.html')[0], 404)
        self.assertEqual(get('/assets/server.py')[0], 404)

    def test_backup_does_not_change_data_location_or_live_records(self):
        directory = self.root / 'fake-data'
        directory.mkdir()
        data = directory / 'gugudan_data.json'
        data.write_bytes(b'fake data bytes')
        location = self.profile / 'data-location.json'
        write_json_atomic(location, {'directory': str(directory)})
        original = location.read_bytes()
        with patch.dict('os.environ', {'GUGUDAN_DATA_DIR': ''}):
            update.backup_records(self.profile)
        self.assertEqual(location.read_bytes(), original)
        self.assertEqual(data.read_bytes(), b'fake data bytes')
        backups = list((directory / 'backups').glob('gugudan_data.pre-update.*.json'))
        self.assertEqual(len(backups), 1)
        self.assertEqual(backups[0].read_bytes(), data.read_bytes())


if __name__ == '__main__':
    unittest.main()
