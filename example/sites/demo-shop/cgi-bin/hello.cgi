#!/usr/bin/perl -wT
# GET /cgi-bin/hello.cgi?name=Ana -> a small HTML greeting.
# Runs in taint mode (-T), like many old public pages.
use strict;
use CGI qw(escapeHTML);

my $q = CGI->new;
my $name = $q->param('name');
$name = 'world' unless defined $name && $name =~ /\S/;
$name = substr($name, 0, 40);

print $q->header(-type => 'text/html', -charset => 'UTF-8');
print "<!DOCTYPE html>\n<html><head><title>Hello</title></head><body>\n";
print '<h1>Hello, ', escapeHTML($name), "!</h1>\n";
print "</body></html>\n";
