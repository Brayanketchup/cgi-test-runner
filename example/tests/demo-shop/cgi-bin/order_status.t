# order_status.cgi as a whole page. There is no database in the container, so this checks what
# the page does before it gets an order, and that it answers cleanly when the database is down.
use strict;
use warnings;
use Test::More;
use Loader qw(run_cgi);

my $r = run_cgi('cgi-bin/order_status.cgi', query => { id => 'abc' });
is($r->{'status'}, 400, 'an id that is not a number: 400');

$r = run_cgi('cgi-bin/order_status.cgi', query => { id => 1042 });
is($r->{'status'}, 503, 'no database configured: 503, not a crash');
like($r->{'body'}, qr/not available/, '... with a message');

$r = run_cgi('cgi-bin/order_status.cgi', query => { id => 1042 }, env => { SHOP_DSN => 'dbi:NoSuchDriver:shop' });
is($r->{'status'}, 503, 'the database cannot be reached: 503, not a crash');

done_testing;
