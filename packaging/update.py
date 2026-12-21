"""Install local, versioned web releases or replace the signed macOS package."""
import argparse
from contextlib import contextmanager
from datetime import datetime
import os
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import tempfile
import uuid

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from desktop import APP_NAME, profile_directory
from server import atomic
from web_release import (SCHEMA, STATE_FILE, RUNTIME_DIRS, allowed_web_file, hash_document,
                         inspect_web_tree, read_json, read_runtime, release_directory,
                         sha256_file, validate_release, write_json_atomic)

APP = APP_NAME + '.app'
ARCHIVE = APP + '.zip'


def input_files(directory):
    if not directory.exists():
        return
    for path in sorted(directory.rglob('*')):
        parts = path.relative_to(directory).parts
        if any(part.startswith('.') or part in ('__pycache__', 'backups', 'data', 'node_modules') or
               part.lower().startswith(('gugudan_data', 'gugudan_auth', 'gugudan_backup', 'data-location')) for part in parts):
            continue
        if path.is_symlink():
            raise ValueError('업데이트 입력에 외부 경로 참조가 있습니다.')
        if path.is_file() and path.suffix != '.pyc':
            yield path


def source_snapshot(root=ROOT):
    native = {root / name for name in ('server.py', 'desktop.py', 'web_release.py', 'requirements.txt',
              'requirements-desktop.txt', 'pair.html', 'assets/rewards/star.png')}
    # Include new native Python entry points and launcher/configuration files conservatively.
    native.update(path for path in root.iterdir() if path.is_file() and
                  (path.suffix in ('.py', '.spec', '.command', '.bat', '.plist', '.icns') or path.name.startswith('requirements')))
    native.update(path for path in input_files(root / 'packaging') if path.suffix != '.md')
    native.update(input_files(root / 'vendor'))
    native.update(input_files(root / 'native'))
    web = {root / name for name in ('index.html', 'vite.config.js', 'package.json', 'package-lock.json',
                                  'assets/asset_manifest.json', 'assets/sign_layout.json', 'assets/fonts/Galmuri-OFL.txt')}
    web.update(input_files(root / 'src'))
    for path in input_files(root / 'public-app'):
        if not allowed_web_file(path.relative_to(root / 'public-app').as_posix()):
            raise ValueError('공개 웹 리소스 폴더에 허용되지 않은 파일이 있습니다.')
        web.add(path)
    for name in RUNTIME_DIRS:
        for path in input_files(root / 'assets' / name):
            if path.suffix.lower() not in ('.png', '.json', '.wav', '.mp3', '.ogg', '.webp'):
                continue
            if not allowed_web_file(path.relative_to(root).as_posix()):
                raise ValueError('런타임 에셋 폴더에 허용되지 않은 파일이 있습니다.')
            web.add(path)
    def hashes(paths):
        return {path.relative_to(root).as_posix(): sha256_file(path) for path in sorted(paths)}
    native_files, web_files = hashes(native), hashes(web)
    return {'native_files': native_files, 'web_files': web_files,
            'runtime_source_id': hash_document(native_files), 'web_source_id': hash_document(web_files)}


