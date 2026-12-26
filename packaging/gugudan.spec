# PyInstaller spec for macOS and Windows. Only built, public assets are included.
from pathlib import Path
import json
import sys
import os

root = Path(SPECPATH).parent
app_version = json.loads((root / 'package.json').read_text())['version']
icon = str(root / 'assets' / 'rewards' / 'star.png')
is_mac = sys.platform == 'darwin'
web_dist = Path(os.environ.get('GUGUDAN_BUILD_DIST', root / 'dist'))
datas = [(str(web_dist), 'dist'), (str(root / 'pair.html'), '.')]
if os.environ.get('GUGUDAN_RUNTIME_METADATA'):
    datas.append((os.environ['GUGUDAN_RUNTIME_METADATA'], '.'))

analysis = Analysis(
    [str(root / 'desktop.py')],
    pathex=[str(root)],
    datas=datas,
    hiddenimports=['webview.platforms.cocoa'] if is_mac else ['webview.platforms.winforms', 'webview.platforms.edgechromium'],
    excludes=['PyQt5', 'PyQt6', 'PySide2', 'PySide6', 'gtk'],
    noarchive=False,
)
pyz = PYZ(analysis.pure)
if is_mac:
    exe = EXE(pyz, analysis.scripts, [], exclude_binaries=True,
              name='Gugudan', console=False, icon=icon)
    coll = COLLECT(exe, analysis.binaries, analysis.datas, name='Gugudan')
    target_arch = os.environ.get('GUGUDAN_TARGET_ARCH') or None
    app = BUNDLE(coll, name='구구단 원정대.app', icon=icon,
                 bundle_identifier='kr.gugudan.expedition', target_arch=target_arch,
                 info_plist={'CFBundleDisplayName': '구구단 원정대',
                             'NSLocalNetworkUsageDescription': '아이폰과 학습 기록을 연결할 때 학교 내부망을 사용합니다.',
                             'CFBundleShortVersionString': app_version,
                             'CFBundleVersion': app_version,
                             'NSHighResolutionCapable': True})
else:
    exe = EXE(pyz, analysis.scripts, analysis.binaries, analysis.datas,
              name='구구단 원정대', console=False, icon=icon)
