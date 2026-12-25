# cart.cgi run as a whole page: POST the items, read the JSON it answers.
use strict;
use warnings;
use Test::More;
use JSON::PP ();
use Loader qw(run_cgi);

sub post_cart { return run_cgi('cgi-bin/cart.cgi', method => 'POST', form => {@_}) }
sub json_of { my ($r) = @_; return eval { JSON::PP->new->decode($r->{'body'}) } || { not_json => $r->{'body'}, stderr => $r->{'stderr'} } }

subtest 'totals of a cart with a coupon' => sub {
	my $r = post_cart(item => [ 'TSHIRT-M:2:19.99', 'MUG:1:12.50' ], coupon => 'SAVE10');
	is($r->{'status'}, 200, 'status 200');
	like($r->{'content_type'}, qr{^application/json}, 'JSON');
	is_deeply(json_of($r), { items => 2, subtotal => 52.48, discount => 5.25, shipping => 5.99, total => 53.22, total_text => '$53.22' }, 'the totals');
};

subtest '[CLICKED SHOP-7] an order over $50 ships free' => sub {
	my $j = json_of(post_cart(item => 'JACKET:1:89.00'));
	is($j->{'shipping'}, 0, 'no shipping');
	is($j->{'total_text'}, '$89.00', 'the total as shown on the page');
};

subtest 'bad requests' => sub {
	my $r = run_cgi('cgi-bin/cart.cgi', query => { item => 'MUG:1:12.50' });
	is($r->{'status'}, 405, 'GET is not allowed');
	is($r->{'headers'}{'allow'}, 'POST', '... and the answer says what is');
	is(post_cart()->{'status'}, 400, 'an empty cart is a bad request');
	my $bad = post_cart(item => 'MUG:lots:12.50');
	is($bad->{'status'}, 400, 'a bad item is a bad request');
	is(json_of($bad)->{'error'}, 'bad item: MUG:lots:12.50', '... that says which item');
};

done_testing;
