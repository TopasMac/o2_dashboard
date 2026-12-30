"""Synthetic tests for review binding, privacy and batching. Run from scripts/."""
import json
import tempfile
import unittest
import zipfile
from pathlib import Path

from PIL import Image
from condo_review import prepare, apply
from package import build


class CondoTest(unittest.TestCase):
    def test_grouped_shared(self):
        from package import grouped_shared
        rooms = ['Other', 'Rooftop Pool', 'Front Desk', 'Exterior', 'Rooftop', 'Elevator', 'Rooftop Pool', 'Rooftop']
        rows = grouped_shared(dict(room=r, i=i) for i, r in enumerate(rooms))
        self.assertEqual([r['i'] for r in rows], [1, 6, 4, 7, 2, 3, 0, 5])

    def test_snapshot(self):
        import hashlib
        from condo_snapshot import unpack
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            Image.new('RGB', (80, 50), 'blue').save(root / 'fixture.jpg')
            raw = (root / 'fixture.jpg').read_bytes()
            rows = []
            with zipfile.ZipFile(root / 'brief.zip', 'x') as z:
                for i in range(3):
                    ident = str(i) * 32
                    name = ('archived/thumbnails/' if i == 2 else 'photos/') + ident + '.jpg'
                    z.writestr(name, raw)
                    rows.append(dict(id=ident, file=name, recommendation={'order': i+1}, archived=i == 2, room='Elevator' if i==1 else 'Other', caption=f'Entrance {i}', alt=f'Door {i}',
                                     sha256=hashlib.sha256(raw).hexdigest()))
                z.writestr('photo-guide.html', '<h1>Optional reference</h1>')
                z.writestr('condo.json', json.dumps(dict(snapshotVersion=1, condo='Garden', condoId=7,
                    revision='a'*64, enabledAmenities={'Other': True, 'Gym': True, 'Elevator': True}, areas=[dict(key='Elevator', description='Legacy')], photos=rows)))
            plan = unpack(root / 'brief.zip', root / 'work')
            self.assertTrue(plan['enabledAmenities']['Elevator'])
            self.assertEqual('Other', plan['photos'][1]['room'])
            self.assertEqual([], plan['areas'])
            plan.update(neighborhoodOutput='Centro', guestAccess='Open daily', otherThingsToNote='Central location', aboutHausIn='Shared host')
            self.assertFalse((root / 'work/photo-guide.html').exists())
            source = root / 'work/photos'
            review, _ = prepare(plan, source, True)
            edits = json.loads(json.dumps(review))
            edits['approved'] = True
            edits['areas'][0]['description'] = 'Shared gym'
            edits['photos'][0]['room'] = 'Gym'
            edits['photos'][2]['decision'] = 'use'
            build(apply(plan, review, edits), source, root)
            with zipfile.ZipFile(next(root.glob('condo_*.zip'))) as z:
                self.assertEqual(z.namelist(), ['metadata.json'])
                data = json.loads(z.read('metadata.json'))
                self.assertEqual([c['id'] for c in data['changes']], ['0'*32, '2'*32])
                self.assertNotIn('aboutHausIn', data)
                self.assertEqual(data['otherThingsToNote'], 'Central location')
                self.assertEqual(data['guestAccess'], 'Open daily')
                self.assertEqual(data['baseRevision'], 'a'*64)
            plan['photos'].pop()
            with self.assertRaises(ValueError):
                build(plan, source, root)

    def test_unit_english_only(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            Image.new('RGB', (50, 50), 'blue').save(root / 'image.jpg')
            area = dict(name='Bedroom', description='A king bed.')
            photo = dict(file='image.jpg', room='Bedroom', caption='Bed', alt='A white bed', tone='keep')
            build(dict(unit='Example', photos=[photo], areas=[area]), root, root)
            with zipfile.ZipFile(next(root.glob('*.zip'))) as archive:
                data = json.loads(archive.read('metadata.json'))
                self.assertEqual([area], data['areas'])
                self.assertEqual('A king bed.', data['photos'][0]['caption'])
                self.assertNotIn('altEs', data['photos'][0])

    def test_roundtrip(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            plan = dict(condo='Garden', condoId=7, enabledAmenities={'Gym': True, 'Other': True},
                        neighborhoodOutput='Near a park', neighborhoodNotes='private',
                        areas=[dict(name='Gym', description='Gym', descriptionEs='Gimnasio')], photos=[])
            for index in range(51):
                name = f'{index}.jpg'
                Image.new('RGB', (30 + index, 50), 'blue').save(root / name)
                plan['photos'].append(dict(file=name, room='Gym', caption='Gym', alt='Bike',
                                           captionEs='Gimnasio', altEs='Bici', tone='keep',
                                           recommendation=dict(decision='use', order=index+1, reason='Wide')))
            review, images = prepare(plan, root, True)
            self.assertEqual(51, len(images))
            edits = json.loads(json.dumps(review))
            with self.assertRaises(ValueError):
                apply(plan, review, edits)
            edits['approved'] = True
            with self.assertRaises(ValueError):
                apply(plan, review, dict(edits, reviewId='wrong'))
            edits['photos'][0].update(room='Other', decision='archive')
            edits['photos'][1]['room'] = None
            edits['areas'][0]['description'] = 'Shared gym'
            build(apply(plan, review, edits), root, root)
            bundles = []
            for path in sorted(root.glob('*.zip')):
                with zipfile.ZipFile(path) as archive:
                    bundles.append(json.loads(archive.read('metadata.json')))
            self.assertEqual([25, 25, 1], [len(b['photos']) for b in bundles])
            self.assertNotIn('private', json.dumps(bundles))
            self.assertNotIn('neighborhoodOutput', bundles[1])
            self.assertEqual('Near a park', bundles[0]['neighborhoodOutput'])
            self.assertEqual([dict(name='Gym', description='Shared gym')], bundles[0]['areas'])
            for bundle in bundles:
                for photo in bundle['photos']:
                    self.assertNotIn('captionEs', photo)
                    self.assertNotIn('altEs', photo)
            kept = [photo for bundle in bundles for photo in bundle['photos'] if photo['recommendation']['decision'] == 'use']
            self.assertEqual(49, len(kept[:-1]))
            for photo in kept[:-1]:
                self.assertEqual('Gym', photo['room'])
                self.assertEqual('Shared gym', photo['caption'])
            self.assertEqual('Other', bundles[0]['photos'][0]['room'])
            self.assertEqual('archive', bundles[0]['photos'][0]['recommendation']['decision'])
            self.assertIsNone(kept[-1]['room'])
            self.assertEqual('1.jpg', kept[-1]['originalFilename'])
            self.assertEqual('Gym', kept[-1]['caption'])

    def test_content_only(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            build(dict(condo='Garden', condoId=7, enabledAmenities={}, photos=[],
                       approvedCondo=True, neighborhoodOutput='Near a park'), root, root)
            with zipfile.ZipFile(next(root.glob('*.zip'))) as archive:
                self.assertEqual(['metadata.json'], archive.namelist())


if __name__ == '__main__':
    unittest.main()
