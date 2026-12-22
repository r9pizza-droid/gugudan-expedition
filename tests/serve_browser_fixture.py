"""Disposable browser-test server. Never uses the classroom data directory."""
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import server
from web_release import web_version

root, data_dir, port = sys.argv[1:]
server.configure_web_root(root)
server.configure_data_dir(data_dir)
if not server.DATA.exists():
    record = {'passed': list(range(1, 8)), 'wrong': {'2,1': 2}, 'finalWrong': {}, 'crown': False}
    server.DATA.write_text(json.dumps({'students': {'가상 학생 A': record, '가상 학생 B': {'passed': [], 'wrong': {}, 'finalWrong': {}, 'crown': False}}, 'active': '가상 학생 A'}))
server.Handler.local = lambda self: True
server.Handler.log_message = lambda *args: None
http = server.HTTPServer(('127.0.0.1', int(port)), server.Handler)
http.web_root = server.WEB_ROOT
http.web_version = web_version(http.web_root)
http.hosts = {f'127.0.0.1:{http.server_port}'}
http.lan_url = f'http://127.0.0.1:{http.server_port}/'
http.devices = server.DeviceRegistry(server.DEVICES)
http.record = server.password_record('browser-fixture-only')
print(http.lan_url, flush=True)
try:
    http.serve_forever()
except KeyboardInterrupt:
    pass
finally:
    http.server_close()
