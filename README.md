# cgi-test-runner

`cgitest` is a command-line tool that syntax-checks and unit-tests **legacy Perl CGI sites** and their browser scripts. It works on a whole site, one folder or one file, and it never touches the site's own files.

I first built it at work for a large old Perl CGI codebase that had no tests. Most of its pages ran their whole page on load, and nobody could say whether a file still compiled with the server's Perl. This is the public version, with two made-up demo sites so you can try it right away.

- **`cgitest check`** needs no tests. It compiles every `.cgi`, `.pl` and `.pm` file with `perl -c` inside a Docker container that has the server's Perl version, and it parses every site script with Node. For each file you get one answer: ok, a real error, a missing module, a module that's too old, or "can't be checked alone".
- **`cgitest run`** runs the tests that belong to a target and writes a Markdown report. It keeps real failures apart from tests that **could not run** (the code they test was renamed or moved) and from **known bugs** (tests marked TODO). It also compares each run with an accepted baseline: newly failing, newly passing, new and gone tests.
- **`cgitest cover`** runs the tests with a sub recorder and lists, for each code file, which subs the tests really call and which they never call.

Perl runs in a container with **no network**, and the site and tests are mounted **read-only**. The browser-script tests run on Node's built-in test runner. The tool has **no npm dependencies**.

## Quick start

Needs Node 22+, git, and Docker (only for the Perl side; the script side works without it).

```bash
git clone https://github.com/Brayanketchup/cgi-test-runner.git && cd cgi-test-runner
npm link                      # makes the "cgitest" command (nothing is downloaded)
cgitest doctor                # what's in place, what's missing
cgitest run demo-shop         # the first Perl run builds the image (a few minutes, once)
cgitest check legacy-portal   # an old site with no tests: what does the syntax check find?
```

Out of the box the tool points at `example/`. To test your own code, copy `cgitest.config.example.json` to `cgitest.config.json` and set `sitesRoot` and `testsRoot`.

## Commands

```bash
cgitest check demo-shop/cgi-bin                 # syntax only: does every file load?
cgitest check --all                             # every site
cgitest run demo-shop                           # all tests of the site
cgitest run demo-shop/cgi-bin/includes          # the tests of a folder
cgitest run demo-shop/lib/Shop/Cart.pm          # the tests of one file
cgitest run demo-shop --ref release-2026-11     # the same tests against another branch's code
cgitest run demo-shop --changed                 # only tests of files that differ from main
cgitest run demo-shop --db                      # also list queries the fake database had no answer for
cgitest cover demo-shop                         # which subs the tests really call
cgitest baseline save demo-shop                 # accept today's result as the known state
cgitest report                                  # the last run again (--full: the whole report)
```

A target starts with the site's folder name and can go down to a folder or one file. Either kind of slash works. Inside a site folder you can leave the site name out.

Exit code: 0 means nothing failed; 1 means a test failed or could not run, or `check` found an error; 2 means the command could not be done.

`--ref` and `--changed` need the site to be a git repo of its own. They read it with `git archive` and `git diff` only: no checkout, no branch change, no file written in the site.

## Layout

```
sites/                      sitesRoot: one folder per site
  demo-shop/
    cgi-bin/cart.cgi
    lib/Shop/Cart.pm
    web/js/cart.js
tests/                      testsRoot: kept apart from the site code
  _shared/perl/             helpers, on PERL5LIB in the container
  _shared/js/extract.js
  demo-shop/                mirrors the site's folders
    cgi-bin/cart.t
    lib/Shop/Cart.t
    web/js/cart.test.js
  _runs/                    one folder per run: report.md + results.json
```

A test says what it tests by naming the file, as in `run_cgi('cgi-bin/cart.cgi')` or `path.join(SITE_ROOT, 'web/js/cart.js')`. `cgitest` reads each test file for site paths, so a test that names three files counts for all three. A test that names no path is matched by name to the site file in the same folder: `format_breakit.t` matches `format.cgi`.

## Writing tests

Perl tests are plain `Test::More` files (`.t`). Script tests are `node:test` files (`.test.js`). Three helpers do the hard part.

### `Loader` (Perl): get CGI code into a test

```perl
use Loader qw(load_cgi load_mutated run_cgi);

# 1. A file of subs: load it the way the page that includes it would
load_cgi('cgi-bin/includes/format.cgi');
is(money(1234.5), '$1,234.50');

# 2. Break-it test: load a CHANGED copy and show that the check catches the bug
load_mutated('cgi-bin/includes/format.cgi', q{sprintf('%.2f'}, q{sprintf('%.0f'});
isnt(money(1234.5), '$1,234.50', 'with the cents lost, the check fails');

# 3. A whole page, run the way Apache runs it (CGI environment, from its own folder, -T honored)
my $r = run_cgi('cgi-bin/cart.cgi', method => 'POST',
                form => { item => ['TSHIRT-M:2:19.99', 'MUG:1:12.50'], coupon => 'SAVE10' });
is($r->{status}, 200);
like($r->{content_type}, qr{^application/json});
```

