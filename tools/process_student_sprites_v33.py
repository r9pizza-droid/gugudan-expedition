#!/usr/bin/env python3
"""Normalize the approved V33 student sprite sheets without altering the originals."""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

from PIL import Image


FRAME_SIZE = (48, 64)
FOOT_ANCHOR = (24, 62)
SCALE = 0.28
PREVIEW_SCALE = 4
JUMP_GROUND_OFFSETS = (0, -4, -10, -4)
ANIMATION_ORDER = (
    "walk_front",
    "walk_back",
    "walk_left",
    "walk_right",
    "run_front",
    "run_back",
    "run_left",
    "run_right",
    "jump",
    "celebrate",
)
DURATIONS_MS = {
    "walk_front": 150,
    "walk_back": 150,
    "walk_left": 150,
    "walk_right": 150,
    "run_front": 90,
    "run_back": 90,
    "run_left": 90,
    "run_right": 90,
    "jump": 140,
    "celebrate": 160,
}


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def normalized_frame(source: Image.Image, frame: dict, animation: str, frame_index: int) -> tuple[Image.Image, dict]:
    source_rect = frame["sourceRect"]
    visible = frame["visibleBounds"]
    crop = source.crop(
        (
            visible["x"],
            visible["y"],
            visible["x"] + visible["width"],
            visible["y"] + visible["height"],
        )
    )
    resized_size = (
        max(1, round(visible["width"] * SCALE)),
        max(1, round(visible["height"] * SCALE)),
    )
    crop = crop.resize(resized_size, Image.Resampling.NEAREST)

    ground_offset = JUMP_GROUND_OFFSETS[frame_index] if animation == "jump" else 0
    bottom = FOOT_ANCHOR[1] + ground_offset
    x = FOOT_ANCHOR[0] - resized_size[0] // 2
    y = bottom - resized_size[1]
    if x < 0 or y < 0 or x + resized_size[0] > FRAME_SIZE[0] or y + resized_size[1] > FRAME_SIZE[1]:
        raise ValueError(f"Normalized frame exceeds {FRAME_SIZE}: {(x, y, *resized_size)}")

    canvas = Image.new("RGBA", FRAME_SIZE, (0, 0, 0, 0))
    canvas.alpha_composite(crop, (x, y))
    output = {
        "sourceRect": source_rect,
        "visibleBounds": visible,
        "outputBounds": {"x": x, "y": y, "width": resized_size[0], "height": resized_size[1]},
        "footAnchor": {"x": FOOT_ANCHOR[0], "y": FOOT_ANCHOR[1]},
        "groundOffset": ground_offset,
    }
    return canvas, output


def save_gif(frames: list[Image.Image], destination: Path, duration: int) -> None:
    enlarged = [frame.resize((FRAME_SIZE[0] * PREVIEW_SCALE, FRAME_SIZE[1] * PREVIEW_SCALE), Image.Resampling.NEAREST) for frame in frames]
    enlarged[0].save(
        destination,
        save_all=True,
        append_images=enlarged[1:],
        duration=duration,
        loop=0,
        disposal=2,
        optimize=False,
    )


def preview_html() -> str:
    cards = []
    for character in ("boy", "girl"):
        for animation in ANIMATION_ORDER:
            cards.append(
                f'<figure><img src="previews/{character}_{animation}.gif" width="192" height="256" '
                f'alt="{character} {animation} animation"><figcaption>{character} · {animation}</figcaption></figure>'
            )
    return """<!doctype html>
<html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>V33 학생 스프라이트 미리보기</title>
<style>
:root{color-scheme:light dark;font-family:system-ui,sans-serif}body{margin:0;padding:24px;background:#182235;color:#f6f1df}h1,p{margin:0 0 16px}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(208px,1fr));gap:16px}figure{margin:0;padding:8px;border:4px solid #e8d7a6;background:#263650;text-align:center}img{display:block;width:192px;height:256px;max-width:100%;margin:auto;object-fit:contain;image-rendering:pixelated;background:repeating-conic-gradient(#d9e2ee 0 25%,#b9c5d4 0 50%) 0/16px 16px}figcaption{padding:8px 0 0;font-size:14px}</style>
<h1>V33 학생 캐릭터 애니메이션</h1><p>48×64px 투명 PNG · 4배 Nearest Neighbor 미리보기</p><main class="grid">""" + "".join(cards) + "</main></html>\n"


