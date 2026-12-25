'use strict';
// Turns the raw results of a run into the numbers, the report file and the lines on screen.
//
// Words used everywhere:
//   test             one top-level test of a test file (what "prove" counts)
//   check            one assertion inside a test
//   waiting for fix  a test marked TODO that fails: a known bug, not counted as a failure
//   could not run    a harness problem: the test could not attach to the site code
const fs = require('fs');
const path = require('path');
const { stamp, plural } = require('./util');
const { describeState } = require('./gitinfo');

const TAG = /\[(CODE|CLICKED|BUG)(?:\s+([A-Z]{2,6}-\d+(?:\/\d+)*))?\]/g;
const KINDS = [['perl', 'Perl'], ['js', 'Scripts']];
const BAD = new Set(['fail', 'harness']);

const leaves = (t) => (t.checks && t.checks.length ? t.checks.reduce((n, c) => n + leaves(c), 0) : 1);

// Every test or check with that status, at any depth; does not look inside a hit
function collect(list, status, out = [], top = null) {
  for (const t of list) {
    const owner = top || t;
    if (t.status === status) out.push({ node: t, top: owner });
    else collect(t.checks || [], status, out, owner);
  }
  return out;
}

function zero() { return { files: 0, filesBad: 0, tests: 0, pass: 0, fail: 0, todo: 0, todoPass: 0, skip: 0, harness: 0, checks: 0 }; }

function countFile(f) {
  const c = zero();
  c.files = 1;
  c.filesBad = BAD.has(f.status) ? 1 : 0;
  for (const t of f.tests) {
    c.tests++;
    c.checks += leaves(t);
    if (t.status === 'todo-pass') c.todoPass++; else c[t.status]++;
  }
  // a file that could not run, or stopped before its tests: count it once so it is never hidden
  if (f.status === 'harness' && !c.harness) c.harness = 1;
  return c;
}

function add(a, b) { for (const k of Object.keys(a)) a[k] += b[k]; return a; }

// One stable name per test: "<test file> :: <test name>" (a repeated name gets #2, #3)
function testIds(f) {
  const seen = new Map();
  return f.tests.map((t) => {
    const n = (seen.get(t.name) || 0) + 1;
    seen.set(t.name, n);
    return `${f.test} :: ${t.name}${n > 1 ? ` #${n}` : ''}`;
  });
}

function build(meta, files) {
  const totals = { perl: zero(), js: zero(), all: zero() };
  const tags = { CODE: 0, CLICKED: 0, BUG: 0 };
  const ids = {};
  const bySiteFile = {};
  const flat = {};

  for (const f of files) {
    f.counts = countFile(f);
    add(totals[f.kind], f.counts);
    add(totals.all, f.counts);
    testIds(f).forEach((id, i) => { flat[id] = f.tests[i].status; });
    if (!f.tests.length) flat[`${f.test} :: (whole file)`] = f.status;

    (function walk(list, top) {
      for (const t of list) {
        for (const m of t.name.matchAll(TAG)) {
          tags[m[1]]++;
          if (m[2]) (ids[m[2]] = ids[m[2]] || []).push({ tag: m[1], file: f.test, test: (top || t).name, name: t.name, status: t.status });
        }
        walk(t.checks || [], top || t);
      }
    })(f.tests, null);

    for (const p of f.targets) {
      const s = (bySiteFile[p] = bySiteFile[p] || { testFiles: [], tests: 0, pass: 0, fail: 0, todo: 0, harness: 0 });
      s.testFiles.push(f.test);
      s.tests += f.counts.tests; s.pass += f.counts.pass; s.fail += f.counts.fail;
      s.todo += f.counts.todo; s.harness += f.counts.harness;
    }
  }
  const result = files.some((f) => BAD.has(f.status)) ? 'FAIL' : 'PASS';
  return { tool: 'cgitest', ...meta, result, totals, tags, ids, bySiteFile, flat, files };
}

// ---- comparison with the accepted state (baseline) ------------------------------------------

