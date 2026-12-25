package Devel::CgitestSubs;
## cgitest's sub recorder: which subs of the SITE's files does a test really call?
##
## Loaded with "perl -d:CgitestSubs". That switch is perl's debugger hook, used here without a
## debugger: perl calls DB::sub in place of every named sub, DB::sub notes the name and passes
## the call on unchanged (same arguments, same context, same return value).
## At the end the notes go to the file named in $ENV{CGITEST_COVER_OUT}, one line per sub:
##     <times called> TAB <Package::sub> TAB <file>:<first line>-<last line>
## Only subs whose file is under $ENV{CGITEST_SITE_ROOT} are kept, so a break-it test's changed
## copy in /tmp and the test helpers never count.
## Must stay valid for Perl 5.16.3 and use core modules only.
use strict;
use warnings;
our $VERSION = '1';

package DB;
## perl fills these two: $sub = the sub about to be called, %sub = name -> "file:first-last"
our ($sub, %sub);
my (%seen, $root, $out, $start);

BEGIN {
	## read now: a test may replace %ENV later
	$root = defined $ENV{'CGITEST_SITE_ROOT'} ? $ENV{'CGITEST_SITE_ROOT'} : '';
	$out = $ENV{'CGITEST_COVER_OUT'};
	require Cwd;
	$start = Cwd::getcwd();
	## 0x01 = call DB::sub for every sub call, 0x10 = remember where each sub is defined.
	## Everything else the -d switch turns on (a stop at every line) is switched off: not needed, and slow.
	$^P = 0x11;
}

sub DB { }

sub sub {
	if (!ref $sub) {
		my $where = $sub{$sub};
		$seen{"$sub\t$where"}++ if defined $where;
	}
	no strict 'refs';
	&$sub;
}

## A page started as "cart.cgi" or a module found through "../lib" has a relative or roundabout
## file name: make it the plain full path, or it is not recognized as the site's.
sub full_path {
	my ($p) = @_;
	$p = "$start/$p" unless $p =~ m{^/};
	1 while $p =~ s{/\.?/}{/};
	1 while $p =~ s{/(?!\.\./)[^/]+/\.\./}{/};
	return $p;
}

END {
	local ($?, $!);
	$^P = 0; ## the calls below are not the test's
	my %site;
	if (length $root) {
		for my $k (keys %seen) {
			my ($name, $where) = split /\t/, $k, 2;
			$where = full_path($where);
			$site{"$name\t$where"} += $seen{$k} if index($where, "$root/") == 0;
		}
	}
	if ($out && open(my $fh, '>>', $out)) { ## append: pages run by run_cgi write here too
		print {$fh} "$site{$_}\t$_\n" for sort keys %site;
		close $fh;
	}
}

1;
