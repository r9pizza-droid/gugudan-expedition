import http.client
import base64
import json
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest.mock import patch

import server


class DevicePairingTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        root = Path(self.temp.name)
        self.registry_path = root / 'devices.json'
        self.registry = server.DeviceRegistry(self.registry_path)
        self.http = server.HTTPServer(('127.0.0.1', 0), server.Handler)
        self.http.hosts = {'localhost:8765', '192.0.2.1:8765'}
        self.http.lan_url = 'http://192.0.2.1:8765/'
        self.http.devices = self.registry
        self.http.record = server.password_record('test-only-password')
        self.worker = threading.Thread(target=self.http.serve_forever, daemon=True)
        self.worker.start()
        self.addCleanup(self.http.server_close)
        self.addCleanup(self.http.shutdown)
        self.data_patch = patch.object(server, 'DATA', root / 'fake-students.json')
        self.data_patch.start()
        self.addCleanup(self.data_patch.stop)

    def request(self, method, path, *, local=False, body=None, cookie=None, origin=None, host=None, authorization=None):
        host = host or ('localhost:8765' if local else '192.0.2.1:8765')
        headers = {'Host': host}
        if body is not None:
            headers.update({'Content-Type': 'application/json', 'Origin': origin or 'http://' + host})
            body = json.dumps(body)
        if cookie:
            headers['Cookie'] = cookie
        if authorization:
            headers['Authorization'] = authorization
        client = http.client.HTTPConnection('127.0.0.1', self.http.server_port)
        try:
            client.request(method, path, body, headers)
            response = client.getresponse()
            return response.status, dict(response.getheaders()), response.read()
        finally:
            client.close()

    def test_registration_reuse_restart_and_revoke(self):
        self.assertEqual(self.request('GET', '/api/data')[0], 401)
        self.assertEqual(self.request('GET', '/pair')[0], 200)
        self.assertEqual(self.request('POST', '/api/pairing', body={})[0], 403)
        self.assertEqual(self.request('POST', '/api/pairing', local=True, body={})[0], 200)
        token = self.registry.issue()
        status, headers, _ = self.request('POST', '/api/pair', body={'token': token})
        self.assertEqual(status, 200)
        cookie = headers['Set-Cookie'].split(';')[0]
        self.assertIn('HttpOnly', headers['Set-Cookie'])
        self.assertIn('SameSite=Lax', headers['Set-Cookie'])
        self.assertEqual(self.request('POST', '/api/pair', body={'token': token})[0], 403)
        self.assertEqual(self.request('GET', '/api/data', cookie=cookie)[0], 200)
        self.assertNotIn(cookie.split('=', 1)[1], self.registry_path.read_text())
        self.http.devices = server.DeviceRegistry(self.registry_path)
        self.assertEqual(self.request('GET', '/api/data', cookie=cookie)[0], 200)
        self.assertEqual(self.request('POST', '/api/devices/revoke', body={}, cookie=cookie)[0], 403)
        self.assertEqual(self.request('POST', '/api/devices/revoke', body={}, local=True)[0], 200)
        self.assertEqual(self.request('GET', '/api/data', cookie=cookie)[0], 401)

    def test_expiration_and_cross_origin_rejection(self):
        token = self.registry.issue()
        self.assertEqual(self.request('POST', '/api/pair', body={'token': token}, origin='http://other.test')[0], 403)
        with patch.object(server.time, 'monotonic', return_value=time.monotonic() + server.PAIR_TTL + 1):
            self.assertEqual(self.request('POST', '/api/pair', body={'token': token})[0], 403)
        token = self.registry.issue()
        self.registry.issue()
        self.assertEqual(self.request('POST', '/api/pair', body={'token': token})[0], 403)

    def test_stable_hostname_and_ip_qr_refresh(self):
        self.http.local_hostname = 'school-mac.local'
        with patch.object(server, 'lan_ip', return_value='192.0.2.1'):
            server.refresh_lan_address(self.http)
            status, _, raw = self.request('GET', '/api/connect', local=True)
            self.assertEqual(status, 200)
            self.assertEqual(json.loads(raw)['url'], 'http://192.0.2.1:8765/')
            status, headers, _ = self.request('POST', '/api/pairing', local=True, body={})
            self.assertEqual(status, 200)
            self.assertEqual(headers['X-Gugudan-Connect-URL'], 'http://192.0.2.1:8765/')
            status, headers, _ = self.request('POST', '/api/pairing', local=True, body={'address': 'hostname'})
            self.assertEqual(status, 200)
            self.assertEqual(headers['X-Gugudan-Connect-URL'], 'http://school-mac.local:8765/')
            token = self.registry.issue()
            status, headers, _ = self.request('POST', '/api/pair', host='school-mac.local:8765', body={'token': token})
            self.assertEqual(status, 200)
            cookie = headers['Set-Cookie'].split(';')[0]
        with patch.object(server, 'lan_ip', return_value='192.0.2.2'):
            status, headers, _ = self.request('POST', '/api/pairing', local=True, body={'address': 'ip'})
            self.assertEqual(status, 200)
            self.assertEqual(headers['X-Gugudan-Connect-URL'], 'http://192.0.2.2:8765/')
            self.assertEqual(self.request('GET', '/api/data', host='school-mac.local:8765', cookie=cookie)[0], 200)
            self.assertEqual(self.request('GET', '/api/data', host='192.0.2.1:8765', cookie=cookie)[0], 403)
            self.assertEqual(self.request('GET', '/api/data', host='192.0.2.2:8765')[0], 401)
            self.assertEqual(self.request('GET', '/api/data', host='untrusted.test:8765', cookie=cookie)[0], 403)
        with patch.object(server, 'lan_ip', return_value=None):
            status, _, raw = self.request('GET', '/api/connect', local=True)
            self.assertEqual(status, 200)
            self.assertIsNone(json.loads(raw)['ipUrl'])
            self.assertEqual(json.loads(raw)['url'], 'http://school-mac.local:8765/')
            status, headers, _ = self.request('POST', '/api/pairing', local=True, body={})
            self.assertEqual(status, 200)
            self.assertEqual(headers['X-Gugudan-Connect-URL'], 'http://school-mac.local:8765/')

    def test_install_assets_and_registration_guidance(self):
        status, _, raw = self.request('GET', '/')
        self.assertEqual(status, 200)
        self.assertIn('기기 등록이 필요합니다'.encode(), raw)
        status, headers, _ = self.request('GET', '/api/data')
        self.assertEqual(status, 401)
        self.assertNotIn('WWW-Authenticate', headers)
        status, headers, raw = self.request('GET', '/assets/app.webmanifest')
        self.assertEqual(status, 200)
        self.assertEqual(headers['Content-Type'], 'application/manifest+json')
        self.assertEqual(json.loads(raw)['display'], 'standalone')
        self.assertEqual(self.request('GET', '/assets/rewards/app-icon-192.png')[0], 200)
        self.assertEqual(self.request('GET', '/assets/rewards/star.png')[0], 401)
        self.assertEqual(self.request('GET', '/assets/app.webmanifest', host='untrusted.test:8765')[0], 403)
        status, headers, _ = self.request('GET', '/legacy-login')
        self.assertEqual(status, 401)
        self.assertIn('WWW-Authenticate', headers)
        credentials = 'Basic ' + base64.b64encode(b'teacher:test-only-password').decode()
        status, headers, _ = self.request('GET', '/legacy-login', authorization=credentials)
        self.assertEqual(status, 303)
        self.assertEqual(headers['Location'], '/')
        self.assertEqual(self.request('GET', '/api/data', authorization=credentials)[0], 200)


if __name__ == '__main__':
    unittest.main()
