'use strict';
// The cart page's script (web/js/cart.js), tested in Node: the functions are cut out of the file,
// no browser and no page needed.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { SITE_ROOT, load } = require('../../../_shared/js/extract');

const { formatPrice, lineTotal, cartSummary, freeShippingNote } = load(
  path.join(SITE_ROOT, 'web/js/cart.js'),
  ['function formatPrice', 'function lineTotal', 'function cartSummary', 'function freeShippingNote'],
  { FREE_SHIPPING_FROM: 50 },
);

test('formatPrice: dollars and cents with commas', () => {
  assert.equal(formatPrice(0), '$0.00');
  assert.equal(formatPrice(5), '$5.00');
  assert.equal(formatPrice(1234.5), '$1,234.50');
  assert.equal(formatPrice('19.99'), '$19.99', '[CODE] a number in a string, as read from the page');
  assert.equal(formatPrice(undefined), '$0.00');
});

test('lineTotal has no floating point leftovers', () => {
  assert.equal(lineTotal(3, 0.1), 0.3);
  assert.equal(lineTotal(3, 19.99), 59.97);
});

test('cartSummary: count and subtotal', async (t) => {
  await t.test('several items', () => {
    const s = cartSummary([{ qty: 2, price: 19.99 }, { qty: 1, price: 12.5 }]);
    assert.deepEqual({ ...s }, { count: 3, subtotal: 52.48, text: '3 items, $52.48' });
  });
  await t.test('one item says "item"', () => {
    assert.equal(cartSummary([{ qty: 1, price: 5 }]).text, '1 item, $5.00');
  });
  await t.test('an empty cart', () => {
    assert.equal(cartSummary([]).text, '0 items, $0.00');
  });
});

test('[CLICKED SHOP-7] the free shipping note', () => {
  assert.equal(freeShippingNote(42.5), 'Add $7.50 more for free shipping');
  assert.equal(freeShippingNote(50), 'Free shipping!');
  assert.equal(freeShippingNote(80), 'Free shipping!');
});
