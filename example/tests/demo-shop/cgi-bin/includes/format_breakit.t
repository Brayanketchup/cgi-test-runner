# Break-it test: does the money check really catch a broken money()? Each part loads a CHANGED
# copy of format.cgi and expects the check to fail on it. When the code is rewritten so the change
# no longer applies, cgitest reports "could not run" (the test needs a look), not a failure.
use strict;
use warnings;
use Test::More;
use Loader qw(load_cgi load_mutated);

load_cgi('cgi-bin/includes/format.cgi');
is(money(1234.5), '$1,234.50', 'the real code gives cents and commas');

load_mutated('cgi-bin/includes/format.cgi', q{sprintf('%.2f'}, q{sprintf('%.0f'});
isnt(money(1234.5), '$1,234.50', 'with the cents lost, the check fails: it would catch that bug');

load_mutated('cgi-bin/includes/format.cgi', '1 while $s', '1 if 0 and $s');
isnt(money(1234.5), '$1,234.50', 'without the thousands commas, the check fails: it would catch that bug');

done_testing;
