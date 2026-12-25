'use strict';
// Reads the output of one Perl test file (TAP: "ok 1 - name", "not ok 2 - name # TODO why").
//
// Test::More prints the lines of a subtest indented by 4 spaces BEFORE the subtest's own line,
// so the indented lines seen since the last outer line are that outer line's checks.
//
// Every test ends up as { name, status, diag, checks }:
//   pass       it passed
//   fail       it failed
//   todo       it failed and is marked TODO: a known bug waiting for its fix (not a failure)
//   todo-pass  marked TODO but it passes now: the bug looks fixed, the mark can go
//   skip       it was skipped

const { harnessReason } = require('./classify');

const LINE = /^(\s*)(not )?ok\b(?:[ \t]+(\d+))?(?:[ \t]*-[ \t]*|[ \t]+)?(.*)$/;
const DIRECTIVE = /(?:^|\s)(?<!\\)#\s*(TODO|SKIP)\b[ \t]*(.*)$/i;

function statusOf(ok, directive) {
  if (directive === 'SKIP') return 'skip';
  if (directive === 'TODO') return ok ? 'todo-pass' : 'todo';
  return ok ? 'pass' : 'fail';
}

function parseTap(text) {
  const pending = []; // pending[depth] = tests at that depth not yet claimed by an outer line
  let plan = null;
  let bailout = null;
  for (const raw of String(text || '').split(/\r?\n/)) {
    const m = LINE.exec(raw);
    if (m) {
      const depth = Math.floor(m[1].replace(/\t/g, '    ').length / 4);
      let name = m[4] || '';
      let directive = null;
      let reason = '';
      const d = DIRECTIVE.exec(name);
      if (d) {
        directive = d[1].toUpperCase();
        reason = d[2].trim();
        name = name.slice(0, d.index).trim();
      }
      name = name.replace(/\\#/g, '#');
      const node = { name, status: statusOf(!m[2], directive), diag: [], checks: pending[depth + 1] || [] };
      if (reason) node.reason = reason;
      pending.length = depth + 1; // deeper lines now belong to this test
      (pending[depth] = pending[depth] || []).push(node);
      continue;
    }
    const p = /^1\.\.(\d+)(?:\s*#\s*SKIP\b\s*(.*))?$/i.exec(raw);
    if (p) { plan = { count: Number(p[1]), skipAll: p[2] !== undefined ? (p[2] || 'skipped') : null }; continue; }
    const b = /^Bail out!\s*(.*)$/.exec(raw);
    if (b) bailout = b[1] || 'Bail out!';
  }
  return { tests: pending[0] || [], plan, bailout };
}

// Test::More writes why a check failed to the error output:
//   #   Failed test 'the name'
//   #   at cgi-bin/x.t line 12.
//   #          got: '1'
//   #     expected: '2'
// Each block is attached to the failing check with that name.
function attachFailures(tests, stderr) {
  const blocks = [];
  let cur = null;
  for (const raw of String(stderr || '').split(/\r?\n/)) {
    const line = raw.replace(/^\s+/, '');
    const start = /^#\s+Failed (?:\(TODO\) )?test(?: '(.*)')?\s*$/.exec(line);
    if (start) { cur = { name: start[1] || null, lines: [] }; blocks.push(cur); continue; }
    if (!cur) continue;
    if (/^#/.test(line)) {
      const body = line.replace(/^#\s?/, '');
      if (cur.name === null) { const n = /^\s*'(.*)'\s*$/.exec(body); if (n) { cur.name = n[1]; continue; } }
      if (!/^Looks like you failed|^Looks like your test exited/.test(body.trim())) cur.lines.push(body.replace(/\s+$/, ''));
    } else cur = null;
  }
  const failing = [];
  (function collect(list) { for (const t of list) { collect(t.checks); if (t.status === 'fail' || t.status === 'todo') failing.push(t); } })(tests);
  for (const b of blocks) {
    const hit = failing.find((t) => !t.diag.length && (b.name === null || t.name === b.name));
    if (hit) hit.diag = b.lines.filter(Boolean);
  }
}

// One Perl test file's raw result (from driver.pl) -> the shape the report uses
function perlFileResult(raw, opts = {}) {
  const tap = parseTap(raw.stdout);
  attachFailures(tap.tests, raw.stderr);
  const out = { exit: raw.exit, ms: raw.ms, tests: tap.tests, problem: null, status: 'pass' };
  const failed = tap.tests.some((t) => t.status === 'fail');
  const harness = raw.exit !== 0 ? harnessReason(raw.stderr) : null;

  if (raw.missing) { out.status = 'harness'; out.problem = 'The test file was not found in the container.'; }
  else if (raw.exit === 124 || raw.exit === 137) { out.status = 'fail'; out.problem = `Stopped: it ran longer than ${opts.timeoutSec || '?'} seconds.`; }
  else if (harness) { out.status = 'harness'; out.problem = harness; }
  else if (tap.bailout) { out.status = 'fail'; out.problem = `The test stopped itself: ${tap.bailout}`; }
  else if (tap.plan && !tap.plan.skipAll && tap.plan.count !== tap.tests.length) {
    out.status = 'fail';
    out.problem = `It planned ${tap.plan.count} tests but ran ${tap.tests.length}.`;
  } else if (failed) out.status = 'fail';
  else if (raw.exit !== 0) {
    out.status = 'fail';
    out.problem = tap.tests.length
      ? `It stopped with an error after ${tap.tests.length} test(s) (exit ${raw.exit}).`
      : `It stopped with an error before any test ran (exit ${raw.exit}).`;
  } else if (!tap.tests.length && !(tap.plan && tap.plan.skipAll)) {
    out.status = 'fail';
    out.problem = 'It ran no test.';
  }
  return out;
}

module.exports = { parseTap, attachFailures, perlFileResult };
