import copy
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import server
from web_release import web_version
from test_web_updates import web_fixture


class StabilityTests(unittest.TestCase):
    def test_build_identity_changes_with_assets(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            web_fixture(root, 'first')
            first = web_version(root)
            self.assertEqual(first, web_version(root))
            (root / 'assets/main-abcdefgh.js').write_text('updated')
            self.assertNotEqual(first, web_version(root))

    def test_bulk_pass_backup_restore_retry_and_delete(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            data_file, previous = root / 'gugudan_data.json', root / 'previous.json'
            initial = copy.deepcopy(server.DEFAULT)
            initial['students']['학생 1']['wrong'] = {'2,3': 2}
            initial['students']['가상 학생 B'] = copy.deepcopy(server.DEFAULT['students']['학생 1'])
            data_file.write_text(json.dumps(initial))
            desired = copy.deepcopy(initial)
            desired['students']['학생 1']['passed'] = [1, 2, 3]
            payload = {'id': 'a' * 32, 'base': initial, 'data': desired}
            with patch.object(server, 'DATA', data_file), patch.object(server, 'BACKUP', previous):
                saved = server.commit_changes(payload)
                self.assertEqual(server.commit_changes(payload), saved)
                self.assertEqual(json.loads(previous.read_bytes()), initial)
                self.assertEqual(len(list((root / 'backups').glob('*.json'))), 1)
                # Read the file again as a restarted server would.
                restarted = server.public_data(json.loads(server.read_data()))
                self.assertEqual(restarted, desired)
                restored = json.loads(previous.read_bytes())
                saved_restore = server.commit_changes({'id': 'b' * 32, 'base': restarted, 'data': restored})
                self.assertEqual(server.public_data(json.loads(saved_restore)), initial)
                edited = copy.deepcopy(restored)
                edited['students']['학생 1']['wrong']['2,3'] = 3
                result = server.commit_changes({'id': 'c' * 32, 'base': restored, 'data': edited})
                self.assertEqual(server.public_data(json.loads(result)), edited)
                self.assertEqual(edited['students']['가상 학생 B'], initial['students']['가상 학생 B'])
