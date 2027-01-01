"""Offline unit photo review. Bind approval to this plan and the exact source files."""
import argparse
import subprocess
import tempfile
import re
import zipfile
import base64
import hashlib
import io
import json
from pathlib import Path

from PIL import Image
from package import photo_area, photo_versions, approved_tone, grouped_shared, individual, resolve_descriptions, MIB, enhance, require, text


def library_from(brief, unit, fingerprint, images, previews, update=None):
    library = []
    with zipfile.ZipFile(brief) as z:
        entries = z.infolist()
        require(len(entries) == len(set(z.namelist())) and sum(i.file_size for i in entries) <= 256*MIB
                and z.getinfo('brief.json').file_size <= 4*MIB, 'Check Unit Brief size and paths')
        raw = z.read('brief.json')
        fingerprint.update(hashlib.sha256(raw).digest())
        doc = json.loads(raw)
        require(doc['format'] == 'hausin-unit-brief-v1' and doc['unitId'] == unit, 'Wrong Unit Brief')
        if update is not None:
            require(re.fullmatch('[a-f0-9]{64}', doc.get('revision', '')) and isinstance(doc.get('airbnbOrder'), list),
                    'Download a fresh brief for an existing listing')
            update.update(revision=doc['revision'], previous=doc['airbnbOrder'][:5], branded=doc.get('branded', False))
        seen = set()
        private = [p for p in doc['photos'] if p['source'] != 'condo']
        shared = grouped_shared(dict(p, room=photo_area(p['area']), area=photo_area(p['area'])) for p in doc['photos'] if p['source'] == 'condo')
        for p in private + shared:
            file, ref = p['file'], p.get('id', '')
            require(re.fullmatch(r'photos/[0-9]+\.(webp|jpg|png)', file) and z.getinfo(file).file_size <= 8*MIB
                    and re.fullmatch('[a-f0-9]{32}', ref) and ref not in seen and file not in seen
                    and p['source'] in ('unit', 'condo'), 'Download a fresh Unit Brief with photo IDs')
            seen.update([file, ref])
            if (not (update and update.get('full') and p['source']=='unit') and p['area'].strip().lower() in ('', 'unassigned', 'archived')) or (
                    update is None and p['source'] == 'unit' and p.get('airbnb') is not True):
                continue
            data = z.read(file)
            fingerprint.update(hashlib.sha256(data).digest())
            library.append(dict(ref=ref, source=p['source'], room=p['area'], file=file, alt=p.get('alt') or p['area']))
            if update is not None and p['source'] == 'unit':
                previous = 'airbnb' if p.get('airbnb') else 'keep'
                library[-1].update(previous=previous, disposition=previous, description=p.get('description', ''),
                                   filename=p.get('originalFilename') or file, reason='Keep current selection')
            if previews:
                with Image.open(io.BytesIO(data)) as image:
                    require(image.width*image.height <= 32000000, 'Oversized preview')
                    image.thumbnail((720, 540))
                    out = io.BytesIO()
                    image.convert('RGB').save(out, 'JPEG', quality=88)
                    images.append(base64.b64encode(out.getvalue()).decode())
    return library


def sequence(rows, library):
    groups = ['living room', 'dining', 'kitchen|full kitchen', 'bedroom|sleeping area',
              'bathroom|full bath|half bath', 'balcony|terrace|patio', 'pool|hot tub|jacuzzi|rooftop',
              'office|workspace|working area', 'laundry|washing machine']
    def rank(item):
        room = item[1].lower().removeprefix('private ')
        number = re.search(r' (\d+)$', room)
        return (room == "other", next((i for i, pattern in enumerate(groups) if re.match(pattern, room)), len(groups)),
                re.sub(r' \d+$', '', room), int(number[1]) if number else 0)
    private = [('new:'+p['file'], p['room']) for p in rows if p['disposition'] == 'airbnb']
    private.extend((p['ref'], p['room']) for p in library if p['source'] == 'unit' and p.get('disposition', 'airbnb') == 'airbnb')
    return [ref for ref, _ in sorted(private, key=rank)], [p['ref'] for p in library if p['source'] == 'condo']


def default_five(private, shared, rows, library):
    rooms = {'new:'+r['file']: r['room'] for r in rows}
    rooms.update({r['ref']:r['room'] for r in library})
    def varied(ids, patterns):
        # Prefer distinct spaces, preserving the original order for the tail.
        remaining = list(ids)
        ordered = []
        for pattern in patterns:
            match = next((k for k in remaining if re.search(pattern, rooms[k], re.I)), None)
            if match:
                remaining.remove(match)
                ordered.append(match)
        seen = {rooms[k] for k in ordered}
        for k in remaining:
            if rooms[k] not in seen:
                ordered.append(k)
                seen.add(rooms[k])
        return ordered + [k for k in remaining if k not in ordered]
    unit = varied(private, ['living room', 'bedroom|sleeping', 'kitchen'])
    common = varied(shared, ['pool'])
    return unit[:2]+common[:1]+unit[2:3]+common[1:2]+unit[3:]+common[2:]


