package Shop::Cart;
# The cart's arithmetic: items, coupons, shipping and totals. No database, no CGI.
use strict;
use warnings;
use Exporter 'import';
our @EXPORT_OK = qw(parse_items line_total apply_coupon shipping_for cart_totals round2);

our $FREE_SHIPPING_FROM = 50;
our $FLAT_SHIPPING = 5.99;
my %COUPONS = (
	SAVE10  => { percent => 10 },
	FIVEOFF => { amount => 5 },
);

# ("TSHIRT-M:2:19.99", ...) -> [ { sku => 'TSHIRT-M', qty => 2, price => 19.99 }, ... ]
sub parse_items {
	my @raw = @_;
	my @items;
	for my $r (@raw) {
		my ($sku, $qty, $price) = split /:/, (defined $r ? $r : '');
		die "bad item: " . (defined $r ? $r : '') . "\n"
			unless defined $price && $sku =~ /^[A-Z0-9-]{2,20}$/ && $qty =~ /^\d{1,3}$/ && $qty > 0 && $price =~ /^\d+(?:\.\d{1,2})?$/;
		push @items, { sku => $sku, qty => $qty + 0, price => $price + 0 };
	}
	return \@items;
}

sub round2 {
	my ($n) = @_;
	return sprintf('%.2f', $n + ($n >= 0 ? 1e-9 : -1e-9)) + 0;
}

sub line_total {
	my ($item) = @_;
	return round2($item->{'qty'} * $item->{'price'});
}

# The discount a coupon gives on a subtotal (never more than the subtotal)
sub apply_coupon {
	my ($subtotal, $code) = @_;
	return 0 unless defined $code && length $code;
	my $c = $COUPONS{ uc $code } or return 0;
	my $d = $c->{'percent'} ? $subtotal * $c->{'percent'} / 100 : $c->{'amount'};
	$d = $subtotal if $d > $subtotal;
	return round2($d);
}

sub shipping_for {
	my ($amount) = @_;
	return 0 if $amount <= 0;
	return $amount > $FREE_SHIPPING_FROM ? 0 : $FLAT_SHIPPING;
}

sub cart_totals {
	my ($items, $coupon) = @_;
	my $sub = 0;
	$sub += line_total($_) for @$items;
	$sub = round2($sub);
	my $discount = apply_coupon($sub, $coupon);
	my $after = round2($sub - $discount);
	my $shipping = shipping_for($after);
	return {
		items    => scalar @$items,
		subtotal => $sub,
		discount => $discount,
		shipping => $shipping,
		total    => round2($after + $shipping),
	};
}

1;
