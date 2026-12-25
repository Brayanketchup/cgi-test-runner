'use strict';
// The numbers of a run, the comparison with the accepted state, the harness reasons,
// the syntax-check labels and the list of subs of a file.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const report = require('../lib/report');
const { harnessReason } = require('../lib/classify');
const { classifyPerl, checkJsFile } = require('../lib/checkrun');
const { perlSubs, jsFunctions } = require('../lib/subscan');
const { parseCover } = require('../lib/perlrun');

const T = (name, status, checks = []) => ({ name, status, diag: [], checks });
const F = (testFile, kind, status, tests, targets = []) => ({ test: testFile, kind, status, tests, targets, ms: 1, problem: null, stderr: '' });
const meta = { site: 'a.com', target: '', label: 'a.com', started: '2026-12-14T10:00:00', engines: {}, code: null, ref: null };

test('totals: tests by result, checks, and a known bug is not a failure', () => {
  const run = report.build(meta, [
    F('cgi-bin/a.t', 'perl', 'pass', [T('one', 'pass', [T('[CODE] c1', 'pass'), T('[CLICKED SHOP-12] c2', 'pass')]), T('two', 'pass')], ['cgi-bin/a.cgi']),
    F('cgi-bin/b.test.js', 'js', 'pass', [T('[BUG SHOP-12] right behavior', 'todo'), T('x', 'pass')], ['cgi-bin/b.js']),
  ]);
  assert.equal(run.result, 'PASS');
  assert.deepEqual([run.totals.perl.tests, run.totals.perl.pass, run.totals.perl.checks], [2, 2, 3]);
  assert.deepEqual([run.totals.js.tests, run.totals.js.pass, run.totals.js.todo], [2, 1, 1]);
  assert.deepEqual(run.tags, { CODE: 1, CLICKED: 1, BUG: 1 });
  assert.deepEqual(run.ids['SHOP-12'].map((b) => [b.tag, b.status]), [['CLICKED', 'pass'], ['BUG', 'todo']]);
  assert.equal(run.bySiteFile['cgi-bin/a.cgi'].tests, 2);
});

test('a failing test or a test that could not run makes the run FAIL', () => {
  assert.equal(report.build(meta, [F('cgi-bin/a.t', 'perl', 'fail', [T('one', 'fail')])]).result, 'FAIL');
  const h = report.build(meta, [F('cgi-bin/a.t', 'perl', 'harness', [])]);
  assert.equal(h.result, 'FAIL');
  assert.equal(h.totals.perl.harness, 1, 'a file that could not run is counted even with no test seen');
});

test('two tests with the same name in one file stay apart', () => {
  const run = report.build(meta, [F('cgi-bin/a.t', 'perl', 'pass', [T('same', 'pass'), T('same', 'pass')])]);
  assert.deepEqual(Object.keys(run.flat), ['cgi-bin/a.t :: same', 'cgi-bin/a.t :: same #2']);
});

test('against the accepted state: newly failing, newly passing, new, gone', () => {
  const base = { saved: 'then', tests: { 'cgi-bin/a.t :: one': 'pass', 'cgi-bin/a.t :: two': 'fail', 'cgi-bin/a.t :: bug': 'todo', 'cgi-bin/a.t :: old': 'pass', 'cgi-bin/z.t :: other': 'pass' } };
  const run = report.build(meta, [F('cgi-bin/a.t', 'perl', 'fail', [T('one', 'fail'), T('two', 'pass'), T('bug', 'pass'), T('fresh', 'pass')])]);
  const c = report.compare(base, run);
  assert.deepEqual(c.newlyFailing.map((x) => x.id), ['cgi-bin/a.t :: one']);
  assert.deepEqual(c.newlyPassing.map((x) => x.id), ['cgi-bin/a.t :: two', 'cgi-bin/a.t :: bug']);
  assert.deepEqual(c.added.map((x) => x.id), ['cgi-bin/a.t :: fresh']);
  assert.deepEqual(c.gone.map((x) => x.id), ['cgi-bin/a.t :: old', 'cgi-bin/z.t :: other'], 'a whole-site run speaks for every test file');
  assert.equal(c.same, false);
});

test('a part run only speaks for the test files it ran', () => {
  const base = { saved: 'then', tests: { 'cgi-bin/a.t :: one': 'pass', 'cgi-bin/z.t :: other': 'pass' } };
  const run = report.build({ ...meta, target: 'cgi-bin/a.cgi' }, [F('cgi-bin/a.t', 'perl', 'pass', [T('one', 'pass')])]);
  assert.equal(report.compare(base, run).same, true);
  assert.equal(report.compare(null, run), null, 'nothing accepted yet: no comparison');
});

test('a known bug that stays a known bug is no change', () => {
  const base = { saved: 'then', tests: { 'cgi-bin/a.t :: bug': 'todo' } };
  assert.equal(report.compare(base, report.build(meta, [F('cgi-bin/a.t', 'perl', 'pass', [T('bug', 'todo')])])).same, true);
});

