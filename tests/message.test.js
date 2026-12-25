'use strict';
// The lines the Perl side prints, read back by the tool. The last test runs the real check.pl when perl is here.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { spawnSync } = require('child_process');
const { message } = require('../lib/util');

test('each kind of line gives its data', () => {
  assert.deepEqual(message('CGITEST-ENV {"perl":"5.40.0"}'), { kind: 'ENV', data: { perl: '5.40.0' } });
  assert.deepEqual(message('CGITEST-CHECK {"file":"a.cgi"}'), { kind: 'CHECK', data: { file: 'a.cgi' } });
  assert.deepEqual(message('CGITEST-RESULT {"file":"a.t"}'), { kind: 'RESULT', data: { file: 'a.t' } });
});

test('other output is ignored', () => {
  for (const l of ['', 'CGITEST-DONE', 'ok 1 - CGITEST-ENV {}']) assert.equal(message(l), null);
});

const noPerl = process.platform === 'win32' || spawnSync('perl', ['-MJSON::PP', '-e', '1']).status !== 0;
test('check.pl prints lines the tool can read', { skip: noPerl && 'needs perl on Linux or macOS' }, () => {
  const r = spawnSync('perl', [path.resolve(__dirname, '../perl/check.pl')], { cwd: path.resolve(__dirname, '../perl'), input: 'driver.pl\n', encoding: 'utf8' });
  const got = r.stdout.split('\n').map(message).filter(Boolean);
  assert.deepEqual(got.map((m) => m.kind).sort(), ['CHECK', 'ENV'], r.stderr);
});
