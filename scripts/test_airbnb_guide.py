"""Offline integration test using generated PNGs, in-memory storage and no application server."""
import json
from pathlib import Path
from subprocess import run
from tempfile import TemporaryDirectory
import unittest
from zipfile import ZipFile

from airbnb_guide import build


class Handoff(unittest.TestCase):
    def test_round_trip(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            brief = run(['php', '-r', r"""
require "vendor/autoload.php";
use App\Service\PropertyPhotos\{Gallery,ListingExport,UnitPictures};
use App\Service\Storage\PrivateFiles;
$files = new PrivateFiles(':memory:');
$gallery = new Gallery($files);
$pictures = new UnitPictures($files, $gallery);
for ($i = 0; $i < 7; ++$i) {
    ob_start();
    imagepng(imagecreatetruecolor(21 + $i, 30));
    $bytes = ob_get_clean();
    if ($i < 5) $gallery->upload('unit', 1, 1, $bytes, 'other', 'source'.$i.'.png');
    else $shared[] = $gallery->upload('condo', 2, 1, $bytes, area: $i === 5 ? 'Exterior' : 'Elevator');
}
$view = $pictures->view(1, 2);
(new ListingExport($gallery))->download(['unitId'=>1]+$view,['format'=>'brief','revision'=>$view['revision']])->sendContent();
"""], capture_output=True, check=True).stdout
            (root/'brief.zip').write_bytes(brief)
            with ZipFile(root/'brief.zip') as z:
                manifest = json.loads(z.read('brief.json'))
            files = [p['file'] for p in manifest['photos']]
            self.assertEqual(len(files), 7)
            self.assertEqual('Other', manifest['photos'][-1]['area'])
            plan = dict(unitId=1, order=[files[i] for i in (0, 1, 5, 2, 3, 6)],
                        omit={files[4]: '<script>bad()</script>'},
                        listing=dict(title='Test', summary='Summary', property='Home', access='Pool', notes='Quiet', publicAlias='garden'))
            build(root/'brief.zip', plan, root)
            guide = (root/'Airbnb_Guide.html').read_text()
            self.assertIn('Shared · Additional photos (1)', guide)
            self.assertNotIn('Elevator', guide)
            self.assertNotIn('<script>', guide)
            self.assertEqual(guide.count('<article>'), 7)
            self.assertEqual(guide.count('<b>'), 5)
            self.assertEqual(guide.count('Unit · Other (4)'), 1)
            run(['php','-r',r"""
require "vendor/autoload.php";
use App\Service\PropertyPhotos\AirbnbPackage;
if (AirbnbPackage::draft($argv[1],1)['title'] !== 'Test') exit(1);
if (AirbnbPackage::draft($argv[1],1)['publicAlias'] !== 'garden') exit(3);
try { AirbnbPackage::draft($argv[1],2); exit(2); }
catch (Symfony\Component\HttpKernel\Exception\BadRequestHttpException) {}
""",str(root/'Airbnb_Listing.zip')],check=True)
            refs = [p['id'] for p in manifest['photos']]
            gallery = dict(firstFive=[refs[i] for i in [5,1,3,0,2]], private=refs[:4], shared=refs[5:])
            build(root/'brief.zip', dict(plan, gallery=gallery), root/'combined')
            combined = (root/'combined/Airbnb_Guide.html').read_text()
            self.assertEqual(combined.count('<article>'), 7)
            plan['order'].pop()
            with self.assertRaises(ValueError):
                build(root/'brief.zip', plan, root/'wrong')


if __name__ == '__main__':
    unittest.main()
