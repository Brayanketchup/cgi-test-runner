# The formatting helpers every page uses. format.cgi is a file of subs, so it is loaded as it is.
use strict;
use warnings;
use Test::More;
use Loader qw(load_cgi);

load_cgi('cgi-bin/includes/format.cgi');

subtest 'money: dollars and cents, with thousands commas' => sub {
	is(money(0), '$0.00', 'zero');
	is(money(5), '$5.00', 'whole dollars get cents');
	is(money(1234.5), '$1,234.50', 'thousands');
	is(money(1234567.891), '$1,234,567.89', 'millions, rounded to the cent');
	is(money(-12.5), '-$12.50', 'a refund keeps its minus sign in front');
	is(money('abc'), '$0.00', '[CODE] not a number counts as zero');
	is(money(undef), '$0.00', '[CODE] nothing counts as zero');
};

subtest 'us_date: ISO date to month/day/year' => sub {
	is(us_date('2026-12-15'), '12/15/2026', 'a date');
	is(us_date('2026-01-02 10:30:00'), '01/02/2026', 'a date with a time');
	is(us_date('15/12/2026'), '', 'anything else gives nothing');
	is(us_date(undef), '', 'nothing gives nothing');
};

subtest 'plural' => sub {
	is(plural(1, 'item'), '1 item', 'one');
	is(plural(0, 'item'), '0 items', 'zero is plural');
	is(plural(3, 'box', 'boxes'), '3 boxes', 'an irregular plural');
};

done_testing;
