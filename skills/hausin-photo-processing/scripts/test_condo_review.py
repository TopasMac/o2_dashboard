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
        rooms = ['Other', 'Rooftop Pool', 'Front Desk', 'Exterior', 'Rooftop', 'Elevator', 'Rooftop Pool', 'Rooftop', 'Security']
        rows = grouped_shared(dict(room=r, i=i) for i, r in enumerate(rooms))
        self.assertEqual([r['i'] for r in rows], [1, 6, 4, 7, 3, 0, 2, 5, 8])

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
                    revision='a'*64, enabledAmenities={'Other': True, 'Gym': True, 'Elevator': True, 'Security': True}, areas=[dict(key='Elevator', description='Legacy')], photos=rows)))
            full = unpack(root / 'brief.zip', root / 'full', 'full')
            self.assertEqual(['review','review','archive'], [p['recommendation']['decision'] for p in full['photos']])
            self.assertEqual('Other',full['baseline']['1'*32]['room'])
            self.assertIsNone(full['photos'][1]['room'])
            for row in full['photos'][:2]:
                row.update(room='Gym', alt='Weights on a rack')
                row['recommendation'].update(decision='use', reason='Gym equipment')
            full.update(areas=[dict(name='Gym', description='Shared gym')])
            full_source = root / 'full/photos'
            review, _ = prepare(full, full_source, True)
            self.assertEqual('full', review['mode'])
            build(apply(full,review,dict(review,approved=True)), full_source, root/'full')
            with zipfile.ZipFile(next((root/'full').glob('*.zip'))) as z:
                self.assertEqual(['metadata.json'],z.namelist())
                changes=json.loads(z.read('metadata.json'))['changes']
                self.assertEqual({'0'*32,'1'*32},{c['id'] for c in changes})
                self.assertTrue(all(c['room']=='Gym' for c in changes))
            plan = unpack(root / 'brief.zip', root / 'work')
            from package import condo_destinations
            self.assertTrue(plan['enabledAmenities']['Security'])
            self.assertNotIn('Security', condo_destinations(plan))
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
            self.assertEqual(edits['photos'][1]['tag'], 'Elevator')
            edits['photos'][1]['tag'] = 'Security'
            edits['photos'][0]['room'] = 'Gym'
            edits['photos'][2]['decision'] = 'use'
            build(apply(plan, review, edits), source, root)
            with zipfile.ZipFile(next(root.glob('condo_*.zip'))) as z:
                self.assertEqual(z.namelist(), ['metadata.json'])
                data = json.loads(z.read('metadata.json'))
                self.assertEqual([c['id'] for c in data['changes']], ['0'*32, '1'*32, '2'*32])
                self.assertEqual(data['changes'][1]['tag'], 'Security')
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
            plan['photos'][2].update(room='Exterior', caption='Garden entrance')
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
            from export_cover import packages
            self.assertEqual(1, len(list(root.glob('*.zip'))))
            bundles = []
            for path in sorted(root.glob('*.zip')):
                for archive in packages(path):
                    bundles.append(json.loads(archive.read('metadata.json')))
            self.assertEqual([25, 25, 1], [len(b['photos']) for b in bundles])
            self.assertNotIn('private', json.dumps(bundles))
            self.assertEqual([1, 2, 3], [b['batch']['number'] for b in bundles])
            self.assertEqual('Near a park', bundles[0]['neighborhoodOutput'])
            self.assertEqual([dict(name='Gym', description='Shared gym')], bundles[0]['areas'])
            for bundle in bundles:
                for photo in bundle['photos']:
                    self.assertNotIn('captionEs', photo)
                    self.assertNotIn('altEs', photo)
            kept = [photo for bundle in bundles for photo in bundle['photos'] if photo['recommendation']['decision'] == 'use']
            self.assertEqual(49, len(kept[:-1]))
            for photo in kept[:-2]:
                self.assertEqual('Gym', photo['room'])
                self.assertEqual('Shared gym', photo['caption'])
            self.assertEqual('Exterior', kept[-2]['room'])
            self.assertEqual('Garden entrance', kept[-2]['caption'])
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
