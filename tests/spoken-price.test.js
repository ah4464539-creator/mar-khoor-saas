import test from 'node:test';
import assert from 'node:assert/strict';
import { priceText, spokenMenu } from '../src/spoken-price.js';

test('the AI gets real prices, never the stored x100 number', () => {
  assert.equal(priceText(42000, 'pkr'), '420 rupees');
  assert.equal(priceText(100, 'PKR'), '1 rupee');
  assert.equal(priceText(4250000, 'PKR'), '42,500 rupees');
  assert.equal(priceText(52000, 'INR'), '520 rupees');
  assert.equal(priceText(1999, 'EUR'), '19.99 euros');
  assert.equal(priceText(500, 'USD'), '5 dollars');
  assert.equal(priceText(500, 'XYZ'), '5 XYZ');
  const [item] = spokenMenu([{ id: 5, name: 'Cappuccino', price_minor: 42000 }], 'PKR');
  assert.deepEqual(item, { id: 5, name: 'Cappuccino', price: 420, price_text: '420 rupees' });
  assert.deepEqual(spokenMenu(null, 'PKR'), []);
});
