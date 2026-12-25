'use strict';
// cgitest check <target> ... : the syntax check. Needs no test, so it works on every site today.
const fs = require('fs');
const path = require('path');
const { resolveTarget, listSites, inSite, make } = require('../lib/targets');
const { bySite } = require('./run');
const { listCode } = require('../lib/files');
const { checkPerl, checkJs } = require('../lib/checkrun');
const { codeState, describeState } = require('../lib/gitinfo');
const gitref = require('../lib/gitref');
const { CgiTestError, stamp, plural } = require('../lib/util');

const WORDS = {
  ok: 'ok',
  error: 'ERROR',
  'module-missing': 'cannot be checked (module missing in the container)',
  'module-not-on-server': 'use a module the server does not have',
  'module-version': 'need a newer module than the container has',
  'needs-context': 'cannot be checked alone',
};
const ORDER = ['ok', 'error', 'module-missing', 'module-not-on-server', 'module-version', 'needs-context'];

function count(files) {
  const c = {};
  for (const r of Object.values(files)) c[r.status] = (c[r.status] || 0) + 1;
  return c;
}

function kindLine(label, files) {
  const n = Object.keys(files).length;
  if (!n) return null;
  const c = count(files);
  return `${label.padEnd(8)} ${plural(n, 'file')}: ${ORDER.filter((s) => c[s]).map((s) => `${c[s]} ${WORDS[s]}`).join(', ')}`;
}

function byModule(files, status) {
  const m = new Map();
  for (const [f, r] of Object.entries(files)) if (r.status === status) m.set(r.module, [...(m.get(r.module) || []), f]);
  return [...m].sort((a, b) => b[1].length - a[1].length);
}

function consoleText(res, file) {
  const L = [`cgitest check ${res.label}`, `  code     ${res.code}`];
  for (const [k, label] of [['perl', 'Perl'], ['js', 'Scripts']]) { const s = kindLine(label, res[k]); if (s) L.push(`  ${s}`); }
  const all = { ...res.perl, ...res.js };
  const errors = Object.entries(all).filter(([, r]) => r.status === 'error');
  for (const [f, r] of errors.slice(0, 40)) { L.push('', `  ERROR  ${f}`); for (const l of r.lines || []) L.push(`      ${l}`); }
  if (errors.length > 40) L.push('', `  ... and ${errors.length - 40} more: see the report`);
  const missing = byModule(res.perl, 'module-missing');
  if (missing.length) {
    L.push('', '  Modules missing in the container (the files that use them cannot be checked here):');
    for (const [mod, fl] of missing) L.push(`      ${String(mod).padEnd(28)} ${plural(fl.length, 'file')}`);
  }
  const dead = byModule(res.perl, 'module-not-on-server');
  if (dead.length) {
    L.push('', '  Modules the server does not have either (the files that use them are dead or broken there):');
    for (const [mod, fl] of dead) L.push(`      ${String(mod).padEnd(28)} ${fl.join(', ')}`);
  }
  const old = Object.entries(res.perl).filter(([, r]) => r.status === 'module-version');
  if (old.length) {
    L.push('', '  Need a newer module than the container has (fine only if the server has a newer one):');
    for (const [f, r] of old) L.push(`      ${f}: ${(r.lines || []).join(' ')}`);
  }
  L.push('', `  RESULT   ${res.result}`);
  if (file) L.push(`  report   ${file}`);
  return L.join('\n');
}

