"""Build a release for the operating system running this script."""
from pathlib import Path
from importlib.util import find_spec
import platform
import json
import venv
import shutil
import subprocess
import sys
import tempfile


ROOT = Path(__file__).resolve().parents[1]


def main():
    if sys.platform not in ('darwin', 'win32'):
        raise SystemExit('macOS 또는 Windows에서 패키징하세요.')
    if sys.prefix == sys.base_prefix or not all(find_spec(module) for module in ('PyInstaller', 'webview', 'PIL')):
        # Build tools live in a temporary, OS-specific environment outside iCloud.
        environment = Path(tempfile.gettempdir()) / f'gugudan-desktop-{platform.machine()}-{sys.version_info.major}.{sys.version_info.minor}'
        python = environment / ('Scripts/python.exe' if sys.platform == 'win32' else 'bin/python')
        if not python.is_file():
            venv.EnvBuilder(with_pip=True).create(environment)
        subprocess.run([str(python), '-m', 'pip', 'install', '-r', str(ROOT / 'requirements-desktop.txt')], check=True)
        subprocess.run([str(python), str(Path(__file__).resolve())], cwd=ROOT, check=True)
        return
    npm = shutil.which('npm.cmd' if sys.platform == 'win32' else 'npm')
    if not npm:
        raise SystemExit('개발용 Node.js와 npm을 먼저 설치하세요.')
    if not (ROOT / 'node_modules' / 'vite').is_dir():
        subprocess.run([npm, 'ci'], cwd=ROOT, check=True)
    subprocess.run([npm, 'run', 'build'], cwd=ROOT, check=True)
    name = '구구단 원정대.app' if sys.platform == 'darwin' else '구구단 원정대.exe'
    release = ROOT / 'release'
    release.mkdir(exist_ok=True)
    install_dir = Path.home() / 'Applications' if sys.platform == 'darwin' else release
    install_dir.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='gugudan-package-') as temp:
        staging = Path(temp) / 'output'
        subprocess.run([sys.executable, '-m', 'PyInstaller', '--noconfirm',
                        '--distpath', str(staging), '--workpath', str(Path(temp) / 'work'),
                        str(ROOT / 'packaging' / 'gugudan.spec')], cwd=ROOT, check=True)
        built = staging / name
        if not built.exists():
            raise RuntimeError('패키징 결과를 찾을 수 없습니다.')
        destination = install_dir / name
        # Build completely before replacing an earlier generated release.
        replacement = install_dir / (name + '.new')
        if replacement.exists():
            raise RuntimeError(f'이전 임시 패키지가 남아 있습니다: {replacement}')
        shutil.move(str(built), str(replacement))
        if destination.is_dir():
            shutil.rmtree(destination)
        elif destination.exists():
            destination.unlink()
        replacement.rename(destination)
        if sys.platform == 'darwin':
            # iCloud can attach metadata that invalidates the app bundle signature.
            # Keep the executable bundle local and an archive in the project.
            subprocess.run(['codesign', '--verify', '--deep', '--strict', str(destination)], check=True)
            archive = Path(temp) / (name + '.zip')
            subprocess.run(['ditto', '-c', '-k', '--norsrc', '--keepParent', str(destination), str(archive)], check=True)
            shutil.copyfile(archive, release / archive.name)
            profile = Path.home() / 'Library' / 'Application Support' / 'Gugudan Expedition'
            profile.mkdir(parents=True, exist_ok=True)
            try:
                with (profile / 'data-location.json').open('x', encoding='utf-8') as location:
                    json.dump({'directory': str(ROOT)}, location, ensure_ascii=False)
            except FileExistsError:
                pass  # Keep an existing installation's data selection.
    print(f'패키징 완료: {destination}')


if __name__ == '__main__':
    main()
