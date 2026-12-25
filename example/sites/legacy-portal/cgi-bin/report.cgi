#!/usr/bin/perl
use strict;
use warnings;
use CGI;

my $q = CGI->new;
my %totals = (open => 3, closed => 9);
print $q->header('text/plain');
foreach my $k (sort keys %totals) {
	print "$k: $totals{$k}\n"
}
if ($totals{open} > 0 {
	print "Some tickets are still open\n";
}
