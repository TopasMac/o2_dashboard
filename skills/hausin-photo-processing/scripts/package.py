"""Create local HausIn v2 packages from individually reviewed photo descriptions."""
import base64
import subprocess
import hashlib
import io
import json
import re
import sys
import tempfile
import unicodedata
import zipfile
from pathlib import Path

from PIL import Image, ImageOps

MIB = 1024 ** 2
FORMATS = {'.jpg': 'JPEG', '.jpeg': 'JPEG', '.png': 'PNG', '.webp': 'WEBP'}


def require(ok, message):
    if not ok:
        raise ValueError(message)


def text(value, limit):
    require(isinstance(value, str) and 0 < len(value.strip()) <= limit,
            f'Expected nonempty text up to {limit} characters')
    return value.strip()


PHOTO_TAGS = ('Elevator', 'Front Desk', 'Security')


def photo_tag(room):
    return next((tag for tag in PHOTO_TAGS if isinstance(room, str) and tag.lower() == room.strip().lower()), '')


def photo_area(room):
    return 'Other' if photo_tag(room) else room


def condo_destinations(plan):
    return {name: value for name, value in plan['enabledAmenities'].items() if photo_area(name) == name} | {'Exterior': True, 'Other': True}


def grouped_shared(rows):
    """Keep ranked views together, with service areas and extras at the end."""
    groups = {}
    for row in rows:
        groups.setdefault(photo_area(row['room']) or 'Other', []).append(row)
    tail = {'exterior': 3, 'other': 4}
    return [row for room in sorted(groups, key=lambda k: tail.get(k.strip().lower(), 0))
            for row in groups[room]]


def individual(room):
    return not room or room.casefold() in ('other', 'exterior', 'unassigned')


def resolve_descriptions(plan):
    descriptions = {a['name']: a['description'] for a in plan.get('areas', [])}
    for row in plan['photos']:
        room = row.get('room')
        old = plan.get('baseline', {}).get(row.get('existingId'))
        if old and old['recommendation']['decision'] == row['recommendation']['decision'] == 'archive':
            continue
        if room and not individual(room):
            require(room in descriptions, f'Missing description for {room}')
            row['caption'] = text(descriptions[room], 250)
        else:
            row['caption'] = text(row.get('caption'), 250)
        row['alt'] = text(row.get('alt'), 250)
    return plan


def check_image(image, name):
    require(image.format == FORMATS.get(Path(name).suffix.lower()), f'Check image format: {name}')
    require(image.width * image.height <= 32000000 and max(image.size) <= 16000
            and not getattr(image, 'is_animated', False), f'Unsupported dimensions or animation: {name}')
    image.load()


def enhance(raw, filename, tone):
    require(tone in ('auto', 'keep'), 'Expected auto or keep')
    with Image.open(io.BytesIO(raw)) as source:
        check_image(source, filename)
        # Leave non-RGB, transparency and HDR gain maps intact.
        if (tone == 'keep' or source.mode != 'RGB' or 'transparency' in source.info
                or b'hdrgm:' in raw or b'urn:com:apple:photo:2020:aux:hdrgainmap' in raw):
            return raw
        size = ImageOps.exif_transpose(source).size
        result = subprocess.check_output(['node', str(Path(__file__).with_name('enhance.cjs'))], input=raw)
        if len(result) > 20 * MIB:
            return raw
        with Image.open(io.BytesIO(result)) as copy:
            check_image(copy, filename)
            require(copy.size == size, 'Unexpected resolution change')
        return result


def photo_versions(raw, row, previews, fingerprint):
    """Bind approval to the exact available versions, including the processing recipe."""
    def preview(data):
        with Image.open(io.BytesIO(data)) as image:
            check_image(image, row['file'])
            thumb = ImageOps.exif_transpose(image)
            thumb.thumbnail((960, 720))
            buf = io.BytesIO()
            thumb.convert('RGB').save(buf, 'JPEG', quality=94)
            return base64.b64encode(buf.getvalue()).decode()

    adjusted = raw if 'existingId' in row else enhance(raw, row['file'], 'auto')
    fingerprint.update(hashlib.sha256(adjusted).digest())
    versions = {'keep': preview(raw)} if previews else {}
    if previews and adjusted != raw:
        versions['auto'] = preview(adjusted)
    tone = row.get('tone', 'auto') if adjusted != raw else 'keep'
    require(tone in ('auto', 'keep'), 'Invalid photo version')
    return tone, versions


def approved_tone(row):
    require(row.get('tone') in ('auto', 'keep'), 'Select Before or After for each photo')
    return row['tone']


def manifest(owner, batch, areas):
    return json.dumps(dict(version=2, **owner, areas=areas, photos=[row for row, _ in batch]),
                      ensure_ascii=False, indent=2).encode()


