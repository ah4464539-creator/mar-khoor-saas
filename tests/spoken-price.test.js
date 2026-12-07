import test from 'node:test';
import assert from 'node:assert/strict';
import { priceText, spokenMenu } from '../src/spoken-price.js';

test('the AI gets real prices, never the stored x100 number', () => {
  assert.equal(priceText(42000, 'pkr'), 'PKR 420');
  assert.equal(priceText(4250000, 'PKR'), 'PKR 42,500');
  assert.equal(priceText(1999, 'EUR'), 'EUR 19.99');
  const [item] = spokenMenu([{ id: 5, name: 'Cappuccino', price_minor: 42000 }], 'PKR');
  assert.deepEqual(item, { id: 5, name: 'Cappuccino', price: 420, price_text: 'PKR 420' });
  assert.deepEqual(spokenMenu(null, 'PKR'), []);
});
