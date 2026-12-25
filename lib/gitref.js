'use strict';
// Two read-only uses of a site's git repo:
//   exportRef     a copy of the site's files as they are at a branch or commit, in a temp folder,
//                 so that code can be tested without touching the working folder or its branches
//                 ("git archive" only reads the repo; no checkout, no worktree, no stash)
//   changedFiles  which site files differ from a branch (default: baseBranch, main)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { git, isRepo } = require('./gitinfo');
const { CgiTestError } = require('./util');

// Windows' own tar reads C:\ paths as they are; the one that comes with Git Bash does not
function tarBin() {
  if (process.platform === 'win32') {
    const sys = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
    if (fs.existsSync(sys)) return sys;
  }
  return 'tar';
}

function resolveCommit(siteDir, ref) {
  if (!isRepo(siteDir)) throw new CgiTestError(`--ref and --changed need the site to be a git repo of its own: ${siteDir}`);
  const full = (git(siteDir, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]) || '').trim();
  if (!full) throw new CgiTestError(`"${ref}" is not a branch or commit this repo knows: ${siteDir}\n(a branch from the remote is known after "git fetch"; try origin/<branch>)`);
  return { full, short: full.slice(0, 7) };
}

async function exportRef(siteDir, ref) {
  const commit = resolveCommit(siteDir, ref);
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'cgitest-ref-')));
  try {
    await new Promise((resolve, reject) => {
      const a = spawn('git', ['-C', siteDir, 'archive', '--format=tar', commit.full], { windowsHide: true });
      const x = spawn(tarBin(), ['-x', '-f', '-', '-C', dir], { windowsHide: true });
      let err = '';
      a.stderr.on('data', (d) => { err += d; });
      x.stderr.on('data', (d) => { err += d; });
      a.stdout.pipe(x.stdin);
      x.stdin.on('error', () => {}); // tar closing early is reported through its exit code
      let codes = 0; let failed = null;
      const done = (name) => (code) => {
        if (code !== 0 && !failed) failed = `${name} ended with ${code}`;
        if (++codes === 2) failed ? reject(new Error(`${failed}\n${err.trim()}`)) : resolve();
      };
      a.on('error', reject); x.on('error', reject);
      a.on('close', done('git archive')); x.on('close', done('tar'));
    });
  } catch (e) {
    remove(dir);
    throw new CgiTestError(`The copy of "${ref}" could not be made: ${e.message}`);
  }
  return { dir, name: ref, commit: commit.short };
}

// Only ever called on a folder this tool made with mkdtemp above
function remove(dir) {
  if (dir && path.basename(dir).startsWith('cgitest-ref-')) fs.rmSync(dir, { recursive: true, force: true });
}

function changedFiles(siteDir, base = 'main') {
  resolveCommit(siteDir, base);
  const diff = git(siteDir, ['diff', '--name-only', base]);
  const fresh = git(siteDir, ['ls-files', '--others', '--exclude-standard']);
  if (diff === null) throw new CgiTestError(`The files that differ from "${base}" could not be listed in ${siteDir}`);
  const list = `${diff}\n${fresh || ''}`.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('t/'));
  return new Set(list);
}

module.exports = { exportRef, remove, changedFiles, resolveCommit };
