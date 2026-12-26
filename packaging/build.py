"""Build a native package; macOS installation is handled transactionally by update.py."""
from pathlib import Path
from importlib.util import find_spec
from importlib.metadata import distributions
import argparse
import json
import os
import platform
import secrets
import venv
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from web_release import SCHEMA, hash_document, is_id, write_json_atomic, inspect_web_tree


def ensure_environment():
    if sys.prefix != sys.base_prefix and all(find_spec(module) for module in ('PyInstaller', 'webview', 'PIL')):
        return True
    environment = Path(tempfile.gettempdir()) / f'gugudan-desktop-{platform.machine()}-{sys.version_info.major}.{sys.version_info.minor}'
    python = environment / ('Scripts/python.exe' if sys.platform == 'win32' else 'bin/python')
    if not python.is_file():
        venv.EnvBuilder(with_pip=True).create(environment)
    subprocess.run([str(python), '-m', 'pip', 'install', '-r', str(ROOT / 'requirements-desktop.txt')], check=True)
    subprocess.run([str(python), str(Path(__file__).resolve()), *sys.argv[1:]], cwd=ROOT, check=True)
    return False


def package_into(staging, web_dist=None, runtime_metadata=None):
    env = os.environ.copy()
    env.pop('GUGUDAN_BUILD_DIST', None)
    env.pop('GUGUDAN_RUNTIME_METADATA', None)
    if web_dist:
        env['GUGUDAN_BUILD_DIST'] = str(web_dist)
    if runtime_metadata:
        env['GUGUDAN_RUNTIME_METADATA'] = str(runtime_metadata)
    subprocess.run([sys.executable, '-m', 'PyInstaller', '--noconfirm',
                    '--distpath', str(staging / 'output'), '--workpath', str(staging / 'work'),
                    str(ROOT / 'packaging' / 'gugudan.spec')], cwd=ROOT, env=env, check=True)
    name = '구구단 원정대.app' if sys.platform == 'darwin' else '구구단 원정대.exe'
    built = staging / 'output' / name
    if not built.exists():
        raise RuntimeError('패키징 결과를 찾을 수 없습니다.')
    return built


def stage_mac(args):
    if sys.platform != 'darwin' or not all(is_id(value) for value in (args.runtime_source_id, args.web_build_id)):
        raise RuntimeError('올바른 macOS 패키징 요청이 필요합니다.')
    staging = args.stage_only.resolve()
    staging.mkdir(parents=True, exist_ok=True)
    resolved_dependencies = sorted((dist.metadata['Name'], dist.version) for dist in distributions() if dist.metadata['Name'])
    runtime_id = hash_document({'source': args.runtime_source_id, 'python': sys.version,
                                'architecture': platform.machine(), 'dependencies': resolved_dependencies,
                                'build': secrets.token_hex(16)})
    metadata = staging / 'runtime.json'
    write_json_atomic(metadata, {'schema': SCHEMA, 'runtime_id': runtime_id,
                                 'app_version': json.loads((ROOT / 'package.json').read_text())['version'],
                                 'runtime_source_id': args.runtime_source_id,
                                 'bundled_web_id': args.web_build_id})
    built = package_into(staging, args.web_dir.resolve(), metadata)
    subprocess.run(['codesign', '--verify', '--deep', '--strict', str(built)], check=True)


def build_windows():
    npm = shutil.which('npm.cmd') or shutil.which('npm')
    if not npm:
        raise SystemExit('개발용 Node.js와 npm을 먼저 설치하세요.')
    if not (ROOT / 'node_modules' / 'vite').is_dir():
        subprocess.run([npm, 'ci'], cwd=ROOT, check=True)
    subprocess.run([npm, 'run', 'build'], cwd=ROOT, check=True)
    release = ROOT / 'release'
    release.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='gugudan-package-') as temp:
        metadata = Path(temp) / 'runtime.json'
        write_json_atomic(metadata, {'schema': SCHEMA, 'runtime_id': secrets.token_hex(32),
                                    'runtime_source_id': secrets.token_hex(32),
                                    'bundled_web_id': hash_document(inspect_web_tree(ROOT / 'dist')),
                                    'app_version': json.loads((ROOT / 'package.json').read_text())['version']})
        built = package_into(Path(temp), runtime_metadata=metadata)
        destination = release / built.name
        replacement = release / (built.name + '.new')
        if replacement.exists():
            raise RuntimeError(f'이전 임시 패키지가 남아 있습니다: {replacement}')
        shutil.move(str(built), str(replacement))
        if destination.is_dir():
            shutil.rmtree(destination)
        elif destination.exists():
            destination.unlink()
        replacement.rename(destination)
    print(f'패키징 완료: {destination}')


def main():
    if sys.platform not in ('darwin', 'win32'):
        raise SystemExit('macOS 또는 Windows에서 패키징하세요.')
    if sys.platform == 'darwin' and '--stage-only' not in sys.argv:
        subprocess.run([sys.executable, str(ROOT / 'packaging' / 'update.py'), 'mac', *sys.argv[1:]], cwd=ROOT, check=True)
        return
    if not ensure_environment():
        return
    if sys.platform == 'darwin':
        parser = argparse.ArgumentParser()
        parser.add_argument('--stage-only', required=True, type=Path)
        parser.add_argument('--web-dir', required=True, type=Path)
        parser.add_argument('--runtime-source-id', required=True)
        parser.add_argument('--web-build-id', required=True)
        stage_mac(parser.parse_args())
    else:
        parser = argparse.ArgumentParser()
        parser.add_argument('--after-class', action='store_true')
        parser.parse_known_args()
        build_windows()


if __name__ == '__main__':
    main()
