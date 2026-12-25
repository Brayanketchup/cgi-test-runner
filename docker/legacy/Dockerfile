# cgitest-perl, legacy: CentOS 7 with its Perl 5.16.3, for old CGI code that has to be checked
# with the Perl it really runs on. No web server, no database. The site code and the tests are
# mounted read-only at run time.
#
# Build (from the tool's folder):  docker build -t cgitest-perl docker/legacy
# or set "imageBuild": "legacy" in cgitest.config.json and let "cgitest run" build it.
#
# Modules are installed from their exact old releases (the current ones no longer support 5.16).
# A test that needs another module: add its tarball below, at the version your server has.
# (the official perl:5.16 image can no longer be pulled: old image format)
FROM centos:7
# CentOS 7 is end-of-life: its packages are on the vault host
RUN sed -i -e 's|^mirrorlist=|#mirrorlist=|' -e 's|^#baseurl=http://mirror.centos.org|baseurl=http://vault.centos.org|' /etc/yum.repos.d/CentOS-*.repo \
 && yum -y install perl perl-core perl-CGI perl-App-cpanminus perl-Test-Simple perl-Test-Harness gcc make \
 && yum clean all
# curl fetches the exact old releases (this cpanm cannot do https by itself)
RUN cd /tmp \
 && curl -fsSLO https://cpan.metacpan.org/authors/id/T/TI/TIMB/DBI-1.640.tar.gz \
 && curl -fsSLO https://cpan.metacpan.org/authors/id/R/RU/RURBAN/Cpanel-JSON-XS-4.01.tar.gz \
 && curl -fsSLO https://cpan.metacpan.org/authors/id/E/ET/ETHER/Try-Tiny-0.30.tar.gz \
 && cpanm --notest /tmp/DBI-1.640.tar.gz /tmp/Cpanel-JSON-XS-4.01.tar.gz /tmp/Try-Tiny-0.30.tar.gz \
 && rm -rf /root/.cpanm /tmp/*.tar.gz
WORKDIR /tests
