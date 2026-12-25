#!/usr/bin/perl
use strict;
use warnings;
use CGI;
use Spreadsheet::WriteExcel;

my $q = CGI->new;
print $q->header(-type => 'application/vnd.ms-excel', -attachment => 'report.xls');
my $book = Spreadsheet::WriteExcel->new(\*STDOUT);
$book->add_worksheet('Report')->write(0, 0, 'Report');
$book->close;