def process(source_root: Path, output_root: Path) -> None:
    manifest_path = source_root / "sprite_manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    output_root.mkdir(parents=True, exist_ok=True)
    (output_root / "previews").mkdir(exist_ok=True)

    processed = {
        "format": "gugudan-expedition-normalized-sprites-v33",
        "frameSize": {"width": FRAME_SIZE[0], "height": FRAME_SIZE[1]},
        "footAnchor": {"x": FOOT_ANCHOR[0], "y": FOOT_ANCHOR[1]},
        "scale": SCALE,
        "resampling": "nearest-neighbor",
        "transparentBackground": True,
        "sourceManifest": "../student_sprite_assets/sprite_manifest.json",
        "sourceManifestSha256": sha256(manifest_path),
        "characters": {},
    }
    normalized_sheets: list[Image.Image] = []

    for character in ("boy", "girl"):
        character_data = manifest["characters"][character]
        source_path = source_root / character_data["file"]
        source = Image.open(source_path).convert("RGBA")
        character_root = output_root / character
        character_root.mkdir(exist_ok=True)
        sheet = Image.new("RGBA", (FRAME_SIZE[0] * 8, FRAME_SIZE[1] * 5), (0, 0, 0, 0))
        character_manifest = {
            "source": f"../student_sprite_assets/{character_data['file']}",
            "sourceSha256": sha256(source_path),
            "sheet": f"{character}_48x64_sheet.png",
            "animations": {},
        }

        for animation_index, animation in enumerate(ANIMATION_ORDER):
            animation_root = character_root / animation
            animation_root.mkdir(exist_ok=True)
            frames: list[Image.Image] = []
            frame_records = []
            for frame_index, frame_data in enumerate(character_data["animations"][animation]):
                frame, record = normalized_frame(source, frame_data, animation, frame_index)
                relative = Path(character) / animation / f"frame_{frame_index:02d}.png"
                frame.save(output_root / relative, format="PNG", optimize=False)
                record["file"] = relative.as_posix()
                record["index"] = frame_index
                frame_records.append(record)
                frames.append(frame)

                row, column_start = divmod(animation_index, 2)
                column = column_start * 4 + frame_index
                sheet.alpha_composite(frame, (column * FRAME_SIZE[0], row * FRAME_SIZE[1]))

            preview_name = f"{character}_{animation}.gif"
            save_gif(frames, output_root / "previews" / preview_name, DURATIONS_MS[animation])
            character_manifest["animations"][animation] = {
                "durationMs": DURATIONS_MS[animation],
                "loop": True,
                "preview": f"previews/{preview_name}",
                "frames": frame_records,
            }

        idle_source = output_root / character / "walk_front" / "frame_01.png"
        idle = Image.open(idle_source).convert("RGBA")
        idle.save(output_root / character / "idle_front.png", format="PNG", optimize=False)
        character_manifest["animations"]["idle_front"] = {
            "durationMs": 0,
            "loop": False,
            "frames": [{"index": 0, "file": f"{character}/idle_front.png", "footAnchor": {"x": 24, "y": 62}}],
        }
        sheet.save(output_root / character_manifest["sheet"], format="PNG", optimize=False)
        normalized_sheets.append(sheet)
        processed["characters"][character] = character_manifest

    overview = Image.new("RGBA", (FRAME_SIZE[0] * 16, FRAME_SIZE[1] * 5), (0, 0, 0, 0))
    overview.alpha_composite(normalized_sheets[0], (0, 0))
    overview.alpha_composite(normalized_sheets[1], (FRAME_SIZE[0] * 8, 0))
    overview.save(output_root / "all_characters_48x64.png", format="PNG", optimize=False)
    (output_root / "animations.json").write_text(json.dumps(processed, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    (output_root / "preview.html").write_text(preview_html(), encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", type=Path, default=Path("assets/characters/student_sprite_assets"))
    parser.add_argument("--output", type=Path, default=Path("assets/characters/student_sprite_processed_v33"))
    args = parser.parse_args()
    process(args.source.resolve(), args.output.resolve())


if __name__ == "__main__":
    main()