def write_batch(folder, owner, slug, number, batch, areas, assets=None):
    path = folder / f'{slug}_{number:02}.zip'
    data = manifest(owner, batch, areas)
    require(len(data) <= 512 * 1024, 'Metadata exceeds 512 KiB')
    entries = {'metadata.json': data, **(assets or {})}
    for row, copy in batch:
        entries[row['enhanced']] = copy.read_bytes()
    with zipfile.ZipFile(path, 'x', compression=zipfile.ZIP_STORED) as archive:
        for key, content in entries.items():
            archive.writestr(key, content)
    require(path.stat().st_size <= 128 * MIB, 'Archive exceeds 128 MiB')
    with zipfile.ZipFile(path) as archive:
        require(len(archive.namelist()) == len(entries), 'Missing file')
        for key, content in entries.items():
            require(archive.read(key) == content, f'Invalid ZIP entry {key}')


def snapshot_delta(plan, source, owner):
    baseline = plan['baseline']
    pending = set(baseline)
    fresh, changes = [], []
    hashes = {b['sha256'] for b in baseline.values()}
    for row in plan['photos']:
        ident = row.get('existingId')
        if ident is None:
            fresh.append(row)
            continue
        require(ident in pending, 'Unknown or repeated photo ID')
        pending.remove(ident)
        old = baseline[ident]
        name = row['file']
        require(name == old['file'] and Path(name).name == name and not (source / name).is_symlink()
                and hashlib.sha256((source / name).read_bytes()).hexdigest() == old['sha256'],
                'Existing file changed')
        rec = row['recommendation']
        if rec['decision'] == old['recommendation']['decision'] == 'archive':
            continue
        edits = {k: text(row[k], limit) for k, limit in
                 [('caption', 1000), ('alt', 250)] if row[k] != old[k]}
        if row['room'] == 'Other' and row['tag'] != old.get('tag', ''):
            edits['tag'] = row['tag']
        if edits or rec != old['recommendation'] or row['room'] != old['room']:
            require(row['room'] is None or row['room'] in condo_destinations(plan), 'Invalid room')
            changes.append(dict(edits, id=ident, room=row['room'], recommendation=rec))
    require(not pending and len(changes) <= 500, 'Missing IDs or too many updates')
    owner.update(baseRevision=plan['baseRevision'], changes=changes)
    return dict(plan, photos=fresh, areas=[a for a in plan['areas'] if a not in plan['originalAreas']]), hashes


BUNDLE = b'hausin-batches-v1:'


def build(plan, source, output):
    with tempfile.TemporaryDirectory(dir=output) as tmp:
        _build(plan, source, output, Path(tmp))