function compare(baseline, run) {
  if (!baseline || !baseline.tests) return null;
  const ran = new Set(run.files.map((f) => f.test));
  const fileOf = (id) => id.split(' :: ')[0];
  const out = { saved: baseline.saved, newlyFailing: [], newlyPassing: [], added: [], gone: [] };
  for (const [id, now] of Object.entries(run.flat)) {
    const was = baseline.tests[id];
    if (was === undefined) out.added.push({ id, now });
    else if (!BAD.has(was) && BAD.has(now)) out.newlyFailing.push({ id, was, now });
    else if ((BAD.has(was) || was === 'todo') && (now === 'pass' || now === 'todo-pass')) out.newlyPassing.push({ id, was, now });
  }
  for (const [id, was] of Object.entries(baseline.tests)) {
    // a part run only speaks for the test files it ran; a whole-site run speaks for all of them
    if (run.flat[id] === undefined && (ran.has(fileOf(id)) || !run.target)) out.gone.push({ id, was });
  }
  out.same = !out.newlyFailing.length && !out.newlyPassing.length && !out.added.length && !out.gone.length;
  return out;
}

// ---- text ----------------------------------------------------------------------------------

function kindLine(label, c) {
  if (!c.files) return null;
  const parts = [];
  if (c.pass) parts.push(`${c.pass} pass`);
  if (c.fail) parts.push(`${c.fail} FAIL`);
  if (c.todo) parts.push(`${c.todo} waiting for a fix`);
  if (c.todoPass) parts.push(`${c.todoPass} marked as a known bug but passing`);
  if (c.harness) parts.push(`${c.harness} could not run`);
  if (c.skip) parts.push(`${c.skip} skipped`);
  const stopped = c.filesBad && !c.fail && !c.harness ? ` (${plural(c.filesBad, 'file')} stopped with an error)` : '';
  return `${label.padEnd(8)} ${plural(c.files, 'test file')}, ${plural(c.tests, 'test')}: ${parts.join(', ') || 'nothing ran'}${stopped}`;
}

function failingChecks(t) { return collect(t.checks || [], 'fail').map((x) => x.node); }

function codeLine(run) {
  if (run.ref) return `copy of ${run.ref.name} at ${run.ref.commit} (the working folder was not used)`;
  return describeState(run.code);
}

function consoleText(run, cmp, reportFile) {
  const L = [];
  L.push(`cgitest run ${run.label}`);
  L.push(`  code     ${codeLine(run)}`);
  for (const [k, label] of KINDS) { const s = kindLine(label, run.totals[k]); if (s) L.push(`  ${s}`); }
  for (const f of run.files) {
    if (f.status === 'harness') { L.push('', `  COULD NOT RUN  ${f.test}`, `      ${f.problem || harnessTests(f)}`); continue; }
    if (f.status !== 'fail') continue;
    L.push('', `  FAIL  ${f.test}`);
    if (f.problem) L.push(`      ${f.problem}`);
    for (const t of f.tests.filter((x) => x.status === 'fail')) {
      L.push(`      - ${t.name}`);
      const inner = failingChecks(t);
      for (const c of inner) { L.push(`          ${c.name}`); for (const d of c.diag.slice(0, 4)) L.push(`              ${d}`); }
      if (!inner.length) for (const d of t.diag.slice(0, 4)) L.push(`          ${d}`);
    }
    for (const t of f.tests.filter((x) => x.status === 'harness')) L.push(`      - could not run: ${t.name}`, `          ${t.problem}`);
    if (f.problem && f.stderr) for (const l of f.stderr.split('\n').slice(-6)) L.push(`      | ${l}`);
  }
  if (cmp) {
    L.push('');
    if (cmp.same) L.push(`  against the accepted state (${cmp.saved}): no change`);
    else {
      L.push(`  against the accepted state (${cmp.saved}):`);
      for (const x of cmp.newlyFailing) L.push(`      NEWLY FAILING  ${x.id}`);
      for (const x of cmp.newlyPassing) L.push(`      newly passing  ${x.id}`);
      if (cmp.added.length) L.push(`      ${plural(cmp.added.length, 'new test')}`);
      for (const x of cmp.gone) L.push(`      gone           ${x.id}`);
    }
  }
  L.push('', `  RESULT   ${run.result}`);
  if (reportFile) L.push(`  report   ${reportFile}`);
  return L.join('\n');
}

function harnessTests(f) {
  const t = f.tests.find((x) => x.status === 'harness');
  return t ? `${t.name}: ${t.problem}` : 'The test could not attach to the site code.';
}

const cell = (s) => String(s).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');

