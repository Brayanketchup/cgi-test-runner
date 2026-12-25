'use strict';
// cgitest run <target> ... : runs the tests that belong to each target and writes one report per site.
const { resolveTarget, sitesWithTests, inSite, make } = require('../lib/targets');
const { findTests, selectTests } = require('../lib/testindex');
const { runPerl } = require('../lib/perlrun');
const { runJs } = require('../lib/jsrun');
const { codeState } = require('../lib/gitinfo');
const gitref = require('../lib/gitref');
const report = require('../lib/report');
const { CgiTestError, plural } = require('../lib/util');

function localIso(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function targetsFrom(cfg, opts, args) {
  if (opts.all) return sitesWithTests(cfg).map((s) => make(cfg, s, ''));
  if (args.length) return bySite(args.map((a) => resolveTarget(cfg, a)));
  const here = inSite(cfg, process.cwd());
  if (here) return [make(cfg, here.site, '')]; // inside a site repo: that whole site
  throw new CgiTestError('Say what to test: a site, a folder or a file (for example "cgitest run demo-shop"), or --all.');
}

// Several paths of the same site make one run and one report. "rels" holds all of them;
// a path that is the whole site swallows the others.
function bySite(list) {
  const out = new Map();
  for (const t of list) {
    const have = out.get(t.site);
    if (!have) { out.set(t.site, { ...t, rels: [t.rel] }); continue; }
    have.rels.push(t.rel);
  }
  return [...out.values()].map((t) => {
    if (t.rels.includes('')) return { ...t, rel: '', rels: [''], label: t.site };
    const rels = [...new Set(t.rels)];
    return { ...t, rels, rel: rels.join(', '), label: rels.map((r) => `${t.site}/${r}`).join(' + ') };
  });
}

// Runs one target. Returns { code, run }: code 0 = nothing failed, 1 = a failure or a test that could not run.
async function runTarget(cfg, target, opts = {}) {
  const say = opts.quiet ? () => {} : (s) => console.log(s);
  const index = findTests(cfg, target);
  if (!index.length) { say(`${target.site}: no tests yet. They go in ${target.testsDir}`); return { code: 0, run: null }; }

  const rels = target.rels || [target.rel];
  let picked = index.filter((t) => rels.some((r) => selectTests([t], r).length));
  if (opts.changed) {
    const changed = gitref.changedFiles(target.siteDir, opts.base || cfg.baseBranch);
    picked = picked.filter((t) => t.targets.some((x) => changed.has(x.path)));
    if (!picked.length) { say(`${target.label}: ${plural(changed.size, 'file')} differ from ${opts.base || cfg.baseBranch}; no test covers any of them.`); return { code: 0, run: null }; }
  }
  if (opts.perl && !opts.js) picked = picked.filter((t) => t.kind === 'perl');
  if (opts.js && !opts.perl) picked = picked.filter((t) => t.kind === 'js');
  if (!picked.length) { say(`${target.label}: no test covers it yet.`); return { code: 0, run: null }; }

  const ref = opts.ref ? await gitref.exportRef(target.siteDir, opts.ref) : null;
  try {
    const started = new Date();
    const overlayDir = ref ? ref.dir : null;
    const perl = runPerl(cfg, target, picked.filter((t) => t.kind === 'perl'), { overlayDir, noise: opts.noise, db: opts.db, log: say, env: opts.env });
    const js = await runJs(cfg, target, picked.filter((t) => t.kind === 'js'), { overlayDir });

    const files = picked.map((t) => {
      const r = (t.kind === 'perl' ? perl.files : js.files)[t.rel]
        || { status: 'harness', problem: 'No result came back for this file.', tests: [], ms: 0, exit: -1, stderr: '' };
      return { test: t.rel, kind: t.kind, targets: t.targets.map((x) => x.path), missingTargets: t.targets.filter((x) => !x.exists).map((x) => x.path), ...r };
    });

    const run = report.build({
      version: cfg.version,
      started: localIso(started),
      site: target.site,
      target: target.rel,
      label: target.label,
      ref: ref ? { name: ref.name, commit: ref.commit } : null,
      code: ref ? null : codeState(target.siteDir),
      engines: { node: process.version, perl: perl.env ? perl.env.perl : null, test_more: perl.env ? perl.env.test_more : null },
    }, files);
    const cmp = report.compare(report.readBaseline(cfg, target.site), run);
    const file = opts.noReport ? null : report.write(cfg, run, cmp);
    say(report.consoleText(run, cmp, file));
    return { code: run.result === 'PASS' ? 0 : 1, run, cmp };
  } finally {
    if (ref) gitref.remove(ref.dir);
  }
}

async function main(cfg, opts, args) {
  const targets = targetsFrom(cfg, opts, args);
  if (!targets.length) { console.log('No site has tests yet.'); return 0; }
  let code = 0;
  for (const [i, t] of targets.entries()) {
    if (i) console.log('');
    const r = await runTarget(cfg, t, opts);
    code = Math.max(code, r.code);
  }
  return code;
}

module.exports = { main, runTarget, targetsFrom, bySite };
