"""Build the shared web source using machine-local Node dependencies and output."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import platform
import shutil
import subprocess
import sys
import tempfile
import uuid

from web_release import RUNTIME_DIRS, allowed_web_file, inspect_web_tree

ROOT = Path(__file__).resolve().parent
CACHE_ROOT = Path.home() / 'Library' / 'Caches' / 'GugudanExpedition'


def log(message):
    print(message, file=sys.stderr, flush=True)


def run(command, directory):
    subprocess.run(command, cwd=directory, check=True, stdout=sys.stderr)


def _project_cache_dir(root):
    project_id = hashlib.sha256(str(Path(root).resolve()).encode()).hexdigest()[:16]
    project_cache = CACHE_ROOT / project_id
    project_cache.mkdir(parents=True, exist_ok=True)
    return project_cache


def _load_json(path):
    try:
        return json.loads(path.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return None


def _save_json(path, payload):
    try:
        tmp = path.with_name(f'{path.name}.{os.getpid()}.tmp')
        tmp.write_text(json.dumps(payload), encoding='utf-8')
        tmp.replace(path)
    except OSError:
        pass


def _file_sha256(path):
    h = hashlib.sha256()
    with path.open('rb') as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b''):
            h.update(chunk)
    return h.hexdigest()


def _stat_signature(files, root):
    entries = []
    digest = hashlib.sha256()
    for path in sorted(files):
        rel = path.relative_to(root).as_posix()
        st = path.stat()
        entries.append((rel, path, st.st_size, st.st_mtime_ns))
        digest.update(f'{rel}\0{st.st_size}\0{st.st_mtime_ns}\n'.encode())
    return digest.hexdigest(), entries


def digest_files(files, root, hash_cache_path=None):
    cached = _load_json(hash_cache_path) if hash_cache_path else None
    if not isinstance(cached, dict):
        cached = {}
    next_cache = {}
    digest = hashlib.sha256()
    changed = False
    for path in sorted(files):
        rel = path.relative_to(root).as_posix()
        st = path.stat()
        prev = cached.get(rel)
        if (isinstance(prev, list) and len(prev) == 3
                and prev[0] == st.st_size and prev[1] == st.st_mtime_ns):
            file_hex = prev[2]
        else:
            file_hex = _file_sha256(path)
            changed = True
        next_cache[rel] = [st.st_size, st.st_mtime_ns, file_hex]
        digest.update(rel.encode())
        digest.update(b'\0')
        digest.update(bytes.fromhex(file_hex))
    if hash_cache_path and (changed or len(next_cache) != len(cached)):
        _save_json(hash_cache_path, next_cache)
    return digest.hexdigest()


def source_files(root):
    files = {root / name for name in (
        'package.json', 'package-lock.json', 'index.html', 'pair.html',
        'vite.config.js', 'assets/asset_manifest.json', 'assets/sign_layout.json', 'assets/fonts/Galmuri-OFL.txt'
    )}
    for env_name in ('.env', '.env.local', '.env.production', '.env.production.local'):
        env_file = root / env_name
        if env_file.is_file() and not env_file.is_symlink():
            files.add(env_file)
    files.update(path for path in (root / 'src').rglob('*')
                 if path.is_file() and path.suffix.lower() in {'.js', '.ts', '.css', '.json', '.html', '.svg', '.png', '.woff2'}
                 and not any(part.startswith('.') for part in path.relative_to(root).parts))
    files.update(path for path in (root / 'assets/fonts').glob('*.woff2') if path.is_file())
    for directory in RUNTIME_DIRS:
        for path in (root / 'assets' / directory).rglob('*'):
            if path.is_file() and allowed_web_file(path.relative_to(root).as_posix()):
                files.add(path)
    for path in (root / 'public-app').rglob('*'):
        if path.is_file() and allowed_web_file(path.relative_to(root / 'public-app').as_posix()):
            files.add(path)
    for path in files:
        if not path.is_file() or path.is_symlink() or root not in path.resolve().parents:
            raise RuntimeError(f'웹 소스 파일이 없거나 올바르지 않습니다: {path.relative_to(root)}')
    return files


def dependencies_ready(node, directory):
    if not (directory / 'node_modules' / 'vite').is_dir():
        return False
    check = "await import('vite'); const {transformSync}=await import('esbuild'); transformSync('let x=1')"
    return subprocess.run([node, '--input-type=module', '-e', check], cwd=directory,
                          stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode == 0


def local_dependency_cache(root):
    root = Path(root).resolve()
    node, npm = shutil.which('node'), shutil.which('npm')
    if not node or not npm:
        raise RuntimeError('Node.js와 npm을 먼저 설치하세요.')
    runtime = subprocess.check_output([node, '-p', 'JSON.stringify([process.platform,process.arch,process.version])'], text=True)
    platform_name, architecture, version = json.loads(runtime)
    if platform_name != 'darwin':
        raise RuntimeError('이 로컬 캐시 빌더는 macOS용입니다.')
    project_cache = _project_cache_dir(root)
    dependency_files = {root / 'package.json', root / 'package-lock.json'}
    dependency_id = digest_files(dependency_files, root, project_cache / 'dep_hashes.json')
    cache = project_cache / f'{architecture}-{version}' / dependency_id
    cache.mkdir(parents=True, exist_ok=True)
    return cache, node, npm, architecture, dependency_files


def install_dependencies(cache, node, npm, architecture, dependency_files):
    if dependencies_ready(node, cache):
        return
    log(f'[{architecture}] 이 Mac 전용 패키지를 설치합니다. 최초 1회 시간이 걸립니다.')
    for path in dependency_files:
        shutil.copy2(path, cache / path.name)
    run([npm, 'ci', '--include=dev', '--include=optional', '--no-audit', '--no-fund'], cache)
    if not dependencies_ready(node, cache):
        raise RuntimeError('이 Mac에서 Vite/esbuild 패키지를 불러올 수 없습니다.')


def run_local_dev(root=ROOT, args=()):
    root = Path(root).resolve()
    cache, node, npm, architecture, dependency_files = local_dependency_cache(root)
    import fcntl
    with (cache / '.build.lock').open('a') as lock:
        fcntl.flock(lock.fileno(), fcntl.LOCK_EX)
        install_dependencies(cache, node, npm, architecture, dependency_files)

    # Keep Vite and its config in the local dependency directory, but serve the
    # original shared source so edits still trigger Vite's hot reload.
    config = cache / 'vite.dev.config.mjs'
    shutil.copy2(root / 'vite.config.js', config)
    env = os.environ.copy()
    env['GUGUDAN_LOCAL_NODE_MODULES'] = str(cache / 'node_modules')
    env['GUGUDAN_VITE_CACHE_DIR'] = str(cache / 'vite-dev-cache')
    log(f'[{architecture}] 이 Mac의 로컬 Vite로 개발 서버를 시작합니다.')
    command = [node, str(cache / 'node_modules/vite/bin/vite.js'),
               str(root), '--config', str(config), *args]
    try:
        return subprocess.run(command, cwd=root, env=env).returncode
    except KeyboardInterrupt:
        return 0


def _try_fast_release(root, project_cache, files):
    """Return cached release immediately if file sizes/mtimes and Node binary are unchanged."""
    if sys.platform != 'darwin':
        return None, None
    fast_meta_path = project_cache / 'fast_release.json'
    stat_sig, _ = _stat_signature(files, root)
    meta = _load_json(fast_meta_path)
    if not isinstance(meta, dict):
        return None, stat_sig
    node = shutil.which('node')
    if not node:
        return None, stat_sig
    try:
        node_st = Path(node).stat()
    except OSError:
        return None, stat_sig
    release_path = meta.get('release')
    if (meta.get('stat_sig') == stat_sig
            and meta.get('node') == node
            and meta.get('node_size') == node_st.st_size
            and meta.get('node_mtime_ns') == node_st.st_mtime_ns
            and meta.get('machine') == platform.machine()
            and isinstance(release_path, str)):
        release = Path(release_path)
        if release.is_dir() and (release / 'index.html').is_file():
            log(f'[{meta.get("arch", platform.machine())}] 변경된 파일이 없어 기존 로컬 웹 빌드를 즉시 사용합니다.')
            return release, stat_sig
    return None, stat_sig


def _record_fast_release(project_cache, stat_sig, node, architecture, release):
    try:
        node_st = Path(node).stat()
        _save_json(project_cache / 'fast_release.json', {
            'stat_sig': stat_sig,
            'node': node,
            'node_size': node_st.st_size,
            'node_mtime_ns': node_st.st_mtime_ns,
            'machine': platform.machine(),
            'arch': architecture,
            'release': str(release),
        })
    except OSError:
        pass


def build_local_web(root=ROOT, output=None):
    """Return a validated build path in the local Mac cache, or copy it to output."""
    root = Path(root).resolve()
    project_cache = _project_cache_dir(root)
    files = source_files(root)

    fast_release, stat_sig = _try_fast_release(root, project_cache, files)
    if fast_release is not None:
        if output is None:
            return fast_release
        shutil.copytree(fast_release, output, dirs_exist_ok=True)
        return Path(output)

    cache, node, npm, architecture, dependency_files = local_dependency_cache(root)
    hash_cache_path = project_cache / 'source_hashes.json'

    # Multiple Finder launches on the same Mac share one installation safely.
    import fcntl
    with (cache / '.build.lock').open('a') as lock:
        fcntl.flock(lock.fileno(), fcntl.LOCK_EX)
        files = source_files(root)
        stat_sig, _ = _stat_signature(files, root)
        source_id = digest_files(files, root, hash_cache_path)
        release = cache / 'web' / source_id
        if release.is_dir():
            try:
                inspect_web_tree(release)
                log(f'[{architecture}] 기존 로컬 웹 빌드를 사용합니다.')
                _record_fast_release(project_cache, stat_sig, node, architecture, release)
                if output is None:
                    return release
                shutil.copytree(release, output, dirs_exist_ok=True)
                return Path(output)
            except ValueError:
                # Retain the invalid build for diagnosis, and rebuild into a new path.
                release.rename(release.with_name(release.name + '-invalid-' + uuid.uuid4().hex))

        install_dependencies(cache, node, npm, architecture, dependency_files)

        with tempfile.TemporaryDirectory(prefix='build-', dir=cache) as temporary:
            stage = Path(temporary)
            for path in files:
                target = stage / path.relative_to(root)
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(path, target)
            for directory in RUNTIME_DIRS:
                (stage / 'assets' / directory).mkdir(parents=True, exist_ok=True)
            (stage / 'node_modules').symlink_to(cache / 'node_modules', target_is_directory=True)
            log(f'[{architecture}] 최신 소스를 로컬에서 빌드합니다.')
            run([npm, 'run', 'build'], stage)
            built = stage / 'dist'
            inspect_web_tree(built)
            if digest_files(source_files(root), root, hash_cache_path) != source_id:
                raise RuntimeError('빌드 도중 iCloud 소스가 변경되었습니다. 실행 파일을 다시 열어 주세요.')
            release.parent.mkdir(parents=True, exist_ok=True)
            built.rename(release)
        _record_fast_release(project_cache, stat_sig, node, architecture, release)
        if output is not None:
            shutil.copytree(release, output, dirs_exist_ok=True)
            return Path(output)
        return release


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--output', type=Path)
    parser.add_argument('--dev', action='store_true')
    args, vite_args = parser.parse_known_args()
    try:
        if args.dev:
            sys.exit(run_local_dev(args=vite_args))
        if vite_args:
            parser.error('unrecognized arguments: ' + ' '.join(vite_args))
        print(build_local_web(output=args.output), flush=True)
    except (OSError, RuntimeError, ValueError, subprocess.SubprocessError) as error:
        log(f'웹앱 빌드 실패: {error}')
        sys.exit(1)
