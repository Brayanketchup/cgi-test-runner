'use strict';
// cgitest cover <target>: for every code file of the target, how many subs it has and which of them
// the tests really call. Measured while the tests run, not counted by hand.
//
//   Perl     the tests run with a recorder (perl\Devel\CgitestSubs.pm) that notes every sub called
//   Scripts  extract.js notes every function a test cuts out of a script file
//
// "Called" means a test ran the sub at least once. It does not mean the result was checked well.
const fs = require('fs');
const path = require('path');
const { resolveTarget, inSite, make } = require('../lib/targets');
const { bySite } = require('./run');
const { findTests, selectTests } = require('../lib/testindex');
const { listCode } = require('../lib/files');
const { scanFile } = require('../lib/subscan');
const { runPerl } = require('../lib/perlrun');
const { runJs } = require('../lib/jsrun');
const { codeState, describeState } = require('../lib/gitinfo');
const { CgiTestError, stamp, plural } = require('../lib/util');

const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '-');

async function coverTarget(cfg, target, opts) {
  const code = listCode(target);
  const all = [...code.perl, ...code.js];
  if (!all.length) { console.log(`${target.label}: no Perl or script file there.`); return 0; }

  const rels = target.rels || [target.rel];
  const picked = findTests(cfg, target).filter((t) => rels.some((r) => selectTests([t], r).length));
  const started = new Date();
  const perl = runPerl(cfg, target, picked.filter((t) => t.kind === 'perl'), { env: { CGITEST_COVER: '1' }, log: (s) => console.log(s) });
  const js = await runJs(cfg, target, picked.filter((t) => t.kind === 'js'), { cover: true });

  // site file -> sub name -> the test files that called it
  const called = new Map();
  const mark = (file, name, test) => {
    if (!called.has(file)) called.set(file, new Map());
    const m = called.get(file);
    if (!m.has(name)) m.set(name, new Set());
    if (test) m.get(name).add(test);
  };
  for (const [test, r] of Object.entries(perl.files)) for (const c of r.cover || []) mark(c.file, c.name, test);
  for (const c of js.cut || []) if (c.name) mark(c.file, c.name, null);

  // which test files load each site file (from the tests' own text)
  const loadedBy = new Map();
  for (const t of picked) for (const x of t.targets) loadedBy.set(x.path, [...(loadedBy.get(x.path) || []), t.rel]);

  const rows = all.map((file) => {
    const defined = scanFile(path.join(target.siteDir, file));
    const hit = called.get(file) || new Map();
    const names = [...new Set(defined.map((d) => d.name))];
    const yes = names.filter((n) => hit.has(n));
    return { file, kind: /\.js$/i.test(file) ? 'js' : 'perl', subs: names.length, called: yes, never: names.filter((n) => !hit.has(n)), tests: loadedBy.get(file) || [] };
  });

  const bad = [...Object.entries(perl.files), ...Object.entries(js.files)].filter(([, r]) => r.status !== 'pass').map(([f]) => f);
  const res = {
    label: target.label, site: target.site,
    started: started.toISOString(),
    code: describeState(codeState(target.siteDir)),
    testsRun: picked.length, testsNotPassing: bad, rows,
  };
  const dir = path.join(cfg.runsDir, `${stamp(started)}-${target.site}.cover`);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'cover.json'), JSON.stringify(res, null, 1));
  const file = path.join(dir, 'cover.md');
  fs.writeFileSync(file, markdown(res));
  console.log(consoleText(res, file));
  return 0;
}

function totals(rows) {
  return rows.reduce((t, r) => { t.files++; t.subs += r.subs; t.called += r.called.length; if (r.called.length) t.touched++; return t; }, { files: 0, subs: 0, called: 0, touched: 0 });
}

function consoleText(res, file) {
  const L = [`cgitest cover ${res.label}`, `  code     ${res.code}`, `  tests    ${plural(res.testsRun, 'test file')} ran with the recorder`];
  if (res.testsNotPassing.length) L.push(`  note     ${plural(res.testsNotPassing.length, 'test file')} did not pass: ${res.testsNotPassing.join(', ')}`);
  const shown = res.rows.filter((r) => r.called.length || r.tests.length);
  if (shown.length) {
    const w = Math.max(...shown.map((r) => r.file.length), 9);
    L.push('', `  ${'Site file'.padEnd(w)}   Subs   Called by tests`);
    for (const r of shown) L.push(`  ${r.file.padEnd(w)}  ${String(r.subs).padStart(5)}   ${String(r.called.length).padStart(4)}  ${pct(r.called.length, r.subs).padStart(4)}`);
  }
  for (const [k, label] of [['perl', 'Perl'], ['js', 'Scripts']]) {
    const t = totals(res.rows.filter((r) => r.kind === k));
    if (t.files) L.push('', `  ${label}: ${t.called} of ${t.subs} ${k === 'perl' ? 'subs' : 'named functions'} called (${pct(t.called, t.subs)}); ${t.files - t.touched} of ${plural(t.files, 'file')} have no sub called by any test`);
  }
  L.push('', `  report   ${file}`);
  return L.join('\n');
}

function markdown(res) {
  const L = [`# cgitest cover: ${res.label}`, '', `- When: ${res.started.replace('T', ' ').slice(0, 16)} UTC`, `- Code: ${res.code}`, `- ${plural(res.testsRun, 'test file')} ran with the recorder`, ''];
  L.push('"Called" means a test ran the sub at least once. It does not say the result was checked. For scripts, a function counts when a test cuts it out of the file by name; only functions declared as `function name(` are listed.', '');
  if (res.testsNotPassing.length) L.push(`Not passing in this run: ${res.testsNotPassing.join(', ')}`, '');
  for (const [k, label, unit] of [['perl', 'Perl', 'Subs'], ['js', 'Scripts', 'Functions']]) {
    const rows = res.rows.filter((r) => r.kind === k);
    if (!rows.length) continue;
    const t = totals(rows);
    L.push(`## ${label}`, '', `${t.called} of ${t.subs} called (${pct(t.called, t.subs)}). ${t.files - t.touched} of ${t.files} files have nothing called by any test.`, '');
    L.push(`| Site file | ${unit} | Called | | Test files that load it |`, '|---|---|---|---|---|');
    for (const r of rows) L.push(`| ${r.file} | ${r.subs} | ${r.called.length} | ${pct(r.called.length, r.subs)} | ${r.tests.length} |`);
    L.push('');
  }
  L.push('## Per file', '');
  for (const r of res.rows.filter((x) => x.called.length || x.tests.length)) {
    L.push(`### ${r.file}`, '', `${r.called.length} of ${r.subs} called.`, '');
    if (r.called.length) L.push(`Called: ${r.called.join(', ')}`, '');
    if (r.never.length) L.push(`Never called: ${r.never.join(', ')}`, '');
  }
  return L.join('\n');
}

async function main(cfg, opts, args) {
  let targets;
  if (args.length) targets = bySite(args.map((a) => resolveTarget(cfg, a)));
  else {
    const here = inSite(cfg, process.cwd());
    if (!here) throw new CgiTestError('Say what to measure: a site, a folder or a file (for example "cgitest cover demo-shop/cgi-bin/includes").');
    targets = [make(cfg, here.site, '')];
  }
  for (const [i, t] of targets.entries()) { if (i) console.log(''); await coverTarget(cfg, t, opts); }
  return 0;
}

module.exports = { main };
