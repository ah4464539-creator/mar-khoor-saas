import test from 'node:test';
import assert from 'node:assert/strict';
import { resalePrice, domainMargin } from '../src/domain-pricing.js';

test('domains are resold with the margin and end in 99 cents', () => {
  assert.deepEqual(domainMargin({}), { percent: 40, feeCents: 500 });
  assert.equal(resalePrice(999, {}), 1899);
  assert.ok(resalePrice(1299, {}) > 1299);
  assert.equal(resalePrice(1000, { DOMAIN_MARKUP_PERCENT: '0', DOMAIN_SERVICE_FEE_CENTS: '0' }), 1099);
  assert.equal(resalePrice(0, {}), 0);
  assert.equal(resalePrice('x', {}), 0);
  assert.deepEqual(domainMargin({ DOMAIN_MARKUP_PERCENT: '-5', DOMAIN_SERVICE_FEE_CENTS: 'lots' }), { percent: 40, feeCents: 500 });
  for (const cost of [1, 99, 899, 1499, 4599]) assert.ok(resalePrice(cost, {}) > cost && resalePrice(cost, {}) % 100 === 99);
});
