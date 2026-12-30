"""Build an offline review or apply an approved decision file to the exact source plan."""
import argparse
import hashlib
import json
from pathlib import Path

from package import condo_destinations, photo_area, photo_tag, PHOTO_TAGS, photo_versions, approved_tone, grouped_shared, individual, resolve_descriptions, require, text, MIB


def prepare(plan, source, thumbnails):
    mode = plan.get('mode', 'update' if 'baseline' in plan else 'new')
    require(mode in ('new','update','full'), 'Unknown processing mode')
    if mode == 'full':
        require('baseline' in plan and not plan.get('additionalOnly'), 'Review condo content and all existing photos')
        ids = [p['existingId'] for p in plan['photos'] if 'existingId' in p]
        require(len(ids)==len(set(ids)) and set(ids)==set(plan['baseline']), 'Review every condo photo ID')
    ident = plan['condoId']
    require(type(ident) is int and ident > 0, 'Check condo ID')
    enabled = list(condo_destinations(plan))
    areas = [dict(name=a['name'], description=a['description']) for a in plan.get('areas', []) if photo_area(a['name']) == a['name'] and not individual(a['name'])]
    names = [a['name'] for a in areas]
    require(len(names) == len(set(names)) and set(names) <= set(enabled), 'Check area names')
    areas.extend(dict(name=r, description='') for r in enabled if not individual(r) and r not in names)
    fingerprint = hashlib.sha256(json.dumps(plan, sort_keys=True).encode())
    photos = []
    images = {}
    for i, row in enumerate(plan['photos'], 1):
        name = row['file']
        path = source / name
        require(name == path.name and not path.is_symlink() and path.is_file()
                and path.stat().st_size <= 20 * MIB, 'Check photo path or size')
        raw = path.read_bytes()
        fingerprint.update(hashlib.sha256(raw).digest())
        tone, versions = photo_versions(raw, row, thumbnails, fingerprint)
        if thumbnails:
            images[i] = versions
        rec = row['recommendation']
        room = photo_area(row.get('room'))
        require(room is None or room in enabled, 'Unknown area')
        require(rec['decision'] in ('use', 'archive'), 'Unknown decision')
        label = name
        if 'existingId' in row:
            old = plan['baseline'][row['existingId']]
            label = ('Archived preview' if old['recommendation']['decision'] == 'archive' else 'Existing') + ' · ' + name
        photos.append(dict(id=i, tag=row.get('tag') or photo_tag(row.get('room')), existingId=row.get('existingId'), replaces=row.get('replaces'),
                           archived='existingId' in row and old['recommendation']['decision'] == 'archive', tone=tone, file=label, room=room, decision=rec['decision'], reason=rec['reason'],
                           order=rec['order'], caption=row.get('caption',''), alt=row.get('alt','')))
    require(len({p['order'] for p in photos}) == len(photos), 'Duplicate photo rank')
    return dict(mode=mode, condoId=ident, reviewId=fingerprint.hexdigest(), areas=areas, photos=photos), images


def apply(plan, expected, review):
    require(review.get('approved') is True and review.get('reviewId') == expected['reviewId']
            and review.get('condoId') == expected['condoId'], 'Wrong or unapproved review')
    for key, field in [('areas', 'name'), ('photos', 'id')]:
        require(sorted(x[field] for x in review[key]) == sorted(x[field] for x in expected[key]),
                'Missing, duplicated or unknown review entries')
    plan['areas'] = [{k: text(a[k], 100 if k == 'name' else 250)
                      for k in ('name', 'description')} for a in review['areas'] if a['description'].strip()]
    order = []
    targets = {p['existingId']: p['id'] for p in expected['photos'] if p['existingId'] and not p['archived']}
    archived = {p['id'] for p in review['photos'] if p['decision'] == 'archive'}
    for edit in review['photos']:
        idx = edit['id']
        require(type(idx) is int and idx > 0, 'Invalid photo ID')
        photo = plan['photos'][idx - 1]
        room, decision = edit['room'], edit['decision']
        require(expected['photos'][idx - 1]['file'] == edit['file'] and decision in ('use', 'archive')
                and (room is None or room in condo_destinations(plan)), 'Invalid allocation')
        photo.pop('replaces', None)
        target = edit.get('replaces')
        if target:
            require('existingId' not in photo and decision == 'use' and isinstance(target, str)
                    and targets.pop(target, None) in archived, 'Invalid or repeated replacement')
            photo['replaces'] = target
        tag = edit.get('tag', photo.get('tag', '')) if room == 'Other' else ''
        require(tag in ('', *PHOTO_TAGS), 'Invalid photo tag')
        photo.update(tag=tag, tone=approved_tone(edit), room=room, caption=edit.get('caption', ''), alt=edit.get('alt', ''))
        rec = photo['recommendation']
        if rec['decision'] != decision:
            rec['reason'] = 'Changed during condo review.'
        rec['decision'] = decision
        rank = edit['order']
        require(type(rank) is int and rank > 0, 'Invalid order')
        order.append((rank, idx, photo))
    # Ties resolve by source ID. Preserve relative order within each area.
    ranked = [p for _, _, p in sorted(order)]
    def shared(p):
        return p['recommendation']['decision'] == 'use'
    grouped = iter(grouped_shared(p for p in ranked if shared(p)))
    plan['photos'] = [next(grouped) if shared(p) else p for p in ranked]
    for i, photo in enumerate(plan['photos'], 1):
        photo['recommendation']['order'] = i
    plan['approvedCondo'] = True
    return resolve_descriptions(plan)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('plan', type=Path)
    parser.add_argument('source', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--apply', type=Path)
    args = parser.parse_args()
    plan = json.loads(args.plan.read_text(encoding='utf-8'))
    require(plan.get('contentApproved') is True or plan.get('additionalOnly') is True,
            'Confirm neighborhood content first')
    if not plan.get('additionalOnly'):
        text(plan['neighborhoodOutput'], 6000)
    else:
        require('neighborhoodOutput' not in plan, 'Additional photos must preserve saved content')
    review, images = prepare(plan, args.source, not args.apply)
    if args.apply:
        edits = json.loads(args.apply.read_text(encoding='utf-8'))
        output = json.dumps(apply(plan, review, edits), ensure_ascii=False, indent=2)
    else:
        data = dict(review=review, images=images, name=plan['condo'] + {'full':' · Full reassessment','update':' · Update existing','new':''}[review['mode']], enabled=list(condo_destinations(plan)),
                    exteriorEnabled=bool(plan['enabledAmenities'].get('Exterior')),
                    output=plan.get('neighborhoodOutput', ''), covered=plan.get('existingAreas', []))
        template = Path(__file__).with_name('review.html').read_text(encoding='utf-8')
        output = template.replace('/*DATA*/', json.dumps(data).replace('<', r'\u003c'))
        # A small reference for chat edits, without embedded previews.
        with args.output.with_suffix('.json').open('x', encoding='utf-8') as file:
            json.dump(review, file, ensure_ascii=False, indent=2)
        comparison = Path(__file__).with_name('comparison.html').read_text(encoding='utf-8')
        output = output.replace('<!--comparison-->', comparison, 1)
    with args.output.open('x', encoding='utf-8') as file:
        file.write(output)


if __name__ == '__main__':
    main()