function markdown(run, cmp) {
  const L = [];
  const T = run.totals;
  L.push(`# cgitest run: ${run.label}`, '');
  L.push(`- When: ${run.started.replace('T', ' ').slice(0, 16)}`);
  L.push(`- Code: ${codeLine(run)}`);
  const eng = [];
  if (run.engines.perl) eng.push(`Perl ${run.engines.perl} (Test::More ${run.engines.test_more}) in the container`);
  if (T.js.files) eng.push(`Node ${run.engines.node}`);
  L.push(`- Ran with: ${eng.join('; ') || 'nothing'}`);
  L.push(`- Result: **${run.result}**`, '');

  L.push('| | Test files | Tests | Pass | Fail | Waiting for a fix | Could not run | Checks |', '|---|---|---|---|---|---|---|---|');
  const row = (label, c) => `| ${label} | ${c.files} | ${c.tests} | ${c.pass} | ${c.fail} | ${c.todo} | ${c.harness} | ${c.checks} |`;
  for (const [k, label] of KINDS) if (T[k].files) L.push(row(label, T[k]));
  L.push(row('Total', T.all), '');
  L.push('A test is one top-level test of a test file; a check is one assertion inside it. "Waiting for a fix" is a test marked as a known bug: it fails on purpose and does not count as a failure.', '');

  if (cmp) {
    L.push(`## Against the accepted state (saved ${cmp.saved})`, '');
    if (cmp.same) L.push('No change.', '');
    else {
      const sec = (title, list, fmt) => { if (list.length) { L.push(`**${title} (${list.length})**`, ''); for (const x of list) L.push(`- ${fmt(x)}`); L.push(''); } };
      sec('Newly failing', cmp.newlyFailing, (x) => `${cell(x.id)} (was ${x.was}, now ${x.now})`);
      sec('Newly passing', cmp.newlyPassing, (x) => `${cell(x.id)} (was ${x.was})`);
      sec('New tests', cmp.added, (x) => `${cell(x.id)} (${x.now})`);
      sec('Gone', cmp.gone, (x) => `${cell(x.id)} (was ${x.was})`);
    }
  }

  const failing = run.files.filter((f) => f.status === 'fail');
  if (failing.length) {
    L.push('## Failing', '');
    for (const f of failing) {
      L.push(`### ${f.test}`, '', `Tests: ${f.targets.join(', ') || '(no site file named)'}`, '');
      if (f.problem) L.push(f.problem, '');
      for (const t of f.tests.filter((x) => x.status === 'fail')) {
        L.push(`- **${cell(t.name)}**`);
        const inner = failingChecks(t);
        if (!inner.length) for (const d of t.diag) L.push(`    - \`${d.trim()}\``);
        for (const c of inner) { L.push(`    - ${cell(c.name)}`); for (const d of c.diag) L.push(`        - \`${d.trim()}\``); }
      }
      for (const t of f.tests.filter((x) => x.status === 'harness')) L.push(`- could not run: **${cell(t.name)}**: ${t.problem}`);
      if (f.stderr && (f.problem || !f.tests.some((x) => x.status === 'fail'))) L.push('', '```', ...f.stderr.split('\n').slice(-20), '```');
      L.push('');
    }
  }

  const harness = run.files.filter((f) => f.status === 'harness');
  if (harness.length) {
    L.push('## Could not run', '', 'The test could not attach to the site code. The site code may be fine: the test needs a look.', '');
    for (const f of harness) {
      L.push(`- **${f.test}**: ${f.problem || ''}`);
      for (const t of f.tests.filter((x) => x.status === 'harness')) L.push(`    - ${cell(t.name)}: ${t.problem}`);
    }
    L.push('');
  }

  const waiting = run.files.flatMap((f) => collect(f.tests, 'todo').map((x) => ({ f, ...x })));
  if (waiting.length) {
    L.push('## Waiting for a fix', '', 'Known bugs. Each test describes the right behavior and fails until the code is fixed.', '');
    for (const w of waiting) L.push(`- ${cell(w.node.name)} (${w.f.test})`);
    L.push('');
  }
  const fixed = run.files.flatMap((f) => collect(f.tests, 'todo-pass').map((x) => ({ f, ...x })));
  if (fixed.length) {
    L.push('## Marked as a known bug but passing now', '', 'The bug looks fixed: check it, then remove the TODO mark from the test.', '');
    for (const w of fixed) L.push(`- ${cell(w.node.name)} (${w.f.test})`);
    L.push('');
  }

  const asked = run.files.filter((f) => f.dbMisses && f.dbMisses.length);
  if (asked.length) {
    L.push('## Queries the fake database had no answer for', '', 'The test set up no answer for these, so the code got "nothing found". That is often meant. It is a problem when the query was rewritten in the site code and the test\'s answer no longer matches it: then the test runs on no data without saying so.', '');
    for (const f of asked) {
      L.push(`**${f.test}**`, '');
      for (const m of f.dbMisses) L.push(`- ${m.method}${m.times > 1 ? ` (${m.times} times)` : ''}: \`${m.sql.replace(/`/g, "'")}\``);
      L.push('');
    }
  }

  const sitePaths = Object.keys(run.bySiteFile).sort();
  if (sitePaths.length) {
    L.push('## By site file', '', 'A test file that loads several site files is counted under each of them.', '');
    L.push('| Site file | Test files | Tests | Pass | Fail | Waiting | Could not run |', '|---|---|---|---|---|---|---|');
    for (const p of sitePaths) { const s = run.bySiteFile[p]; L.push(`| ${p} | ${s.testFiles.length} | ${s.tests} | ${s.pass} | ${s.fail} | ${s.todo} | ${s.harness} |`); }
    L.push('');
  }

  const idList = Object.keys(run.ids).sort();
  if (idList.length) {
    L.push('## By ticket id', '', 'From the tags in the test names, like [BUG SHOP-12]: CLICKED = the behavior was seen by hand in the real page, BUG = the right behavior for a reported bug.', '');
    L.push('| Ticket | Tag | Test | Result |', '|---|---|---|---|');
    for (const id of idList) for (const b of run.ids[id]) L.push(`| ${id} | ${b.tag} | ${cell(b.name.replace(TAG, '').trim())} | ${word(b.status)} |`);
    L.push('');
  }
  L.push(`Tags in all names: ${run.tags.CODE} CODE (from reading the code, not confirmed), ${run.tags.CLICKED} CLICKED, ${run.tags.BUG} BUG.`, '');

  L.push('## Test files', '', '| Test file | Tests | Checks | Result | Time |', '|---|---|---|---|---|');
  for (const f of run.files) L.push(`| ${f.test} | ${f.counts.tests} | ${f.counts.checks} | ${fileWord(f)} | ${f.ms} ms |`);
  L.push('');
  return L.join('\n');
}

