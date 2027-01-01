<?php

namespace App\Service\PropertyPhotos;

use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;

final class AirbnbPackage
{
    // Only canonical room names can enter public filenames. Never use a custom name or upload path.
    private const SPACES = [
        'bedroom'=>'Bedroom', 'sleeping area'=>'Sleeping Area', 'bathroom'=>'Full Bathroom',
        'full bathroom'=>'Full Bathroom', 'full bath'=>'Full Bathroom', 'half bathroom'=>'Half Bathroom',
        'half bath'=>'Half Bathroom', 'kitchen'=>'Full Kitchen', 'full kitchen'=>'Full Kitchen',
        'kitchenette'=>'Kitchenette', 'dining room'=>'Dining Area', 'dining area'=>'Dining Area',
        'living room'=>'Living Room', 'balcony'=>'Balcony', 'terrace'=>'Terrace', 'patio'=>'Patio',
        'rooftop'=>'Rooftop', 'private rooftop'=>'Rooftop', 'rooftop pool'=>'Rooftop Pool',
        'private pool'=>'Pool', 'pool'=>'Pool', 'jacuzzi'=>'Hot Tub', 'private jacuzzi'=>'Hot Tub',
        'hot tub'=>'Hot Tub', 'washing machine'=>'Laundry Area', 'laundry machine'=>'Laundry Area',
        'laundry room'=>'Laundry Area', 'laundry area'=>'Laundry Area', 'office'=>'Office',
        'office area'=>'Workspace', 'working area'=>'Workspace', 'workspace'=>'Workspace',
        'kids club'=>'Childrens Playroom', 'childrens playroom'=>'Childrens Playroom',
        'exterior'=>'Exterior', 'game room'=>'Game Room', 'garage'=>'Garage', 'gym'=>'Gym',
        'movie theater'=>'Movie Theater',
    ];

    public static function name(string $division): string
    {
        $key = strtolower(trim(str_replace(["'", '’', '-'], ['', '', ' '], $division)));
        if (preg_match('/^(bedroom|bathroom|full bathroom|half bathroom|half bath) ([1-9][0-9]?)$/D', $key, $m)) {
            return self::SPACES[$m[1]].' '.$m[2];
        }
        return self::SPACES[$key] ?? 'Additional Photos';
    }

    // Numbered folder prefixes keep the same order in an extracted ZIP.
    public static function tourRank(string $space): int
    {
        return match (preg_replace('/ [0-9]+$/', '', strtolower($space))) {
            'living room'=>1, 'full kitchen', 'kitchenette'=>2, 'dining area'=>3, 'bedroom', 'sleeping area'=>4,
            'full bathroom'=>5, 'workspace'=>6, 'terrace', 'balcony'=>7, 'rooftop'=>8,
            'garage'=>9, 'laundry area'=>10, 'gym'=>11, 'exterior'=>12,
            'pool', 'rooftop pool'=>13, 'hot tub'=>14,
            'additional photos'=>16, default=>15,
        };
    }

    public static function roomFolder(string $space): string
    {
        return sprintf('%02d - %s', self::tourRank($space), $space);
    }

    public static function individual(?string $area): bool
    {
        return in_array(strtolower(trim($area ?? '')), ['', 'other', 'exterior', 'unassigned'], true);
    }

    public static function sharedOrder(array $a, array $b): int
    {
        return ($a['recommendation']['order'] ?? PHP_INT_MAX) <=> ($b['recommendation']['order'] ?? PHP_INT_MAX);
    }

    public static function sharedIds(array $view): array
    {
        $shared = array_filter($view['active'], static fn ($p) => $p['type'] === 'condo'
            && !in_array(strtolower(trim($p['division'] ?? '')), ['', 'unassigned', 'archived'], true));
        usort($shared, self::sharedOrder(...));
        // Match the review's stable area groups, including older interleaved briefs.
        $groups = [];
        foreach ($shared as $photo) {
            $groups[CondoAmenities::photoArea($photo['division'])][] = $photo['id'];
        }
        $tail = ['exterior'=>3, 'other'=>4];
        uksort($groups, static fn ($a, $b) => ($tail[strtolower(trim($a))] ?? 0) <=> ($tail[strtolower(trim($b))] ?? 0));
        return array_merge(...array_values($groups));
    }

