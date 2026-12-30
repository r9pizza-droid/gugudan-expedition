from http.server import HTTPServer, BaseHTTPRequestHandler
from pathlib import Path
import json, os, re, tempfile, webbrowser, threading, socket, secrets, hmac, base64, hashlib, getpass, mimetypes
from urllib.parse import urlsplit
import sys
import subprocess
import time
import io
from http.cookies import SimpleCookie, CookieError
from datetime import datetime
from copy import deepcopy
from web_release import allowed_web_file, web_version
sys.path.insert(0,str(Path(__file__).resolve().parent / "vendor"))
import qrcode
from qrcode.image.svg import SvgPathImage
ROOT=Path(__file__).resolve().parent
WEB_ROOT=Path(os.environ.get('GUGUDAN_WEB_ROOT', str(ROOT/'dist'))).expanduser().resolve()
def configure_web_root(path):
    global WEB_ROOT
    WEB_ROOT=Path(path).resolve()

def configure_data_dir(path):
    global DATA,BACKUP,AUTH,DEVICES
    path=Path(path).expanduser().resolve()
    DATA=path/'gugudan_data.json'
    BACKUP=path/'gugudan_data.previous.json'
    AUTH=path/'gugudan_auth.json'
    DEVICES=path/'gugudan_auth_devices.json'

configure_data_dir(ROOT if not getattr(sys,'frozen',False) else Path.home()/'.gugudan-expedition')
PAIR_TTL=120
DEVICE_TTL=365*24*60*60
DEVICE_COOKIE='gugudan_device'
PUBLIC_APP_ASSETS={'/assets/app.webmanifest', '/assets/rewards/app-icon-192.png', '/assets/rewards/app-icon-512.png'}
DEFAULT={'students':{'학생 1':{'passed':[],'wrong':{},'finalWrong':{},'crown':False,'outfitId':'default'}},'active':'학생 1'}
def counts(v):
    return isinstance(v,dict) and all(re.fullmatch(r'[2-9],[1-9]',k) and type(n) is int and 0<n<=9007199254740991 for k,n in v.items())
def valid_practice(p):
    if not isinstance(p,dict) or not isinstance(p.get('days'),dict) or not isinstance(p.get('items'),dict): return False
    def nonneg(x): return type(x) is int and 0<=x<=9007199254740991
    return all(re.fullmatch(r'(9|1[0-9]|2[0-5])',k) and isinstance(v,dict) and nonneg(v.get('attempts')) and nonneg(v.get('best')) and v['best']<=100 for k,v in p['days'].items()) and all(re.fullmatch(r'[2-9],[1-9]',k) and isinstance(v,dict) and all(nonneg(v.get(f)) for f in ('wrong','streak','correct')) for k,v in p['items'].items())
def valid(v):
    if not isinstance(v,dict) or not isinstance(v.get('students'),dict) or not isinstance(v.get('active'),str) or v['active'] not in v['students']: return False
    for s in v['students'].values():
        if not isinstance(s,dict): return False
        if 'practice' in s and not valid_practice(s['practice']): return False
        if 'outfitId' in s and s['outfitId'] not in ('default','school'): return False
        p=s.get('passed')
        if not isinstance(p,list) or not all(type(d) is int and 1<=d<=23 for d in p) or len(set(p))!=len(p) or not counts(s.get('wrong')) or not counts(s.get('finalWrong',{})) or type(s.get('crown')) is not bool or ('character' in s and s['character'] not in ('boy','girl')): return False
    return True
def atomic(path,raw):
    fd,tmp=tempfile.mkstemp(dir=path.parent)
    try:
        with os.fdopen(fd,'wb') as f: f.write(raw); f.flush(); os.fsync(f.fileno())
        os.replace(tmp,path)
    finally:
        if os.path.exists(tmp): os.unlink(tmp)
