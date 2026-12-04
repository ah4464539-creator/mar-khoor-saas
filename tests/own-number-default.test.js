// "Connect my own number" is the default AI Caller option in every country (no number to buy).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('setup wizard offers "Connect my own number" first and selected', () => {
  const html = readFileSync('public/restaurant.html', 'utf8');
  const select = html.slice(html.indexOf('id="setup-call-mode"'), html.indexOf('</select>', html.indexOf('id="setup-call-mode"')));
  const options = [...select.matchAll(/<option value="(\w+)"/g)].map(m => m[1]);
  assert.deepEqual(options, ['import', 'forward']);
  assert.match(select, /<option value="import" selected>Connect my own number/);
});

test('own number is the default for every country, not only Pakistan', () => {
  const js = readFileSync('public/restaurant.js', 'utf8');
  assert.match(js, /if \(callMode && !setupData\.integrations\.some\(item => item\.kind === 'ai_caller' && item\.mode\)\) callMode\.value = 'import';/);
  assert.doesNotMatch(js, /setupCountry === 'PK' && callMode/);
  assert.match(js, /hint\.hidden = false;/);
});