    public static function ids(array $view, bool $brief): array
    {
        $channel = $view['channels']['Airbnb'];
        $ids = $channel['order'];
        if ($brief) {
            $private = array_filter($view['active'], static fn ($p) => $p['type'] === 'unit');
            return array_merge(array_column($private, 'id'), self::sharedIds($view));
        }
        $assigned = array_column(array_filter($view['active'], static fn ($p) =>
            !in_array(strtolower(trim($p['division'] ?? '')), ['', 'unassigned', 'archived'], true)), 'id');
        $ids = array_values(array_intersect($ids, $assigned));
        $main = in_array($channel['main'], $ids, true) ? $channel['main'] : null;
        return $main ? array_merge([$main], array_values(array_diff($ids, [$main]))) : $ids;
    }

    public static function manifest(array $input, array $photos, int $unit, array $snapshot = []): string
    {
        $facts = $input['facts'] ?? [];
        if (!is_array($facts) || strlen(json_encode($facts, JSON_THROW_ON_ERROR)) > 200000) {
            throw new BadRequestHttpException('Invalid listing facts.');
        }
        return json_encode($snapshot + ['format'=>'hausin-unit-brief-v1','unitId'=>$unit,'facts'=>array_intersect_key($facts,
            array_flip(['city','type','capacity','layout','rooms','amenities','propertyLayout','sleepingArrangements','unitAmenities','condo','listing','about'])),
            'photos'=>$photos], JSON_THROW_ON_ERROR | JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE);
    }

    public static function draft(string $path, int $unit): array
    {
        $zip = new \ZipArchive();
        $invalid = new BadRequestHttpException('Check the listing ZIP and unit.');
        if ($zip->open($path, \ZipArchive::RDONLY) !== true) throw $invalid;
        try {
            $info = $zip->statIndex(0);
            if ($zip->numFiles !== 1 || !$info || $info['name'] !== 'listing.json'
                || $info['size'] > 100000 || $info['comp_method'] !== \ZipArchive::CM_STORE) throw $invalid;
            return self::listing((string)$zip->getFromIndex(0, 100001), $unit);
        } finally {
            $zip->close();
        }
    }

    public static function listing(string $json, int $unit): array
    {
        $invalid = new BadRequestHttpException('Check the listing ZIP and unit.');
        if (strlen($json) > 100000) throw $invalid;
        $value = json_decode($json, true, 5);
        $listing = $value['listing'] ?? null;
        $limits = ['title'=>50, 'summary'=>500, 'property'=>10000, 'access'=>10000, 'notes'=>10000];
        if (is_array($listing) && array_key_exists('publicAlias', $listing)) {
            if (!is_string($listing['publicAlias']) || !preg_match('/^[a-z]+(?:-[a-z]+)*$/D', $listing['publicAlias'])) throw $invalid;
            $limits['publicAlias'] = 40;
        } elseif (is_array($listing) && array_key_exists('customLink', $listing)) {
            if (!is_string($listing['customLink']) || !preg_match('~^https://airbnb\.com/h/hausin-[a-z0-9]+(?:-[a-z0-9]+)*$~D', $listing['customLink'])) throw $invalid;
            $limits = ['title'=>50, 'summary'=>500, 'property'=>10000, 'customLink'=>68];
        }
        if (($value['format'] ?? '') !== 'hausin-listing-v1' || ($value['unitId'] ?? null) !== $unit
            || !is_array($listing) || count($listing) !== count($limits)) throw $invalid;
        foreach ($limits as $key=>$max) {
            if (!is_string($listing[$key] ?? null) || !trim($listing[$key]) || mb_strlen($listing[$key]) > $max) throw $invalid;
        }
        return $listing;
    }

