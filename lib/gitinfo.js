'use strict';
// Read-only questions to a site's git repo. Nothing here changes a branch, the index or a file:
// --no-optional-locks keeps even "git status" from writing its cache.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

function git(dir, args, opts = {}) {
  const r = spawnSync('git', ['--no-optional-locks', '-C', dir, ...args], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, windowsHide: true, ...opts });
  return r.status === 0 ? r.stdout : null;
}

// True when the site folder is the top of a git repo of its own. A plain folder that sits inside
// another repo (the demo sites inside this tool's repo) does not count: its branch is not the site's.
function isRepo(siteDir) {
  const top = (git(siteDir, ['rev-parse', '--show-toplevel']) || '').trim();
  if (!top) return false;
  const norm = (p) => { try { return fs.realpathSync.native(p).toLowerCase(); } catch (e) { return path.resolve(p).toLowerCase(); } };
  return norm(top) === norm(siteDir);
}

// What code is being tested: the branch, its commit, and how many files differ from that commit
function codeState(siteDir) {
  if (!isRepo(siteDir)) return { branch: null, commit: null, changed: null };
  const branch = (git(siteDir, ['rev-parse', '--abbrev-ref', 'HEAD']) || '').trim() || null;
  const commit = (git(siteDir, ['rev-parse', '--short', 'HEAD']) || '').trim() || null;
  const status = git(siteDir, ['status', '--porcelain']);
  const changed = status === null ? null : status.split('\n').filter((l) => l && !/^\?\? t\/$/.test(l)).length;
  return { branch, commit, changed };
}

function describeState(s) {
  if (!s || !s.commit) return 'a plain folder (not a git repo of its own)';
  const extra = s.changed ? `, ${s.changed} file(s) changed and not committed` : '';
  return `branch ${s.branch} at ${s.commit}${extra}`;
}

module.exports = { git, isRepo, codeState, describeState };