def installed_runtime(app):
    if not app.is_dir() or app.is_symlink():
        return None
    result = subprocess.run(['codesign', '--verify', '--deep', '--strict', str(app)],
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    if result.returncode:
        return None
    return read_runtime(app / 'Contents' / 'Resources' / 'runtime.json') or read_runtime(app / 'Contents' / 'Frameworks' / 'runtime.json')


def signed(app):
    subprocess.run(['codesign', '--verify', '--deep', '--strict', str(app)], check=True)


def load_state(profile):
    try:
        state = read_json(profile / STATE_FILE)
        if state.get('schema') == SCHEMA:
            return state
    except (OSError, ValueError, AttributeError):
        pass
    return None


def choose_update(requested, snapshot, runtime, state, profile):
    compatible = runtime is not None and runtime.get('runtime_source_id') == snapshot['runtime_source_id']
    if requested == 'mac':
        return 'mac'
    if requested == 'web':
        if not compatible:
            raise RuntimeError('설치된 앱의 런타임이 없거나 변경되었습니다. npm run update:mac 으로 먼저 패키징하세요.')
        return 'web'
    if not compatible or not state or state.get('runtime_id') != runtime['runtime_id'] or state.get('runtime_source_id') != snapshot['runtime_source_id']:
        return 'mac'
    if state.get('native_files') != snapshot['native_files']:
        return 'mac'
    if state.get('web_files') != snapshot['web_files'] or state.get('web_source_id') != snapshot['web_source_id']:
        return 'web'
    if state.get('active_web'):
        try:
            validate_release(profile, runtime['runtime_id'], state['active_web'])
        except (OSError, ValueError, TypeError, KeyError, AttributeError):
            return 'web'
    elif state.get('bundled_web_id') != runtime['bundled_web_id']:
        return 'mac'
    return None


@contextmanager
def update_lock(profile):
    import fcntl
    profile.mkdir(parents=True, exist_ok=True)
    with (profile / '.update.lock').open('a') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise RuntimeError('다른 업데이트가 진행 중입니다.')
        yield


@contextmanager
def server_stopped(app):
    # Keep port 8765 reserved during the short commit/backup window, so another
    # server cannot start between the stopped check and activation.
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as guard:
        guard.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            guard.bind(('0.0.0.0', 8765))
            guard.listen(1)
        except OSError:
            raise RuntimeError('수업을 마치고 모든 기기에서 저장 완료를 확인한 후 구구단 원정대 앱 또는 서버를 종료하세요.')
        executable = str(app / 'Contents' / 'MacOS' / 'Gugudan')
        processes = subprocess.check_output(['ps', '-ax', '-o', 'comm='], text=True)
        if any(line.strip() == executable for line in processes.splitlines()):
            raise RuntimeError('기존 맥 앱이 아직 실행 중입니다. 직접 종료한 후 다시 실행하세요.')
        yield


def confirm_after_class(confirmed):
    message = '모든 PC·아이폰의 검사 및 학습을 종료하고 저장 완료를 확인했는지 확인하세요. 앱과 서버도 직접 종료해야 합니다.'
    print(message)
    if not confirmed:
        if not sys.stdin.isatty() or input('수업 종료 및 저장 완료를 확인했습니까? [y/N] ').strip().lower() != 'y':
            raise RuntimeError('업데이트를 적용하지 않았습니다. 확인 후 다시 실행하세요.')


def backup_records(profile, root=ROOT):
    override = os.environ.get('GUGUDAN_DATA_DIR')
    location = profile / 'data-location.json'
    if override:
        directory = Path(override).expanduser().resolve()
    elif location.is_file():
        directory = Path(read_json(location)['directory'])
    else:
        directory = root
    if not directory.is_dir():
        raise RuntimeError('기존 학생 데이터 폴더를 찾을 수 없습니다.')
    data = directory / 'gugudan_data.json'
    if data.is_file():
        folder = directory / 'backups'
        folder.mkdir(exist_ok=True)
        name = 'gugudan_data.pre-update.' + datetime.now().strftime('%Y%m%d-%H%M%S') + '.' + uuid.uuid4().hex + '.json'
        fd, temp = tempfile.mkstemp(prefix='.update-', dir=folder)
        try:
            # Copy the existing file without parsing, displaying, or changing student records.
            with os.fdopen(fd, 'wb') as output, data.open('rb') as source:
                shutil.copyfileobj(source, output)
                output.flush()
                os.fsync(output.fileno())
            os.replace(temp, folder / name)
        finally:
            if os.path.exists(temp):
                os.unlink(temp)
        print('기존 학습 기록의 업데이트 전 백업을 저장했습니다.')


def build_web(snapshot, state, work):
    output = work / 'dist'
    if sys.platform == 'darwin':
        from local_web_build import build_local_web
        build_local_web(ROOT, output)
    else:
        npm = shutil.which('npm')
        if not npm:
            raise RuntimeError('Node.js와 npm을 먼저 설치하세요.')
        if (not (ROOT / 'node_modules' / 'vite').is_dir() or not state or
                state.get('web_files', {}).get('package-lock.json') != snapshot['web_files']['package-lock.json']):
            subprocess.run([npm, 'ci'], cwd=ROOT, check=True)
        subprocess.run([npm, 'run', 'build', '--', '--outDir', str(output), '--emptyOutDir'], cwd=ROOT, check=True)
    # Finder metadata can appear in public directories on macOS. Remove it from the temporary output only.
    for metadata in output.rglob('.DS_Store'):
        if metadata.is_file():
            metadata.unlink()
    files = inspect_web_tree(output)
    for path, digest in snapshot['web_files'].items():
        if path.startswith('assets/'):
            expected = path if path != 'assets/fonts/Galmuri-OFL.txt' else 'assets/Galmuri-OFL.txt'
        elif path.startswith('public-app/'):
            expected = path.removeprefix('public-app/')
        else:
            continue
        if files.get(expected) != digest:
            raise RuntimeError('런타임 에셋이 빌드에 완전하게 복사되지 않았습니다.')
    if files.get('pair.html') != snapshot['native_files']['pair.html']:
        raise RuntimeError('기기 등록 페이지가 빌드와 일치하지 않습니다.')
    if source_snapshot() != snapshot:
        raise RuntimeError('빌드하는 동안 소스가 변경되었습니다. 업데이트를 다시 실행하세요.')
    return output, files, hash_document(files)


def install_web_release(profile, runtime_id, build_id, source, files):
    release = release_directory(profile, runtime_id, build_id)
    for path in (profile / 'web-releases', release.parent, release):
        if path.is_symlink():
            raise RuntimeError('웹 업데이트 경로가 외부를 참조합니다.')
    release.parent.mkdir(parents=True, exist_ok=True)
    if release.exists():
        try:
            return validate_release(profile, runtime_id, build_id)
        except (OSError, ValueError, TypeError, KeyError, AttributeError):
            release.rename(release.parent / ('.damaged-' + uuid.uuid4().hex))
    with tempfile.TemporaryDirectory(prefix='.incoming-', dir=release.parent) as temp:
        staged = Path(temp) / 'release'
        staged.mkdir()
        shutil.copytree(source, staged / 'web')
        if inspect_web_tree(staged / 'web') != files:
            raise RuntimeError('웹 리소스 복사 내용을 검증하지 못했습니다.')
        write_json_atomic(staged / 'release.json', {'schema': SCHEMA, 'runtime_id': runtime_id,
                                                    'build_id': build_id, 'files': files})
        staged.rename(release)
    return validate_release(profile, runtime_id, build_id)


def deployment_state(snapshot, runtime, active_web=None, previous=None):
    return {'schema': SCHEMA, **snapshot, 'runtime_id': runtime['runtime_id'],
            'bundled_web_id': runtime['bundled_web_id'], 'active_web': active_web,
            'previous_web': previous}


def previous_web(state, runtime):
    if state and state.get('runtime_id') == runtime['runtime_id']:
        return {key: state.get(key) for key in ('active_web', 'web_files', 'web_source_id')}
    return None


def restore_state(profile, raw):
    path = profile / STATE_FILE
    if raw is None:
        path.unlink(missing_ok=True)
    else:
        atomic(path, raw)


def stamp():
    return datetime.now().strftime('%Y%m%d-%H%M%S-%f') + '-' + uuid.uuid4().hex[:8]


def install_mac(built, new_state, profile, destination, release_dir):
    """Verify before replacement, retain the previous package, and roll back failures."""
    signed(built)
    destination.parent.mkdir(parents=True, exist_ok=True)
    release_dir.mkdir(parents=True, exist_ok=True)
    identifier = stamp()
    pending = destination.parent / ('.gugudan-new-' + identifier + '.app')
    backup = destination.parent / '.gugudan-app-backups' / identifier
    archive = release_dir / ARCHIVE
    next_archive = release_dir / ('.gugudan-new-' + identifier + '.zip')
    previous_archive = release_dir / ('.gugudan-archive-' + identifier + '.zip')
    try:
        subprocess.run(['ditto', str(built), str(pending)], check=True)
        signed(pending)
        subprocess.run(['ditto', '-c', '-k', '--norsrc', '--keepParent', str(built), str(next_archive)], check=True)
        with server_stopped(destination):
            backup_records(profile)
            state_path = profile / STATE_FILE
            old_state = state_path.read_bytes() if state_path.is_file() else None
            old_app = backup / APP
            backup.mkdir(parents=True, exist_ok=True)
            if old_state is not None:
                atomic(backup / STATE_FILE, old_state)
            moved_old = moved_new = moved_archive = new_archive = state_touched = False
            try:
                if destination.exists():
                    destination.rename(old_app)
                    moved_old = True
                pending.rename(destination)
                moved_new = True
                signed(destination)
                if archive.exists():
                    archive.rename(previous_archive)
                    moved_archive = True
                next_archive.rename(archive)
                new_archive = True
                state_touched = True
                if new_state is None:
                    restore_state(profile, None)
                else:
                    write_json_atomic(state_path, new_state)
                # Preserve the original first-install path selection; never replace an existing selection.
                if not (profile / 'data-location.json').exists() and not os.environ.get('GUGUDAN_DATA_DIR'):
                    with (profile / 'data-location.json').open('x', encoding='utf-8') as location:
                        import json
                        json.dump({'directory': str(ROOT)}, location, ensure_ascii=False)
            except BaseException:
                if moved_new:
                    destination.rename(backup / 'failed.app')
                if moved_old:
                    old_app.rename(destination)
                if new_archive:
                    archive.unlink()
                if moved_archive:
                    previous_archive.rename(archive)
                if state_touched:
                    restore_state(profile, old_state)
                raise
        try:
            previous_archive.unlink(missing_ok=True)
        except OSError:
            print('이전 배포용 압축본을 별도로 보존했습니다.')
        print(f'패키징 및 설치 완료: {destination}')
    finally:
        if pending.is_dir():
            shutil.rmtree(pending)
        next_archive.unlink(missing_ok=True)


def rollback_web(profile, destination, runtime, state):
    if not runtime or not state or state.get('runtime_id') != runtime['runtime_id'] or not state.get('previous_web'):
        raise RuntimeError('복원 가능한 이전 호환 웹 버전이 없습니다.')
    previous = state['previous_web']
    if previous.get('active_web'):
        validate_release(profile, runtime['runtime_id'], previous['active_web'])
    restored = {**state, **previous, 'previous_web': previous_web(state, runtime)}
    with server_stopped(destination):
        backup_records(profile)
        write_json_atomic(profile / STATE_FILE, restored)
    print('이전 웹 버전을 활성화했습니다. 앱을 다시 실행하세요.')


def rollback_mac(profile, destination, release_dir):
    candidates = sorted((destination.parent / '.gugudan-app-backups').glob('*/' + APP), reverse=True)
    if not candidates:
        raise RuntimeError('복원 가능한 이전 맥 앱이 없습니다.')
    previous = candidates[0]
    signed(previous)
    runtime = installed_runtime(previous)
    state = load_state(previous.parent)
    if not runtime or not state or state.get('runtime_id') != runtime['runtime_id']:
        state = None
    install_mac(previous, state, profile, destination, release_dir)


def main():
    parser = argparse.ArgumentParser(description='구구단 원정대 macOS 업데이트')
    parser.add_argument('mode', choices=('web', 'mac', 'auto'))
    parser.add_argument('--after-class', action='store_true', help='모든 기기의 학습 종료와 저장 완료를 확인했음을 명시')
    parser.add_argument('--rollback', action='store_true', help='이전 호환 웹 버전 또는 이전 맥 앱으로 복원')
    args = parser.parse_args()
    if sys.platform != 'darwin':
        raise RuntimeError('이 업데이트 명령은 macOS에서 사용하세요. Windows는 기존 패키징 명령을 사용하세요.')
    profile = profile_directory()
    destination = Path(os.environ.get('GUGUDAN_INSTALL_DIR', str(Path.home() / 'Applications'))).expanduser().resolve() / APP
    release_dir = Path(os.environ.get('GUGUDAN_RELEASE_DIR', str(ROOT / 'release'))).expanduser().resolve()
    with update_lock(profile):
        runtime = installed_runtime(destination)
        state = load_state(profile)
        if args.rollback:
            if args.mode == 'auto':
                raise RuntimeError('복원은 update:web 또는 update:mac 중 하나를 선택하세요.')
            confirm_after_class(args.after_class)
            with server_stopped(destination):
                pass
            if args.mode == 'web':
                rollback_web(profile, destination, runtime, state)
            else:
                rollback_mac(profile, destination, release_dir)
            return
        snapshot = source_snapshot()
        action = choose_update(args.mode, snapshot, runtime, state, profile)
        if action is None:
            print('마지막 성공 배포와 소스 및 런타임이 동일합니다. 업데이트를 생략합니다.')
            return
        print('업데이트 유형:', '웹 리소스만' if action == 'web' else '전체 macOS 패키지')
        confirm_after_class(args.after_class)
        with server_stopped(destination):
            pass  # Fail early if the app is running; reserve the port again at activation.
        with tempfile.TemporaryDirectory(prefix='gugudan-update-') as temp:
            work = Path(temp)
            web, files, build_id = build_web(snapshot, state, work)
            if action == 'web':
                with server_stopped(destination):
                    if installed_runtime(destination) != runtime or source_snapshot() != snapshot:
                        raise RuntimeError('설치된 런타임 또는 소스가 빌드 도중 변경되었습니다.')
                    backup_records(profile)
                    install_web_release(profile, runtime['runtime_id'], build_id, web, files)
                    previous = previous_web(state, runtime)
                    if previous and previous['active_web'] == build_id:
                        previous = state.get('previous_web')
                    new_state = deployment_state(snapshot, runtime, build_id, previous)
                    write_json_atomic(profile / STATE_FILE, new_state)
                print(f'웹 업데이트 완료 ({build_id[:12]}). 기존 .app을 다시 실행하세요.')
            else:
                stage = work / 'native'
                subprocess.run([sys.executable, str(ROOT / 'packaging' / 'build.py'), '--stage-only', str(stage),
                                '--web-dir', str(web), '--runtime-source-id', snapshot['runtime_source_id'],
                                '--web-build-id', build_id], cwd=ROOT, check=True)
                built = stage / 'output' / APP
                new_runtime = installed_runtime(built)
                if not new_runtime or new_runtime['runtime_source_id'] != snapshot['runtime_source_id'] or new_runtime['bundled_web_id'] != build_id:
                    raise RuntimeError('새 패키지의 코드 서명 또는 런타임 ID 검증에 실패했습니다.')
                if source_snapshot() != snapshot:
                    raise RuntimeError('패키징 중 소스가 변경되었습니다.')
                install_mac(built, deployment_state(snapshot, new_runtime), profile, destination, release_dir)


if __name__ == '__main__':
    try:
        main()
    except (RuntimeError, ValueError, OSError, KeyError, subprocess.CalledProcessError) as error:
        print(f'업데이트 실패: {error}', file=sys.stderr)
        raise SystemExit(1)
