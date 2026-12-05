// Each business connects its own Meta account (Embedded Signup); Mar-Khoor's own account is the fallback only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { numberCodeAvailable } from '../src/whatsapp-number-onboarding.js';

test('number + code activation is hidden once Embedded Signup is set up', () => {
  const token = { WHATSAPP_ACCESS_TOKEN: 'x' };
  assert.equal(numberCodeAvailable({ enabled: false, env: {} }), false, 'needs the platform token');
  assert.equal(numberCodeAvailable({ enabled: false, env: token }), true, 'fallback while Embedded Signup is not set up');
  assert.equal(numberCodeAvailable({ enabled: true, env: token }), false, 'own Meta account replaces it');
  assert.equal(numberCodeAvailable({ enabled: true, env: { ...token, WHATSAPP_NUMBER_CODE: '1' } }), true, 'can keep both on purpose');
});
