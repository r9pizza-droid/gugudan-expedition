import hashlib
import json
import os
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from web_release import inspect_web_tree, hash_document  # noqa: E402


def main():
    version = os.environ.get("WEB_BUNDLE_VERSION", "dev")
    tag = os.environ.get("WEB_BUNDLE_TAG", "web-latest")
    repo = os.environ.get("GITHUB_REPOSITORY", "r9pizza-droid/gugudan-expedition")

    dist_dir = ROOT / "dist"
    stage = ROOT / "release_tmp"
    zip_path = ROOT / "web-bundle.zip"
    manifest_path = ROOT / "manifest.json"

    if not dist_dir.is_dir():
        raise FileNotFoundError("dist/ 폴더가 없습니다. 먼저 `npm run build`를 실행하세요.")

    for target in (stage, zip_path):
        if target.is_dir():
            shutil.rmtree(target)
        elif target.exists():
            target.unlink()

    shutil.copytree(dist_dir, stage)

    # dist/에 누락되기 쉬운 런타임 파일 보완 (존재할 때만 복사)
    for extra in ("pair.html",):
        src = ROOT / extra
        if src.is_file() and not (stage / extra).exists():
            shutil.copy2(src, stage / extra)

    for rel in ("reconnect.html", "app.webmanifest", "asset_manifest.json", "sign_layout.json", "Galmuri-OFL.txt"):
        src = ROOT / "assets" / rel
        dst = stage / "assets" / rel
        if src.is_file() and not dst.exists():
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src, dst)

    for ds in stage.rglob(".DS_Store"):
        ds.unlink()

    files = inspect_web_tree(stage)

    shutil.make_archive(str(ROOT / "web-bundle"), "zip", root_dir=stage)
    shutil.rmtree(stage)

    digest = hashlib.sha256(zip_path.read_bytes()).hexdigest()
    manifest = {
        "web_protocol": 1,
        "build_id": hash_document(files),
        "commit": os.environ.get("GITHUB_SHA", ""),
        "version": version,
        "bundle_url": f"https://github.com/{repo}/releases/download/{tag}/web-bundle.zip",
        "sha256": digest,
    }
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"OK: {zip_path.name} sha256={digest}")


if __name__ == "__main__":
    main()
