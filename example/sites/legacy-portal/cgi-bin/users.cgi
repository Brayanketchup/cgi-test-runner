#!/usr/bin/perl
# No "use lib" here: on the server, Apache's PERL5LIB puts the site's lib/ on Perl's path.
use strict;
use warnings;
use CGI;
use Portal::DB;

my $q = CGI->new;
print $q->header('text/plain');
print 'Users come from ', Portal::DB::table_name('users'), "\n";
