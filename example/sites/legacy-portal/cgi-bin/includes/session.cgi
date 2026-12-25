# Included by the pages after they "use Try::Tiny"; it does not load it itself.
use strict;
use warnings;

sub session_user {
	my ($cookie) = @_;
	my $user;
	try {
		die "no cookie\n" unless $cookie;
		($user) = $cookie =~ /^user=(\w+)/;
	} catch {
		$user = undef;
	};
	return $user;
}

1;
