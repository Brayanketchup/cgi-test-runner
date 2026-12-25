#!/usr/bin/perl
## cgitest driver - runs inside the container.
## Reads test file names from STDIN (one per line, relative to the current folder), runs each in
## its own perl process, and prints one line per file:
##     CGITEST-RESULT {"file":..., "exit":..., "ms":..., "stdout":..., "stderr":...}
## The tool reads the test's own output from "stdout"; nothing here decides pass or fail.
## Must stay valid for Perl 5.16.3 and use core modules only.
use strict;
use warnings;
use JSON::PP ();
use Encode ();
use Time::HiRes qw(time);
use File::Temp ();

my $timeout = $ENV{'CGITEST_TEST_TIMEOUT'} || 120;
my $cover = $ENV{'CGITEST_COVER'} ? 1 : 0;
my $json = JSON::PP->new->ascii->canonical;
my $dir = File::Temp->newdir();
$| = 1;

sub slurp {
	my ($file) = @_;
	open(my $fh, '<:raw', $file) or return '';
	local $/;
	my $bytes = <$fh>;
	close $fh;
	return Encode::decode('UTF-8', defined $bytes ? $bytes : '');
}

my $tm = eval { require Test::More; $Test::More::VERSION } || '';
print 'CGITEST-ENV ', $json->encode({ perl => sprintf('%vd', $^V), test_more => "$tm" }), "\n";

while (my $file = <STDIN>) {
	$file =~ s/[\r\n]+\z//;
	next unless length $file;
	my %r = (file => $file, exit => -1, signal => 0, ms => 0, stdout => '', stderr => '', missing => 0);
	if (!-e $file) {
		$r{'missing'} = 1;
	} else {
		my ($out, $err, $cov) = ("$dir/out", "$dir/err", "$dir/cover");
		unlink $cov;
		## for "cgitest cover": the test runs with the sub recorder (Devel/CgitestSubs.pm, next to this file)
		local $ENV{'PERL5OPT'} = '-d:CgitestSubs' if $cover;
		local $ENV{'PERL5LIB'} = join(':', '/cgitest', grep { defined && length } $ENV{'PERL5LIB'}) if $cover;
		local $ENV{'CGITEST_COVER_OUT'} = $cov if $cover;
		my $t0 = time;
		## $0 = perl, $1 = the test, $2/$3 = where its two outputs go, $4 = seconds allowed
		my $rc = system('sh', '-c', 'exec timeout "$4" "$0" "$1" >"$2" 2>"$3"', $^X, $file, $out, $err, $timeout);
		$r{'ms'} = int((time - $t0) * 1000);
		$r{'exit'} = $rc == -1 ? -1 : ($rc >> 8);
		$r{'signal'} = $rc == -1 ? 0 : ($rc & 127);
		$r{'stdout'} = slurp($out);
		$r{'stderr'} = slurp($err);
		$r{'cover'} = slurp($cov) if $cover;
	}
	print 'CGITEST-RESULT ', $json->encode(\%r), "\n";
}
print "CGITEST-DONE\n";
