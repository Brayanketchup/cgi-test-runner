# The cart's arithmetic (lib/Shop/Cart.pm): a plain module, tested by calling its subs.
use strict;
use warnings;
use Test::More;
use Loader ();
use lib "$Loader::SITE_ROOT/lib";
use Shop::Cart qw(parse_items line_total apply_coupon shipping_for cart_totals);

subtest 'parse_items: SKU:QTY:PRICE' => sub {
	is_deeply(parse_items('TSHIRT-M:2:19.99'), [ { sku => 'TSHIRT-M', qty => 2, price => 19.99 } ], 'one item');
	is(scalar @{ parse_items('A1:1:1', 'B2:3:4.5') }, 2, 'several items');
	for my $bad ('tshirt:1:2', 'MUG:0:5', 'MUG:-1:5', 'MUG:1:abc', 'MUG:1', 'MUG:1:1.999', '') {
		ok(!eval { parse_items($bad); 1 }, "refused: '$bad'");
	}
};

subtest 'line_total' => sub {
	is(line_total({ qty => 3, price => 19.99 }), 59.97, 'quantity times price');
	is(line_total({ qty => 3, price => 0.1 }), 0.3, 'no floating point leftovers');
};

subtest 'coupons' => sub {
	is(apply_coupon(80, 'SAVE10'), 8, 'SAVE10 is 10 percent');
	is(apply_coupon(80, 'save10'), 8, 'the code is not case sensitive');
	is(apply_coupon(80, 'FIVEOFF'), 5, 'FIVEOFF is 5 dollars');
	is(apply_coupon(3, 'FIVEOFF'), 3, 'never more than the subtotal');
	is(apply_coupon(80, 'NOPE'), 0, 'an unknown code gives nothing');
	is(apply_coupon(80, undef), 0, 'no code gives nothing');
};

subtest 'shipping' => sub {
	is(shipping_for(20), 5.99, 'flat rate under $50');
	is(shipping_for(80), 0, '[CLICKED SHOP-7] free over $50');
	is(shipping_for(0), 0, 'nothing to ship, nothing to pay');
};

# A known bug: the test says what is right and fails until the code is fixed. Not a failure.
TODO: {
	local $TODO = 'SHOP-12: the free-shipping check uses > where it should use >=';
	is(shipping_for(50), 0, '[BUG SHOP-12] an order of exactly $50.00 ships free');
}

subtest 'cart_totals: the whole cart' => sub {
	my $t = cart_totals(parse_items('TSHIRT-M:2:19.99', 'MUG:1:12.50'), 'SAVE10');
	is_deeply($t, { items => 2, subtotal => 52.48, discount => 5.25, shipping => 5.99, total => 53.22 }, 'subtotal, 10% off, shipping (under $50 after the coupon), total');
};

done_testing;
