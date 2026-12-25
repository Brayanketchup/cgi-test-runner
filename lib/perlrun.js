'use strict';
// Runs the Perl test files of one site in the container: one container start for the whole list.
// driver.pl (mounted at /cgitest) runs each file in its own perl process and hands back its output.
const docker = require('./docker');
const { perlFileResult } = require('./tap');
const { CgiTestError, dropNoise, message } = require('./util');

// tests: [{ rel: 'cgi-bin/includes/x.t', ... }]. Returns { env, files: { rel: result } }.
function runPerl(cfg, target, tests, opts = {}) {
  if (!tests.length) return { env: null, files: {} };
  docker.ready(cfg, opts.log);
  const args = docker.baseArgs(cfg, target.site, opts.overlayDir);
  args.push('-e', `CGITEST_TEST_TIMEOUT=${cfg.testTimeoutSec}`);
  if (opts.db) args.push('-e', 'CGITEST_DB_MISSES=1');
  for (const [k, v] of Object.entries(opts.env || {})) args.push('-e', `${k}=${v}`);
  args.push('-w', `/tests/${target.site}`, cfg.image, 'perl', '/cgitest/driver.pl');

  const r = docker.exec(cfg, args, { input: tests.map((t) => t.rel).join('\n') + '\n' });
  const out = r.stdout || '';
  if (r.error || !/^CGITEST-DONE$/m.test(out)) {
    const why = r.error ? r.error.message : (r.stderr || '').trim().split(/\r?\n/).slice(-8).join('\n');
    throw new CgiTestError(`The Perl run did not finish (docker exit ${r.status}).\n${why}`);
  }

  let env = null;
  const files = {};
  for (const line of out.split(/\r?\n/)) {
    const msg = message(line);
    if (!msg) continue;
    if (msg.kind === 'ENV') env = msg.data;
    else if (msg.kind === 'RESULT') {
      const raw = msg.data;
      // "cgitest run --db": FakeDBH lists the queries it had no answer for; take them out of the error output
      const misses = new Map();
      const rest = [];
      for (const l of String(raw.stderr || '').split(/\r?\n/)) {
        const m = /^# cgitest-db-miss\t([^\t]*)\t(.*)$/.exec(l);
        if (!m) { rest.push(l); continue; }
        const k = `${m[1]}\t${m[2]}`;
        misses.set(k, (misses.get(k) || 0) + 1);
      }
      raw.stderr = rest.join('\n');
      const res = perlFileResult(raw, { timeoutSec: cfg.testTimeoutSec });
      if (opts.db) res.dbMisses = [...misses].map(([k, times]) => { const [method, sql] = k.split('\t'); return { method, sql, times }; });
      res.stderr = dropNoise(raw.stderr, opts.noise).trim();
      if (raw.cover !== undefined) res.cover = parseCover(raw.cover, `${cfg.serverRoot}/${target.site}/`);
      files[raw.file] = res;
    }
  }
  return { env, files };
}

// The recorder's lines: "<times> TAB <Package::sub> TAB <file>:<first>-<last>" -> one entry per sub,
// with the file as a path inside the site
function parseCover(text, rootPrefix) {
  const out = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = /^(\d+)\t(\S+)\t(.+):(\d+)-(\d+)$/.exec(line);
    if (!m || !m[3].startsWith(rootPrefix)) continue;
    out.push({ times: Number(m[1]), sub: m[2], name: m[2].split('::').pop(), file: m[3].slice(rootPrefix.length), first: Number(m[4]), last: Number(m[5]) });
  }
  return out;
}

module.exports = { runPerl, parseCover };
