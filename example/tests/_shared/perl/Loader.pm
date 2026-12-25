package Loader;
## Test helper: gets site code into a test. Three ways:
##
##   load_cgi('cgi-bin/includes/format.cgi')      load a file of subs (a library .cgi/.pl/.pm) into the
##                                                test, as the page that includes it would
##   load_mutated('cgi-bin/includes/format.cgi',  load a CHANGED copy of it: a "break-it" test shows that
##                '%.2f' => '%.0f')               a check really catches that bug
##   run_cgi('cgi-bin/cart.cgi', method => 'POST', form => {...})
##                                                run a whole CGI page in its own perl, with the CGI
##                                                environment Apache would give it, and get back its
##                                                status, headers and body
##
## The site's folder comes from $ENV{CGITEST_SITE_ROOT} (cgitest sets it). The paths given are
## relative to the site, so cgitest can read them from the test's text and know what it tests.
## Must stay valid for Perl 5.16 and use core modules only.
use strict;
use warnings;
use File::Temp ();
use File::Basename qw(dirname basename);
use POSIX ();

our $SITE_ROOT = $ENV{'CGITEST_SITE_ROOT'};
die "CGITEST_SITE_ROOT is not set: run the tests with cgitest\n" unless defined $SITE_ROOT && length $SITE_ROOT;

our @EXPORT_OK = qw(load_cgi load_mutated run_cgi site_path);
sub import {
	my ($class, @names) = @_;
	my $caller = caller;
	no strict 'refs';
	for my $n (@names) {
		die "Loader does not export $n\n" unless grep { $_ eq $n } @EXPORT_OK;
		*{"${caller}::$n"} = \&{"Loader::$n"};
	}
}

## The full path of a site file; dies when it is not there (cgitest reports that apart from failures)
sub site_path {
	my ($rel) = @_;
	my $path = "$SITE_ROOT/$rel";
	die "Loader: $path does not exist (is CGITEST_SITE_ROOT / the container mount right?)\n" unless -e $path;
	return $path;
}

sub _slurp {
	my ($path) = @_;
	open(my $fh, '<', $path) or die "Loader: cannot read $path: $!\n";
	local $/;
	my $src = <$fh>;
	close $fh;
	return $src;
}

## "do FILE" compiles the file in the package of the "do" itself: this one is compiled in main,
## so the subs of a loaded file land in main, as when a page requires it.
{ package main; sub Loader::_do_in_main { return do $_[0] } } ## no critic

## Runs a file in package main, like "require" but every time it is asked (a break-it test loads
## the same file twice on purpose). Output the file prints while loading is kept from the test's
## TAP unless keep_output is given.
sub _do_file {
	my ($path, $label, %o) = @_;
	my $printed = '';
	my $ok;
	{
		local @ARGV = ();
		local $0 = $path;
		my $old;
		if (!$o{'keep_output'}) {
			open($old, '>&', \*STDOUT) or die "Loader: cannot keep STDOUT: $!\n";
			close STDOUT;
			open(STDOUT, '>', \$printed) or die "Loader: cannot catch output: $!\n";
		}
		$ok = _do_in_main($path);
		my $err = $@;
		if ($old) { close STDOUT; open(STDOUT, '>&', $old) or die "Loader: cannot give STDOUT back: $!\n"; }
		die "Loader: $label did not compile: $err" if $err;
	}
	return wantarray ? (1, $printed) : 1;
}

sub load_cgi {
	my ($rel, %o) = @_;
	return _do_file(site_path($rel), $rel, %o);
}

## $from: a string (taken literally) or a qr//. Every place it matches is changed to $to.
sub load_mutated {
	my ($rel, $from, $to, %o) = @_;
	my $path = site_path($rel);
	my $src = _slurp($path);
	my $re = ref $from eq 'Regexp' ? $from : qr/\Q$from\E/;
	my $n = ($src =~ s/$re/$to/g) || 0;
	die "Loader: mutation pattern did not match anything in $rel - the break-it test is not breaking the real code\n" unless $n;
	## the copy goes in /tmp, so the sub recorder of "cgitest cover" does not count it as site code
	my $tmp = File::Temp->new(SUFFIX => '-' . basename($rel), TMPDIR => 1, UNLINK => 1);
	print {$tmp} $src;
	close $tmp;
	_do_file($tmp->filename, "$rel (changed copy)", %o);
	return $n;
}

sub _enc {
	my ($s) = @_;
	$s = '' unless defined $s;
	$s =~ s/([^A-Za-z0-9\-_.~])/sprintf('%%%02X', ord $1)/ge;
	return $s;
}

## { a => 1, b => [2, 3] } -> "a=1&b=2&b=3" (keys sorted, so a request is always the same)
sub encode_pairs {
	my ($h) = @_;
	return $h unless ref $h;
	my @p;
	for my $k (sort keys %$h) {
		for my $v (ref $h->{$k} eq 'ARRAY' ? @{ $h->{$k} } : $h->{$k}) { push @p, _enc($k) . '=' . _enc($v); }
	}
	return join('&', @p);
}

