#!/usr/bin/perl
## cgitest syntax check - runs inside the container.
## Reads file names from STDIN (one per line, relative to the current folder = the site's folder),
## compiles each with "perl -c" (compile only: nothing of the file's own code runs, except BEGIN
## blocks and the modules it uses), several at a time, and prints one line per file:
##     CGITEST-CHECK {"file":..., "exit":..., "stderr":..., "retry":{...}}
## Each file is compiled from its own folder, like Apache starts a CGI.
## Must stay valid for Perl 5.16.3 and use core modules only.
use strict;
use warnings;
use JSON::PP ();
use Encode ();
use File::Temp ();
use File::Basename qw(dirname basename);
use Cwd qw(getcwd);

my $jobs = $ENV{'CGITEST_JOBS'} || 6;
my $timeout = $ENV{'CGITEST_CHECK_TIMEOUT'} || 60;
my $json = JSON::PP->new->ascii->canonical;
my $tmp = File::Temp->newdir();
my $root = getcwd();

my @files = grep { length } map { s/[\r\n]+\z//; $_ } <STDIN>;

sub slurp {
	my ($file, $max) = @_;
	open(my $fh, '<:raw', $file) or return '';
	local $/;
	my $bytes = <$fh>;
	close $fh;
	$bytes = '' unless defined $bytes;
	$bytes = substr($bytes, 0, $max) if $max && length($bytes) > $max;
	return Encode::decode('UTF-8', $bytes);
}

## perl -c in the file's folder; returns (exit code, error output)
sub compile {
	my ($file, $tag, @extra) = @_;
	my ($out, $err) = ("$tmp/$tag.out", "$tmp/$tag.err");
	## $0 = perl; the first four arguments are taken off, the rest are perl's own switches and the file
	my $rc = system('sh', '-c', 'd="$1"; t="$2"; o="$3"; e="$4"; shift 4; cd "$d" && exec timeout "$t" "$0" "$@" >"$o" 2>"$e"',
		$^X, dirname($file), $timeout, $out, $err, @extra, '-c', basename($file));
	my $exit = $rc == -1 ? -1 : ($rc >> 8);
	my $text = slurp($err, 20000);
	$text = slurp($out, 4000) if $exit != 0 && $text !~ /\S/; ## fatalsToBrowser can leave the reason on the page only
	return ($exit, $text);
}

## The site's own modules (Shop/DB.pm ...) sit in a folder of the site that the page (or Apache's
## PERL5LIB) puts on perl's path at run time. own_lib('Shop/DB.pm') finds that folder, so the file can be compiled
## with it. The .pm files of the site are listed once, the first time one is asked for.
my @site_pm;
my $listed = 0;
sub own_lib {
	my ($relpm) = @_;
	if (!$listed) {
		require File::Find;
		File::Find::find({ no_chdir => 1, wanted => sub {
			if (-d $_ && m{/(?:\.git|node_modules|plugins|jqwidgets)\z}) { no warnings 'once'; $File::Find::prune = 1; return; }
			push @site_pm, $_ if /\.pm\z/;
		} }, $root);
		$listed = 1;
	}
	my $tail = "/$relpm";
	for my $f (@site_pm) {
		return substr($f, 0, length($f) - length($tail)) if length($f) > length($tail) && substr($f, -length($tail)) eq $tail;
	}
	return;
}

sub check_one {
	my ($file, $tag) = @_;
	my %r = (file => $file, exit => -1, stderr => '');
	my $path = "$root/$file";
	return { %r, missing => 1 } unless -e $path;
	my $src = slurp($path);
	## a taint switch on the first line must also be on the command line, or perl refuses the file
	my @sw;
	if ($src =~ /\A#![^\n]*perl[^\n]*?\s-\w*([Tt])/) { push @sw, "-$1"; }
	($r{'exit'}, $r{'stderr'}) = compile($path, $tag, @sw);
	## a module that is not found but is a file of this site: compile again with its folder on the path
	my @libs;
	for (1 .. 5) {
		last unless $r{'exit'} != 0 && $r{'stderr'} =~ /Can't locate (\S+\.pm) in \@INC/;
		my $lib = own_lib($1);
		last if !defined $lib || grep { $_ eq $lib } @libs;
		push @libs, $lib;
		push @sw, "-I$lib";
		($r{'exit'}, $r{'stderr'}) = compile($path, $tag, @sw);
	}
	$r{'libs'} = [ map { length($_) > length($root) ? substr($_, length($root) + 1) : '.' } @libs ] if @libs;
	## try {...} catch {...} only parses when Try::Catch (or Try::Tiny) is loaded. An include file
	## often leaves that to the page that loads it, so alone it reads as a syntax error. Compile it
	## once more with the module loaded: if that passes, the file is fine.
	if ($r{'exit'} != 0 && $r{'stderr'} =~ /syntax error/ && $src =~ /\btry\s*\{/ && $src !~ /^\s*use\s+Try::(?:Catch|Tiny)\b/m) {
		for my $mod ('Try::Catch', 'Try::Tiny') {
			my ($e, $t) = compile($path, $tag, @sw, "-M$mod");
			$r{'retry'} = { with => $mod, exit => $e, stderr => $t };
			last if $e == 0 || $t =~ /Can't locate Try/;
		}
	}
	return \%r;
}

$| = 1;
my @kids;
for my $w (0 .. $jobs - 1) {
	my $pid = fork();
	die "fork failed: $!" unless defined $pid;
	if ($pid == 0) {
		open(my $o, '>', "$tmp/w$w.ndjson") or die "cannot write: $!";
		for (my $i = $w; $i < @files; $i += $jobs) {
			print {$o} 'CGITEST-CHECK ', $json->encode(check_one($files[$i], "w$w")), "\n";
		}
		close $o;
		exit 0;
	}
	push @kids, $pid;
}
waitpid($_, 0) for @kids;
print 'CGITEST-ENV ', $json->encode({ perl => sprintf('%vd', $^V) }), "\n";
for my $w (0 .. $jobs - 1) {
	open(my $i, '<', "$tmp/w$w.ndjson") or next;
	print while <$i>;
	close $i;
}
print "CGITEST-DONE\n";
