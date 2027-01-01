"""Synthetic offline photo approvals and packaging."""
import hashlib
import json
import tempfile
import unittest
import zipfile
from pathlib import Path

from PIL import Image
from package import BUNDLE, build
from unit_review import prepare, apply


class UnitReviewTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.plan = dict(unit='Test', unitId=1, rooms=['Kitchen'], photos=[],
                         areas=[dict(name='Kitchen', description='Counter')])
        for i, decision in enumerate(['airbnb', 'keep', 'archive']):
            name = f'{i}.png'
            Image.new('RGB', (72+i, 60), 'blue').save(self.root/name)
            self.plan['photos'].append(dict(file=name, disposition=decision, room='Kitchen',
                                             reason='Wide', caption='Counter', alt='Blue counter'))
        self.review, self.images = prepare(self.plan, self.root)
        self.edits = json.loads(json.dumps(self.review))

    def test_large_unit_has_one_indexed_zip_with_cover_in_last_upload(self):
        from export_cover import packages
        photos = []
        for i in range(26):
            name = f'{i}.png'
            Image.new('RGB', (72+i, 60), 'blue').save(self.root/name)
            photos.append(dict(file=name, disposition='airbnb', room='Kitchen',
                               caption='Counter', alt='Blue counter', tone='keep'))
        refs = ['new:' + photo['file'] for photo in photos]
        build(dict(self.plan, reviewedUnit=True, photos=photos,
                   gallery=dict(private=refs, shared=[], firstFive=refs[::-1][:5])), self.root, self.root)
        path, = self.root.glob('*.zip')
        with zipfile.ZipFile(path) as archive:
            self.assertTrue(archive.comment.startswith(BUNDLE))
            ranges = json.loads(archive.comment[len(BUNDLE):])
            self.assertEqual(2, len(ranges))
            for key, (offset, size, digest) in zip(archive.namelist(), ranges):
                part = path.read_bytes()[offset:offset+size]
                self.assertEqual(archive.read(key), part)
                self.assertEqual(digest, hashlib.sha256(part).hexdigest())
        manifests = [json.loads(z.read('metadata.json')) for z in packages(path)]
        self.assertEqual([25, 1], [len(m['photos']) for m in manifests])
        self.assertEqual(manifests[0]['gallery'], manifests[1]['gallery'])
        lead = hashlib.sha256((self.root/'25.png').read_bytes()).hexdigest()
        self.assertEqual('new:'+lead, manifests[0]['gallery']['firstFive'][0])

    def test_existing_review_modes(self):
        ref = 'a'*32
        brief = self.root/'brief.zip'
        with zipfile.ZipFile(brief, 'w') as z:
            z.write(self.root/'0.png', 'photos/1.png')
            z.writestr('brief.json', json.dumps(dict(format='hausin-unit-brief-v1', unitId=1,
                revision='b'*64, airbnbOrder=[ref], photos=[dict(id=ref, source='unit',
                area='Other', file='photos/1.png', airbnb=True, alt='Old', caption='Before')])))
        plan = dict(self.plan, mode='update', photos=[])
        review, _ = prepare(plan, self.root, brief=brief)
        result = apply(plan, review, dict(review, approved=True))
        self.assertEqual([], result['unitUpdate']['decisions'])
        plan.update(mode='full', existing={ref:dict(room='Kitchen', decision='airbnb',
                    alt='Blue counter', reason='Shows kitchen')})
        review, _ = prepare(plan, self.root, brief=brief)
        result = apply(plan, review, dict(review, approved=True))
        self.assertEqual('full', result['unitUpdate']['mode'])
        self.assertEqual([dict(id=ref,room='Kitchen',decision='airbnb',caption='Counter',
                              alt='Blue counter')], result['unitUpdate']['decisions'])
        build(result,self.root,self.root)
        with zipfile.ZipFile(next(p for p in self.root.glob('*.zip') if p!=brief)) as z:
            metadata=json.loads(z.read('metadata.json'))
            self.assertEqual([],metadata['photos'])
            self.assertEqual(result['unitUpdate'],metadata['unitUpdate'])
            self.assertEqual('Counter',metadata['areas'][0]['description'])

    def test_round_trip(self):
        self.assertEqual(3, len(self.images))
        self.edits['approved'] = True
        self.edits['photos'][1].update(room='Other', disposition='airbnb')
        self.edits['photos'].reverse()
        self.edits['areas'][0]['description'] = 'Kitchen counter'
        build(apply(self.plan, self.review, self.edits), self.root, self.root)
        with zipfile.ZipFile(next(self.root.glob('*.zip'))) as z:
            doc = json.loads(z.read('metadata.json'))
            self.assertTrue(doc['reviewedUnit'])
            self.assertEqual(1, doc['unitId'])
            self.assertEqual('Kitchen counter', doc['areas'][0]['description'])
            self.assertEqual(['archive', 'airbnb', 'airbnb'], [p['disposition'] for p in doc['photos']])
            self.assertEqual('Other', doc['photos'][1]['room'])

    def test_first_five(self):
        brief = self.root/'brief.zip'
        photos = []
        with zipfile.ZipFile(brief, 'w') as z:
            for i, room in enumerate(['Gym', 'Elevator', 'Pool', 'Exterior', 'Bedroom 2', 'Living Room', 'Unassigned']):
                file = f'photos/{i:04}.png'
                z.write(self.root/'0.png', file)
                photos.append(dict(id=str(i)*32, file=file, area=room, source='unit' if i in (4,5) else 'condo', airbnb=True))
            z.writestr('brief.json', json.dumps(dict(format='hausin-unit-brief-v1', unitId=1, photos=photos)))
        review, images = prepare(self.plan, self.root, brief=brief)
        self.assertEqual(len(images), 9)
        self.assertEqual(['5'*32, '4'*32, '2'*32, 'new:0.png', '0'*32], review['firstFive'])
        picks = ['2'*32, 'new:0.png', '4'*32, '0'*32, '5'*32]
        for invalid in [picks[:-1], picks[:-1]+['6'*32], picks[:-1]+[picks[0]]]:
            with self.assertRaises(ValueError):
                apply(self.plan, review, dict(review, approved=True, firstFive=invalid))
        result = apply(self.plan, review, dict(review, approved=True, firstFive=picks))
        self.assertEqual(result['gallery']['private'], ['5'*32, 'new:0.png', '4'*32])
        self.assertEqual(result['gallery']['shared'], [str(i)*32 for i in (0,2,3,1)])
        build(result, self.root, self.root)
        with zipfile.ZipFile(self.root/'Test_01.zip') as z:
            import hashlib
            doc = json.loads(z.read('metadata.json'))
            picks[1] = 'new:'+hashlib.sha256(z.read(doc['photos'][0]['enhanced'])).hexdigest()
            self.assertEqual(doc['gallery']['firstFive'], picks)
            self.assertEqual(len(z.namelist()), 4)

    def test_description_sources(self):
        self.plan['rooms'].append('Exterior')
        for i, row in enumerate(self.plan['photos']):
            row['alt'] = f'View {i}'
            row.pop('caption')
        review, _ = prepare(self.plan, self.root)
        edits = dict(review, approved=True)
        result = apply(self.plan, review, edits)
        self.assertEqual([p['caption'] for p in result['photos']], ['Counter']*3)
        self.assertEqual([p['alt'] for p in result['photos']], ['View 0','View 1','View 2'])
        edits['photos'][1].update(room='Exterior', caption='Entrance')
        edits['photos'][2].update(room='Other', caption='Hallway')
        self.assertEqual([p['caption'] for p in apply(self.plan, review, edits)['photos']],
                         ['Counter','Entrance','Hallway'])
        edits['photos'][2]['caption'] = 'x'*251
        with self.assertRaises(ValueError):
            apply(self.plan, review, edits)

    def test_invalid_approval(self):
        for patch in [{}, dict(approved=True, unitId=2), dict(approved=True, photos=self.edits['photos'][:2])]:
            with self.assertRaises(ValueError):
                apply(self.plan, self.review, dict(self.edits, **patch))
        for patch in [dict(room=None), dict(room='Foreign'), dict(disposition='both')]:
            self.edits['photos'][0] = dict(self.review['photos'][0], **patch)
            with self.assertRaises(ValueError):
                apply(self.plan, self.review, dict(self.edits, approved=True))

    def test_changed_source(self):
        Image.new('RGB', (90, 60), 'green').save(self.root/'0.png')
        current, _ = prepare(self.plan, self.root, False)
        with self.assertRaises(ValueError):
            apply(self.plan, current, dict(self.edits, approved=True))
