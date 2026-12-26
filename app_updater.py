import json
import os
import platform
import re
import shlex
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
from pathlib import Path

def _current_version():
    root = Path(__file__).resolve().parent
    for name, key in [('runtime.json', 'app_version'), ('package.json', 'version')]:
        try:
            value = json.loads((root / name).read_text(encoding='utf-8')).get(key)
            if value:
                return value
        except (OSError, ValueError):
            pass
    return '1.1.3'


APP_VERSION = _current_version()
REPO = "r9pizza-droid/gugudan-expedition"
RELEASES_API = f"https://api.github.com/repos/{REPO}/releases?per_page=10"


def _parse_ver(tag: str):
    m = re.match(r"^v?(\d+)\.(\d+)\.(\d+)$", (tag or "").strip())
    return tuple(int(x) for x in m.groups()) if m else None


def _pick_asset(assets):
    if sys.platform == "win32":
        for a in assets:
            name = a.get("name", "")
            if name.lower().endswith(".exe") and "default.exe" not in name.lower():
                return a
        return None
    if sys.platform == "darwin":
        arch = "arm64" if "arm" in platform.machine().lower() else "x86_64"
        for a in assets:
            name = a.get("name", "")
            if name.endswith(".zip") and arch in name:
                return a
        for a in assets:
            name = a.get("name", "")
            if name.endswith(".zip") and "mac" in name.lower():
                return a
    return None


def check_update():
    cur = _parse_ver(APP_VERSION) or (0, 0, 0)
    req = urllib.request.Request(
        RELEASES_API,
        headers={
            "Accept": "application/vnd.github+json",
            "User-Agent": "Gugudan-Expedition-Updater",
        },
    )
    with urllib.request.urlopen(req, timeout=8) as resp:
        releases = json.loads(resp.read().decode("utf-8"))

    best = None
    best_ver = cur
    for rel in releases:
        if rel.get("draft") or rel.get("prerelease"):
            continue
        ver = _parse_ver(rel.get("tag_name", ""))
        if not ver or ver <= best_ver:
            continue
        asset = _pick_asset(rel.get("assets", []))
        if not asset:
            continue
        best_ver = ver
        best = (rel, asset)

    if not best:
        return {
            "current_version": APP_VERSION,
            "latest_version": APP_VERSION,
            "update_available": False,
            "can_auto_apply": bool(getattr(sys, "frozen", False)),
        }

    rel, asset = best
    latest_tag = rel.get("tag_name", "")
    return {
        "current_version": APP_VERSION,
        "latest_version": latest_tag.lstrip("v"),
        "tag_name": latest_tag,
        "update_available": True,
        "asset_name": asset.get("name", ""),
        "download_url": asset.get("browser_download_url", ""),
        "release_url": rel.get("html_url", f"https://github.com/{REPO}/releases"),
        "release_notes": (rel.get("body") or "")[:400],
        "can_auto_apply": bool(getattr(sys, "frozen", False)),
        "platform": sys.platform,
    }


def _download_file(url: str, dest: Path):
    allowed = (
        f"https://github.com/{REPO}/",
        "https://objects.githubusercontent.com/",
        "https://release-assets.githubusercontent.com/",
    )
    if not any(url.startswith(p) for p in allowed):
        raise ValueError("허용되지 않은 다운로드 주소입니다.")
    req = urllib.request.Request(url, headers={"User-Agent": "Gugudan-Expedition-Updater"})
    with urllib.request.urlopen(req, timeout=180) as resp, open(dest, "wb") as f:
        shutil.copyfileobj(resp, f, length=1024 * 64)


def _find_macos_app():
    exe = Path(sys.executable).resolve()
    for p in exe.parents:
        if p.suffix == ".app":
            if "/AppTranslocation/" in str(p) or not os.access(p.parent, os.W_OK):
                fallback = Path.home() / "Applications" / p.name
                fallback.parent.mkdir(parents=True, exist_ok=True)
                return fallback
            return p
    fallback = Path.home() / "Applications" / "구구단 원정대.app"
    fallback.parent.mkdir(parents=True, exist_ok=True)
    return fallback


