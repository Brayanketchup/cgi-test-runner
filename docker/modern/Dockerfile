# cgitest-perl, modern: a current Perl with the modules the example sites and the test helpers use.
# No web server, no database. The site code and the tests are mounted read-only at run time;
# nothing of them is in the image.
#
# Build (from the tool's folder):  docker build -t cgitest-perl docker/modern
# "cgitest run" builds it by itself the first time (a few minutes, once).
#
# Your own code needs other modules? Add them to the modules line, pinned to your server's versions
# (Module@1.23), and rebuild.
FROM perl:5.40

# One dropped download fails the whole install, so it is tried again; what is already in place is skipped.
RUN modules="CGI DBI Try::Tiny Cpanel::JSON::XS JSON::XS"; \
    for try in 1 2 3; do \
      cpanm --notest --from https://cpan.metacpan.org/ $modules && ok=1 && break; \
      rm -rf /root/.cpanm; sleep 5; \
    done; \
    rm -rf /root/.cpanm; test "$ok" = 1

WORKDIR /tests