`run_cgi` takes `method`, `query`, `form`, `body` + `content_type`, `cookies`, `headers`, `env` and `timeout`. It returns `status`, `status_line`, `headers`, `content_type`, `body`, `stderr` and `exit`.

When a break-it change no longer matches the code, or a loaded file is gone, `cgitest` reports **could not run** instead of a failure: the site code may be fine, but the test needs a look.

### `FakeDBH` (Perl): a database handle with no database

```perl
my $dbh = FakeDBH->new(rules => [
    [ qr/FROM orders WHERE id = \?/ => sub { my ($id) = @_; [ { id => $id, status => 'shipped' } ] } ],
    [ qr/^UPDATE orders/ => 1 ],
]);
is(Shop::Orders::cancel_order($dbh, 1042), 'too late');
ok(!grep { $_->[0] =~ /^UPDATE/ } $dbh->queries);   # every query run, with its bound values
```

A query that no rule matches gets "nothing found". `cgitest run --db` lists those queries in the report, so a query rewritten in the site code can't leave a test running on no data without anyone noticing. `strict => 1` makes such a query die instead.

### `extract.js`: test browser scripts without a browser

```js
const { SITE_ROOT, load } = require('../../../_shared/js/extract');
const { formatPrice, cartSummary } = load(path.join(SITE_ROOT, 'web/js/cart.js'),
  ['function formatPrice', 'function cartSummary'], { FREE_SHIPPING_FROM: 50 });
```

It cuts the named functions out of the file (up to the matching brace) and runs them together in a fresh context. The rest of the file, the page and the DOM are not needed.

### Tags and known bugs

- Mark a known bug with Perl's `TODO` or `node:test`'s `{ todo }`. It is reported as **waiting for a fix**, not as a failure. When it starts passing, the report says the bug looks fixed.
- Put `[CODE]`, `[CLICKED SHOP-7]` or `[BUG SHOP-12]` in a test's name to say where its expected value comes from: reading the code, checking by hand in the real page, or a bug report. The report groups the tests by ticket id.

## The demo sites

**demo-shop** has 8 test files and covers each pattern above:

| Site file | Test | Shows |
|---|---|---|
| `cgi-bin/hello.cgi` | `hello.t` | `run_cgi` on a taint-mode page; HTML escaping |
| `cgi-bin/cart.cgi` | `cart.t` | a JSON POST endpoint: 200, 400, 405 + `Allow` |
| `cgi-bin/order_status.cgi` | `order_status.t` | a database page that answers 503 when the database is down |
| `cgi-bin/includes/format.cgi` | `format.t`, `format_breakit.t` | `load_cgi` and break-it tests |
| `lib/Shop/Cart.pm` | `Cart.t` | plain module tests, plus one known bug (`[BUG SHOP-12]`) |
| `lib/Shop/Orders.pm` | `Orders.t` | `FakeDBH`, and an unanswered query for `--db` |
| `web/js/cart.js` | `cart.test.js` | `extract.js` |

**legacy-portal** has no tests. It is there for `cgitest check`, which reports a syntax error, a missing module, a page that only compiles with the site's own `lib/`, and a broken browser script. See its [README](example/sites/legacy-portal/README.md).

## The Perl image

| `imageBuild` | Base | Use it for |
|---|---|---|
| `modern` (default) | official `perl:5.40` | most code |
| `legacy` | CentOS 7, Perl 5.16.3 | old code that has to be checked with the Perl it really runs on |

To match your server, add its modules to the Dockerfile at the server's versions, then rebuild with `docker build -t cgitest-perl docker/<build>`. If your code has absolute paths written in it, set `serverRoot` to the server's real layout: the sites are mounted there, so the paths resolve. Modules your server doesn't have either can go in `knownAbsentModules`; `check` then reports the files that use them as dead or broken code, not as "can't be checked".

## How a run works

- **Perl** runs in one container per run, with `--network none`. The sites are mounted read-only at `serverRoot`, the tests at `/tests`, and the tool's `perl/` folder at `/cgitest`.
- `perl/driver.pl` runs each `.t` in its own Perl process with a timeout. `cgitest` reads the TAP output itself, including nested subtests, TODO, SKIP and the "got / expected" lines.
- `perl/check.pl` runs `perl -c` on each file from the file's own folder, six at a time. When a module turns out to be one of the site's own `.pm` files, it compiles the file again with that folder on the path. When `try { } catch { }` only parses with Try::Tiny loaded, it tries once more with the module.
- `perl/Devel/CgitestSubs.pm` is the recorder for `cover`. It uses Perl's debugger hook (`-d`) with only "call DB::sub" turned on, so it notes each site sub called and passes the call on unchanged. A page with `-T` on its first line is not recorded: Perl ignores `PERL5OPT` in taint mode.
- **Scripts** run on this machine with Node's test runner, one process per test file.

## Limits

Unit tests here can't tell you whether a query is right (the database is faked), what the browser shows (layout, clicks, scripts inside the HTML templates), whether outside services work, or how Apache's routing, sign-in and cookies behave. They check what the test says, and most tests of old code record its current behavior. For entry pages that do everything on load, `check` and `run_cgi` are the main tools.

## Development

```bash
npm test     # the tool's own tests; no Docker needed
```

## License

MIT
