# Formatting helpers shared by the shop's pages.
# A page loads them with:  require "$FindBin::Bin/includes/format.cgi";
use strict;
use warnings;

# 1234.5 -> "$1,234.50"
sub money {
	my ($amount) = @_;
	$amount = 0 unless defined $amount && $amount =~ /^-?\d+(?:\.\d+)?$/;
	my $neg = $amount < 0;
	my $s = sprintf('%.2f', abs($amount) + 1e-9);
	1 while $s =~ s/^(\d+)(\d{3})/$1,$2/;
	return ($neg ? '-' : '') . '$' . $s;
}

# "2026-12-15" or "2026-12-15 10:30:00" -> "12/15/2026"
sub us_date {
	my ($iso) = @_;
	return '' unless defined $iso && $iso =~ /^(\d{4})-(\d{2})-(\d{2})/;
	return "$2/$3/$1";
}

# plural(1, 'item') -> "1 item", plural(3, 'box', 'boxes') -> "3 boxes"
sub plural {
	my ($n, $one, $many) = @_;
	return "$n " . ($n == 1 ? $one : ($many || "${one}s"));
}

1;
