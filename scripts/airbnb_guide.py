"""Build an offline photo review and English text ZIP from a HausIn brief and reviewed plan."""
import base64
import html
import json
import re
import sys
from pathlib import Path
from zipfile import ZipFile


def esc(value):
    return html.escape(str(value or ''))


def build(brief, plan, directory):
    with ZipFile(brief) as source:
        names = source.namelist()
        if len(names) != len(set(names)) or source.getinfo('brief.json').file_size > 4000000:
            raise ValueError('Duplicate entries or oversized manifest')
        doc = json.loads(source.read('brief.json'))
        if doc['format'] != 'hausin-unit-brief-v1' or doc['unitId'] != plan['unitId']:
            raise ValueError('Wrong unit or format')
        for photo in doc['photos']:
            if photo['source'] == 'condo' and photo['area'] in ('Elevator', 'Security', 'Front Desk', 'Other'):
                photo.update(area='Additional photos', space='Additional photos', description='')
        photos = {p['file']: p for p in doc['photos']}
        if 'gallery' in plan:
            gallery = plan['gallery']
            paths = {p.get('id') or 'new:'+p['originalFilename']: f for f, p in photos.items()}
            lead = gallery['firstFive']
            refs = gallery['private'] + gallery['shared']
            if (len(paths) != len(photos) or len(set(refs)) != len(refs) or len(lead) != min(5, len(refs))
                    or set(lead) - set(refs) or set(refs) - paths.keys()
                    or gallery['shared'] != [p['id'] for p in photos.values() if p['source'] == 'condo']):
                raise ValueError('Check the approved gallery against the brief')
            order = [paths[r] for r in lead + [r for r in refs if r not in lead]]
        else:
            order = plan['order']
        if (len(photos) != len(doc['photos']) or len(set(order)) != len(order)
                or set(order) - photos.keys() or any(p['source'] == 'condo' and f not in order
                                                     for f, p in photos.items())):
            raise ValueError('Use unique known paths and include all selected shared photos')
        if set(plan['omit']) != photos.keys() - set(order):
            raise ValueError('Account for every omitted unit photo')
        fields = plan['listing']
        if 'publicAlias' in fields:
            alias = fields['publicAlias']
            if not isinstance(alias, str) or len(alias) > 40 or not re.fullmatch('[a-z]+(?:-[a-z]+)*', alias):
                raise ValueError('Invalid public alias')
        if set(fields) - {'publicAlias'} != {'title','summary','property','access','notes'} or any(
                not isinstance(v, str) or not v.strip() or len(v) > {'title':50,'summary':500}.get(k,10000)
                for k,v in fields.items()):
            raise ValueError('Check the five English fields and their limits')
        images = {}
        total = 0
        for file in photos:
            if not re.fullmatch(r'photos/[0-9]+\.webp', file) or source.getinfo(file).file_size > 8000000:
                raise ValueError('Invalid photo entry')
            raw = source.read(file)
            total += len(raw)
            if total > 250000000 or raw[:4] != b'RIFF' or raw[8:12] != b'WEBP':
                raise ValueError('Invalid or oversized preview set')
            images[file] = '<img alt="" src="data:image/webp;base64,' + base64.b64encode(raw).decode() + '">'
    out = ["""<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>HausIn · Photo guide</title><style>
body{font:16px/1.45 system-ui;color:#153936;background:#f7f6f1;margin:3% auto;width:94%;max-width:1300px}
h1,h2{font-family:Georgia,serif}section,header{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}
header{grid-template-columns:2fr 1fr 1fr;grid-template-rows:repeat(2,14vw);grid-auto-flow:column}
header div:first-child{grid-row:span 2}header div{position:relative}header img{height:100%;aspect-ratio:auto}
b{position:absolute;left:8px;top:8px;background:white;border-radius:18px;padding:3px 12px}
article{background:white;padding:12px;overflow-wrap:anywhere}img{width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:8px}
small{display:block;color:#47655f}ol{columns:2}li{overflow-wrap:anywhere;break-inside:avoid}
@media(max-width:700px){section{grid-template-columns:1fr}ol{columns:1}}</style>
<h1>HausIn · Airbnb photo guide</h1>
<p>Import reviewed ZIPs in sequence. The last one applies the approved first five and automatic order. Check Airbnb Listing → Photos before exporting. Check the first five after upload.</p><header>"""]
    for i in range(5):
        out.append('<div>' + (images[order[i]] if i < len(order) else 'Missing') +
                   '<b>' + ('1 · Cover' if not i else str(i+1)) + '</b></div>')
    out.append('</header><h2>Listing order</h2><ol>')
    groups = {}
    for rank,file in enumerate(order,1):
        p = photos[file]
        source = 'Shared' if p['source']=='condo' else 'Unit'
        area = p['area']
        label = esc(p['originalFilename'] or file)
        out.append(f'<li>{source} · {esc(area)} · {label}</li>')
        reason = plan.get('reasons',{}).get(file,'')
        description = p.get('description') if area.lower() not in ('other','exterior','unassigned') else ''
        caption = '' if description else '<p>Description · '+esc(p.get('caption'))+'</p>'
        groups.setdefault((source,area),[]).append(
            f'<article>{images[file]}<strong>{rank:02} · {label}</strong><small>{esc(file)} · {esc(p["space"])}</small>'
            f'<p>{esc(reason)}</p><details><summary>Photo details</summary>'
            f'{caption}<p>Visual description · {esc(p["alt"])}</p></details></article>')
    out.append('</ol>')
    for (source,area), cards in groups.items():
        description = next((photos[f].get('description') for f in order if photos[f]['area']==area
                            and photos[f]['source']==('condo' if source=='Shared' else 'unit')), '')
        shared = f'<p>Description · {esc(description)}</p>' if description and area.lower() not in ('other','exterior','unassigned') else ''
        out.extend([f'<h2>{source} · {esc(area)} ({len(cards)})</h2>{shared}<section>', *cards, '</section>'])
    out.append('<h2>Omitted unit photos</h2><section>')
    for file,reason in plan['omit'].items():
        out.append(f'<article>{images[file]}{esc(photos[file]["originalFilename"] or file)}<p>{esc(reason)}</p></article>')
    out.append('</section><h2>Coverage to review</h2>')
    for note in plan.get('review', []):
        out.append('<p>'+esc(note)+'</p>')
    out.append('</html>')
    dest = Path(directory)
    dest.mkdir(exist_ok=True, parents=True)
    guide, package = dest/'Airbnb_Guide.html', dest/'Airbnb_Listing.zip'
    if guide.exists() or package.exists():
        raise FileExistsError('Choose a fresh output folder')
    payload = json.dumps(dict(format='hausin-listing-v1', unitId=doc['unitId'], listing=fields), ensure_ascii=False)
    if len(payload.encode()) > 100000:
        raise ValueError('Listing copy too long')
    with ZipFile(package,'x') as archive:
        archive.writestr('listing.json',payload)
    guide.write_text(''.join(out), encoding='utf-8')


if __name__ == '__main__':
    build(sys.argv[1], json.loads(Path(sys.argv[2]).read_text(encoding='utf-8')), sys.argv[3])
