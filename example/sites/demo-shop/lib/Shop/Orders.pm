package Shop::Orders;
# Order lookups. Every sub gets the database handle, so a test can hand it a fake one.
use strict;
use warnings;

my %LABEL = (
	new       => 'Received',
	paid      => 'Paid, being packed',
	shipped   => 'On its way',
	delivered => 'Delivered',
	cancelled => 'Cancelled',
);

sub order_status {
	my ($dbh, $id) = @_;
	return undef unless defined $id && $id =~ /^\d{1,10}$/;
	my $sth = $dbh->prepare('SELECT id, status, tracking FROM orders WHERE id = ?');
	$sth->execute($id);
	my $row = $sth->fetchrow_hashref or return undef;
	return {
		id       => $row->{'id'},
		status   => $row->{'status'},
		label    => $LABEL{ $row->{'status'} } || 'Unknown',
		tracking => $row->{'tracking'},
	};
}

sub recent_orders {
	my ($dbh, $customer_id, $limit) = @_;
	$limit = 10 unless defined $limit && $limit =~ /^\d+$/ && $limit >= 1 && $limit <= 50;
	return $dbh->selectall_arrayref(
		'SELECT id, status, total FROM orders WHERE customer_id = ? ORDER BY created_at DESC LIMIT ' . ($limit + 0),
		{ Slice => {} }, $customer_id);
}

# 'cancelled', or why not: 'not found', 'too late', 'already cancelled'
sub cancel_order {
	my ($dbh, $id) = @_;
	my $o = order_status($dbh, $id) or return 'not found';
	return 'too late' if $o->{'status'} eq 'shipped' || $o->{'status'} eq 'delivered';
	return 'already cancelled' if $o->{'status'} eq 'cancelled';
	$dbh->do('UPDATE orders SET status = ? WHERE id = ?', undef, 'cancelled', $id);
	return 'cancelled';
}

1;