def validate(picks, eligible):
    require(isinstance(picks, list) and len(set(picks)) == len(picks) == min(5, len(eligible))
            and set(picks) <= set(eligible), 'Choose distinct eligible first five photos')


def prepare(plan, source, previews=True, brief=None):
    require(type(plan.get('unitId')) is int and plan['unitId'] > 0 and 'condo' not in plan, 'Check unit ID')
    text(plan['unit'], 255)
    rooms = [text(r, 100) for r in plan['rooms']]
    require(len(set(rooms)) == len(rooms) and not set(rooms) & {'Other', 'Unassigned', 'Archived'}, 'Check rooms')
    rooms.append('Other')
    areas = [dict(name=a['name'], description=text(a['description'], 250)) for a in plan.get('areas', []) if not individual(a['name'])]
    require(len({a['name'] for a in areas}) == len(areas) and all(a['name'] in rooms for a in areas), 'Check areas')
    areas.extend(dict(name=r, description='') for r in rooms
                 if not individual(r) and not any(a['name'] == r for a in areas))
    fingerprint = hashlib.sha256(json.dumps(plan, sort_keys=True).encode())
    photos, images, names = [], [], set()
    for item in plan['photos']:
        name = item['file']
        require(Path(name).name == name and name.casefold() not in names and chr(92) not in name, 'Check filename')
        names.add(name.casefold())
        path = source / name
        require(not path.is_symlink() and path.is_file() and path.stat().st_size <= 20*MIB, 'Check source file')
        raw = path.read_bytes()
        fingerprint.update(hashlib.sha256(raw).digest())
        tone, versions = photo_versions(raw, item, previews, fingerprint)
        if previews:
            images.append(versions)
        photos.append(dict(file=name, tone=tone, room=item.get('room'), disposition=item['disposition'],
                           caption=item.get('caption', ''), alt=text(item['alt'], 250),
                           reason=text(item['reason'], 500)))
    check(photos, rooms)
    mode = plan.get('mode', 'update' if plan.get('update') else 'new')
    require(mode in ('new', 'update', 'full'), 'Unknown processing mode')
    update = dict(full=mode == 'full') if mode != 'new' else None
    library = library_from(brief, plan['unitId'], fingerprint, images, previews, update) if brief else []
    if update is not None:
        require(brief and (update['full'] or ('listing' not in plan and 'cover' not in plan)), 'Updates preserve copy and branding')
        saved = {p['ref']: p for p in library if p['source'] == 'unit'}
        if update['full']:
            require(set(plan.get('existing', {})) == set(saved), 'Reassess every active unit photo by ID')
        for ref, proposal in plan.get('existing', {}).items():
            require(ref in saved and proposal['decision'] in ('archive','airbnb','keep'), 'Invalid unit photo')
            saved[ref].update(disposition=proposal['decision'], reason=text(proposal['reason'], 500))
            if update['full']:
                room = proposal['room']
                require(room in rooms, 'Choose a configured room or Other')
                saved[ref].update(room=room, alt=text(proposal['alt'], 250), caption=proposal.get('caption', ''))
        for area in ([] if update['full'] else areas):
            prior = next((p['description'] for p in saved.values() if p['room']==area['name'] and p['description']), '')
            if prior:
                area.update(description=prior, inherited=True)
    require(photos or library, 'Missing photos')
    private, shared = sequence(photos, library)
    candidates = private[:2]+shared[:1]+private[2:3]+shared[1:2]+private[3:]+shared[2:]
    if not update or update['full']:
        candidates = default_five(private, shared, photos, library)
    else:
        candidates = list(dict.fromkeys([r for r in update['previous'] if r in candidates] + candidates))
    picks = plan.get('firstFive', candidates[:5])
    validate(picks, candidates)
    return dict(update=update, firstFive=picks, library=library, linked=bool(brief), unitId=plan['unitId'], reviewId=fingerprint.hexdigest(), rooms=rooms,
                areas=areas, photos=photos), images


def check(photos, rooms):
    for photo in photos:
        room, decision = photo['room'], photo['disposition']
        require(room is None or room in rooms, 'Choose a listed room')
        require(decision in ('keep', 'archive', 'airbnb') and (room or decision != 'airbnb'),
                'Check photo decision and allocate Airbnb photos')


