'use strict';
// The reader of Perl test output: nested subtests, TODO, SKIP, and how a file's result is decided.
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseTap, attachFailures, perlFileResult } = require('../lib/tap');

const raw = (o) => ({ file: 'x.t', exit: 0, ms: 1, stdout: '', stderr: '', missing: 0, ...o });

test('flat tests: names, pass and fail', () => {
  const { tests, plan } = parseTap('ok 1 - first\nnot ok 2 - second\n1..2\n');
  assert.deepEqual(tests.map((t) => [t.name, t.status]), [['first', 'pass'], ['second', 'fail']]);
  assert.equal(plan.count, 2);
});

test('a subtest: its indented lines come first and become its checks', () => {
  const out = [
    '    ok 1 - [CODE] inner one',
    '    not ok 2 - inner two',
    '    1..2',
    'not ok 1 - outer A',
    '    ok 1 - only one',
    '    1..1',
    'ok 2 - outer B',
    '1..2',
  ].join('\n');
  const { tests } = parseTap(out);
  assert.equal(tests.length, 2);
  assert.deepEqual(tests[0].checks.map((c) => c.status), ['pass', 'fail']);
  assert.equal(tests[0].status, 'fail');
  assert.deepEqual(tests[1].checks.map((c) => c.name), ['only one']);
});

test('TODO that fails is waiting for a fix; TODO that passes is flagged; SKIP is skipped', () => {
  const { tests } = parseTap('not ok 1 - a # TODO known bug\nok 2 - b # TODO known bug\nok 3 # skip not now\n');
  assert.deepEqual(tests.map((t) => t.status), ['todo', 'todo-pass', 'skip']);
  assert.equal(tests[0].name, 'a');
  assert.equal(tests[0].reason, 'known bug');
});

test('a # inside a test name is not a directive', () => {
  const { tests } = parseTap('ok 1 - price \\# 3 is fine\n');
  assert.equal(tests[0].name, 'price # 3 is fine');
  assert.equal(tests[0].status, 'pass');
});

test('the reason of a failed check is taken from the error output', () => {
  const { tests } = parseTap("    not ok 1 - wrong sum\n    1..1\nnot ok 1 - outer\n1..1\n");
  attachFailures(tests, "    #   Failed test 'wrong sum'\n    #   at x.t line 6.\n    #          got: '1'\n    #     expected: '2'\n#   Failed test 'outer'\n#   at x.t line 7.\n");
  assert.deepEqual(tests[0].checks[0].diag, ['  at x.t line 6.', "         got: '1'", "    expected: '2'"]);
  assert.deepEqual(tests[0].diag, ['  at x.t line 7.']);
});

test('file result: all passing', () => {
  assert.equal(perlFileResult(raw({ stdout: 'ok 1 - a\n1..1\n' })).status, 'pass');
});

test('file result: a failing test', () => {
  const r = perlFileResult(raw({ exit: 1, stdout: 'not ok 1 - a\n1..1\n' }));
  assert.equal(r.status, 'fail');
  assert.equal(r.problem, null);
});

test('file result: stopped before any test (a syntax error in the test)', () => {
  const r = perlFileResult(raw({ exit: 255, stderr: 'syntax error at x.t line 2' }));
  assert.equal(r.status, 'fail');
  assert.match(r.problem, /before any test ran/);
});

test('file result: fewer tests than planned', () => {
  const r = perlFileResult(raw({ exit: 255, stdout: '1..3\nok 1 - a\nok 2 - b\n' }));
  assert.equal(r.status, 'fail');
  assert.match(r.problem, /planned 3 tests but ran 2/);
});

test('file result: a harness problem is not a failure', () => {
  const r = perlFileResult(raw({ exit: 2, stdout: 'ok 1 - a\n', stderr: 'Loader: mutation pattern did not match anything in cgi-bin/x.cgi - the break-it test is not breaking the real code' }));
  assert.equal(r.status, 'harness');
  assert.match(r.problem, /no longer matches the code of cgi-bin\/x\.cgi/);
});

test('file result: a harness message is ignored when the file ended well', () => {
  assert.equal(perlFileResult(raw({ stdout: 'ok 1 - a\n1..1\n', stderr: "Can't locate Foo.pm in @INC (inside an eval, on purpose)" })).status, 'pass');
});

test('file result: ran too long', () => {
  const r = perlFileResult(raw({ exit: 124 }), { timeoutSec: 120 });
  assert.equal(r.status, 'fail');
  assert.match(r.problem, /longer than 120 seconds/);
});

test('file result: no test at all is a failure, a skipped file is not', () => {
  assert.equal(perlFileResult(raw({ stdout: '' })).status, 'fail');
  assert.equal(perlFileResult(raw({ stdout: '1..0 # SKIP no database here\n' })).status, 'pass');
});
