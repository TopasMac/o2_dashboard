// Run from the project root with the dashboard Node version and dependencies.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { setImmediate as settle } from 'node:timers/promises';

const { JSDOM } = createRequire(new URL('../frontend/package.json', import.meta.url))('jsdom');
const source = readFileSync('frontend/src/pages/unitOverview/listingGuide.js', 'utf8');
const { addGuideTabs } = await import('data:text/javascript,' + encodeURIComponent(source));
const template = execFileSync('php', ['-r', String.raw`
    require "vendor/autoload.php";
    $photo = ['source'=>'unit','file'=>'Studio.png','space'=>'Sleeping area','area'=>'Sleeping Area',
              'description'=>'Studio bed','alt'=>'Bed','caption'=>'Bed'];
    echo App\Service\PropertyPhotos\AirbnbPackage::descriptions([$photo], 1, [str_repeat('a', 32)]);
`], { encoding: 'utf8' });
const guide = {
  listing: ['Title','Listing description','Your property','Guest access','Interaction with guests',
    'Other details to note','Custom link'].map(label => [label, label === 'Custom link' ? 'https://airbnb.com/h/hausin-test002b' : label]),
  rules: [], standard: [], arrival: [['Common area code', 'synthetic']],
};
const { window } = new JSDOM(addGuideTabs(template, guide, 'test'), {
  url: 'http://localhost/', runScripts: 'outside-only',
});
const { document } = window;
const checks = { 'field:4': true, 'field:7': true };
const task = 'photo:' + 'a'.repeat(32);
let copied;
window.navigator.clipboard = { writeText: text => { copied = text; } };
window.fetch = async (_, { body }) => {
  if (body) Object.assign(checks, JSON.parse(body).changes);
  return { ok: true, json: async () => ({ checks: { ...checks } }) };
};
try {
  // Supply the dashboard blob protocol while retaining jsdom's local storage.
  window.Function('location', document.querySelector('script').textContent)({ protocol: 'blob:', origin: window.origin });
  await settle();
  const panel = document.querySelector('#pending');
  const fields = document.querySelectorAll('#listing input');
  assert.equal(fields[5].checked, true);
  assert.equal(document.querySelector('#arrival input').checked, true);
  assert.equal(fields[4].checked, false);
  fields[4].click();
  await settle();
  assert.equal(document.querySelector('#arrival section input').checked, false, 'Common area must remain independent');
  assert.equal(checks['field:9'], true);
  document.querySelector('[aria-label="Copy Custom link"]').click();
  assert.equal(copied, 'hausin-test002b');
  assert.equal(panel.hidden, true);
  const [upload, description] = document.querySelectorAll('article input');
  upload.click();
  await settle();
  assert.equal(panel.hidden, true);
  description.click();
  await settle();
  assert.equal(checks['photos:ready'], true);
  assert.equal(panel.hidden, true);
  // Simulate a subsequent gallery update and a later description-only change.
  checks[task + ':0'] = checks[task + ':1'] = false;
  window.dispatchEvent(new window.Event('focus'));
  await settle();
  assert.equal(panel.hidden, false);
  assert.match(panel.textContent, /Upload \+ Update description/);
  upload.click();
  await settle();
  assert.match(panel.querySelector('a').textContent, /^Update description/);
  description.click();
  await settle();
  assert.equal(panel.hidden, true);
  console.log('Guide field IDs, custom link copy and pending photo updates passed.');
} finally {
  window.close();
}

