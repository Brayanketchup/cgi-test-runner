'use strict';
// Targets (site / folder / file), which tests belong to them, and the list of code files.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { resolveTarget, listSites, make } = require('../lib/targets');
const { findTests, selectTests, scanTargets } = require('../lib/testindex');
const { listCode } = require('../lib/files');
const { bySite } = require('../commands/run');

// a small pretend workspace: two sites, tests for one of them
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cgitest-test-'));
const put = (rel, text = '') => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
put('sites/a.com/.git/HEAD');
put('sites/a.com/cgi-bin/includes/cart.cgi', 'sub a {1}\n1;\n');
put('sites/a.com/cgi-bin/includes/dash.cgi');
put('sites/a.com/web/js/dash.js', 'function f() {}\n');
put('sites/a.com/web/plugins/lib/jquery.js');
put('sites/a.com/web/app.min.js');
put('sites/a.com/t/old.t');
put('sites/b.com/index.html');
put('sites/_notes/readme.txt');
put('sites/.cache/x');
put('tests/a.com/cgi-bin/includes/cart_eligible.t', "Loader::load_cgi('cgi-bin/includes/cart.cgi');\n");
put('tests/a.com/cgi-bin/includes/both.t', "Loader::load_cgi('cgi-bin/includes/cart.cgi');\nrequire \"$Loader::SITE_ROOT/cgi-bin/includes/dash.cgi\";\n");
put('tests/a.com/cgi-bin/includes/dash_breakit.t', 'ok(1);\n');
put('tests/a.com/web/js/dash.test.js', "path.join(SITE_ROOT, 'web/js/dash.js')\n");
put('tests/a.com/lib/Helper.pm');
put('tests/a.com/data/rows.pl');
put('tests/a.com/docs/x.test.js');
const cfg = { sitesRoot: path.join(root, 'sites'), testsRoot: path.join(root, 'tests') };
test.after(() => fs.rmSync(root, { recursive: true, force: true }));

test('sites are the folders of sitesRoot, except hidden ones and ones starting with _', () => {
  assert.deepEqual(listSites(cfg), ['a.com', 'b.com']);
});

test('a target is site + path, with either kind of slash', () => {
  assert.deepEqual([resolveTarget(cfg, 'a.com').site, resolveTarget(cfg, 'a.com').rel], ['a.com', '']);
  assert.equal(resolveTarget(cfg, 'a.com\\cgi-bin\\includes\\').rel, 'cgi-bin/includes');
  assert.equal(resolveTarget(cfg, path.join(root, 'sites', 'a.com', 'cgi-bin')).rel, 'cgi-bin');
});

test('inside a site repo the site name can be left out', () => {
  const t = resolveTarget(cfg, 'includes/cart.cgi', path.join(root, 'sites', 'a.com', 'cgi-bin'));
  assert.equal(t.label, 'a.com/cgi-bin/includes/cart.cgi');
});

test('an unknown site and a path that leaves the site are refused', () => {
  assert.throws(() => resolveTarget(cfg, 'nosuch.com/up', root), /does not start with a site name/);
  assert.throws(() => resolveTarget(cfg, 'a.com/../b.com'), /leaves the site folder/);
});

test('several paths of one site make one run', () => {
  const t = bySite([resolveTarget(cfg, 'a.com/cgi-bin'), resolveTarget(cfg, 'a.com/web'), resolveTarget(cfg, 'b.com')]);
  assert.deepEqual(t.map((x) => [x.site, x.rels]), [['a.com', ['cgi-bin', 'web']], ['b.com', ['']]]);
  assert.deepEqual(bySite([resolveTarget(cfg, 'a.com/cgi-bin'), resolveTarget(cfg, 'a.com')])[0].rels, ['']);
});

test('tests are found under the site folder; lib, data and docs at its top are not tests', () => {
  const t = findTests(cfg, make(cfg, 'a.com', ''));
  assert.deepEqual(t.map((x) => x.rel), ['cgi-bin/includes/both.t', 'cgi-bin/includes/cart_eligible.t', 'cgi-bin/includes/dash_breakit.t', 'web/js/dash.test.js']);
  assert.deepEqual(t.map((x) => x.kind), ['perl', 'perl', 'perl', 'js']);
});

test('a top lib folder of the tests counts when the site has a lib folder of its own', () => {
  put('sites/c.com/lib/Shop/Cart.pm', 'package Shop::Cart; 1;\n');
  put('tests/c.com/lib/Shop/Cart.t', 'use Shop::Cart;\n');
  put('tests/c.com/data/rows.t', 'ok(1);\n');
  const t = findTests(cfg, make(cfg, 'c.com', ''));
  assert.deepEqual(t.map((x) => [x.rel, x.targets.map((p) => p.path)]), [['lib/Shop/Cart.t', ['lib/Shop/Cart.pm']]]);
});

test('a test says what it tests by the site paths in its text; with none, by its name', () => {
  const t = Object.fromEntries(findTests(cfg, make(cfg, 'a.com', '')).map((x) => [x.rel, x.targets.map((p) => p.path)]));
  assert.deepEqual(t['cgi-bin/includes/both.t'], ['cgi-bin/includes/cart.cgi', 'cgi-bin/includes/dash.cgi']);
  assert.deepEqual(t['cgi-bin/includes/dash_breakit.t'], ['cgi-bin/includes/dash.cgi']);
  assert.deepEqual(t['web/js/dash.test.js'], ['web/js/dash.js']);
});

test('a path of a test file is not taken as a site file; a missing site file is kept and marked', () => {
  const found = scanTargets("'web/js/dash.test.js' 'cgi-bin/includes/gone.cgi' 'cgi-bin/includes/cart.cgi.md'", path.join(cfg.sitesRoot, 'a.com'));
  assert.deepEqual(found, [{ path: 'cgi-bin/includes/gone.cgi', exists: false }, { path: 'cgi-bin/includes/cart.cgi', exists: true }]);
});

test('selecting: a site file takes every test that loads it, a folder takes its mirror too', () => {
  const all = findTests(cfg, make(cfg, 'a.com', ''));
  const pick = (rel) => selectTests(all, rel).map((x) => path.posix.basename(x.rel));
  assert.deepEqual(pick('cgi-bin/includes/cart.cgi'), ['both.t', 'cart_eligible.t']);
  assert.deepEqual(pick('cgi-bin/includes/dash.cgi'), ['both.t', 'dash_breakit.t']);
  assert.deepEqual(pick('web'), ['dash.test.js']);
  assert.deepEqual(pick('cgi-bin/includes/cart_eligible.t'), ['cart_eligible.t']);
  assert.equal(pick('').length, 4);
  assert.deepEqual(pick('cgi-bin/catalog.cgi'), []);
});

test('code files: Perl and our own scripts; libraries, minified files and an old t folder are left out', () => {
  const c = listCode(make(cfg, 'a.com', ''));
  assert.deepEqual(c.perl, ['cgi-bin/includes/cart.cgi', 'cgi-bin/includes/dash.cgi']);
  assert.deepEqual(c.js, ['web/js/dash.js']);
  assert.deepEqual(listCode(make(cfg, 'a.com', 'web/app.min.js')).js, ['web/app.min.js'], 'a file named by hand is always taken');
  assert.throws(() => listCode(make(cfg, 'a.com', 'cgi-bin/nothing')), /Not found in the site/);
});
