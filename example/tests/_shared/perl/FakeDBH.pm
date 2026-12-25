package FakeDBH;
## Test helper: a stand-in for a DBI database handle. No database, no DBI needed.
##
##   my $dbh = FakeDBH->new(
##       rules => [
##           [ qr/FROM orders\s+WHERE id = \?/i => sub { my @bind = @_; return [ { id => $bind[0], status => 'shipped' } ] } ],
##           [ qr/^UPDATE orders/i => 1 ],                    # for do(): the number of rows changed
##           [ qr/FROM customers/i => [ { id => 7, name => 'Ana' } ] ],
##       ],
##   );
##
## A rule is [ pattern, answer ]. The first rule whose pattern matches the SQL answers it. An answer
## is rows (an array of hashes), a number (rows changed, for do()), or a sub that gets the bound
## values and returns one of those.
##
## A query no rule matches gets "nothing found" (no rows, 0 changed), because that is what most
## tests want for queries they do not care about. With strict => 1 it dies instead.
## "cgitest run --db" lists those queries in the report, so a query rewritten in the site code
## does not leave a test running on no data without anyone noticing.
##
## $dbh->queries is every [sql, @bind] run so far, to check what the code asked for.
## Must stay valid for Perl 5.16 and use core modules only.
use strict;
use warnings;

sub new {
	my ($class, %o) = @_;
	return bless { rules => $o{'rules'} || [], strict => $o{'strict'} ? 1 : 0, queries => [], errstr => undef, last_id => 0, Active => 1 }, $class;
}

sub queries { return @{ $_[0]{'queries'} } }
sub errstr { return $_[0]{'errstr'} }
sub err { return defined $_[0]{'errstr'} ? 1 : undef }
sub add_rule { my ($self, $re, $answer) = @_; unshift @{ $self->{'rules'} }, [ $re, $answer ]; return $self }

sub _norm { my ($sql) = @_; $sql =~ s/\s+/ /g; $sql =~ s/^ | $//g; return $sql }

sub _rule {
	my ($self, $method, $sql) = @_;
	for my $r (@{ $self->{'rules'} }) { return $r if $sql =~ $r->[0]; }
	die "FakeDBH: $method() has no rule for: " . _norm($sql) . "\n" if $self->{'strict'};
	print STDERR "# cgitest-db-miss\t$method\t" . _norm($sql) . "\n" if $ENV{'CGITEST_DB_MISSES'};
	return;
}

sub _answer {
	my ($rule, @bind) = @_;
	return undef unless $rule; ## no rule: nothing found
	my $a = $rule->[1];
	$a = $a->(@bind) if ref $a eq 'CODE';
	return $a;
}

sub _rows {
	my ($a) = @_;
	return [] unless defined $a;
	return $a if ref $a eq 'ARRAY';
	return [$a] if ref $a eq 'HASH';
	return [];
}

sub prepare {
	my ($self, $sql) = @_;
	return FakeDBH::st->new($self, $sql, $self->_rule('prepare', $sql));
}
sub prepare_cached { my $self = shift; return $self->prepare(@_) }

sub do {
	my ($self, $sql, $attr, @bind) = @_;
	push @{ $self->{'queries'} }, [ $sql, @bind ];
	my $a = _answer($self->_rule('do', $sql), @bind);
	return ref $a ? scalar @{ _rows($a) } || '0E0' : (defined $a ? ($a || '0E0') : '0E0');
}

sub selectrow_hashref {
	my ($self, $sql, $attr, @bind) = @_;
	my $sth = $self->prepare($sql);
	$sth->execute(@bind);
	return $sth->fetchrow_hashref;
}
sub selectrow_array {
	my ($self, $sql, $attr, @bind) = @_;
	my $sth = $self->prepare($sql);
	$sth->execute(@bind);
	my @row = $sth->fetchrow_array;
	return wantarray ? @row : $row[0];
}
sub selectall_arrayref {
	my ($self, $sql, $attr, @bind) = @_;
	my $sth = $self->prepare($sql);
	$sth->execute(@bind);
	return $sth->fetchall_arrayref(ref $attr eq 'HASH' && $attr->{'Slice'} ? $attr->{'Slice'} : undef);
}
sub selectcol_arrayref {
	my ($self, $sql, $attr, @bind) = @_;
	my $sth = $self->prepare($sql);
	$sth->execute(@bind);
	my @col;
	while (my @r = $sth->fetchrow_array) { push @col, $r[0] }
	return \@col;
}

sub quote {
	my ($self, $v) = @_;
	return 'NULL' unless defined $v;
	$v =~ s/'/''/g;
	return "'$v'";
}
sub last_insert_id { return $_[0]{'last_id'} }
sub begin_work { 1 }
sub commit { 1 }
sub rollback { 1 }
sub ping { 1 }
sub disconnect { $_[0]{'Active'} = 0; 1 }

package FakeDBH::st;
use strict;
use warnings;

sub new {
	my ($class, $dbh, $sql, $rule) = @_;
	return bless { dbh => $dbh, sql => $sql, rule => $rule, rows => [], pos => 0, NAME => [] }, $class;
}

sub execute {
	my ($self, @bind) = @_;
	push @{ $self->{'dbh'}{'queries'} }, [ $self->{'sql'}, @bind ];
	my $a = FakeDBH::_answer($self->{'rule'}, @bind);
	if (defined $a && !ref $a) { $self->{'rows'} = []; $self->{'changed'} = $a; }
	else { $self->{'rows'} = FakeDBH::_rows($a); $self->{'changed'} = scalar @{ $self->{'rows'} }; }
	$self->{'pos'} = 0;
	my $first = $self->{'rows'}[0];
	$self->{'NAME'} = $first ? [ sort keys %$first ] : [];
	return $self->{'changed'} || '0E0';
}

sub rows { return $_[0]{'changed'} || 0 }

sub fetchrow_hashref {
	my ($self) = @_;
	my $r = $self->{'rows'}[ $self->{'pos'} ];
	return undef unless $r;
	$self->{'pos'}++;
	return { %$r };
}

## Without a column order, the columns come in sorted name order
sub fetchrow_array {
	my ($self) = @_;
	my $r = $self->fetchrow_hashref or return;
	return map { $r->{$_} } sort keys %$r;
}
sub fetchrow_arrayref { my @r = $_[0]->fetchrow_array; return @r ? \@r : undef }

sub fetchall_arrayref {
	my ($self, $slice) = @_;
	my @out;
	while (my $r = $self->fetchrow_hashref) {
		push @out, ref $slice eq 'HASH' ? $r : [ map { $r->{$_} } sort keys %$r ];
	}
	return \@out;
}
sub fetchall_hashref {
	my ($self, $key) = @_;
	my %out;
	while (my $r = $self->fetchrow_hashref) { $out{ $r->{$key} } = $r }
	return \%out;
}
sub finish { 1 }

1;