def _build(plan, source, output, spool):
    shared = 'condo' in plan
    require(shared != ('unit' in plan), 'Choose one unit or condo')
    name = text(plan['condo' if shared else 'unit'], 255)
    slug = re.sub('[^A-Za-z0-9_-]+', '_', name)[:80]
    refs = {}
    assets = {}
    branded = plan.get('cover', {}).get('icons')
    if branded:
        require(plan.get('reviewedUnit') and plan.get('gallery', {}).get('firstFive'), 'Approve a cover photo')
        renderer = Path(__file__).resolve().parents[2]/'hausin-airbnb-listing/scripts/cover.cjs'
        def render_asset(source=None):
            with tempfile.TemporaryDirectory() as tmp:
                spec = Path(tmp)/'cover.json'
                spec.write_text(json.dumps(dict(unitId=plan['unitId'], cover=plan['cover'])))
                cmd = ['node', str(renderer), str(spec)]
                if source is None:
                    return subprocess.check_output(cmd+['--layer'])
                image = Path(tmp)/'image'
                image.write_bytes(source)
                output = Path(tmp)/'cover.png'
                subprocess.run(cmd+[str(image), str(output)], check=True)
                return output.read_bytes()
        assets['cover/overlay.png'] = render_asset()
        require(len(assets['cover/overlay.png']) <= 256*1024, 'Oversized branding layer')
    owner = {'unit': name}
    if shared:
        ident = plan.get('condoId')
        enabled = plan.get('enabledAmenities')
        require(type(ident) is int and ident > 0 and isinstance(enabled, dict) and 'unitId' not in plan,
                'Use the downloaded condo brief')
        owner = {'condo': name, 'condoId': ident}
        require(plan.get('approvedCondo') is True, 'Finish the condo review before packaging')
        owner['approvedCondo'] = True
        if 'neighborhoodOutput' in plan:
            owner['neighborhoodOutput'] = text(plan['neighborhoodOutput'], 6000)
        for field in ('guestAccess', 'otherThingsToNote'):
            if field in plan:
                require('neighborhoodOutput' in owner, 'Approve shared content together')
                owner[field] = text(plan[field], 6000)
        enabled = condo_destinations(plan)
        for row in plan['photos']:
            tag = row.get('tag', photo_tag(row.get('room')))
            row['room'] = photo_area(row.get('room'))
            row['tag'] = tag if row['room'] == 'Other' else ''
            require(row['tag'] in ('', *PHOTO_TAGS), 'Invalid photo tag')
        plan = dict(plan, areas=[a for a in plan.get('areas', []) if photo_area(a['name']) == a['name']])
        slug = f'condo_{ident}_{slug}'
    else:
        require('condoId' not in plan and 'enabledAmenities' not in plan, 'Keep condo data separate')
    reviewed = 'reviewedUnit' in plan
    if reviewed:
        require(not shared and plan['reviewedUnit'] is True and type(plan.get('unitId')) is int
                and plan['unitId'] > 0, 'Check reviewed unit identity')
        owner.update(unitId=plan['unitId'], reviewedUnit=True)
    if reviewed or shared or any(a.get('description') for a in plan.get('areas', [])):
        plan = dict(plan, areas=[a for a in plan.get('areas', []) if not individual(a['name'])])
        owner['roomDescriptions'] = True
        resolve_descriptions(plan)
    existing = set()
    if shared and 'baseRevision' in plan:
        plan, existing = snapshot_delta(plan, source, owner)
    else:
        require('baseline' not in plan and all('existingId' not in row for row in plan['photos']), 'Missing snapshot')
    require(isinstance(plan['photos'], list) and (plan['photos'] or (reviewed and plan.get('gallery')) or 'neighborhoodOutput' in owner or owner.get('changes') or (existing and plan.get('areas'))), 'Missing photos')
    areas = []
    area_names = set()
    supplied = plan.get('areas', [])
    require(isinstance(supplied, list) and len(supplied) <= 100, 'Check area list')
    for item in supplied:
        area = {k: text(item[k], limit) for k, limit in
                [('name', 100), ('description', 250)]}
        require(not shared or area['name'] in enabled, 'Use a configured shared area')
        key = area['name'].casefold()
        require(key not in area_names, 'Duplicate area name')
        area_names.add(key)
        areas.append(area)
    if 'unitUpdate' in plan:
        full = plan['unitUpdate'].get('mode') == 'full'
        require(reviewed and 'gallery' in plan and (full or ('cover' not in plan and 'listing' not in plan)),
                'Only update unit photos')
        owner['unitUpdate'] = plan['unitUpdate']
        # Existing room descriptions were used for captions, never rewrite them.
        if not full:
            areas = []
    if reviewed and 'listing' in plan:
        listing = plan['listing']
        limits = dict(title=50, summary=500, property=10000, access=10000, notes=10000)
        if 'publicAlias' in listing:
            require(re.fullmatch('[a-z]+(?:-[a-z]+)*', listing['publicAlias']), 'Invalid alias')
            limits['publicAlias'] = 40
        elif 'customLink' in listing:
            require(re.fullmatch(r'https://airbnb\.com/h/hausin-[a-z0-9]+(?:-[a-z0-9]+)*', listing['customLink']), 'Invalid custom link')
            limits = dict(title=50, summary=500, property=10000, customLink=68)
        require(set(listing) == set(limits) and 'gallery' in plan, 'Check approved listing fields')
        fields = {key: text(listing[key], bound) for key, bound in limits.items()}
        assets['listing.json'] = json.dumps(dict(format='hausin-listing-v1', unitId=plan['unitId'],
            listing=fields), ensure_ascii=False).encode()
        require(len(assets['listing.json']) <= 100000, 'Listing too large')
    names, hashes, orders = set(), set(), set()
    replacements = {c['id'] for c in owner.get('changes', []) if c['recommendation']['decision'] == 'archive'}
    pending = []
    for index, item in enumerate(plan['photos'], 1):
        name = item['file']
        require(isinstance(name, str) and name and '/' not in name and chr(92) not in name
                and not any(unicodedata.category(c).startswith('C') for c in name)
                and name.casefold() not in names, f'Unsafe or repeated filename: {name}')
        names.add(name.casefold())
        path = source / name
        require(not path.is_symlink() and path.is_file() and path.stat().st_size <= 20 * MIB,
                f'Missing, linked or oversized input: {name}')
        row = {k: text(item[k], limit) for k, limit in
               [('caption', 1000), ('alt', 250)]}
        room = item.get('room')
        if shared and room == 'Other' and item.get('tag'):
            row['tag'] = item['tag']
        require(not shared or room is None or room in enabled, 'Choose an enabled amenity or null')
        row.update(room=None if room is None else text(room, 100), originalFilename=name,
                   enhanced=f'enhanced/{slug}_{index:03}{path.suffix.lower()}')
        if item.get('replaces'):
            target = item['replaces']
            require(shared and target in replacements and item['recommendation']['decision'] == 'use', 'Invalid replacement')
            replacements.remove(target)
            row['replaces'] = target
        require(not shared or 'recommendation' in item, 'Missing condo review decision')
        if reviewed:
            decision = item.get('disposition')
            require(decision in ('airbnb', 'keep', 'archive') and 'recommendation' not in item,
                    'Every reviewed photo needs one decision')
            require(decision != 'airbnb' or room, 'Allocate each Airbnb photo first')
            row['disposition'] = decision
        else:
            require('disposition' not in item, 'Approve unit decisions before packaging')
        if 'recommendation' in item:
            rec = item['recommendation']
            rank = rec['order']
            require(type(rank) is int and rank > 0 and rank not in orders, 'Check guide order')
            orders.add(rank)
            require(rec['decision'] in ('use', 'archive'), 'Check guide decision')
            row['recommendation'] = dict(order=rank, decision=rec['decision'], reason=text(rec['reason'], 500))
        if shared and 'originalFilename' in item:
            original = item['originalFilename']
            require(isinstance(original, str) and '/' not in original and chr(92) not in original
                    and Path(original).suffix.lower() in FORMATS and len(original.encode()) <= 1024
                    and not any(unicodedata.category(c).startswith('C') for c in original), 'Check source filename')
            row['originalFilename'] = original
        raw = path.read_bytes()
        digest = hashlib.sha256(raw).digest()
        require(digest.hex() not in existing and digest not in hashes, f'Duplicate original: {name}')
        copy = enhance(raw, name, item.get('tone', 'auto'))
        final_digest = hashlib.sha256(copy).digest()
        require(final_digest not in hashes, f'Duplicate final photo: {name}')
        if reviewed and row['disposition'] == 'airbnb':
            refs['new:'+name] = 'new:'+final_digest.hex()
            if branded and 'new:'+name == plan['gallery']['firstFive'][0]:
                assets['cover/cover.png'] = render_asset(copy)
                require(len(assets['cover/cover.png']) <= 20*MIB, 'Cover exceeds 20 MiB')
        hashes.update([digest, final_digest])
        print(name, 'unchanged' if copy == raw else 'tone adjusted', '—', row['room'] or 'Unassigned')
        saved = spool / str(index)
        saved.write_bytes(copy)
        pending.append((row, saved))
    if reviewed and 'gallery' in plan:
        owner['gallery'] = {key: [refs.get(ref, ref) for ref in plan['gallery'][key]]
                            for key in ('private', 'shared', 'firstFive')}
        if 'cover' in plan:
            owner['gallery']['branded'] = bool(branded)
    # Repeat the same review context in each independently validated upload.
    # Only the first needs the optional rendered proof.
    parts = [[]]
    overhead = sum(map(len, assets.values()))
    size = overhead
    for row, saved in pending:
        length = saved.stat().st_size
        if len(parts[-1]) == 25 or size + length > 127 * MIB:
            parts.append([])
            size = overhead - len(assets.get('cover/cover.png', b''))
        parts[-1].append((row, saved))
        size += length
    if len(parts) == 1:
        write_batch(output, owner, slug, 1, parts[0], areas, assets)
        return
    require(len(parts) <= 8, 'Import exceeds eight upload batches')
    index = []
    with zipfile.ZipFile(output / f'{slug}.zip', 'x') as bundle:
        for number, batch in enumerate(parts, 1):
            fields = dict(owner, batch=dict(number=number, total=len(parts)))
            write_batch(spool, fields, slug, number, batch, areas, assets)
            assets.pop('cover/cover.png', None)
            path = spool / f'{slug}_{number:02}.zip'
            length = path.stat().st_size
            key = f'part-{number:02}.zip'
            bundle.write(path, key, compress_type=zipfile.ZIP_STORED)
            index.append([bundle.fp.tell() - length, length, hashlib.sha256(path.read_bytes()).hexdigest()])
        bundle.comment = BUNDLE + json.dumps(index).encode('ascii')


if __name__ == '__main__':
    if len(sys.argv) != 4:
        sys.exit('Usage: package.py PLAN.json SOURCE_FOLDER NEW_OUTPUT_FOLDER')
    plan_path, source, target = map(Path, sys.argv[1:])
    require(not target.exists(), 'Use a new output folder')
    with tempfile.TemporaryDirectory(dir=target.parent) as temp:
        folder = Path(temp) / 'packages'
        folder.mkdir()
        build(json.loads(plan_path.read_text(encoding='utf-8')), source, folder)
        folder.rename(target)
    for result in sorted(target.glob('*.zip')):
        print(result.resolve())
