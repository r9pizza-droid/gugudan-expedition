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
    def test_all_outfit_frames_match_their_sheets(self):
        outfits = read_manifest(ROOT / 'assets/characters/outfits.json')
        self.assertEqual([outfit['id'] for outfit in outfits], ['default', 'school'])
        for outfit in outfits:
            movement = read_manifest(asset_path(outfit['movementManifest']))
            idle = read_manifest(asset_path(outfit['idleManifest']))
            total = 0
            for kind, paths in outfit['characters'].items():
                character = movement['characters'][kind]
                width, height = png_dimensions(asset_path(paths['movement']))
                self.assertEqual((width, height), (character['image_width'], character['image_height']))
                for frames in character['animations'].values():
                    self.assertEqual(len(frames), 4)
                    for frame in frames:
                        rect, bounds = frame['sourceRect'], frame['visibleBounds']
                        self.assertLessEqual(rect['x'] + rect['width'], width)
                        self.assertLessEqual(rect['y'] + rect['height'], height)
                        self.assertLessEqual(rect['x'], bounds['x'])
                        self.assertLessEqual(rect['y'], bounds['y'])
                        self.assertLessEqual(bounds['x'] + bounds['width'], rect['x'] + rect['width'])
                        self.assertLessEqual(bounds['y'] + bounds['height'], rect['y'] + rect['height'])
                        total += 1
                character = idle['characters'][kind]
                width, height = png_dimensions(asset_path(paths['idle']))
                self.assertEqual((width, height), (character['sheetWidth'], character['sheetHeight']))
                for animation in character['animations'].values():
                    self.assertEqual(len(animation['frameOrder']), len(animation['frameDurationsMs']))
                    self.assertTrue(set(animation['frameOrder']).issubset(frame['index'] for frame in animation['frames']))
                    for frame in animation['frames']:
                        bounds = frame['visibleBounds']
                        self.assertLessEqual(frame['x'] + frame['width'], width)
                        self.assertLessEqual(frame['y'] + frame['height'], height)
                        self.assertLessEqual(0, bounds['x'])
                        self.assertLessEqual(0, bounds['y'])
                        self.assertLessEqual(bounds['x'] + bounds['width'], frame['width'])
                        self.assertLessEqual(bounds['y'] + bounds['height'], frame['height'])
                        total += 1
            self.assertEqual(total, 160, outfit['id'])

    def test_school_wordmark_is_inside_visible_shirt_frames(self):
        root = ROOT / 'assets/characters'
        outfits = read_manifest(root / 'outfits.json')
        self.assertEqual(outfits[1]['wordmark'], ['GRACE', 'SAEMMUL'])
        total = 0
        for outfit in outfits:
            for variant, manifest_key in [('movement', 'movementManifest'), ('idle', 'idleManifest')]:
                manifest = read_manifest(asset_path(outfit[manifest_key]))
                for character in manifest['characters'].values():
                    for action, animation in character['animations'].items():
                        frames = animation if variant == 'movement' else animation['frames']
                        for frame in frames:
                            lines = frame.get('wordmark')
                            exposed = outfit['id'] == 'school' and (
                                (variant == 'movement' and action in ('walk_front', 'run_front', 'jump', 'celebrate', 'idle_front'))
                                or (variant == 'idle' and (action in ('walk_in_place', 'look_around', 'blink_stand', 'stretch')
                                    or (action == 'read_book' and frame['index'] in (0, 1))))
                            )
                            self.assertEqual(bool(lines), exposed)
                            if not lines:
                                continue
                            self.assertEqual(len(lines), 2)
                            bounds = frame['visibleBounds']
                            x = bounds['x'] + (frame['x'] if variant == 'idle' else 0)
                            y = bounds['y'] + (frame['y'] if variant == 'idle' else 0)
                            for line in lines:
                                self.assertGreater(line['width'], 0)
                                self.assertGreater(line['height'], 0)
                                self.assertLessEqual(x, line['x'])
                                self.assertLessEqual(y, line['y'])
                                self.assertLessEqual(line['x'] + line['width'], x + bounds['width'])
                                self.assertLessEqual(line['y'] + line['height'], y + bounds['height'])
                                self.assertRegex(line['fill'], r'^#[0-9a-f]{6}$')
                            total += 1
        self.assertEqual(total, 76)

    def test_school_animation_sequences_match_default(self):
        root = ROOT / 'assets/characters'
        default_movement = read_manifest(root / 'default/sprite_manifest.json')
        school_movement = read_manifest(root / 'school/sprite_manifest.json')
        default_idle = read_manifest(root / 'default/idle_manifest.json')
        school_idle = read_manifest(root / 'school/idle_manifest.json')
        self.assertEqual(default_idle['recommendedIdlePlaylist'], school_idle['recommendedIdlePlaylist'])
        for kind in ('boy', 'girl'):
            default = default_movement['characters'][kind]['animations']
            school = school_movement['characters'][kind]['animations']
            self.assertEqual(list(default), list(school))
            for action, frames in default.items():
                self.assertEqual([f['index'] for f in frames], [f['index'] for f in school[action]])
            default = default_idle['characters'][kind]['animations']
            school = school_idle['characters'][kind]['animations']
            self.assertEqual(list(default), list(school))
            for action, animation in default.items():
                self.assertEqual(animation['frameOrder'], school[action]['frameOrder'])
                self.assertEqual(animation['frameDurationsMs'], school[action]['frameDurationsMs'])


if __name__ == '__main__':
    unittest.main()
