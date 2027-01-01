"""Round-trip synthetic before/after decisions and branded output."""
import base64
import copy
import json
from pathlib import Path
import tempfile
import unittest
import zipfile

from PIL import Image
import condo_review
import unit_review
from export_cover import export
from package import build, enhance


class ComparisonTest(unittest.TestCase):
    def test_versions(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            image = Image.linear_gradient('L').rotate(90).resize((380, 245)).convert('RGB')
            image.save(root/'room.jpg')
            raw = (root/'room.jpg').read_bytes()
            adjusted = enhance(raw, 'room.jpg', 'auto')
            self.assertNotEqual(raw, adjusted)
            row = dict(file='room.jpg', room='Kitchen', alt='Test scene', caption='Counter', reason='Wide')
            area = dict(name='Kitchen', description='Counter')
            condo = dict(condo='Test', condoId=1, enabledAmenities={'Kitchen':True}, areas=[area],
                         photos=[dict(row,recommendation=dict(order=1,decision='use',reason='Wide'))])
            cover = dict(approved=True, icons=[dict(icon=i,label=i) for i in ('bed','location','beach','pool')])
            unit = dict(listing=dict(title='Test',summary='Sunny',property='Kitchen',customLink='https://airbnb.com/h/hausin-test203'),
                        unit='Test',unitId=1, rooms=['Kitchen'], areas=[area],cover=cover,
                        photos=[dict(row,disposition='airbnb')])
            brief = root/'brief.zip'
            with zipfile.ZipFile(brief,'w') as z:
                z.writestr('brief.json',json.dumps(dict(format='hausin-unit-brief-v1',unitId=1,photos=[])))
            path = root/'plan.json'
            path.write_text(json.dumps(unit))
            for module,plan,options in [(unit_review,unit,dict(brief=brief)),(condo_review,condo,{})]:
                review,images = module.prepare(plan,root,True,**options)
                self.assertEqual(set(images[0 if options else 1]),{'keep','auto'})
                self.assertEqual(review['photos'][0]['tone'],'auto')
                if options:
                    renderer = Path(__file__).resolve().parents[2]/'hausin-airbnb-listing/scripts/cover.cjs'
                    covers = module.cover_previews(path,root,review,renderer)['new:room.jpg']
                for tone in ['keep','auto','bad']:
                    edits = copy.deepcopy(review)
                    edits['approved']=True
                    edits['photos'][0]['tone']=tone
                    if tone=='bad':
                        with self.assertRaises(ValueError):
                            module.apply(copy.deepcopy(plan),review,edits)
                        continue
                    result = module.apply(copy.deepcopy(plan),review,edits)
                    folder=root/(module.__name__+tone)
                    folder.mkdir()
                    build(result,root,folder)
                    with zipfile.ZipFile(next(folder.glob('*.zip'))) as z:
                        item=json.loads(z.read('metadata.json'))['photos'][0]
                        self.assertEqual(z.read(item['enhanced']),raw if tone=='keep' else adjusted)
                        if options:
                            self.assertEqual(z.read('cover/cover.png'), base64.b64decode(covers[tone]))
                            self.assertIn('cover/overlay.png', z.namelist())
                            self.assertEqual(json.loads(z.read('listing.json'))['listing'], unit['listing'])
                    if options:
                        approved=folder/'approved.json'
                        approved.write_text(json.dumps(result))
                        export(approved,folder,folder/'cover.png')
                        self.assertEqual((folder/'cover.png').read_bytes(),base64.b64decode(covers[tone]))