# Merge changes relative to the exact client snapshot. A selection on another device
# must never invalidate a completed test. Destructive overlapping edits are rejected.
MISSING=object()
class MergeConflict(Exception): pass
def merge(base,desired,current,path=()):
    if desired==base: return current
    if path==('active',): return desired
    if len(path)==3 and path[:1]==('students',) and path[-1]=='passed' and all(isinstance(x,list) for x in (base,desired,current)):
        return sorted((set(current)-(set(base)-set(desired))) | (set(desired)-set(base)))
    if len(path)>=4 and path[0]=='students':
        counter=(path[2] in ('wrong','finalWrong') and len(path)==4) or (path[2]=='practice' and len(path)==6 and path[-1] in ('attempts','wrong','correct')) or (path[2]=='timings' and len(path)==5 and path[-1]=='count') or (path[2]=='timeAttack' and len(path)==5 and path[-1]=='attempts')
        if counter and type(desired) is int and (base is MISSING or type(base) is int) and (current is MISSING or type(current) is int):
            b=0 if base is MISSING else base
            c=0 if current is MISSING else current
            if desired>b:
                if current is MISSING and base is not MISSING: raise MergeConflict('삭제된 기록')
                return c+desired-b
        if path[-1]=='best' and all(type(x) is int for x in (base,desired,current)) and desired>=base: return max(desired,current)
        if path[2]=='timeAttack' and len(path)==5 and path[-1] in ('bestCorrect','bestCombo','bestAccuracy') and all(type(x) is int for x in (base,desired,current)): return max(desired,current)
        if path[2]=='timeAttack' and len(path)==5 and path[-1]=='bestMs' and all(type(x) is int for x in (base,desired,current)):
            if current==0: return desired
            if desired==0: return current
            return min(desired,current)
        if path[2]=='timings' and len(path)==5 and path[-1]=='bestMs' and all(type(x) is int for x in (base,desired,current)): return min(desired,current)
        if path[2]=='timings' and len(path)==5 and path[-1]=='lastMs': return desired
    if isinstance(desired,dict) and isinstance(current,dict) and (isinstance(base,dict) or base is MISSING):
        if base is MISSING and len(path)==2 and path[0]=='students': raise MergeConflict('동일한 학생 이름')
        b={} if base is MISSING else base
        out={}
        for k in dict.fromkeys([*current,*desired,*b]):
            v=merge(b.get(k,MISSING),desired.get(k,MISSING),current.get(k,MISSING),path+(k,))
            if v is not MISSING: out[k]=v
        return out
    if current==base or current==desired: return desired
    raise MergeConflict('동일한 기록이 다른 기기에서 수정됨')
def public_data(v): return {k:x for k,x in v.items() if k!='_applied'}
def merge_document(payload,doc):
    """Validate and merge one idempotent save against a supplied snapshot."""
    if not isinstance(payload,dict) or not re.fullmatch(r'[a-f0-9]{32}',str(payload.get('id',''))): raise ValueError('Invalid save ID')
    base,desired=payload.get('base'),payload.get('data')
    if not valid(base) or not valid(desired) or '_applied' in base or '_applied' in desired: raise ValueError('Invalid save')
    ids=doc.get('_applied',[])
    if not isinstance(ids,list): raise ValueError('Invalid receipt history')
    if payload['id'] in ids: return doc
    current=public_data(doc)
    updated=merge(base,desired,current)
    if updated.get('active') not in updated.get('students',{}):
        updated['active']=next(iter(updated.get('students',{})),'')
    if not valid(updated): raise MergeConflict('저장된 학생 정보 변경')
    updated['_applied']=(ids+[payload['id']])[-4096:]
    return updated

def commit_changes(payload):
    old=read_data();doc=json.loads(old)
    updated=merge_document(payload,doc)
    if updated is doc: return old
    # One pre-change snapshot per day, plus the previous committed version.
    if public_data(updated)!=public_data(doc):
        folder=DATA.parent/'backups';folder.mkdir(exist_ok=True)
        daily=folder/('gugudan_data.'+datetime.now().strftime('%Y-%m-%d')+'.json')
        if not daily.exists(): atomic(daily,old)
        atomic(BACKUP,old)
    raw=json.dumps(updated,ensure_ascii=False,indent=2).encode()
    atomic(DATA,raw)
    return raw
def password_record(password):
    salt=secrets.token_bytes(16)
    return {'salt':salt.hex(),'hash':hashlib.pbkdf2_hmac('sha256',password.encode(),salt,300000).hex()}
def check_password(password,record):
    return hmac.compare_digest(hashlib.pbkdf2_hmac('sha256',password.encode(),bytes.fromhex(record['salt']),300000).hex(),record['hash'])
def store_password(password):
    record=password_record(password)
    atomic(AUTH,json.dumps(record).encode())
    return record
def read_data():
    if not DATA.exists(): atomic(DATA,json.dumps(DEFAULT,ensure_ascii=False,indent=2).encode())
    raw=DATA.read_bytes(); v=json.loads(raw)
    if not valid(v): raise ValueError('Invalid data file')
    return raw
def token_digest(token):
    return hashlib.sha256(token.encode()).hexdigest()

