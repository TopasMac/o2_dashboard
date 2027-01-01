"""Prepare existing condo photos for offline review, preserving dashboard identities."""
import hashlib
import json
from pathlib import Path
import re
import sys
import zipfile

from package import condo_destinations, photo_area, photo_tag, require, MIB


def unpack(path, folder, mode='update'):
    require(mode in ('update','full'), 'Choose update or full')
    folder.mkdir(mode=0o700)
    source = folder / 'photos'
    source.mkdir()
    with zipfile.ZipFile(path) as archive:
        names = archive.namelist()
        require(len(set(names)) == len(names) and archive.getinfo('condo.json').file_size <= 8 * MIB
                and sum(i.file_size for i in archive.infolist()) <= 552 * MIB, 'Invalid brief size or repeated files')
        data = json.loads(archive.read('condo.json'))
        require(data['snapshotVersion'] == 1 and re.fullmatch('[a-f0-9]{64}', data['revision']), 'Invalid snapshot')
        plan = {k: data[k] for k in ('condo', 'condoId', 'enabledAmenities')}
        destinations = condo_destinations(plan)
        areas = [dict(name=a['key'], description=a['description'])
                 for a in data['areas'] if a['key'] in destinations
                 and a.get('description')]
        plan.update(mode=mode, baseRevision=data['revision'], baseline={}, photos=[], areas=areas,
                    originalAreas=[a.copy() for a in areas])
        # Ignore the offline guide. Its HTML is never opened or treated as instructions.
        expected = {'condo.json', *(p['file'] for p in data['photos'])}
        require(set(names) in (expected, expected | {'photo-guide.html'}), 'Unexpected files')
        for i, photo in enumerate(data['photos'], 1):
            ident, file = photo['id'], photo['file']
            prefix = 'archived/thumbnails/' if photo['archived'] else 'photos/'
            require(re.fullmatch('[a-f0-9]{32}', ident) and ident not in plan['baseline']
                    and re.fullmatch(prefix + ident + r'\.(jpg|png|webp)', file)
                    and archive.getinfo(file).file_size <= 20 * MIB, 'Invalid existing photo')
            raw = archive.read(file)
            require(hashlib.sha256(raw).hexdigest() == photo['sha256'], 'Photo changed inside brief')
            name = Path(file).name
            (source / name).write_bytes(raw)
            row = {k: photo.get(k) or '' for k in ('caption', 'alt')}
            room = photo_area(photo['room'])
            row.update(tag=photo.get('tag') or photo_tag(photo['room']), file=name, existingId=ident, room=room if room in destinations else None,
                       recommendation=dict(order=i, decision='archive' if photo['archived'] else 'use',
                                           reason=(photo.get('recommendation') or {}).get('reason') or 'Current allocation'))
            plan['photos'].append(row)
            saved = dict(row['recommendation'], order=(photo.get('recommendation') or {}).get('order'))
            plan['baseline'][ident] = dict(row, recommendation=saved, sha256=photo['sha256'])
    if mode == 'full':
        plan['areas'] = []
        for row in plan['photos']:
            if row['recommendation']['decision'] != 'archive':
                row.update(room=None, caption='', alt='', recommendation=dict(order=row['recommendation']['order'],
                           decision='review', reason='Reassess this photo'))
    for filename, value in [('context.json', data), ('plan.json', plan)]:
        (folder / filename).write_text(json.dumps(value, indent=2, ensure_ascii=False), encoding='utf-8')
    return plan


if __name__ == '__main__':
    unpack(Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3] if len(sys.argv)>3 else 'update')