// Reopen generated guides against persisted server checks, with a changing synthetic gallery.
async function openGuide(ids, saved, { code = false, previous, former = [] } = {}) {
  const html = execFileSync('php', ['-r', String.raw`
    require "vendor/autoload.php";
    $ids = json_decode($argv[1]);
    $rows = array_map(fn($id) => ['source'=>'unit','file'=>$id.'.jpg','space'=>'Kitchen',
      'area'=>'Kitchen','description'=>'Kitchen','alt'=>'Counter','caption'=>'Kitchen'], $ids);
    echo App\Service\PropertyPhotos\AirbnbPackage::descriptions($rows, 1, $ids,
      array_fill_keys(json_decode($argv[2]), 'Removed photo'));
  `, JSON.stringify(ids), JSON.stringify(former)], { encoding: 'utf8' });
  const tabs = addGuideTabs(html, code ? guide : { ...guide, arrival: [] }, 'guide-progress:1:current');
  const { window: win } = new JSDOM(tabs, { url: 'http://localhost/', runScripts: 'outside-only' });
  const doc = win.document;
  if (previous) win.localStorage.setItem('hausin:listing:v1:guide-progress:1:old', JSON.stringify(previous));
  win.fetch = async (_, { body }) => {
    if (body) for (const [key, value] of Object.entries(JSON.parse(body).changes)) {
      if (value) saved[key] = true;
      else delete saved[key];
    }
    return { ok: true, json: async () => ({ checks: { ...saved } }) };
  };
  win.Function('location', doc.querySelector('script').textContent)({ protocol: 'blob:', origin: win.origin });
  await settle();
  return {
    panel: doc.querySelector('#pending'),
    field: id => doc.querySelector('[data-guide-check="' + id + '"]'),
    counts: () => doc.querySelector('output').textContent,
    close: () => win.close(),
  };
}
const a = 'a'.repeat(32), b = 'b'.repeat(32), c = 'c'.repeat(32);
const saved = Object.fromEntries(Array.from({ length: 9 }, (_, i) => ['field:' + i, true]));
let page = await openGuide([a], saved, { code: true });
assert.equal(page.counts(), '9 / 11 tasks');
assert.equal(page.field(9).checked, false);
page.field(9).click();
await settle();
assert.equal(page.counts(), '10 / 11 tasks');
page.field(8).click();
await settle();
assert.equal(page.field(9).checked, true);
page.close();
page = await openGuide([a], saved);
assert.equal(page.field(8), null);
assert.equal(page.counts(), '9 / 10 tasks');
page.close();
page = await openGuide([a], saved, { code: true });
assert.equal(page.field(8).checked, false);
assert.equal(page.field(9).checked, true);
page.close();

const done = { [task + ':0']: true, [task + ':1']: true, [task + ':2']: true };
for (const initial of [{}, { [task + ':0']: true }, { ...done }]) {
  page = await openGuide([a,b], initial, { previous: { done: 9, total: 10 } });
  assert.equal(page.panel.hidden, true);
  assert.equal(initial['photos:ready'], undefined);
  page.close();
}
// A previous browser summary is useful even for changes made before deployment.
page = await openGuide([a,b], { ...done }, { previous: { done: 9, total: 9 } });
assert.match(page.panel.textContent, /Upload \+ Update description/);
page.close();
// Use the real progress service before rendering the revised tour, without a prior
// browser summary or a request from the upgraded guide.
const beforeOpen = JSON.parse(execFileSync('php', ['-r', String.raw`
  require "vendor/autoload.php";
  $db = Doctrine\DBAL\DriverManager::getConnection(['driver'=>'pdo_sqlite','memory'=>true]);
  $db->executeStatement('CREATE TABLE unit (id INTEGER PRIMARY KEY)');
  $db->executeStatement('CREATE TABLE unit_listing_guide (unit_id INTEGER PRIMARY KEY, checks_json TEXT)');
  $db->executeStatement('CREATE TABLE airbnb_listing_draft (scope_key TEXT PRIMARY KEY, payload TEXT)');
  $db->insert('unit', ['id'=>1]);
  $db->insert('unit_listing_guide', ['unit_id'=>1, 'checks_json'=>$argv[1]]);
  $progress = new App\Service\PropertyPhotos\ListingGuideProgress($db);
  $progress->galleryChanged(1, [$argv[2]], [], [], []);
  echo json_encode($progress->read(1));
`, JSON.stringify(done), a], { encoding: 'utf8' }));
page = await openGuide([a,b], beforeOpen);
assert.equal(page.panel.hidden, false);
assert.equal(page.panel.querySelectorAll('a').length, 1);
assert.ok(page.panel.textContent.includes(b));
assert.equal(page.counts(), '1 / 11 tasks');
page.close();
const legacy = { ...done };
page = await openGuide([a], legacy);
assert.equal(legacy['photos:ready'], true);
page.close();
page = await openGuide([a,b], legacy);
assert.equal(page.panel.querySelectorAll('a').length, 1);
assert.ok(page.panel.textContent.includes(b));
assert.equal(legacy[task + ':2'], true);
page.close();
for (const review of ['cover', 'first']) {
  const updated = { ...legacy, ['review:' + review]: true };
  page = await openGuide([c], updated, { former: [a] });
  assert.match(page.panel.textContent, /Remove from Airbnb/);
  assert.match(page.panel.textContent, /Upload \+ Update description/);
  assert.match(page.panel.textContent, review === 'cover' ? /new cover/ : /updated first five/);
  page.close();
  delete updated['photos:ready'];
  page = await openGuide([c], updated, { former: [a] });
  assert.equal(page.panel.hidden, false);
  assert.match(page.panel.textContent, /Remove from Airbnb/);
  assert.doesNotMatch(page.panel.textContent, /Upload \+/);
  page.close();
}
console.log('Guide reopen, optional fields, legacy setup, additions, removals and review tasks passed.');
