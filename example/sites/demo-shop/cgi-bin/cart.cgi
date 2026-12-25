#!/usr/bin/perl
# POST /cgi-bin/cart.cgi   item=SKU:QTY:PRICE (one per item)   coupon=CODE (optional)
# Answers the cart's totals as JSON. Any other method gets 405.
use strict;
use warnings;
use FindBin;
use lib "$FindBin::Bin/../lib";
use CGI;
use JSON::PP;
use Shop::Cart qw(parse_items cart_totals);
require "$FindBin::Bin/includes/format.cgi";

$CGI::LIST_CONTEXT_WARN = 0;
my $q = CGI->new;
my $json = JSON::PP->new->canonical;

sub answer {
	my ($status, $data, @extra) = @_;
	print $q->header(-type => 'application/json', -charset => 'UTF-8', -status => $status, @extra);
	print $json->encode($data);
	exit 0;
}

answer('405 Method Not Allowed', { error => 'use POST' }, -Allow => 'POST') if $q->request_method ne 'POST';

my @raw = $q->param('item');
answer('400 Bad Request', { error => 'the cart is empty' }) unless @raw;
my $items = eval { parse_items(@raw) };
if (!$items) { (my $e = $@) =~ s/\s+\z//; answer('400 Bad Request', { error => $e }); }

my $t = cart_totals($items, scalar $q->param('coupon'));
answer('200 OK', { %$t, total_text => money($t->{'total'}) });
