#!/usr/bin/perl
# GET /cgi-bin/order_status.cgi?id=1042 -> the order's status as JSON.
use strict;
use warnings;
use FindBin;
use lib "$FindBin::Bin/../lib";
use CGI;
use JSON::PP;
use Shop::DB;
use Shop::Orders;

my $q = CGI->new;
my $json = JSON::PP->new->canonical;

sub answer {
	my ($status, $data) = @_;
	print $q->header(-type => 'application/json', -charset => 'UTF-8', -status => $status);
	print $json->encode($data);
	exit 0;
}

my $id = $q->param('id');
answer('400 Bad Request', { error => 'give the order number as id' }) unless defined $id && $id =~ /^\d{1,10}$/;
my $dbh = eval { Shop::DB::dbh() };
answer('503 Service Unavailable', { error => 'the order database is not available' }) unless $dbh;
my $o = Shop::Orders::order_status($dbh, $id);
answer('404 Not Found', { error => "no order $id" }) unless $o;
answer('200 OK', $o);
