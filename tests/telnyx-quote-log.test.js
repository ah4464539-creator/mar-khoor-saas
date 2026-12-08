import test from 'node:test';
import assert from 'node:assert/strict';
import { quoteLocalNumber, logTelnyxFailure } from '../src/local-numbers.js';

function pool() {
  return {
    async execute(sql) {
      if (/FROM restaurants/.test(sql)) return [[{ id: 27, country_code: 'US', currency: 'USD' }]];
      return [[]];
    },
  };
}

test('a failed Telnyx search logs the provider status and detail, never the key', async () => {
  const lines = [];
  const deps = {
    salesEnabled: true,
    salesAllowedIn: () => true,
    telnyxKey: 'KEY_SECRET_123',
    fetcher: async () => ({ ok: false, status: 401, json: async () => ({ errors: [{ detail: 'Authentication failed' }] }) }),
    loadRates: async () => null,
    now: () => 0,
    maxMonthlyUsd: 50,
    maxUpfrontUsd: 50,
    logger: { warn: (event, fields) => lines.push({ event, ...fields }) },
  };
  const result = await quoteLocalNumber(pool(), 27, deps);
  assert.equal(result.status, 502);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].event, 'telnyx_quote_failed');
  assert.equal(lines[0].step, 'search');
  assert.equal(lines[0].country, 'US');
  assert.equal(lines[0].provider_status, 401);
  assert.equal(lines[0].detail, 'Authentication failed');
  assert.ok(!JSON.stringify(lines).includes('KEY_SECRET_123'));
});

test('logging never throws, even without a logger', () => {
  assert.doesNotThrow(() => logTelnyxFailure({}, 'search', 'US', new Error('x')));
  assert.doesNotThrow(() => logTelnyxFailure({ logger: { warn() { throw Error('boom'); } } }, 'search', 'US', null));
});
