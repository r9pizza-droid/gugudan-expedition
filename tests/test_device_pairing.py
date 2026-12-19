import http.client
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

    def request(self, method, path, *, local=False, body=None, cookie=None, origin=None):
        host = 'localhost:8765' if local else '192.0.2.1:8765'
        headers = {'Host': host}
        if body is not None:
            headers.update({'Content-Type': 'application/json', 'Origin': origin or 'http://' + host})
            body = json.dumps(body)
        if cookie:
            headers['Cookie'] = cookie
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


if __name__ == '__main__':
    unittest.main()
