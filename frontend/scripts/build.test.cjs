const test = require('node:test');
const assert = require('node:assert/strict');
const version = require('./build');

const midnight = Date.parse('2026-01-01T05:00:00Z') / 1000;

test('resets at New Year in Cancun and increments for each same-day commit', () => {
  const history = [midnight - 1, midnight - 2];
  assert.equal(version(history), '2025.002');
  history.unshift(midnight);
  assert.equal(version(history), '2026.001');
  history.unshift(midnight + 5);
  assert.equal(version(history), '2026.002');
  history.unshift(midnight + 6);
  assert.equal(version(history), '2026.003');
  assert.equal(version(history), '2026.003');
});

test('keeps all digits after the first 999 commits', () => {
  assert.equal(version(Array(1000).fill(midnight)), '2026.1000');
});
