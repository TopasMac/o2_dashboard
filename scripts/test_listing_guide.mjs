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
  rules: [], standard: [], arrival: [],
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
  assert.equal(checks['field:8'], true);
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
