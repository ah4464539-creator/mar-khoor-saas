// A local AI number from us is the default AI Caller option (owner decision, 8 Dec 2026).
// Connecting an existing phone system (SIM gateway, landline adapter, PBX) stays as the second choice.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync('public/restaurant.html', 'utf8');
const js = readFileSync('public/restaurant.js', 'utf8');

test('setup wizard offers a local AI number first and selected, own phone system second', () => {
  const select = html.slice(html.indexOf('id="setup-call-mode"'), html.indexOf('</select>', html.indexOf('id="setup-call-mode"')));
  const options = [...select.matchAll(/<option value="(\w+)"/g)].map(m => m[1]);
  assert.deepEqual(options, ['forward', 'import']);
  assert.match(select, /<option value="forward" selected>Get a local AI number from us \(recommended\)/);
  assert.match(js, /if \(callMode && !setupData\.integrations\.some\(item => item\.kind === 'ai_caller' && item\.mode\)\) callMode\.value = 'forward';/);
  assert.match(js, /hint\.hidden = false;/);
});

test('billing cart picks a new local number first; own phone system is the other choice', () => {
  const block = html.slice(html.indexOf('name="call_number"') - 80, html.lastIndexOf('name="call_number"') + 200);
  assert.match(block, /value="new" checked/);
  assert.doesNotMatch(block, /value="own" checked/);
  assert.ok(block.indexOf('value="new"') < block.indexOf('value="own"'));
});

test('dashboard: local number card comes before the own-line card, which opens from a link', () => {
  assert.ok(html.indexOf('id="local-number-card"') < html.indexOf('id="own-line-card"'));
  assert.match(html, /id="show-own-line"/);
  assert.match(js, /card\.hidden = Boolean\(data\.paused\) \|\| setupCountry === 'PK';/);
  const own = readFileSync('public/own-line.js', 'utf8');
  assert.match(own, /card\.dataset\.wanted !== '1'/);
});
