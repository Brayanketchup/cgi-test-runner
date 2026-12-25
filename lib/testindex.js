'use strict';
// Finds the test files of a site and works out which site files each one tests.
//
// A test file says what it tests by loading it: load_cgi('cgi-bin/includes/x.cgi'),
// load_mutated('cgi-bin/...'), run_cgi('cgi-bin/x.cgi'), path.join(SITE_ROOT, 'web/js/x.js'). So the test's own text is
// read for site paths. A test that loads three site files counts for all three. When a test names
// no path, the site file with the same name in the mirrored folder is taken.
const fs = require('fs');
const path = require('path');
const { toPosix } = require('./util');

// Folders at the top of tests\<site>\ that hold helpers and notes, not tests, unless the site
// has a folder with the same name (then they mirror it: tests\<site>\lib\Shop\Cart.t)
const NOT_TESTS = new Set(['lib', 'data', 'docs']);

function walk(dir, rel, out, tops = []) {
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    if (d.name.startsWith('_') || d.name.startsWith('.')) continue;
    const r = rel ? `${rel}/${d.name}` : d.name;
    if (d.isDirectory()) {
      if (!rel && NOT_TESTS.has(d.name) && !tops.includes(d.name)) continue;
      walk(path.join(dir, d.name), r, out, tops);
    } else if (/\.t$/.test(d.name)) out.push({ rel: r, kind: 'perl' });
    else if (/\.test\.js$/.test(d.name)) out.push({ rel: r, kind: 'js' });
  }
  return out;
}

// The top-level folders of the site (cgi-bin, lib, web, ...) start every site path
function topFolders(siteDir) {
  try {
    const names = fs.readdirSync(siteDir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith('.') && d.name !== 't')
      .map((d) => d.name);
    if (names.length) return names;
  } catch (e) { /* the site folder is not there (a --ref run of another checkout): use the usual ones */ }
  return ['cgi-bin', 'lib', 'web'];
}

function scanTargets(src, siteDir, tops = topFolders(siteDir)) {
  const alt = tops.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const re = new RegExp(`(?<![\\w.-])((?:${alt})/(?:[\\w.-]+/)*[\\w.-]+\\.(?:cgi|pl|pm|js))(?![\\w-])`, 'g');
  const found = new Map();
  for (const m of src.matchAll(re)) {
    const p = m[1];
    if (/\.test\.js$/.test(p) || found.has(p)) continue;
    found.set(p, fs.existsSync(path.join(siteDir, p)));
  }
  return [...found].map(([p, exists]) => ({ path: p, exists }));
}

// format_breakit.t -> format.cgi when that file is in the mirrored site folder
function byName(testRel, siteDir) {
  const dir = path.posix.dirname(testRel);
  const base = path.posix.basename(testRel).replace(/\.test\.js$|\.t$/, '');
  let best = null;
  try {
    for (const f of fs.readdirSync(path.join(siteDir, dir))) {
      const stem = f.replace(/\.(cgi|pl|pm|js)$/, '');
      if (stem === f) continue;
      if ((base === stem || base.startsWith(stem + '_')) && (!best || stem.length > best.stem.length)) best = { stem, f };
    }
  } catch (e) { return []; }
  return best ? [{ path: `${dir}/${best.f}`, exists: true }] : [];
}

function findTests(cfg, target) {
  if (!fs.existsSync(target.testsDir)) return [];
  const tops = topFolders(target.siteDir);
  return walk(target.testsDir, '', [], tops).sort((a, b) => a.rel.localeCompare(b.rel)).map((t) => {
    const abs = path.join(target.testsDir, t.rel);
    let targets = scanTargets(fs.readFileSync(abs, 'utf8'), target.siteDir, tops);
    if (!targets.length) targets = byName(t.rel, target.siteDir);
    return { ...t, abs, targets };
  });
}

// Which tests belong to a path of the site. A folder takes every test of a site file under it,
// and every test that sits in the mirrored folder. A test file can also be named itself.
function selectTests(tests, rel) {
  rel = toPosix(rel || '');
  if (!rel) return tests;
  const under = (p) => p === rel || p.startsWith(rel + '/');
  return tests.filter((t) => under(t.rel) || t.targets.some((x) => under(x.path)));
}

module.exports = { findTests, selectTests, scanTargets, byName, topFolders };
