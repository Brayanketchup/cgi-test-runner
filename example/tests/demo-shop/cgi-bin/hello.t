# hello.cgi run as a whole page, the way Apache runs it (in taint mode, as its #! line asks).
use strict;
use warnings;
use Test::More;
use Loader qw(run_cgi);

subtest 'greets by name' => sub {
	my $r = run_cgi('cgi-bin/hello.cgi', query => { name => 'Ana' });
	is($r->{'status'}, 200, 'status 200');
	like($r->{'content_type'}, qr{^text/html}, 'HTML');
	like($r->{'body'}, qr{<h1>Hello, Ana!</h1>}, 'the greeting');
};

subtest 'no name: greets the world' => sub {
	like(run_cgi('cgi-bin/hello.cgi')->{'body'}, qr{Hello, world!}, 'no name at all');
	like(run_cgi('cgi-bin/hello.cgi', query => 'name=%20%20')->{'body'}, qr{Hello, world!}, 'only spaces');
};

subtest 'the name is escaped (no script injection)' => sub {
	my $r = run_cgi('cgi-bin/hello.cgi', query => { name => '<script>alert(1)</script>' });
	unlike($r->{'body'}, qr{<script>}, 'no raw script tag');
	like($r->{'body'}, qr{&lt;script&gt;}, 'shown as text');
};

subtest 'a long name is cut to 40 characters' => sub {
	my ($name) = run_cgi('cgi-bin/hello.cgi', query => { name => 'x' x 100 })->{'body'} =~ /Hello, (x+)!/;
	is(length $name, 40, '40 characters');
};

done_testing;
