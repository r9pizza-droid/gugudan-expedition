"""Native update flow tests; never install or stop the real application."""
import io
import json
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import patch

import app_updater


class AppUpdateFlowTests(TestCase):
    def test_older_arm64_app_detects_new_release_asset(self):
        release = [{'tag_name': 'v1.1.6', 'assets': [{
            'name': 'gugudan-macos-arm64.app.zip',
            'browser_download_url': 'https://github.com/r9pizza-droid/gugudan-expedition/releases/download/v1.1.6/gugudan-macos-arm64.app.zip'
        }]}]
        with patch.object(app_updater, 'APP_VERSION', '1.1.5'), \
             patch.object(app_updater.sys, 'platform', 'darwin'), \
             patch.object(app_updater.platform, 'machine', return_value='arm64'), \
             patch.object(app_updater.urllib.request, 'urlopen', return_value=io.BytesIO(json.dumps(release).encode())):
            result = app_updater.check_update()
        self.assertTrue(result['update_available'])
        self.assertEqual(result['current_version'], '1.1.5')
        self.assertEqual(result['latest_version'], '1.1.6')
        self.assertEqual(result['asset_name'], 'gugudan-macos-arm64.app.zip')

    def handler(self, events):
        class Stream(io.BytesIO):
            def flush(self): events.append('flush');super().flush()
        class Base:
            path = '/api/app-update/apply'
            headers = {'Host': '127.0.0.1:8765', 'Origin': 'http://127.0.0.1:8765'}
            rfile = io.BytesIO()
            wfile = Stream()
            def auth(self): return True
            def local(self): return True
            def send_response(self, code): self.code = code
            def send_header(self, *args): pass
            def end_headers(self): pass
        httpd = SimpleNamespace(RequestHandlerClass=Base)
        app_updater.attach(httpd)
        return httpd.RequestHandlerClass()

    def test_exit_is_scheduled_after_success_response_is_flushed(self):
        events = []
        handler = self.handler(events)
        with patch.object(app_updater, 'check_update', return_value={'download_url': 'fake', 'asset_name': 'fake.zip'}), \
             patch.object(app_updater, 'apply_update', return_value={'ok': True, 'status': 'restarting'}), \
             patch.object(app_updater.threading, 'Timer') as timer:
            timer.return_value.start.side_effect = lambda: events.append('exit scheduled')
            handler.do_POST()
        self.assertEqual(handler.code, 200)
        self.assertEqual(json.loads(handler.wfile.getvalue())['ok'], True)
        self.assertEqual(events, ['flush', 'exit scheduled'])

    def test_failed_apply_never_exits(self):
        handler = self.handler([])
        with patch.object(app_updater, 'check_update', return_value={'download_url': 'fake'}), \
             patch.object(app_updater, 'apply_update', side_effect=OSError('download failed')), \
             patch.object(app_updater.threading, 'Timer') as timer:
            handler.do_POST()
        self.assertEqual(handler.code, 500)
        timer.assert_not_called()

    def test_cross_origin_apply_is_rejected(self):
        handler = self.handler([])
        handler.headers = {**handler.headers, 'Origin': 'https://example.invalid'}
        with patch.object(app_updater, 'apply_update') as apply:
            handler.do_POST()
        self.assertEqual(handler.code, 403)
        apply.assert_not_called()

    def test_release_check_is_cached_and_runs_outside_http_thread(self):
        handler = self.handler([])
        handler.path = '/api/app-update/check'
        callbacks = []
        with patch.object(app_updater.threading, 'Thread') as worker, \
             patch.object(app_updater, 'check_update', return_value={'update_available': True, 'latest_version': '1.1.6', 'can_auto_apply': True}) as check:
            worker.side_effect = lambda **kw: (callbacks.append(kw['target']) or SimpleNamespace(start=lambda: None))
            handler.do_GET()
            check.assert_not_called()
            self.assertTrue(json.loads(handler.wfile.getvalue())['checking'])
            callbacks[0]()
            handler.wfile = io.BytesIO()
            handler.do_GET()
            self.assertEqual(check.call_count, 1)
            self.assertEqual(json.loads(handler.wfile.getvalue())['latest_version'], '1.1.6')
            self.assertFalse(json.loads(handler.wfile.getvalue())['checking'])