def apply(plan, expected, approved):
    require(approved.get('approved') is True and approved.get('reviewId') == expected['reviewId']
            and approved.get('unitId') == expected['unitId'], 'Wrong or unapproved review')
    rows = approved['photos']
    check(rows, expected['rooms'])
    original = {p['file']: p for p in plan['photos']}
    require(len(rows) == len(original) and {p['file'] for p in rows} == original.keys(), 'Changed photo set')
    require([a['name'] for a in approved['areas']] == [a['name'] for a in expected['areas']], 'Changed areas')
    gallery = {}
    if expected['linked']:
        library = [dict(p) for p in expected['library']]
        if expected.get('update'):
            choices = approved['library']
            require(len(choices)==len(library) and approved.get('firstFive'), 'Check the existing gallery')
            decisions = []
            for photo, choice in zip(library, choices):
                require(photo['ref']==choice['ref'], 'Unexpected photo ID')
                if photo['source'] != 'unit':
                    continue
                decision = choice['disposition']
                require(decision in ('archive','keep','airbnb'), 'Check existing decision')
                photo['disposition'] = decision
                if expected['update']['full']:
                    room = choice.get('room')
                    require(room in expected['rooms'], 'Invalid reviewed room')
                    photo['room'] = room
                    caption = choice.get('caption') if individual(room) else next(
                        (a['description'] for a in approved['areas'] if a['name']==room), '')
                    decisions.append(dict(id=photo['ref'], decision=decision, room=room,
                                          caption=text(caption, 250), alt=text(choice['alt'], 250)))
                elif decision != photo['previous']:
                    decisions.append(dict(id=photo['ref'], decision=decision))
            gallery['unitUpdate'] = dict(revision=expected['update']['revision'], decisions=decisions)
            if expected['update']['full']:
                gallery['unitUpdate']['mode'] = 'full'
            for old, new in zip(expected['areas'], approved['areas']):
                if old.get('inherited'):
                    require(old['description']==new['description'], 'Keep the saved room description')
        private, shared = sequence(rows, library)
        validate(approved.get('firstFive'), private+shared)
        gallery['gallery'] = dict(private=private, shared=shared, firstFive=approved['firstFive'])
    if expected['linked'] and 'cover' in plan:
        gallery['cover'] = plan['cover']
    if expected['linked'] and 'listing' in plan:
        gallery['listing'] = plan['listing']
    return resolve_descriptions(dict(**gallery, unit=plan['unit'], unitId=plan['unitId'], reviewedUnit=True,
                areas=[dict(name=a['name'], description=text(a['description'], 250)) for a in approved['areas'] if a['description'].strip()],
                photos=[dict(file=p['file'], tone=approved_tone(p),
                             room=p['room'], disposition=p['disposition'],
                             caption=p.get('caption', ''), alt=text(p['alt'], 250)) for p in rows]))


def cover_previews(plan_path, source, review, renderer):
    # Render from the same originals as export. Brief library files are thumbnails.
    covers = {}
    if review['library']:
        layer = subprocess.check_output(['node', str(renderer), str(plan_path.resolve()), '--layer'])
        covers['layer'] = base64.b64encode(layer).decode()
    with tempfile.TemporaryDirectory() as temp:
        for index, row in enumerate(review['photos']):
            path = source / row['file']
            with Image.open(path) as img:
                width, height = img.size
                if img.getexif().get(274) in (5, 6, 7, 8):
                    width, height = height, width
            if width <= height:
                continue
            versions = covers['new:' + row['file']] = {}
            original = path.read_bytes()
            for tone in ('keep', 'auto'):
                if tone == 'auto':
                    adjusted = enhance(original, row['file'], 'auto')
                    if adjusted == original:
                        continue
                    path = Path(temp) / (str(index) + path.suffix)
                    path.write_bytes(adjusted)
                output = Path(temp) / f'{index}-{tone}.png'
                subprocess.run(['node', str(renderer), str(plan_path.resolve()), str(path.resolve()), str(output)], check=True)
                # Bound offline HTML size for large originals only after compositing.
                with Image.open(output) as rendered:
                    if rendered.width > 1440:
                        rendered.thumbnail((1440, 1440), Image.Resampling.LANCZOS)
                        data = io.BytesIO()
                        rendered.save(data, 'PNG')
                        raw = data.getvalue()
                    else:
                        raw = output.read_bytes()
                versions[tone] = base64.b64encode(raw).decode()
    return covers


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('plan', type=Path)
    parser.add_argument('source', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--brief', type=Path)
    parser.add_argument('--approval', type=Path)
    args = parser.parse_args()
    plan = json.loads(args.plan.read_text(encoding='utf-8'))
    renderer = None
    if args.brief and plan.get('mode', 'update' if plan.get('update') else 'new') == 'new' or 'cover' in plan:
        cover = plan.get('cover') or {}
        require(cover.get('approved') is True, 'Get explicit approval of the cover icons or plain photo before tour suggestions')
        if cover.get('icons') != []:
            renderer = Path(__file__).resolve().parents[2]/'hausin-airbnb-listing/scripts/cover.cjs'
            subprocess.check_output(['node', str(renderer), str(args.plan.resolve()), '--svg'])
    review, images = prepare(plan, args.source, not args.approval, args.brief)
    if args.approval:
        result = json.dumps(apply(plan, review, json.loads(args.approval.read_text(encoding='utf-8'))), indent=2)
    else:
        covers = cover_previews(args.plan, args.source, review, renderer) if renderer else None
        payload = json.dumps([review, images, covers]).replace('<', r'\u003c')
        result = Path(__file__).with_name('unit_review.html').read_text(encoding='utf-8').replace('__DATA__', payload)
        comparison = Path(__file__).with_name('comparison.html').read_text(encoding='utf-8')
        result = result.replace('<!--comparison-->', comparison, 1)
    with args.output.open('x', encoding='utf-8') as output:
        output.write(result)