class DeviceRegistry:
    def __init__(self, path):
        self.path=path
        self.devices=json.loads(path.read_text()) if path.exists() else {}
        self.pending=None

    def active(self):
        return {key:expiry for key,expiry in self.devices.items() if expiry>time.time()}

    def issue(self):
        token=secrets.token_urlsafe(32)
        self.pending=(token_digest(token),time.monotonic()+PAIR_TTL)
        return token

    def redeem(self, token):
        if not isinstance(token,str) or not re.fullmatch(r'[A-Za-z0-9_-]{43}',token) or not self.pending:
            return None
        digest,expiry=self.pending
        if expiry<=time.monotonic() or not hmac.compare_digest(digest,token_digest(token)):
            return None
        device=secrets.token_urlsafe(32)
        updated={**self.active(),token_digest(device):int(time.time())+DEVICE_TTL}
        atomic(self.path,json.dumps(updated).encode())
        self.devices=updated
        self.pending=None
        return device

    def authorized(self, token):
        return bool(token and re.fullmatch(r'[A-Za-z0-9_-]{43}',token) and self.devices.get(token_digest(token),0)>time.time())

    def revoke(self):
        atomic(self.path,b'{}')
        self.devices={}
        self.pending=None

class Handler(BaseHTTPRequestHandler):
    def reply(self,status,raw,typ='application/json',cookie=None,headers=None):
        self.send_response(status); self.send_header('Content-Type',typ); self.send_header('Cache-Control',(headers or {}).get('Cache-Control','no-store'))
        if status!=304: self.send_header('Content-Length',str(len(raw)))
        self.send_header('Referrer-Policy','no-referrer')
        if cookie: self.send_header('Set-Cookie',cookie)
        for name,value in (headers or {}).items():
            if name.lower()!='cache-control': self.send_header(name,value)
        self.end_headers(); self.wfile.write(raw)
    def allowed(self):
        host=self.headers.get('Host','').lower()
        if hasattr(self.server,'local_hostname') and (host not in self.server.hosts or host==urlsplit(getattr(self.server,'ip_url','')).netloc):
            refresh_lan_address(self.server)
        return host in self.server.hosts
    def local(self):
        return self.client_address[0]=='127.0.0.1' and self.headers.get('Host') in ('127.0.0.1:8765','localhost:8765')
    def authenticated(self):
        if self.local(): return True
        try:
            cookie=SimpleCookie(self.headers.get('Cookie',''))
            device=cookie.get(DEVICE_COOKIE)
            if device and self.server.devices.authorized(device.value): return True
        except CookieError: pass
        try:
            scheme,encoded=self.headers.get('Authorization','').split(' ',1)
            user,password=base64.b64decode(encoded,validate=True).decode().split(':',1)
            if scheme.lower()=='basic' and user=='teacher' and check_password(password,self.server.record): return True
        except (ValueError,UnicodeError): pass
        return False
    def auth(self,challenge=False):
        if not self.allowed(): self.reply(403,b'{}'); return False
        if self.authenticated(): return True
        if challenge:
            self.send_response(401); self.send_header('WWW-Authenticate','Basic realm="Gugudan Teacher"'); self.send_header('Cache-Control','no-store'); self.send_header('Content-Length','0'); self.end_headers()
        else: self.reply(401,b'{"registrationRequired":true}')
        return False
    def revision(self,raw): return hashlib.sha256(raw).hexdigest()

    def do_GET(self):
        path=urlsplit(self.path).path
        web_root=getattr(self.server,'web_root',WEB_ROOT)
        bundled=web_root==ROOT/'dist'
        if path=='/pair':
            if not self.allowed(): return self.reply(403,b'{}')
            page=web_root/'pair.html'
            if bundled and not page.is_file(): page=ROOT/'pair.html'
            if not page.is_file(): return self.reply(404,b'{}')
            return self.reply(200,page.read_bytes(),'text/html; charset=utf-8')
        if path=='/legacy-login':
            if not self.auth(challenge=True): return
            self.send_response(303); self.send_header('Location','/'); self.send_header('Cache-Control','no-store'); self.send_header('Content-Length','0'); self.end_headers(); return
        if path in ('/','/index.html'):
            if not self.allowed(): return self.reply(403,b'{}')
            if not self.authenticated():
                page=web_root/'assets'/'reconnect.html'
                if bundled and not (web_root/'index.html').is_file(): page=ROOT/'public-app'/'assets'/'reconnect.html'
                if not page.is_file(): return self.reply(404,b'{}')
                return self.reply(200,page.read_bytes(),'text/html; charset=utf-8')
        elif path in PUBLIC_APP_ASSETS:
            if not self.allowed(): return self.reply(403,b'{}')
        elif not self.auth(): return
        try:
            if path in ('/','/index.html'):
                page=web_root/'index.html'
                if bundled and not page.is_file(): page=ROOT/'gugudan.html'
                if not page.is_file(): return self.reply(404,b'{}')
                return self.reply(200,page.read_bytes(),'text/html; charset=utf-8')
            if path.startswith('/assets/'):
                if not allowed_web_file(path.lstrip('/')): return self.reply(404,b'{}')
                legacy=bundled and not (web_root/'index.html').is_file()
                assets=(ROOT/'assets' if legacy else web_root/'assets').resolve()
                target=(assets/path.removeprefix('/assets/')).resolve()
                if assets not in target.parents or not target.is_file():
                    if not legacy or path not in PUBLIC_APP_ASSETS: return self.reply(404,b'{}')
                    target=ROOT/'public-app'/path.lstrip('/')
                    if not target.is_file(): return self.reply(404,b'{}')
                if not legacy:
                    resolved_path='assets/'+target.relative_to(assets).as_posix()
                    if not allowed_web_file(resolved_path) or (path in PUBLIC_APP_ASSETS and resolved_path!=path.lstrip('/')):
                        return self.reply(404,b'{}')
                typ='application/manifest+json' if target.suffix=='.webmanifest' else mimetypes.guess_type(target.name)[0] or 'application/octet-stream'
                raw=target.read_bytes()
                etag='"'+hashlib.sha256(raw).hexdigest()+'"'
                headers={'Cache-Control':'private, no-cache', 'ETag':etag, 'Vary':'Cookie, Authorization'}
                if etag in self.headers.get('If-None-Match','').split(', '):
                    return self.reply(304,b'',typ,headers=headers)
                return self.reply(200,raw,typ,headers=headers)
            if path=='/api/version':
                if not hasattr(self.server,'web_version'):
                    self.server.web_version=web_version(web_root)
                return self.reply(200,json.dumps({'version':self.server.web_version}).encode())
            if path=='/api/data':
                raw=read_data(); return self.reply(200,json.dumps({'data':public_data(json.loads(raw)),'revision':self.revision(raw)}).encode())
            if path=='/api/connect':
                if hasattr(self.server,'local_hostname'): refresh_lan_address(self.server)
                return self.reply(200,json.dumps({'url':self.server.lan_url,'hostnameUrl':getattr(self.server,'hostname_url',None),'ipUrl':getattr(self.server,'ip_url',self.server.lan_url),'canChangePassword':self.local(),'canPair':self.local(),'registeredDevices':len(self.server.devices.active()) if self.local() else None}).encode())
            if path=='/connect.svg':
                if hasattr(self.server,'local_hostname'): refresh_lan_address(self.server)
                out=io.BytesIO(); qrcode.make(self.server.lan_url,image_factory=SvgPathImage).save(out); return self.reply(200,out.getvalue(),'image/svg+xml')
            self.reply(404,b'{}')
        except Exception as e: print(e); self.reply(500,b'{}')
    def pairing_request(self):
        if not self.allowed() or self.headers.get('Origin')!='http://'+self.headers.get('Host','') or self.headers.get('Content-Type')!='application/json':
            return self.reply(403,b'{}')
        if self.path!='/api/pair' and not self.local(): return self.reply(403,b'{}')
        try:
            size=int(self.headers.get('Content-Length','0'))
            if not 0<size<=1024: return self.reply(400,b'{}')
            payload=json.loads(self.rfile.read(size))
            if not isinstance(payload,dict): return self.reply(400,b'{}')
            if self.path=='/api/pair':
                device=self.server.devices.redeem(payload.get('token'))
                if not device: return self.reply(403,b'{}')
                cookie=f'{DEVICE_COOKIE}={device}; Max-Age={DEVICE_TTL}; Path=/; HttpOnly; SameSite=Lax'
                return self.reply(200,b'{"ok":true}',cookie=cookie)
            if self.path=='/api/devices/revoke':
                self.server.devices.revoke()
                return self.reply(200,b'{"ok":true}')
            address=payload.get('address','ip')
            if address not in ('hostname','ip'): return self.reply(400,b'{}')
            if hasattr(self.server,'local_hostname'): refresh_lan_address(self.server)
            url=(getattr(self.server,'ip_url',None) if address=='ip' else getattr(self.server,'hostname_url',None)) or self.server.lan_url
            token=self.server.devices.issue()
            out=io.BytesIO()
            qrcode.make(url+'pair#'+token,image_factory=SvgPathImage).save(out)
            return self.reply(200,out.getvalue(),'image/svg+xml',headers={'X-Gugudan-Connect-URL':url})
        except (ValueError,TypeError): return self.reply(400,b'{}')
        except OSError: return self.reply(500,b'{}')

    def do_POST(self):
        if self.path in ('/api/pair','/api/pairing','/api/devices/revoke'):
            return self.pairing_request()
        if not self.auth(): return
        if self.headers.get('Origin') not in (None,'http://'+self.headers.get('Host','')) or self.headers.get('Content-Type')!='application/json' or self.path not in ('/api/data','/api/password','/api/changes'): return self.reply(403,b'{}')
        try:
            n=int(self.headers.get('Content-Length','0'))
            if not 0<n<=10_000_000: return self.reply(400,b'{}')
            v=json.loads(self.rfile.read(n))
            if self.path=='/api/password':
                if not self.local() or self.headers.get('Origin')!='http://'+self.headers.get('Host',''): return self.reply(403,b'{}')
                password=v.get('password') if isinstance(v,dict) else None
                if not isinstance(password,str) or not re.fullmatch(r'(?:[0-9]{4}|[!-~]{8,64})',password): return self.reply(400,b'{}')
                self.server.record=store_password(password)
                return self.reply(200,b'{"ok":true}')
            if self.path=='/api/changes':
                try: raw=commit_changes(v)
                except MergeConflict: return self.reply(409,b'{"conflict":true}')
                except ValueError: return self.reply(400,b'{}')
                return self.reply(200,json.dumps({'ok':True,'data':public_data(json.loads(raw)),'revision':self.revision(raw)}).encode())
            # Prevent old cached tabs from overwriting V27 data.
            return self.reply(409,b'{"upgrade":true}')
        except Exception as e: print(e); self.reply(500,b'{}')
