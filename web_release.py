"""Validation and startup selection of immutable desktop web releases."""
import hashlib
import json
import os
from pathlib import Path
import re
import tempfile
from html.parser import HTMLParser
from urllib.parse import urlsplit

SCHEMA = 1
STATE_FILE = 'web-deployment.json'
RUNTIME_DIRS = {'maps', 'checkpoints', 'characters', 'rewards', 'ui', 'sounds', 'signs', 'countdown'}
ASSET_TYPES = {'.png', '.webp', '.wav', '.mp3', '.ogg'}
ASSET_JSON = {'checkpoint_coordinates.json', 'outfits.json', 'sprite_manifest.json',
              'idle_manifest.json', 'uniform_frame_coordinates.json'}
TOP_ASSETS = {'app.webmanifest', 'asset_manifest.json', 'sign_layout.json', 'reconnect.html', 'Galmuri-OFL.txt'}
REQUIRED_FILES = {'index.html', 'pair.html', 'assets/reconnect.html', 'assets/app.webmanifest',
                  'assets/asset_manifest.json', 'assets/maps/checkpoint_coordinates.json',
                  'assets/characters/outfits.json', 'assets/rewards/app-icon-192.png',
                  'assets/rewards/app-icon-512.png'}


def is_id(value):
    return isinstance(value, str) and re.fullmatch(r'[0-9a-f]{64}', value) is not None


def allowed_web_file(relative):
    """Allow compiled files and known game assets, never arbitrary project files."""
    parts = relative.split('/')
    if any(not part or part.startswith('.') or '\\' in part or ':' in part or '\0' in part for part in parts):
        return False
    if any(part.lower() in {'data', 'backups', 'vendor', 'src', 'node_modules'} or
           part.lower().startswith(('gugudan_data', 'gugudan_auth', 'gugudan_backup', 'data-location', 'password', 'credentials'))
           for part in parts):
        return False
    if relative in {'index.html', 'pair.html'}:
        return True
    if parts[0] != 'assets' or len(parts) < 2:
        return False
    name = parts[-1]
    if len(parts) == 2:
        return name in TOP_ASSETS or bool(re.fullmatch(r'[A-Za-z0-9_.-]+-[A-Za-z0-9_-]{8,}\.(?:js|css|woff2|png|webp)', name))
    return parts[1] in RUNTIME_DIRS and (Path(name).suffix.lower() in ASSET_TYPES or name in ASSET_JSON)


def sha256_file(path):
    digest = hashlib.sha256()
    with path.open('rb') as source:
        for block in iter(lambda: source.read(1024 * 1024), b''):
            digest.update(block)
    return digest.hexdigest()


def hash_document(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(',', ':'),
                                     ensure_ascii=False).encode()).hexdigest()


def write_json_atomic(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, temporary = tempfile.mkstemp(prefix='.' + path.name + '-', dir=path.parent)
    try:
        with os.fdopen(fd, 'w', encoding='utf-8') as output:
            json.dump(value, output, ensure_ascii=False, sort_keys=True, indent=2)
            output.flush()
            os.fsync(output.fileno())
        os.replace(temporary, path)
        if os.name == 'posix':
            directory = os.open(path.parent, os.O_RDONLY)
            try:
                os.fsync(directory)
            finally:
                os.close(directory)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)


def read_json(path):
    return json.loads(path.read_text(encoding='utf-8'))


class EntryLinks(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links = []

    def handle_starttag(self, tag, attributes):
        attributes = dict(attributes)
        if tag == 'script' and attributes.get('src'):
            self.links.append(attributes['src'])
        elif tag == 'link' and attributes.get('rel') in {'stylesheet', 'manifest', 'icon', 'apple-touch-icon', 'modulepreload'}:
            self.links.append(attributes.get('href', ''))


def inspect_web_tree(root):
    """Reject incomplete builds, unexpected files, and symlinks before activation."""
    if not root.is_dir() or root.is_symlink():
        raise ValueError('웹 리소스 디렉터리가 없거나 올바르지 않습니다.')
    files = {}
    for directory, subdirs, names in os.walk(root):
        folder = Path(directory)
        for name in subdirs:
            if name.startswith('.') or (folder / name).is_symlink():
                raise ValueError('웹 리소스에 허용되지 않은 디렉터리가 있습니다.')
        for name in names:
            path = folder / name
            relative = path.relative_to(root).as_posix()
            if path.is_symlink() or not path.is_file() or not allowed_web_file(relative):
                raise ValueError('웹 리소스에 허용되지 않은 파일이 있습니다.')
            files[relative] = sha256_file(path)
    if not REQUIRED_FILES <= files.keys():
        raise ValueError('필수 웹 리소스가 누락되었습니다.')
    links = EntryLinks()
    links.feed((root / 'index.html').read_text(encoding='utf-8'))
    references = [urlsplit(link).path.lstrip('/') for link in links.links]
    if not any(path.endswith('.js') for path in references) or not any(path.endswith('.css') for path in references):
        raise ValueError('웹앱 진입 스크립트 또는 스타일이 누락되었습니다.')
    if any(path not in files for path in references):
        raise ValueError('웹앱 진입 파일의 참조 대상이 누락되었습니다.')
    manifest = read_json(root / 'assets' / 'app.webmanifest')
    for icon in manifest['icons']:
        if urlsplit(icon['src']).path.lstrip('/') not in files:
            raise ValueError('웹앱 아이콘이 누락되었습니다.')
    return files


def read_runtime(path):
    try:
        value = read_json(path)
        if (value.get('schema') == SCHEMA and
                all(is_id(value.get(key)) for key in ('runtime_id', 'runtime_source_id', 'bundled_web_id'))):
            return value
    except (OSError, ValueError, AttributeError):
        pass
    return None


def release_directory(profile, runtime_id, build_id):
    if not is_id(runtime_id) or not is_id(build_id):
        raise ValueError('웹 리소스 버전 ID가 올바르지 않습니다.')
    return profile / 'web-releases' / runtime_id / build_id


def validate_release(profile, runtime_id, build_id):
    release = release_directory(profile, runtime_id, build_id)
    # The profile itself may be configured by the user, but release paths may not redirect outside it.
    for path in (profile / 'web-releases', release.parent, release, release / 'web', release / 'release.json'):
        if path.is_symlink():
            raise ValueError('웹 리소스의 외부 경로 참조를 사용할 수 없습니다.')
    info = read_json(release / 'release.json')
    if info.get('schema') != SCHEMA or info.get('runtime_id') != runtime_id or info.get('build_id') != build_id:
        raise ValueError('웹 리소스와 서버 런타임이 호환되지 않습니다.')
    files = inspect_web_tree(release / 'web')
    if files != info.get('files') or hash_document(files) != build_id:
        raise ValueError('웹 리소스의 내용이 설치 이후 변경되었습니다.')
    return release / 'web'


def select_web_root(profile, runtime, bundled):
    if runtime:
        try:
            state = read_json(profile / STATE_FILE)
            if state.get('schema') == SCHEMA and state.get('runtime_id') == runtime['runtime_id'] and state.get('active_web'):
                return validate_release(profile, runtime['runtime_id'], state['active_web'])
        except (OSError, ValueError, KeyError, TypeError, AttributeError):
            pass
    return bundled


def web_version(root):
    """Identify the exact web assets served to classroom devices."""
    return hash_document(inspect_web_tree(root))