def apply_update(download_url: str, asset_name: str):
    if not getattr(sys, "frozen", False):
        return {"ok": False, "error": "개발 실행 모드에서는 자동 교체를 건너뜁니다. 패키징된 앱에서 실행하세요."}

    tmp_dir = Path(tempfile.mkdtemp(prefix="gugudan-update-"))
    dl_path = tmp_dir / (asset_name or "update.bin")
    _download_file(download_url, dl_path)

    pid = os.getpid()

    if sys.platform == "darwin":
        extract_dir = tmp_dir / "extracted"
        extract_dir.mkdir(parents=True, exist_ok=True)
        subprocess.run(["/usr/bin/ditto", "-x", "-k", str(dl_path), str(extract_dir)], check=True)
        apps = list(extract_dir.glob("*.app")) or list(extract_dir.rglob("*.app"))
        if not apps:
            raise RuntimeError("압축 파일에서 .app 번들을 찾지 못했습니다.")
        new_app = apps[0]
        target_app = _find_macos_app()
        support_dir = Path.home() / "Library" / "Application Support" / "Gugudan Expedition"

        script = tmp_dir / "apply.sh"
        script.write_text(
            "#!/bin/zsh\n"
            f"PID={pid}\n"
            f"NEW_APP={shlex.quote(str(new_app))}\n"
            f"TARGET={shlex.quote(str(target_app))}\n"
            f"SUPPORT={shlex.quote(str(support_dir))}\n"
            f"TMP_DIR={shlex.quote(str(tmp_dir))}\n"
            "for i in {1..100}; do kill -0 $PID 2>/dev/null || break; sleep 0.2; done\n"
            "sleep 0.5\n"
            "rm -rf \"${TARGET}.bak\"\n"
            "[ -d \"$TARGET\" ] && mv \"$TARGET\" \"${TARGET}.bak\"\n"
            "if /usr/bin/ditto \"$NEW_APP\" \"$TARGET\"; then\n"
            "  rm -rf \"${TARGET}.bak\"\n"
            "else\n"
            "  [ -d \"${TARGET}.bak\" ] && mv \"${TARGET}.bak\" \"$TARGET\"\n"
            "  exit 1\n"
            "fi\n"
            "xattr -cr \"$TARGET\" 2>/dev/null || true\n"
            "rm -rf \"$SUPPORT/web-releases\" \"$SUPPORT/web-deployment.json\" \"$SUPPORT/.update.lock\"\n"
            "open -n -a \"$TARGET\"\n"
            "rm -rf \"$TMP_DIR\"\n",
            encoding="utf-8",
        )
        script.chmod(0o755)
        subprocess.Popen(["/bin/zsh", str(script)], start_new_session=True)

    elif sys.platform == "win32":
        with open(dl_path, "rb") as f:
            if f.read(2) != b"MZ":
                raise RuntimeError("올바른 Windows 실행 파일(.exe)이 아닙니다.")
        target_exe = Path(sys.executable).resolve()
        ps1 = tmp_dir / "apply.ps1"
        t_esc = str(target_exe).replace("'", "''")
        n_esc = str(dl_path).replace("'", "''")
        d_esc = str(tmp_dir).replace("'", "''")
        ps1.write_text(
            f"$pidToWait = {pid}\n"
            f"$target = '{t_esc}'\n"
            f"$newFile = '{n_esc}'\n"
            f"$tmpDir = '{d_esc}'\n"
            "try { Wait-Process -Id $pidToWait -Timeout 30 -ErrorAction SilentlyContinue } catch {}\n"
            "Start-Sleep -Milliseconds 700\n"
            "$backup = $target + '.bak'\n"
            "for ($i = 0; $i -lt 15; $i++) {\n"
            "  try {\n"
            "    if (Test-Path -LiteralPath $backup) { Remove-Item -LiteralPath $backup -Force -ErrorAction SilentlyContinue }\n"
            "    if (Test-Path -LiteralPath $target) { Move-Item -LiteralPath $target -Destination $backup -Force }\n"
            "    Copy-Item -LiteralPath $newFile -Destination $target -Force\n"
            "    Remove-Item -LiteralPath $backup -Force -ErrorAction SilentlyContinue\n"
            "    break\n"
            "  } catch {\n"
            "    if ((Test-Path -LiteralPath $backup) -and -not (Test-Path -LiteralPath $target)) {\n"
            "      Move-Item -LiteralPath $backup -Destination $target -Force -ErrorAction SilentlyContinue\n"
            "    }\n"
            "    Start-Sleep -Milliseconds 500\n"
            "  }\n"
            "}\n"
            "Start-Process -FilePath $target\n"
            "Start-Sleep -Seconds 2\n"
            "Remove-Item -LiteralPath $tmpDir -Recurse -Force -ErrorAction SilentlyContinue\n",
            encoding="utf-8-sig",
        )
        flags = getattr(subprocess, "DETACHED_PROCESS", 0) | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
        subprocess.Popen(
            ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File", str(ps1)],
            creationflags=flags,
        )
    else:
        return {"ok": False, "error": "지원하지 않는 운영체제입니다."}

    return {"ok": True, "status": "restarting"}