test('the report text names failures, known bugs and tests that could not run', () => {
  const run = report.build(meta, [
    F('cgi-bin/a.t', 'perl', 'fail', [T('sum | total', 'fail', [T('adds up', 'fail')])], ['cgi-bin/a.cgi']),
    Object.assign(F('cgi-bin/h.t', 'perl', 'harness', []), { problem: 'The site file it loads was not found: x' }),
    F('cgi-bin/b.test.js', 'js', 'pass', [T('[BUG SHOP-12] right', 'todo'), T('was a bug', 'todo-pass')]),
  ]);
  const md = report.markdown(run, null);
  for (const part of ['## Failing', 'sum \\| total', '## Could not run', 'was not found: x', '## Waiting for a fix', '## Marked as a known bug but passing now', '| SHOP-12 | BUG |']) assert.ok(md.includes(part), part);
  const out = report.consoleText(run, null, null);
  assert.match(out, /FAIL {2}cgi-bin\/a\.t/);
  assert.match(out, /COULD NOT RUN {2}cgi-bin\/h\.t/);
  assert.match(out, /RESULT {3}FAIL/);
});

test('harness reasons are said in plain words; an ordinary error is not one', () => {
  assert.match(harnessReason('Loader: /var/www/x/cgi-bin/a.cgi does not exist (is $CGITEST_SITE_ROOT/container mount right?)'), /site file it loads was not found/);
  assert.match(harnessReason('extract.js: marker not found: function shiftDays'), /function shiftDays/);
  assert.match(harnessReason("Can't locate Excel/Writer/XLSX.pm in @INC (@INC contains: ...)"), /Excel::Writer::XLSX/);
  assert.equal(harnessReason('Undefined subroutine &Shop::gone called at x.t line 3.'), null);
  assert.equal(harnessReason(''), null);
});

test('syntax check labels for Perl', () => {
  const c = (o) => classifyPerl({ file: 'x.cgi', exit: 255, stderr: '', ...o });
  assert.equal(classifyPerl({ exit: 0 }).status, 'ok');
  assert.deepEqual(c({ stderr: "Can't locate Try/Catch.pm in @INC (@INC contains: /usr/lib) at x.cgi line 3." }), { status: 'module-missing', module: 'Try::Catch' });
  assert.equal(c({ stderr: "Can't locate RocketShipIt.pm in @INC" }).status, 'module-missing');
  assert.equal(classifyPerl({ exit: 2, stderr: "Can't locate RocketShipIt.pm in @INC" }, new Set(['RocketShipIt'])).status, 'module-not-on-server');
  assert.equal(c({ stderr: '"none" is not exported by the List::Util module' }).status, 'module-version');
  assert.equal(c({ stderr: "Can't locate varb.cgi in @INC" }).status, 'needs-context');
  const e = c({ stderr: '[Mon Dec 14 10:00:00 2026] x.cgi: syntax error at x.cgi line 2, near "= ;"\nBEGIN failed--compilation aborted at x.cgi line 9.\nx.cgi had compilation errors.' });
  assert.deepEqual(e, { status: 'error', lines: ['syntax error at x.cgi line 2, near "= ;"'] });
  assert.equal(c({ stderr: 'syntax error at x.cgi line 2', retry: { with: 'Try::Catch', exit: 0, stderr: '' } }).status, 'ok');
  assert.deepEqual(c({ stderr: 'syntax error at x.cgi line 2', retry: { with: 'Try::Catch', exit: 2, stderr: "Can't locate Try/Catch.pm in @INC" } }), { status: 'module-missing', module: 'Try::Catch' });
});

test('syntax check for scripts: a browser script, a module, and a broken file', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cgitest-js-'));
  const put = (n, s) => { const f = path.join(dir, n); fs.writeFileSync(f, s); return f; };
  try {
    assert.equal(checkJsFile(put('ok.js', '﻿function a(b) { return b + 1; }\n')).status, 'ok');
    assert.equal(checkJsFile(put('mod.js', 'export function m() { return 1; }\n')).status, 'ok');
    const bad = checkJsFile(put('bad.js', 'var a = 1;\nfunction broken( { return 1; }\n'));
    assert.equal(bad.status, 'error');
    assert.match(bad.lines[0], /SyntaxError: .*\(line 2\)/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the subs of a Perl file: package by package, documentation left out', () => {
  const subs = perlSubs('sub top { 1 }\npackage Shop;\nsub us_date { 1 }\n  sub indented {\n}\nsub announced;\n=pod\nsub in_docs { }\n=cut\nsub after { 1 }\n__END__\nsub ignored { }\n');
  assert.deepEqual(subs.map((s) => `${s.pkg}::${s.name}@${s.line}`), ['main::top@1', 'Shop::us_date@3', 'Shop::indented@4', 'Shop::after@10']);
});

test('the named functions of a script, at any depth', () => {
  const fns = jsFunctions('(function () {\n  function esc(s) { return s; }\n  var x = function () {};\n  // function inComment() {}\n  function fmtDate(d) {}\n})();\n');
  assert.deepEqual(fns.map((f) => `${f.name}@${f.line}`), ['esc@2', 'fmtDate@5']);
});

test("the recorder's lines keep only subs of the site's files", () => {
  const got = parseCover('3\tShop::us_date\t/var/www/v/a.com/cgi-bin/x.cgi:10-12\n1\tLoader::load_cgi\t/tests/_shared/perl/Loader.pm:15-21\n', '/var/www/v/a.com/');
  assert.deepEqual(got, [{ times: 3, sub: 'Shop::us_date', name: 'us_date', file: 'cgi-bin/x.cgi', first: 10, last: 12 }]);
});
