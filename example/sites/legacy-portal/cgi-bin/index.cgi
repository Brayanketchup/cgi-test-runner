#!/usr/bin/perl
use strict;
use warnings;
use CGI;

my $q = CGI->new;
print $q->header('text/html');
print "<h1>Portal</h1>\n<ul><li><a href=\"users.cgi\">Users</a></li><li><a href=\"report.cgi\">Report</a></li></ul>\n";
