"""Exercise the offline skill with synthetic images and a reviewed replacement."""
import io
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
import zipfile

from PIL import Image

SCRIPTS = Path(__file__).resolve().parents[1] / 'skills/hausin-photo-processing/scripts'


class PhotoUpdate(unittest.TestCase):
    def test_shared_replacement(self):
        import hashlib
        from copy import deepcopy
        sys.path.insert(0, str(SCRIPTS))
        try:
            from condo_review import prepare, apply
            from package import build
        finally:
            sys.path.pop(0)
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            target = 'a' * 32
            photos = []
            for i, color in enumerate(['green', 'blue'], 1):
                name = f'{i}.png'
                Image.new('RGB', (320, 240), color).save(root / name)
                photos.append(dict(file=name, room=None, caption=color, alt=color,
                                   recommendation=dict(order=i, decision='use', reason='Distinct')))
            old = deepcopy(photos[0])
            old['sha256'] = hashlib.sha256((root / old['file']).read_bytes()).hexdigest()
            photos[0]['existingId'] = target
            plan = dict(condo='Test', condoId=1, enabledAmenities={'Other': True}, areas=[],
                        originalAreas=[], photos=photos, baseline={target: old}, baseRevision='f' * 64)
            expected, _ = prepare(plan, root, True)
            review = deepcopy(expected)
            review['approved'] = True
            review['photos'][1]['replaces'] = target
            with self.assertRaises((ValueError, SystemExit)):
                apply(deepcopy(plan), expected, review)
            review['photos'][0]['decision'] = 'archive'
            build(apply(plan, expected, review), root, root)
            with zipfile.ZipFile(next(root.glob('*.zip'))) as archive:
                meta = json.loads(archive.read('metadata.json'))
                self.assertEqual(meta['photos'][0]['replaces'], target)
                self.assertEqual(meta['changes'][0]['id'], target)
                self.assertEqual(meta['changes'][0]['recommendation']['decision'], 'archive')

    def test_private_replacement_preserves_shared_photo_and_copy(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            removed, kept, shared = [letter * 32 for letter in 'abc']
            brief = root / 'brief.zip'
            with zipfile.ZipFile(brief, 'w') as archive:
                photos = []
                for i, ref in enumerate([removed, kept, shared]):
                    stream = io.BytesIO()
                    Image.new('RGB', (200, 160), (20*i, 10, 5)).save(stream, 'JPEG')
                    path = f'photos/{i}.jpg'
                    archive.writestr(path, stream.getvalue())
                    photos.append(dict(id=ref, source='unit' if i < 2 else 'condo',
                                       area='Bedroom 1' if i < 2 else 'Pool', description='Bed', file=path, airbnb=True))
                archive.writestr('brief.json', json.dumps(dict(
                    unitId=1, format='hausin-unit-brief-v1', photos=photos, airbnbOrder=[kept, removed, shared],
                    revision='f'*64, branded=True)))
            Image.new('RGB', (300, 210), (130, 105, 120)).save(root/'new.jpg')
            plan = dict(unit='Test', unitId=1, update=True, rooms=['Bedroom 1'],
                        photos=[dict(file='new.jpg', alt='Bed and lamp', reason='Better view',
                                     room='Bedroom 1', disposition='airbnb', tone='auto')],
                        existing={removed: dict(decision='archive', reason='Replaced by new.jpg')})
            (root/'plan.json').write_text(json.dumps(plan))
            review = [sys.executable, SCRIPTS/'unit_review.py', root/'plan.json', root]
            subprocess.run(review + [root/'review.html', '--brief', brief], check=True)
            html = (root/'review.html').read_text()
            (approval, _, _), _ = json.JSONDecoder().raw_decode(html.split('const [review,images,covers]=')[1])
            self.assertEqual(approval['firstFive'], [kept, shared, 'new:new.jpg'])
            (root/'approval.json').write_text(json.dumps(dict(approval, approved=True)))
            subprocess.run(review + [root/'approved.json', '--brief', brief, '--approval', root/'approval.json'], check=True)
            subprocess.run([sys.executable, SCRIPTS/'package.py', root/'approved.json', root, root/'out'], check=True)
            with zipfile.ZipFile(next((root/'out').glob('*.zip'))) as archive:
                data = json.loads(archive.read('metadata.json'))
                self.assertEqual(len(archive.namelist()), 2)
                self.assertFalse(data.get('areas'))
                self.assertNotIn('branded', data['gallery'])
                self.assertEqual(data['unitUpdate']['decisions'], [dict(id=removed, decision='archive')])
                self.assertEqual(data['photos'][0]['caption'], 'Bed')


if __name__ == '__main__':
    unittest.main()
