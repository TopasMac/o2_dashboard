"""Render the approved cover from the exact photo selected for the import ZIP."""
import hashlib
import io
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import zipfile

from package import BUNDLE, MIB, require


def packages(path):
    with zipfile.ZipFile(path) as archive:
        if not archive.comment.startswith(BUNDLE):
            yield archive
            return
        for entry in archive.infolist():
            require(entry.file_size <= 128*MIB, 'Oversized batch')
            with zipfile.ZipFile(io.BytesIO(archive.read(entry))) as part:
                yield part


def export(plan_path, folder, output):
    plan = json.loads(plan_path.read_text())
    ref = plan['gallery']['firstFive'][0]
    require(plan.get('reviewedUnit') and ref.startswith('new:'), 'Use a reviewed new photo')
    candidates, leads = [], []
    for path in folder.glob('*.zip'):
        for z in packages(path):
            doc = json.loads(z.read('metadata.json'))
            require(doc.get('unitId') == plan['unitId'] and doc.get('reviewedUnit'), 'Wrong unit package')
            if 'gallery' in doc:
                leads.append(doc['gallery']['firstFive'][0])
            for photo in doc['photos']:
                if 'new:' + photo['originalFilename'] == ref:
                    name = photo['enhanced']
                    require(photo['disposition'] == 'airbnb' and z.getinfo(name).file_size <= 20*MIB, 'Invalid cover')
                    candidates.append(z.read(name))
    require(len(candidates) == 1, 'Expected exactly one matching cover')
    data = candidates[0]
    require(set(leads) == {'new:' + hashlib.sha256(data).hexdigest()}, 'Check the reviewed gallery and cover hash')
    renderer = Path(__file__).resolve().parents[2]/'hausin-airbnb-listing/scripts/cover.cjs'
    with tempfile.TemporaryDirectory() as directory:
        image = Path(directory)/'selected'
        image.write_bytes(data)
        subprocess.run(['node', str(renderer), str(plan_path.resolve()), str(image), str(output.resolve())], check=True)


if __name__ == '__main__':
    export(*map(Path, sys.argv[1:]))
