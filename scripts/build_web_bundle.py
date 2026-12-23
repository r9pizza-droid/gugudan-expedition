import hashlib
import json
import os
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from web_release import inspect_web_tree  # noqa: E402


def main():
    version = os.environ.get("WEB_BUNDLE_VERSION", "dev")
    tag = os.environ.get("WEB_BUNDLE_TAG", "web-latest")
    repo = os.environ.get("GITHUB_REPOSITORY", "r9pizza-droid/gugudan-expedition")

    stage = ROOT / "release_tmp"
    zip_path = ROOT / "web-bundle.zip"
    manifest_path = ROOT / "manifest.json"

    for target in (stage, zip_path):
        if target.is_dir():
            shutil.rmtree(target)
        elif target.exists():
            target.unlink()

    stage.mkdir(parents=True, exist_ok=True)
    for item in ("index.html", "pair.html", "src", "assets"):
        src = ROOT / item
        dst = stage / item
        if src.is_dir():
            shutil.copytree(src, dst)
        elif src.is_file():
            shutil.copy2(src, dst)

    for ds in stage.rglob(".DS_Store"):
        ds.unlink()

    inspect_web_tree(stage)

    shutil.make_archive(str(ROOT / "web-bundle"), "zip", root_dir=stage)
    shutil.rmtree(stage)

    digest = hashlib.sha256(zip_path.read_bytes()).hexdigest()
    manifest = {
        "version": version,
        "bundle_url": f"https://github.com/{repo}/releases/download/{tag}/web-bundle.zip",
        "sha256": digest,
    }
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"OK: {zip_path.name} sha256={digest}")


if __name__ == "__main__":
    main()