function word(status) {
  return { pass: 'pass', fail: 'FAIL', todo: 'waiting for a fix', 'todo-pass': 'passing now', skip: 'skipped', harness: 'could not run' }[status] || status;
}
function fileWord(f) {
  if (f.status === 'fail') return 'FAIL';
  if (f.status === 'harness') return 'could not run';
  return f.counts.todo ? `pass (${f.counts.todo} waiting for a fix)` : 'pass';
}

// ---- files ---------------------------------------------------------------------------------

function write(cfg, run, cmp) {
  const dir = path.join(cfg.runsDir, `${stamp(new Date(run.started))}-${run.site}`);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'results.json'), JSON.stringify({ ...run, comparison: cmp }, null, 1));
  const file = path.join(dir, 'report.md');
  fs.writeFileSync(file, markdown(run, cmp));
  return file;
}

function latest(cfg, site) {
  if (!fs.existsSync(cfg.runsDir)) return null;
  const dirs = fs.readdirSync(cfg.runsDir).filter((d) => /^\d{8}-\d{6}-/.test(d) && (!site || d.slice(16) === site)).sort();
  return dirs.length ? path.join(cfg.runsDir, dirs[dirs.length - 1]) : null;
}

function baselineFile(cfg, site) { return path.join(cfg.testsRoot, site, 'baseline.json'); }
function readBaseline(cfg, site) {
  const f = baselineFile(cfg, site);
  if (!fs.existsSync(f)) return null;
  try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; }
}
function saveBaseline(cfg, run) {
  const f = baselineFile(cfg, run.site);
  const data = { saved: run.started.replace('T', ' ').slice(0, 16), site: run.site, code: codeLine(run), result: run.result, tests: run.flat };
  fs.writeFileSync(f, JSON.stringify(data, null, 1) + '\n');
  return f;
}

module.exports = { build, compare, consoleText, markdown, write, latest, readBaseline, saveBaseline, baselineFile, collect, leaves };
