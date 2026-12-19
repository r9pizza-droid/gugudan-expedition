"""Authenticated Vercel API backed by Supabase, without local student files."""
import io
import json
import os
import re
from http.server import BaseHTTPRequestHandler
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlencode, urlsplit
from urllib.request import Request, urlopen
from uuid import UUID

from server import DEFAULT, MergeConflict, merge_document, public_data, valid
import qrcode
from qrcode.image.svg import SvgPathImage


class AuthenticationError(Exception):
    pass


def configuration():
    url = os.environ.get('SUPABASE_URL', '').rstrip('/')
    public_key = os.environ.get('SUPABASE_PUBLISHABLE_KEY', '')
    secret_key = os.environ.get('SUPABASE_SECRET_KEY', '')
    if not url.startswith('https://') or not public_key or not secret_key:
        raise RuntimeError('Cloud configuration missing')
    return url, public_key, secret_key


def request_json(url, method='GET', headers=None, body=None):
    data = None if body is None else json.dumps(body, ensure_ascii=False).encode()
    request = Request(url, data=data, headers={'Content-Type': 'application/json', **(headers or {})}, method=method)
    with urlopen(request, timeout=15) as response:
        return json.loads(response.read())


def authenticate(authorization):
    if not authorization or not authorization.startswith('Bearer '):
        raise AuthenticationError()
    url, public_key, _ = configuration()
    try:
        user = request_json(url + '/auth/v1/user', headers={
            'apikey': public_key, 'Authorization': authorization
        })
        return str(UUID(user['id']))
    except HTTPError as error:
        if error.code in (400, 401, 403):
            raise AuthenticationError() from error
        raise
    except (ValueError, KeyError, TypeError) as error:
        raise AuthenticationError() from error


class CloudRecords:
    def __init__(self, owner):
        self.owner = owner
        url, _, key = configuration()
        self.endpoint = url + '/rest/v1/gugudan_state'
        self.headers = {'apikey': key}
        if key.startswith('eyJ'):  # Legacy service-role JWT
            self.headers['Authorization'] = 'Bearer ' + key

    def query(self, **filters):
        return self.endpoint + '?' + urlencode({'owner': 'eq.' + self.owner, **filters})

    def read(self):
        rows = request_json(self.query(select='version,document'), headers=self.headers)
        if not rows:
            request_json(self.endpoint + '?on_conflict=owner', 'POST',
                         {**self.headers, 'Prefer': 'resolution=ignore-duplicates,return=representation'},
                         {'owner': self.owner, 'version': 0, 'document': DEFAULT})
            rows = request_json(self.query(select='version,document'), headers=self.headers)
        if len(rows) != 1 or not valid(rows[0]['document']):
            raise RuntimeError('Invalid cloud record')
        return rows[0]

    def commit(self, payload):
        # Compare-and-swap prevents concurrent requests from replacing one another's changes.
        for _ in range(8):
            row = self.read()
            document = row['document']
            updated = merge_document(payload, document)
            if updated is document:
                return row
            result = request_json(
                self.query(version='eq.' + str(row['version'])), 'PATCH',
                {**self.headers, 'Prefer': 'return=representation'},
                {'version': row['version'] + 1, 'document': updated}
            )
            if result:
                return result[0]
        raise MergeConflict('다른 기기의 저장과 충돌했습니다. 다시 시도해 주세요.')


class handler(BaseHTTPRequestHandler):
    def reply(self, code, document, content_type='application/json'):
        raw = document if isinstance(document, bytes) else json.dumps(document, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header('Content-Type', content_type)
        self.send_header('Cache-Control', 'private, no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Content-Length', str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def route(self):
        parsed = urlsplit(self.path)
        paths = {'/api/data': 'data', '/api/changes': 'changes',
                 '/api/connect': 'connect', '/connect.svg': 'qr'}
        return paths.get(parsed.path, parse_qs(parsed.query).get('route', [''])[0])

    def app_url(self):
        configured = os.environ.get('GUGUDAN_APP_URL', '')
        if configured.startswith('https://'):
            return configured.rstrip('/') + '/'
        host = self.headers.get('Host', '')
        if not re.fullmatch(r'[a-zA-Z0-9.-]+(?::[0-9]+)?', host):
            raise ValueError('Invalid host')
        return 'https://' + host + '/'

    def serve(self):
        try:
            owner = authenticate(self.headers.get('Authorization'))
            route = self.route()
            if self.command == 'GET':
                if route == 'data':
                    row = CloudRecords(owner).read()
                    return self.reply(200, {'data': public_data(row['document']), 'revision': str(row['version'])})
                if route == 'connect':
                    return self.reply(200, {'url': self.app_url(), 'canChangePassword': False})
                if route == 'qr':
                    output = io.BytesIO()
                    qrcode.make(self.app_url(), image_factory=SvgPathImage).save(output)
                    return self.reply(200, output.getvalue(), 'image/svg+xml')
            if self.command == 'POST' and route == 'changes':
                origin = self.headers.get('Origin')
                host = self.headers.get('Host')
                if origin and origin != 'https://' + host:
                    return self.reply(403, {})
                if self.headers.get('Content-Type', '').split(';')[0] != 'application/json':
                    return self.reply(400, {})
                length = int(self.headers.get('Content-Length', '0'))
                if not 0 < length <= 10_000_000:
                    return self.reply(400, {})
                row = CloudRecords(owner).commit(json.loads(self.rfile.read(length)))
                return self.reply(200, {'ok': True, 'data': public_data(row['document']), 'revision': str(row['version'])})
            return self.reply(404, {})
        except AuthenticationError:
            return self.reply(401, {'error': '로그인이 필요합니다.'})
        except MergeConflict:
            return self.reply(409, {'conflict': True})
        except (ValueError, KeyError, TypeError):
            return self.reply(400, {'error': '잘못된 요청입니다.'})
        except Exception:
            return self.reply(503, {'error': '저장 서버 연결을 확인해 주세요.'})

    def do_GET(self):
        self.serve()

    def do_POST(self):
        self.serve()