function markdown(res) {
  const L = [`# cgitest check: ${res.label}`, '', `- When: ${res.started}`, `- Code: ${res.code}`];
  L.push(`- Checked with: ${res.perlVersion ? `Perl ${res.perlVersion} in the container (compile only)` : 'no Perl file'}; Node ${process.version} (parse only)`, `- Result: **${res.result}**`, '');
  for (const [k, label] of [['perl', 'Perl'], ['js', 'Scripts']]) { const s = kindLine(label, res[k]); if (s) L.push(`- ${s}`); }
  L.push('');
  const all = { ...res.perl, ...res.js };
  const of = (status) => Object.entries(all).filter(([, r]) => r.status === status);
  const errors = of('error');
  if (errors.length) {
    L.push(`## Errors (${errors.length})`, '', 'These files do not compile. A page that loads one of them stops there.', '');
    for (const [f, r] of errors) { L.push(`- **${f}**`); for (const l of r.lines || []) L.push(`    - \`${l}\``); }
    L.push('');
  }
  const dead = byModule(res.perl, 'module-not-on-server');
  if (dead.length) {
    L.push('## Modules the server does not have', '', 'The file asks for a module that is listed in knownAbsentModules (not installed on the server), so on the server it cannot load either: dead code, or broken there.', '');
    for (const [mod, fl] of dead) { L.push(`- **${mod}**`); for (const f of fl) L.push(`    - ${f}`); }
    L.push('');
  }
  const missing = byModule(res.perl, 'module-missing');
  if (missing.length) {
    L.push('## Cannot be checked: module missing in the container', '', 'The container does not have these modules. Nothing is known about these files until it does: add the modules to the image (docker\\<build>\\Dockerfile).', '');
    for (const [mod, fl] of missing) { L.push(`- **${mod}** (${fl.length})`); for (const f of fl) L.push(`    - ${f}`); }
    L.push('');
  }
  const old = of('module-version');
  if (old.length) {
    L.push('## Need a newer module than the container has', '', 'If the server has the same version as the container, these files do not load there; if it has a newer one, they are fine. Not known from here: ask for the module\'s version on the server.', '');
    for (const [f, r] of old) L.push(`- ${f}: ${(r.lines || []).join(' ')}`);
    L.push('');
  }
  const ctx = of('needs-context');
  if (ctx.length) {
    L.push('## Cannot be checked alone', '');
    for (const [f, r] of ctx) L.push(`- ${f}: ${(r.lines || []).join(' ')}`);
    L.push('');
  }
  const noted = Object.entries(all).filter(([, r]) => r.status === 'ok' && r.note);
  if (noted.length) {
    L.push('## Fine, with a note', '');
    for (const [f, r] of noted) L.push(`- ${f}: ${r.note}`);
    L.push('');
  }
  return L.join('\n');
}

async function checkTarget(cfg, target, opts) {
  const ref = opts.ref ? await gitref.exportRef(target.siteDir, opts.ref) : null;
  try {
    const from = ref ? { ...target, siteDir: ref.dir } : target;
    const code = listCode(from);
    if (opts.perl && !opts.js) code.js = [];
    if (opts.js && !opts.perl) code.perl = [];
    if (!code.perl.length && !code.js.length) { console.log(`${target.label}: no Perl or script file there.`); return 0; }

    const started = new Date();
    const perl = checkPerl(cfg, target, code.perl, { overlayDir: ref ? ref.dir : null, log: (s) => console.log(s) });
    const js = checkJs(from, code.js);
    const bad = [...Object.values(perl.files), ...Object.values(js.files)].some((r) => r.status === 'error');
    const res = {
      label: target.label, site: target.site, target: target.rel,
      started: `${started.getFullYear()}-${String(started.getMonth() + 1).padStart(2, '0')}-${String(started.getDate()).padStart(2, '0')} ${String(started.getHours()).padStart(2, '0')}:${String(started.getMinutes()).padStart(2, '0')}`,
      code: ref ? `copy of ${ref.name} at ${ref.commit} (the working folder was not used)` : describeState(codeState(target.siteDir)),
      perlVersion: perl.env ? perl.env.perl : null,
      result: bad ? 'FAIL' : 'OK',
      perl: perl.files, js: js.files,
    };
    const dir = path.join(cfg.runsDir, `${stamp(started)}-${target.site}.check`);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'check.json'), JSON.stringify(res, null, 1));
    const file = path.join(dir, 'check.md');
    fs.writeFileSync(file, markdown(res));
    console.log(consoleText(res, file));
    return bad ? 1 : 0;
  } finally {
    if (ref) gitref.remove(ref.dir);
  }
}

async function main(cfg, opts, args) {
  let targets;
  if (opts.all) targets = listSites(cfg).map((s) => make(cfg, s, ''));
  else if (args.length) targets = bySite(args.map((a) => resolveTarget(cfg, a)));
  else {
    const here = inSite(cfg, process.cwd());
    if (!here) throw new CgiTestError('Say what to check: a site, a folder or a file (for example "cgitest check demo-shop/cgi-bin"), or --all.');
    targets = [make(cfg, here.site, '')];
  }
  let code = 0;
  for (const [i, t] of targets.entries()) {
    if (i) console.log('');
    code = Math.max(code, await checkTarget(cfg, t, opts));
  }
  return code;
}

module.exports = { main };
