package Shop::DB;
# The one place that connects to the database. The connection comes from the environment
# (SHOP_DSN, SHOP_DB_USER, SHOP_DB_PASS), set by the web server, never written in the code.
use strict;
use warnings;
use DBI;

my $dbh;
sub dbh {
	return $dbh if $dbh && $dbh->ping;
	my $dsn = $ENV{'SHOP_DSN'} or return undef;
	$dbh = DBI->connect($dsn, $ENV{'SHOP_DB_USER'}, $ENV{'SHOP_DB_PASS'}, { RaiseError => 1, PrintError => 0, AutoCommit => 1 });
	return $dbh;
}

1;
