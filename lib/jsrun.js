'use strict';
// Runs the script tests (*.test.js) of one site with Node's own test runner, on this PC.
// Each file runs in its own Node process; the runner reports every test as an event, so no
// screen text is read. A nested test's events come before its parent's, like in the Perl output.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { run } = require('node:test');
const { harnessReason } = require('./classify');
const { toPosix } = require('./util');

const key = (p) => toPosix(path.resolve(String(p))).toLowerCase();

function toNode(passed, d) {
  const err = d.details && d.details.error;
  const cause = err && err.cause;
  const msg = err ? String((cause && cause.message) || err.message || '') : '';
  let status = passed ? 'pass' : 'fail';
  if (d.skip !== undefined) status = 'skip';
  else if (d.todo !== undefined) status = passed ? 'todo-pass' : 'todo';
  const node = { name: d.name, status, diag: [], checks: [] };
  if (typeof d.todo === 'string' && d.todo) node.reason = d.todo;
  if (typeof d.skip === 'string' && d.skip) node.reason = d.skip;
  if (!passed && err && err.failureType !== 'subtestsFailed') {
    node.diag = msg.split(/\r?\n/).map((l) => l.replace(/\s+$/, '')).filter(Boolean).slice(0, 12);
    const why = status === 'fail' ? harnessReason(msg) : null;
    if (why) { node.status = 'harness'; node.problem = why; }
  }
  return node;
}

// tests: [{ rel, abs }]. Returns { files: { rel: result } }.
async function runJs(cfg, target, tests, opts = {}) {
  const files = {};
  if (!tests.length) return { files };
  const byPath = new Map(tests.map((t) => [key(t.abs), t]));
  const state = new Map(tests.map((t) => [t.rel, { pending: [], stderr: '', crashed: false, ms: 0 }]));

  // The tests read the site's files from this folder (the working copy, or a --ref copy)
  const before = process.env.CGITEST_SITE_ROOT_HOST;
  const siteDir = opts.overlayDir || target.siteDir;
  process.env.CGITEST_SITE_ROOT_HOST = siteDir;
  // For "cgitest cover": extract.js notes every function a test cuts out in this file
  const coverFile = opts.cover ? path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cgitest-cov-')), 'cut.tsv') : null;
  if (coverFile) process.env.CGITEST_COVER_OUT = coverFile;
  try {
    const stream = run({ files: tests.map((t) => t.abs), concurrency: false, timeout: cfg.testTimeoutSec * 1000 });
    for await (const ev of stream) {
      const d = ev.data || {};
      const t = d.file && byPath.get(key(d.file));
      if (!t) continue;
      const s = state.get(t.rel);
      if (ev.type === 'test:stderr') s.stderr += d.message;
      else if (ev.type === 'test:summary') s.ms = Math.round(d.duration_ms || 0);
      else if (ev.type === 'test:pass' || ev.type === 'test:fail') {
        // A file that stops while loading is reported as one failed test named after the file
        if (d.nesting === 0 && key(d.name) === key(d.file)) { s.crashed = ev.type === 'test:fail'; continue; }
        const node = toNode(ev.type === 'test:pass', d);
        node.checks = s.pending[d.nesting + 1] || [];
        s.pending.length = d.nesting + 1;
        (s.pending[d.nesting] = s.pending[d.nesting] || []).push(node);
      }
    }
  } finally {
    if (before === undefined) delete process.env.CGITEST_SITE_ROOT_HOST; else process.env.CGITEST_SITE_ROOT_HOST = before;
    delete process.env.CGITEST_COVER_OUT;
  }

  let cut = null;
  if (coverFile) {
    cut = [];
    if (fs.existsSync(coverFile)) {
      for (const line of fs.readFileSync(coverFile, 'utf8').split('\n')) {
        const [file, marker] = line.split('\t');
        if (!marker) continue;
        const rel = toPosix(path.relative(siteDir, file));
        const fn = /^function\s+([\w$]+)/.exec(marker);
        cut.push({ file: rel, marker, name: fn ? fn[1] : null });
      }
    }
    fs.rmSync(path.dirname(coverFile), { recursive: true, force: true }); // the temp folder made above
  }

  for (const t of tests) {
    const s = state.get(t.rel);
    const list = s.pending[0] || [];
    const res = { exit: s.crashed ? 1 : 0, ms: s.ms, tests: list, problem: null, status: 'pass', stderr: s.stderr.trim() };
    if (s.crashed) {
      // Node prints the source line that threw before the message; the reason is in the message
      const thrown = /^(?:Uncaught )?\w*Error: (.+)$/m.exec(s.stderr);
      const why = harnessReason(thrown ? thrown[1] : s.stderr);
      res.status = why ? 'harness' : 'fail';
      res.problem = why || 'The test file stopped with an error while loading.';
    } else if (list.some((x) => x.status === 'fail')) res.status = 'fail';
    else if (list.some((x) => x.status === 'harness')) res.status = 'harness';
    else if (!list.length) { res.status = 'fail'; res.problem = 'It ran no test.'; }
    files[t.rel] = res;
  }
  return { files, cut };
}

module.exports = { runJs };