def lan_ip():
    try:
        with socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as sock:
            sock.connect(('192.0.2.1',80)); return sock.getsockname()[0]
    except OSError: return None
def local_hostname():
    if sys.platform!='darwin': return None
    try:
        name=subprocess.run(['/usr/sbin/scutil','--get','LocalHostName'],capture_output=True,text=True,timeout=2,check=True).stdout.strip()
        if re.fullmatch(r'[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?',name): return name.lower()+'.local'
    except (OSError,subprocess.SubprocessError): pass
    return None

def refresh_lan_address(server):
    # Trust only the actual local address and the Mac's configured Bonjour name.
    ip=lan_ip()
    hostname=server.local_hostname
    server.hosts={f'{host}:8765' for host in ('127.0.0.1','localhost',ip,hostname) if host}
    server.ip_url=f'http://{ip}:8765/' if ip else None
    server.hostname_url=f'http://{hostname}:8765/' if hostname else None
    server.lan_url=server.ip_url or server.hostname_url or 'http://127.0.0.1:8765/'

def create_server():
    server=HTTPServer(('0.0.0.0',8765),Handler)
    server.web_root=WEB_ROOT
    server.web_version=web_version(WEB_ROOT)
    server.local_hostname=local_hostname()
    refresh_lan_address(server)
    try:
        DATA.parent.mkdir(parents=True,exist_ok=True)
        server.devices=DeviceRegistry(DEVICES)
        if AUTH.exists():
            server.record=json.loads(AUTH.read_text())
            message='기존 비밀번호 유지 (컴퓨터 웹앱에서 변경 가능)'
        else:
            password=secrets.token_urlsafe(12)
            server.record=store_password(password)
            message=f'최초 비밀번호: {password} (컴퓨터 웹앱에서 변경 가능)'
        return server,message
    except Exception:
        server.server_close()
        raise

if __name__=='__main__':
    server,message=create_server()
    print(f'구구단 원정대 V37\n아이폰 주소: {server.lan_url}\n컴퓨터의 기기 연결 메뉴에서 QR코드를 발급하세요.\n기존 비밀번호 접속 사용자 이름: teacher\n{message}\n신뢰할 수 있는 학교 내부망에서만 사용하세요. 종료: Ctrl+C',flush=True)
    if not os.environ.get('GUGUDAN_NO_BROWSER'): threading.Timer(.3,lambda:webbrowser.open('http://127.0.0.1:8765/')).start()
    try: server.serve_forever()
    except KeyboardInterrupt: pass
    finally: server.server_close()