    public static function descriptions(array $photos, int $unit, array $ids, array $former = []): string
    {
        $escape = static fn ($text) => htmlspecialchars($text, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
        $copy = static function ($label, $value) use ($escape) {
            if (trim($value) === '') return '<p><strong>'.$label.'</strong> · Missing</p>';
            return '<strong>'.$label.'</strong> <button type="button" aria-label="Copy '.$label.'" style="vertical-align:middle">'
                .'<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">'
                .'<rect x="8" y="8" width="13" height="14" rx="2"/><path d="M16 5V2H3v14h2"/></svg></button><p>'.$escape($value).'</p>';
        };
        $thumb = static fn ($p) => '<img loading="lazy" src="'.$escape($p['thumbnail'] ?? $p['file']).'" alt="'.$escape($p['alt']).'">';
        $groups = [];
        $lead = '';
        $leadCount = 0;
        foreach ($photos as $i => $photo) {
            $photo['featured'] = ($photo['coverVersion'] ?? null) !== 'clean' && ($photo['featured'] ?? $i < 5);
            $photo['task'] = (($photo['coverVersion'] ?? null) === 'branded' ? 'cover:' : 'photo:').$ids[$i];
            $groups[$photo['source']][$photo['space']][] = $photo;
            if ($photo['featured']) {
                ++$leadCount;
                $lead .= '<figure>'.$thumb($photo).'<figcaption>'.($i + 1).' · '.($i ? '' : 'Cover · ')
                    .($photo['source'] === 'condo' ? 'Shared' : 'Unit').'<br>'.$escape($photo['space']).'</figcaption></figure>';
            }
        }
        // Ignore presentation-only folder numbers when restoring saved checklists.
        $progressPhotos = array_map(static function ($photo) {
            unset($photo['thumbnail']);
            $photo['file'] = preg_replace('~^((?:01 - Unit|02 - Shared)/)\d+ - ~', '$1', $photo['file']);
            return $photo;
        }, $photos);
        $key = hash('sha256', json_encode([$unit, $ids, $progressPhotos], JSON_THROW_ON_ERROR | JSON_INVALID_UTF8_SUBSTITUTE));
        $html = <<<'HTML'
<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Airbnb Listing Guide - HausIn</title>
<style>
*{box-sizing:border-box}body{max-width:1020px;margin:auto;padding:0 20px 60px;color:#1e293b;background:#f6f9fa;font:15px/1.5 system-ui}
header,footer,nav,label{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
header{position:sticky;top:0;background:#f6f9fa;padding:14px 0;border-bottom:1px solid #cedde0;z-index:1}
header strong,a,button,small{color:#086e68}header strong{margin-right:auto;font-size:18px}
section,h2{scroll-margin-top:90px}section{background:white;margin:14px 0;padding:20px;border:1px solid #dce5ea;border-radius:14px}
h1{font-size:26px;margin-bottom:6px}h2{margin:30px 0 8px}h3{margin:0 0 10px;font-size:18px}
nav{margin:14px 0}a{font-weight:600}article{display:grid;grid-template-columns:27% 1fr;gap:20px;padding:16px 0;border-top:1px solid #e2e8f0}
img{width:100%;display:block;border-radius:9px}p{white-space:pre-wrap;overflow-wrap:anywhere;margin:5px 0 14px}
.lead{display:grid;grid-template-columns:repeat(5,1fr);gap:10px}figure{margin:0}figure img{aspect-ratio:3/2;object-fit:cover}
figcaption,small{font-size:13px;display:block;margin:6px 0;font-weight:600}
button,.badge{background:#e3f4f1;color:#086e68;border:0;border-radius:6px;padding:4px 9px;font-weight:600}
button,label{cursor:pointer}button{margin-left:6px}input,progress{accent-color:#087970}input[data-guide-check]{width:17px;height:17px;vertical-align:middle;cursor:pointer;margin:0 8px 0 0}
footer{border-top:1px solid #dde7ea;padding-top:12px;gap:8px 16px;font-size:14px}footer label{gap:4px;white-space:nowrap;flex-wrap:nowrap}footer input{margin:0}
footer{flex-wrap:nowrap;overflow-x:auto}
details{margin-top:14px;border-top:1px solid #cedde0}
summary{display:flex;align-items:center;gap:10px;list-style:none;cursor:pointer;font-size:21px;font-weight:700;padding:12px 0}
summary::-webkit-details-marker{display:none}
summary::after{content:"";width:8px;height:8px;border:solid #086e68;border-width:0 2px 2px 0;transform:rotate(-45deg)}
details[open]>summary::after{transform:rotate(45deg)}[hidden]{display:none!important}nav button{margin:0;padding:9px 14px}nav button[aria-pressed=true]{background:#086e68;color:white}section.done{border-color:#20978c}
@media(min-width:820px){
  .photo-pairs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px}
  .photo-pairs article{display:flex;flex-direction:column;gap:12px;padding:14px;border:1px solid #dce5ea;border-radius:12px}
  .photo-pairs img{height:220px;object-fit:contain;background:#f6f9fa}
  .photo-pairs footer{gap:10px;font-size:13px}
}
@media(max-width:620px){.lead{grid-template-columns:repeat(2,1fr)}article{grid-template-columns:1fr}header{position:static}}
</style>
HTML;
        $batch = hash('sha256', json_encode([array_slice($ids, 0, $leadCount), $photos[0]['coverVersion'] ?? null], JSON_THROW_ON_ERROR));
        $html .= '<body data-unit="'.$unit.'" data-batch="batch:'.$batch.'" data-key="'.$key.'"><header><strong>Airbnb Listing Guide - HausIn</strong>'
            .'<progress value="0" max="1"></progress><output></output></header>'
            .'<small id="sync-status" role="status"></small><!--listing-tabs--><main id="photos"><section id="pending" hidden><h2>Pending changes</h2>'
            .'<p>Update Airbnb manually. Export pending photos includes only missing uploads.</p><div></div></section>';
        foreach ($former as $id=>$label) {
            $html .= '<template data-former="'.$escape($id).'">'.$escape($label).'</template>';
        }
        if ($photos) {
            $html .= '<h1>First 5 · '.$leadCount.' of '.count($photos).' photos</h1>'
                .'<p>Extract the Airbnb photos ZIP. Upload the contents of 00 - First 5 together. Check the cover, order and room assignments. Then upload only the remaining room folders.</p>'
                .(($photos[0]['coverVersion'] ?? null) === 'branded'
                    ? '<p>Keep the cover with icons in Additional photos. Upload the clean version from its room or area folder.</p>' : '')
                .'<p>Check Uploaded and Description to complete each photo. Visual description is optional.</p>'
                .'<small id="storage">Progress is saved in this browser for this guide.</small>'
                .'<section><div class="lead">'.$lead.'</div><label><input type="checkbox" id="first">First batch uploaded and checked</label></section>';
        } else {
            $html .= '<h1>Photos</h1><p>No Airbnb photos selected yet.</p>';
        }
        foreach (['unit'=>'01 - Unit', 'condo'=>'02 - Shared'] as $source=>$folder) {
            if (empty($groups[$source])) continue;
            $rooms = $groups[$source];
            if (isset($rooms['Additional photos'])) {
                $last = $rooms['Additional photos'];
                unset($rooms['Additional photos']);
                $rooms['Additional photos'] = $last;
            }
            // Keep the previous room indices for existing positional checklists.
            $previous = array_flip(array_keys($rooms));
            uksort($rooms, static fn ($a, $b) => strnatcasecmp(self::roomFolder($a), self::roomFolder($b)));
            $html .= '<details name="photo-group"><summary>'.($source === 'unit' ? 'Unit' : 'Shared').'</summary><nav>';
            foreach (array_keys($rooms) as $i=>$room) {
                $html .= '<a href="#'.$source.$i.'">'.$escape($room).'</a>';
            }
            $html .= '</nav>';
            foreach (array_values($rooms) as $i=>$rows) {
                $room = $escape($rows[0]['space']);
                $remaining = count($rows) - count(array_filter(array_column($rows, 'featured')));
                $html .= '<section id="'.$source.$i.'" data-previous="'.$previous[$rows[0]['space']].'"><h3>'.$room.'</h3><p>'
                    .($remaining ? 'Upload '.$remaining.' from '.$folder.'/'.self::roomFolder($room) : 'All included in First 5').'</p>';
                $descriptions = array_unique(array_column($rows, 'description'));
                $common = count($descriptions) === 1 && $rows[0]['description'] !== '' && !self::individual($rows[0]['area']);
                if ($common) $html .= $copy('Description for each photo', $rows[0]['description']);
                if (count($rows) > 1) $html .= '<div class="photo-pairs">';
                foreach ($rows as $p) {
                    $clean = ($p['coverVersion'] ?? null) === 'clean';
                    $html .= '<article><div data-photo="'.$escape($p['task']).'">'.$thumb($p).'<small>'.$escape(basename($p['file'])).'</small>'
                        .($p['featured'] ? '<span class="badge">First 5</span>' : '')
                        .($clean ? '<small>Branded version included in First 5</small>' : '').'</div><div>';
                    if (!$common) $html .= $copy('Description', $p['caption']);
                    $html .= $copy('Visual description', $p['alt']).'<footer>';
                    foreach (['Uploaded', 'Description', 'Visual description'] as $task) {
                        $batch = $p['featured'] && $task === 'Uploaded' ? ' data-first-upload' : '';
                        $optional = $task === 'Visual description' ? ' data-optional' : '';
                        $html .= '<label'.$batch.'><input type="checkbox"'.$optional.'>'.$task.'</label>';
                    }
                    $html .= '</footer></div></article>';
                }
                if (count($rows) > 1) $html .= '</div>';
                $html .= '</section>';
            }
            $html .= '</details>';
        }
        return $html.<<<'HTML'
</main>
<script>
const groups = document.querySelectorAll('details[name="photo-group"]');
groups.forEach(group => group.addEventListener('toggle', () => {
  if (group.open) groups.forEach(other => { if (other !== group) other.open = false; });
}));
const tabs = document.querySelectorAll('[data-panel]');
function activate(id) {
  tabs.forEach(tab => {
    const active = tab.dataset.panel === id;
    tab.setAttribute('aria-pressed', String(active));
    document.getElementById(tab.dataset.panel).hidden = !active;
  });
}
tabs.forEach(tab => tab.onclick = () => activate(tab.dataset.panel));
if (tabs.length) activate('listing');
const savedRooms = [...groups].flatMap(group =>
  [...group.querySelectorAll('section')].sort((a,b) => a.dataset.previous - b.dataset.previous));
// Keep legacy field IDs and local photo offsets stable despite the new row in Listing info.
const legacyFields = [...document.querySelectorAll('[data-guide-check]')]
  .filter(box => Number(box.dataset.guideCheck) <= 8)
  .sort((a,b) => Number(a.dataset.guideCheck) - Number(b.dataset.guideCheck));
const photoBoxes = [...document.querySelectorAll('#first'),
  ...savedRooms.flatMap(room => [...room.querySelectorAll('input')])];
const boxes = [...document.querySelectorAll('[data-guide-check]'), ...photoBoxes];
const firstBatch = document.getElementById('first');
const firstUploads = [...document.querySelectorAll('[data-first-upload] input')];
function applyBatch() {
  if (firstBatch?.checked) firstUploads.forEach(box => box.checked = true);
}
const legacyKey = 'hausin-photo-guide-' + document.body.dataset.key;
const key = legacyKey + '-per-photo';
function restoreRoomProgress(saved) {
  let offset = 0;
  if (firstBatch) firstBatch.checked = saved[offset++] === true;
  for (const room of savedRooms) {
    for (const footer of room.querySelectorAll('footer')) {
      footer.querySelectorAll('input').forEach((box, i) => box.checked = saved[offset + i] === true);
    }
    offset += 3;
  }
  legacyFields.forEach((box, i) => box.checked = saved[offset + i] === true);
}
const unavailable = () => {
  const notice = document.querySelector('#storage') || document.createElement('small');
  if (!notice.isConnected) document.body.prepend(notice);
  notice.textContent = 'Browser storage unavailable. Progress lasts until you close or reload this page.';
};
function showCount(heading, tasks) {
  let count = heading.querySelector('[data-count]');
  if (!count) {
    count = document.createElement('span');
    count.dataset.count = '';
    heading.append(count);
  }
  count.textContent = ' (' + tasks.filter(Boolean).length + '/' + tasks.length + ')';
}
function photoTasks(container) {
  return [...container.querySelectorAll('article')].map(photo =>
    !photo.querySelector('footer input:not([data-optional]):not(:checked)'));
}
const currentPhotos = new Map([...document.querySelectorAll('article')].map(article =>
  [article.firstElementChild.dataset.photo, article]));
const formerNames = new Map([...document.querySelectorAll('[data-former]')].map(node =>
  [node.dataset.former, node.content.textContent]));
let serverChecks = {};
// An update may even predate deployment. A completed older guide on this browser
// can reveal work, but never sets a check or writes a readiness marker.
function hadCompletedGuide() {
  const prefix = 'hausin:listing:v1:guide-progress:' + document.body.dataset.unit + ':';
  const scope = document.querySelector('[data-progress-scope]')?.dataset.progressScope;
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(prefix) || key === 'hausin:listing:v1:' + scope) continue;
      const summary = JSON.parse(localStorage.getItem(key));
      if (summary?.done === summary?.total && summary.total > 8) return true;
    }
  } catch { return false; }
  return false;
}
const previouslyComplete = hadCompletedGuide();
function showPending() {
  const section = document.getElementById('pending');
  const list = section.querySelector('div');
  list.replaceChildren();
  if (!shared || !initialized) return 0;
  let removals = 0;
  if (serverChecks['review:cover'] || serverChecks['review:first']) {
    removals++;
    const label = document.createElement('label');
    const confirm = document.createElement('input');
    confirm.type = 'checkbox';
    confirm.onchange = event => {
      event.stopPropagation();
      confirm.disabled = true;
      pending.set('review:cover', false);
      pending.set('review:first', false);
      statusLine.textContent = 'Saving…';
      syncProgress();
    };
    label.append(confirm, serverChecks['review:cover']
      ? 'Confirm the new cover and first five on Airbnb' : 'Confirm the updated first five on Airbnb');
    list.append(label);
  }
  for (const key of Object.keys(serverChecks)) {
    if (!/^(photo|cover):[^:]+:0$/.test(key) || !serverChecks[key]) continue;
    const id = key.slice(0,-2);
    // A guide opened before another import cannot identify newly added photos.
    if (currentPhotos.has(id) || !formerNames.has(id.split(':')[1])) continue;
    removals++;
    const row = document.createElement('label');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = pending.get(key) === false;
    box.disabled = box.checked;
    row.append(box, 'Remove from Airbnb, then check · ' + (id.startsWith('cover:') ? 'Branded cover · ' : '')
      + (formerNames.get(id.split(':')[1]) || id));
    box.onchange = event => {
      event.stopPropagation();
      box.disabled = true;
      for (const i of [0,1,2]) pending.set(id + ':' + i, false);
      statusLine.textContent = 'Saving…';
      syncProgress();
    };
    list.append(row);
  }
  // Original setup uses the normal cards. Keep explicit removals and review tasks actionable.
  if (!serverChecks['photos:ready'] && !(previouslyComplete &&
      Object.keys(serverChecks).some(key => /^(photo|cover):[^:]+:0$/.test(key) && serverChecks[key]))) {
    section.hidden = !removals;
    return removals;
  }
  for (const article of currentPhotos.values()) {
    const [upload, description, visual] = article.querySelectorAll('footer input');
    const optional = !visual.checked && serverChecks['visual:' + article.firstElementChild.dataset.photo];
    if (upload.checked && description.checked && !optional) continue;
    const link = document.createElement('a');
    link.href = '#';
    link.style.display = 'block';
    link.textContent = [!upload.checked && 'Upload', !description.checked && 'Update description', optional && 'Visual description (optional)']
      .filter(Boolean).join(' + ') + ' · ' + article.querySelector('small').textContent;
    link.onclick = event => {
      event.preventDefault();
      article.closest('details').open = true;
      article.scrollIntoView({block:'center'});
    };
    list.append(link);
  }
  if (firstBatch && !firstBatch.checked && Object.keys(serverChecks).some(k => k.startsWith('batch:'))) {
    const tip = document.createElement('p');
    tip.textContent = 'Verify the cover and First 5 order on Airbnb, then check the first batch below.';
    list.prepend(tip);
  }
  section.hidden = !list.childElementCount;
  return removals;
}
function refresh() {
  const removals = showPending();
  const tasks = [];
  function addGroup(tab, panel) {
    const checks = panel.id === 'photos' ? photoTasks(panel)
      : [...panel.querySelectorAll('[data-guide-check]')].map(box => box.checked);
    if (panel.id === 'photos') checks.push(...Array(removals).fill(false));
    tasks.push(...checks);
    if (tab) showCount(tab, checks);
    if (panel.id === 'photos') return;
    showCount(panel.querySelector('h1'), checks);
    panel.querySelectorAll('section').forEach(section => section.classList.toggle('done', checks.every(Boolean)));
  }
  tabs.forEach(tab => addGroup(tab, document.getElementById(tab.dataset.panel)));
  if (!tabs.length) addGroup(null, document.getElementById('photos'));
  groups.forEach(group => {
    showCount(group.querySelector('summary'), photoTasks(group));
    group.querySelectorAll('section').forEach(room => {
      const checks = photoTasks(room);
      showCount(room.querySelector('h3'), checks);
      room.classList.toggle('done', checks.every(Boolean));
    });
  });
  if (firstBatch) firstBatch.closest('section').classList.toggle('done', firstBatch.checked);
  const done = tasks.filter(Boolean).length;
  const bar = document.querySelector('progress');
  bar.hidden = !tasks.length;
  document.querySelector('output').hidden = !tasks.length;
  bar.max = tasks.length || 1;
  bar.value = done;
  const scope = document.querySelector('[data-progress-scope]')?.dataset.progressScope;
  if (scope && (!shared || initialized)) {
    try { localStorage.setItem('hausin:listing:v1:' + scope, JSON.stringify({ done, total: tasks.length })); }
    catch { unavailable(); }
  }
  document.querySelector('output').textContent = done + ' / ' + tasks.length + ' tasks';
  firstUploads.forEach(box => {
    box.closest('article').querySelector('.badge').textContent = box.checked ? 'Already uploaded · First 5' : 'Included in First 5';
  });
}
try {
  const saved = JSON.parse(localStorage.getItem(key));
  if (Array.isArray(saved)) {
    // Pre-upgrade arrays had eight fields plus the optional code, then the photo tasks.
    const offset = saved.length - photoBoxes.length;
    if ([0, 8, 9].includes(offset)) {
      legacyFields.forEach(box => box.checked = box.dataset.guideCheck < offset && saved[box.dataset.guideCheck] === true);
      photoBoxes.forEach((box,i) => box.checked = saved[offset + i] === true);
    }
  } else if (saved) boxes.forEach(box => box.checked = saved[taskId(box)] === true);
  else restoreRoomProgress(JSON.parse(localStorage.getItem(legacyKey) || '[]'));
} catch { unavailable(); }
applyBatch();
const shared = document.querySelector('[data-progress-scope]') && location.protocol === 'blob:';
const pending = new Map();
let busy = false;
let initialized = false;
const statusLine = document.getElementById('sync-status');
function taskId(box) {
  if (box === firstBatch) return document.body.dataset.batch;
  if (box.hasAttribute('data-guide-check')) return 'field:' + box.dataset.guideCheck;
  const footer = box.closest('footer');
  return box.closest('article').firstElementChild.dataset.photo + ':' + [...footer.querySelectorAll('input')].indexOf(box);
}
async function progressRequest(changes, seed = false) {
  const response = await fetch(location.origin + '/api/admin/property-photos/unit/' + document.body.dataset.unit + '/guide-progress', {
    method: changes ? 'PATCH' : 'GET', cache: 'no-store', redirect: 'error',
    headers: { Authorization: 'Bearer ' + localStorage.getItem('token'), 'Content-Type': 'application/json' },
    body: changes ? JSON.stringify({changes, seed}) : undefined,
    keepalive: Boolean(changes)
  });
  if (!response.ok) throw new Error('Progress unavailable');
  const { checks } = await response.json();
  if (checks !== null && (!checks || typeof checks !== 'object')) throw new Error('Invalid progress');
  return checks;
}
async function syncProgress() {
  if (busy) return;
  busy = true;
  const sending = new Map(pending);
  pending.clear();
  let success = false;
  try {
    let checks = await progressRequest(sending.size ? Object.fromEntries(sending) : null);
    if (!initialized && checks === null && boxes.some(box => box.checked)) {
      checks = await progressRequest(Object.fromEntries(boxes.map(box => [taskId(box), box.checked])), true);
    }
    boxes.forEach(box => {
      const id = taskId(box);
      box.checked = pending.get(id) ?? (checks?.[id] === true);
      box.disabled = false;
    });
    if (firstBatch && firstUploads.some(box => !box.checked)) firstBatch.checked = false;
    serverChecks = checks || {};
    // Remember completion across gallery revisions, including previously completed guides.
    if (!serverChecks['photos:ready'] && currentPhotos.size && [...currentPhotos.keys()].every(id =>
      serverChecks[id + ':0'] && serverChecks[id + ':1'])) pending.set('photos:ready', true);
    initialized = true;
    refresh();
    statusLine.textContent = pending.size ? 'Saving…' : 'Progress shared with administrators.';
    success = true;
  } catch {
    sending.forEach((value, id) => { if (!pending.has(id)) pending.set(id, value); });
    statusLine.textContent = pending.size ? 'Changes unsaved. Keep this tab open while we retry.' : 'Cannot load progress. Retrying…';
  } finally {
    busy = false;
    if (success && pending.size) syncProgress();
  }
}
if (shared) {
  boxes.forEach(box => box.disabled = true);
  statusLine.textContent = 'Loading progress…';
  syncProgress();
  window.addEventListener('focus', syncProgress);
  setInterval(() => { if (!document.hidden || pending.size) syncProgress(); }, 15000);
  window.addEventListener('beforeunload', event => {
    if (pending.size || (busy && statusLine.textContent === 'Saving…')) {
      event.preventDefault();
      event.returnValue = '';
    }
  });
}
else refresh();
document.addEventListener('change', ({ target }) => {
  if (target === firstBatch) applyBatch();
  if (firstUploads.includes(target) && !target.checked) firstBatch.checked = false;
  refresh();
  if (shared) {
    pending.set(taskId(target), target.checked);
    if (target === firstBatch && target.checked) firstUploads.forEach(box => pending.set(taskId(box), true));
    if (firstUploads.includes(target) && !target.checked) pending.set(taskId(firstBatch), false);
    statusLine.textContent = 'Saving…';
    syncProgress();
    return;
  }
  try { localStorage.setItem(key, JSON.stringify(Object.fromEntries(boxes.map(box => [taskId(box), box.checked])))); }
  catch { unavailable(); }
});
for (const button of document.querySelectorAll('button:not([data-panel])')) button.onclick = async () => {
  const paragraph = button.nextElementSibling;
  const copyTarget = paragraph.querySelector('[data-copy]') || paragraph;
  const icon = button.querySelector('svg');
  const wasHidden = paragraph.hidden;
  button.disabled = true;
  try { await navigator.clipboard.writeText(copyTarget.textContent); button.textContent = 'Copied'; }
  catch { paragraph.hidden = false; getSelection().selectAllChildren(copyTarget); button.textContent = 'Selected — copy manually'; }
  setTimeout(() => {
    button.replaceChildren(icon || 'Copy');
    button.disabled = false;
    paragraph.hidden = wasHidden;
  }, 2000);
};
</script></body></html>
HTML;
    }
}
