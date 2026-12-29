import json
import struct
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


def read_manifest(path):
    return json.loads(path.read_text(encoding='utf-8'))


def asset_path(url):
    return ROOT / url.lstrip('/')


def png_dimensions(path):
    with path.open('rb') as image:
        header = image.read(24)
    if header[:8] != b'\x89PNG\r\n\x1a\n':
        raise ValueError('Invalid PNG')
    return struct.unpack('>II', header[16:24])


class OutfitAssetTests(unittest.TestCase):
    def test_all_normalized_outfit_and_medal_sheets_match_manifests(self):
        outfits = read_manifest(ROOT / 'assets/characters/outfits.json')
        self.assertEqual([outfit['id'] for outfit in outfits], ['default', 'school'])
        movement = read_manifest(ROOT / 'assets/characters/normalized/sprite_manifest.json')
        idle = read_manifest(ROOT / 'assets/characters/normalized/idle_manifest.json')
        self.assertEqual(movement['format'], 'gugudan-normalized-v1')
        self.assertEqual(idle['format'], 'gugudan-normalized-idle-v1')
        self.assertEqual(movement['frameSize'], {'width': 192, 'height': 256})
        self.assertEqual(idle['frameSize'], {'width': 192, 'height': 256})
        self.assertEqual(movement['footAnchor'], {'x': 96, 'y': 248})
        self.assertEqual(idle['footAnchor'], {'x': 96, 'y': 248})

        png_count = 0
        for kind in ('boy', 'girl'):
            for outfit_key in ('original', 'uniform'):
                for medal in ('none', 'bronze', 'silver', 'gold'):
                    move_png = ROOT / f'assets/characters/normalized/{kind}_sprites_{outfit_key}_{medal}.png'
                    idle_png = ROOT / f'assets/characters/normalized/{kind}_idle_sprites_{outfit_key}_{medal}.png'
                    self.assertTrue(move_png.is_file(), str(move_png))
                    self.assertTrue(idle_png.is_file(), str(idle_png))
                    self.assertEqual(png_dimensions(move_png), (1536, 1536))
                    self.assertEqual(png_dimensions(idle_png), (1536, 1024))
                    png_count += 2

                    anims = movement['characters'][kind][outfit_key][medal]
                    for frames in anims.values():
                        self.assertEqual(len(frames), 4)
                        for frame in frames:
                            rect, bounds = frame['sourceRect'], frame['visibleBounds']
                            self.assertEqual((rect['width'], rect['height']), (192, 256))
                            self.assertLessEqual(rect['x'] + rect['width'], 1536)
                            self.assertLessEqual(rect['y'] + rect['height'], 1536)
                            self.assertLessEqual(rect['x'], bounds['x'])
                            self.assertLessEqual(rect['y'], bounds['y'])
                            self.assertLessEqual(bounds['x'] + bounds['width'], rect['x'] + rect['width'])
                            self.assertLessEqual(bounds['y'] + bounds['height'], rect['y'] + rect['height'])

        for animation in idle['animations'].values():
            self.assertEqual(len(animation['frameOrder']), len(animation['frameDurationsMs']))
            self.assertTrue(set(animation['frameOrder']).issubset(frame['index'] for frame in animation['frames']))
            for frame in animation['frames']:
                bounds = frame['visibleBounds']
                self.assertEqual((frame['width'], frame['height']), (192, 256))
                self.assertLessEqual(frame['x'] + frame['width'], 1536)
                self.assertLessEqual(frame['y'] + frame['height'], 1024)
                self.assertLessEqual(0, bounds['x'])
                self.assertLessEqual(0, bounds['y'])
                self.assertLessEqual(bounds['x'] + bounds['width'], frame['width'])
                self.assertLessEqual(bounds['y'] + bounds['height'], frame['height'])

        self.assertEqual(png_count, 32)
