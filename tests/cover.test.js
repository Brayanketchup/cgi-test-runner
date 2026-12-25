'use strict';
// The sub recorder on a page that is started by its short name and loads a module through "../lib".
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const noPerl = process.platform === 'win32' || spawnSync('perl', ['-e', '1']).status !== 0;
test('subs of a page run by its short name are counted, with plain full paths', { skip: noPerl && 'needs perl on Linux or macOS' }, () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cgitest-')));
  try {
    fs.mkdirSync(path.join(root, 'site/cgi-bin'), { recursive: true });
    fs.mkdirSync(path.join(root, 'site/lib'));
    fs.writeFileSync(path.join(root, 'site/lib/M.pm'), 'package M;\nsub m1 { 1 }\n1;\n');
    fs.writeFileSync(path.join(root, 'site/cgi-bin/p.cgi'), 'use FindBin;\nuse lib "$FindBin::Bin/../lib";\nuse M;\nsub answer { M::m1(); exit 0 }\nanswer();\n');
    const out = path.join(root, 'cover');
    const r = spawnSync('perl', ['-d:CgitestSubs', 'p.cgi'], {
      cwd: path.join(root, 'site/cgi-bin'), encoding: 'utf8',
      env: { ...process.env, PERL5LIB: path.resolve(__dirname, '../perl'), CGITEST_SITE_ROOT: path.join(root, 'site'), CGITEST_COVER_OUT: out },
    });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(fs.readFileSync(out, 'utf8').trim().split('\n'), [
      `1\tM::m1\t${root}/site/lib/M.pm:2-2`,
      `1\tmain::answer\t${root}/site/cgi-bin/p.cgi:4-4`,
    ]);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