def attach(httpd):
    orig = httpd.RequestHandlerClass
    if getattr(orig, "_gugudan_updater_wrapped", False):
        return httpd

    check_lock = threading.Lock()
    cached = {"current_version": APP_VERSION, "latest_version": APP_VERSION,
              "update_available": False, "can_auto_apply": bool(getattr(sys, 'frozen', False))}
    checked_at = None
    checking = False

    def refresh_check():
        nonlocal cached, checked_at, checking
        try:
            result = check_update()
            with check_lock:
                cached = result
        except Exception:
            pass  # Offline operation keeps the last successful result.
        finally:
            with check_lock:
                checked_at = time.monotonic()
                checking = False

    class UpdaterRequestHandler(orig):
        _gugudan_updater_wrapped = True

        def _send_updater_json(self, code: int, payload: dict):
            raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            self.send_response(code)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(raw)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(raw)
            self.wfile.flush()

        def do_GET(self):
            nonlocal checking
            if self.path.split("?", 1)[0] == "/api/app-update/check":
                if not self.auth(): return
                with check_lock:
                    if not checking and (checked_at is None or time.monotonic() - checked_at >= 60):
                        checking = True
                        threading.Thread(target=refresh_check, daemon=True).start()
                    result = {**cached, 'checking': checking}
                result['can_auto_apply'] = result.get('can_auto_apply', False) and self.local()
                self._send_updater_json(200, result)
                return
            return super().do_GET()

        def do_POST(self):
            if self.path.split("?", 1)[0] == "/api/app-update/apply":
                if not self.auth(): return
                if not self.local() or self.headers.get('Origin') != 'http://' + self.headers.get('Host', ''):
                    self._send_updater_json(403, {'ok': False, 'error': '컴퓨터 앱에서 업데이트해 주세요.'})
                    return
                try:
                    length = int(self.headers.get("Content-Length") or "0")
                    body = json.loads(self.rfile.read(length).decode("utf-8") or "{}")
                    info = check_update() if not body.get("download_url") else body
                    url = info.get("download_url", "")
                    name = info.get("asset_name", "")
                    if not url:
                        self._send_updater_json(400, {"ok": False, "error": "다운로드할 새 버전 파일이 없습니다."})
                        return
                    res = apply_update(url, name)
                    self._send_updater_json(200 if res.get("ok") else 400, res)
                    # Acknowledge and flush the response before the app exits.
                    if res.get('ok') and res.get('status') == 'restarting':
                        threading.Timer(0.8, lambda: os._exit(0)).start()
                except Exception as e:
                    self._send_updater_json(500, {"ok": False, "error": str(e)})
                return
            return super().do_POST()

    httpd.RequestHandlerClass = UpdaterRequestHandler
    return httpd
