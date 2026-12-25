# Order lookups (lib/Shop/Orders.pm) against a fake database: no server, no DBI driver.
use strict;
use warnings;
use Test::More;
use Loader ();
use FakeDBH;
use lib "$Loader::SITE_ROOT/lib";
use Shop::Orders;

my %ORDERS = (
	1042 => { id => 1042, status => 'shipped',   tracking => '1Z999AA10123456784' },
	1043 => { id => 1043, status => 'paid',      tracking => undef },
	1044 => { id => 1044, status => 'cancelled', tracking => undef },
	1045 => { id => 1045, status => 'lost',      tracking => undef },
);
sub fake_db {
	return FakeDBH->new(rules => [
		[ qr/FROM orders WHERE id = \?/ => sub { my ($id) = @_; return $ORDERS{$id} ? [ $ORDERS{$id} ] : [] } ],
		[ qr/^UPDATE orders SET status/ => 1 ],
	]);
}

subtest 'order_status' => sub {
	my $o = Shop::Orders::order_status(fake_db(), 1042);
	is($o->{'label'}, 'On its way', 'a shipped order says it is on its way');
	is($o->{'tracking'}, '1Z999AA10123456784', 'with its tracking number');
	is(Shop::Orders::order_status(fake_db(), 1045)->{'label'}, 'Unknown', 'a status without a label');
	is(Shop::Orders::order_status(fake_db(), 9999), undef, 'no such order');
	my $db = fake_db();
	is(Shop::Orders::order_status($db, '1 OR 1=1'), undef, 'an id that is not a number is refused');
	is(scalar $db->queries, 0, '... before any query is sent');
};

subtest 'cancel_order' => sub {
	my $db = fake_db();
	is(Shop::Orders::cancel_order($db, 1043), 'cancelled', 'a paid order can be cancelled');
	my ($update) = grep { $_->[0] =~ /^UPDATE/ } $db->queries;
	is_deeply([ @$update[1, 2] ], [ 'cancelled', 1043 ], 'the UPDATE gets the new status and the id');

	$db = fake_db();
	is(Shop::Orders::cancel_order($db, 1042), 'too late', 'a shipped order cannot');
	ok(!grep({ $_->[0] =~ /^UPDATE/ } $db->queries), '... and nothing is changed');
	is(Shop::Orders::cancel_order(fake_db(), 1044), 'already cancelled', 'twice is said');
	is(Shop::Orders::cancel_order(fake_db(), 9999), 'not found', 'no such order');
};

subtest 'recent_orders: the limit is kept between 1 and 50' => sub {
	# No rule answers this query: the fake database says "nothing found".
	# "cgitest run --db" lists it in the report.
	my $db = fake_db();
	is_deeply(Shop::Orders::recent_orders($db, 7, 999), [], 'no rows');
	like(($db->queries)[0][0], qr/LIMIT 10$/, 'a limit over 50 falls back to 10');
	Shop::Orders::recent_orders($db, 7, 25);
	like(($db->queries)[1][0], qr/LIMIT 25$/, 'a limit inside the range is kept');
};

done_testing;