## Runs one CGI page and returns what the browser would get:
##   { status => 200, status_line => '200 OK', headers => { 'content-type' => ... }, body => ...,
##     content_type => ..., stderr => ..., exit => 0 }
## Options:
##   method   GET (default), POST, ...
##   query    { name => 'x' } or 'name=x'          -> QUERY_STRING
##   form     { qty => 2 }                         -> an urlencoded POST body
##   body     raw body, with content_type          -> for JSON posts and the like
##   cookies  { session => 'abc' }                 -> HTTP_COOKIE
##   headers  { 'X-Requested-With' => 'x' }        -> HTTP_X_REQUESTED_WITH
##   env      { ANY => 'value' }                   -> added to the environment as it is
##   timeout  seconds (default 30)
## The page runs from its own folder, like Apache starts it. A -T on its #! line is passed on.
sub run_cgi {
	my ($rel, %o) = @_;
	my $path = site_path($rel);
	my $method = uc($o{'method'} || 'GET');
	my $body = '';
	my $ctype = $o{'content_type'};
	if (defined $o{'form'}) { $body = encode_pairs($o{'form'}); $ctype ||= 'application/x-www-form-urlencoded'; }
	elsif (defined $o{'body'}) { $body = $o{'body'}; }

	my %env = (
		GATEWAY_INTERFACE => 'CGI/1.1',
		SERVER_PROTOCOL   => 'HTTP/1.1',
		SERVER_SOFTWARE   => 'cgitest',
		SERVER_NAME       => 'localhost',
		SERVER_PORT       => '80',
		HTTP_HOST         => 'localhost',
		REMOTE_ADDR       => '127.0.0.1',
		REQUEST_METHOD    => $method,
		SCRIPT_NAME       => "/$rel",
		SCRIPT_FILENAME   => $path,
		DOCUMENT_ROOT     => $SITE_ROOT,
		QUERY_STRING      => defined $o{'query'} ? encode_pairs($o{'query'}) : '',
		REQUEST_URI       => "/$rel",
	);
	$env{'REQUEST_URI'} .= "?$env{'QUERY_STRING'}" if length $env{'QUERY_STRING'};
	if (length $body || $method eq 'POST' || $method eq 'PUT') {
		$env{'CONTENT_LENGTH'} = length $body;
		$env{'CONTENT_TYPE'} = $ctype || 'application/octet-stream';
	}
	$env{'HTTP_COOKIE'} = join('; ', map { "$_=$o{'cookies'}{$_}" } sort keys %{ $o{'cookies'} }) if $o{'cookies'};
	for my $h (keys %{ $o{'headers'} || {} }) { (my $k = uc $h) =~ s/-/_/g; $env{"HTTP_$k"} = $o{'headers'}{$h}; }
	%env = (%env, %{ $o{'env'} || {} });

	my $dir = File::Temp->newdir();
	my ($in, $out, $err) = ("$dir/in", "$dir/out", "$dir/err");
	open(my $fh, '>:raw', $in) or die "Loader: cannot write $in: $!\n";
	print {$fh} $body;
	close $fh;

	my @sw;
	if (_slurp($path) =~ /\A#![^\n]*perl[^\n]*?\s-\w*([Tt])/) { push @sw, "-$1"; }
	my $pid = fork();
	die "Loader: fork failed: $!\n" unless defined $pid;
	if ($pid == 0) {
		## the child: the page's own environment only, the way Apache gives it (plus PATH and PERL5*)
		my %keep = map { ($_ => $ENV{$_}) } grep { defined $ENV{$_} } qw(PATH PERL5LIB PERL5OPT CGITEST_COVER_OUT CGITEST_SITE_ROOT TZ LANG);
		%ENV = (%keep, %env);
		chdir dirname($path) or POSIX::_exit(126);
		open(STDIN, '<', $in) or POSIX::_exit(126);
		open(STDOUT, '>', $out) or POSIX::_exit(126);
		open(STDERR, '>', $err) or POSIX::_exit(126);
		exec($^X, @sw, basename($path)) or POSIX::_exit(127);
	}
	my $timeout = $o{'timeout'} || 30;
	my $timed_out = 0;
	eval {
		local $SIG{'ALRM'} = sub { die "timeout\n" };
		alarm $timeout;
		waitpid($pid, 0);
		alarm 0;
		1;
	} or do { $timed_out = 1; kill 'KILL', $pid; waitpid($pid, 0); };
	my $exit = $? >> 8;

	open(my $o_fh, '<:raw', $out) or die "Loader: cannot read the page's output: $!\n";
	my $raw = do { local $/; <$o_fh> };
	close $o_fh;
	$raw = '' unless defined $raw;
	my $stderr = -e $err ? _slurp($err) : '';

	my ($head, $page) = split(/\r?\n\r?\n/, $raw, 2);
	my %h;
	my $has_head = defined $head && $head =~ /^[\w-]+:/;
	if ($has_head) {
		for my $line (split /\r?\n/, $head) {
			my ($k, $v) = $line =~ /^([\w-]+):\s*(.*)$/ or next;
			$h{lc $k} = exists $h{lc $k} ? "$h{lc $k}, $v" : $v;
		}
	} else {
		$page = $raw; ## no header at all: Apache would answer 500
	}
	my $status_line = $h{'status'} ? $h{'status'} : $h{'location'} ? '302 Found' : $has_head ? '200 OK' : '500 Internal Server Error';
	my ($status) = $status_line =~ /^(\d{3})/;
	return {
		status => $timed_out ? 504 : ($status || 500),
		status_line => $timed_out ? "504 the page ran longer than $timeout seconds" : $status_line,
		headers => \%h,
		content_type => $h{'content-type'},
		body => defined $page ? $page : '',
		stderr => $stderr,
		exit => $timed_out ? 124 : $exit,
	};
}

1;
