/* Cart page: prices and the summary box. Loaded by cart.html after the item list. */
(function (window, document) {
  'use strict';

  var FREE_SHIPPING_FROM = 50;

  // 1234.5 -> "$1,234.50"
  function formatPrice(amount) {
    var s = (Math.round(Number(amount || 0) * 100) / 100).toFixed(2);
    var parts = s.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return '$' + parts.join('.');
  }

  function lineTotal(qty, price) {
    return Math.round(qty * price * 100) / 100;
  }

  // [{ qty, price }] -> { count, subtotal, text: "3 items, $59.97" }
  function cartSummary(items) {
    var subtotal = 0;
    var count = 0;
    for (var i = 0; i < items.length; i++) {
      subtotal += lineTotal(items[i].qty, items[i].price);
      count += items[i].qty;
    }
    subtotal = Math.round(subtotal * 100) / 100;
    return { count: count, subtotal: subtotal, text: count + (count === 1 ? ' item' : ' items') + ', ' + formatPrice(subtotal) };
  }

  function freeShippingNote(subtotal) {
    var left = Math.round((FREE_SHIPPING_FROM - subtotal) * 100) / 100;
    return left > 0 ? 'Add ' + formatPrice(left) + ' more for free shipping' : 'Free shipping!';
  }

  function render() {
    var rows = document.querySelectorAll('[data-qty][data-price]');
    var items = [];
    for (var i = 0; i < rows.length; i++) {
      items.push({ qty: Number(rows[i].getAttribute('data-qty')), price: Number(rows[i].getAttribute('data-price')) });
    }
    var summary = cartSummary(items);
    document.getElementById('cart-summary').textContent = summary.text;
    document.getElementById('cart-shipping').textContent = freeShippingNote(summary.subtotal);
  }

  document.addEventListener('DOMContentLoaded', render);
})(window, document);
