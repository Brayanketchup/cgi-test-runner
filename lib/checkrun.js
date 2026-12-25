'use strict';
// The syntax check. It needs no test: every Perl file is compiled with the container's Perl
// ("perl -c"), every script file is parsed by Node. It answers one question per file:
// would this file even load?
//
// Results per file:
//   ok                        it compiles
//   error                     it does not compile (the first lines of the reason are kept)
//   module-missing            it uses a module the container does not have: cannot be checked here
//   module-not-on-server      it uses a module the server does not have either (knownAbsentModules): dead or broken code
//   module-version            it needs a newer version of a module than the container has
//   needs-context             it loads another file while compiling and cannot be checked alone
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { spawnSync } = require('child_process');
const docker = require('./docker');
const { CgiTestError } = require('./util');


// Perl prints its warnings before the error that stops the file. The lines that stop it go first.
const WARNING = /masks earlier declaration|Useless use of|used only once|better written as|^Possible |^Unquoted string|Found = in conditional|is deprecated|Statement unlikely to be reached|will act on scalar|^\((Maybe|Missing|Did you|Might be|Do you need)/;

function reason(text) {
  const lines = String(text || '').split(/\r?\n/)
    .map((l) => l.replace(/^\[[^\]]+\]\s*\S+:\s*/, '').trim()) // CGI::Carp puts "[date] file.cgi: " in front
    .filter((l) => l && !/^BEGIN failed--compilation aborted|had compilation errors\.?$|^Content-type:|^<|syntax OK$/i.test(l));
  const stops = lines.filter((l) => !WARNING.test(l));
  return (stops.length ? stops : lines).slice(0, 4);
}

// absent: the modules the server is known not to have (cfg.knownAbsentModules)
function classifyPerl(r, absent = new Set()) {
  if (r.missing) return { status: 'error', lines: ['The file was not found in the container.'] };
  const own = r.libs && r.libs.length ? `compiles with the site's own module folder on Perl's path: ${r.libs.join(', ')}` : null;
  if (r.exit === 0) return own ? { status: 'ok', note: own } : { status: 'ok' };
  const text = r.stderr || '';
  const retry = r.retry;
  if (retry && retry.exit === 0) return { status: 'ok', note: `compiles when ${retry.with} is loaded by the page that includes it` };
  const mod = /Can't locate (\S+?)\.pm in @INC/.exec(text) || (retry && /Can't locate (\S+?)\.pm in @INC/.exec(retry.stderr || ''));
  if (mod) {
    const name = mod[1].replace(/\//g, '::');
    return { status: absent.has(name) ? 'module-not-on-server' : 'module-missing', module: name };
  }
  // The module is there but too old for what the file asks. The server may have a newer one,
  // which is not known from here.
  const exp = /"([^"]+)" is not exported by the (\S+) module/.exec(text);
  if (exp) return { status: 'module-version', module: exp[2], lines: [`It asks ${exp[2]} for "${exp[1]}", which the container's ${exp[2]} does not have.`] };
  const ver = /^(\S+) version (\S+) required--this is only version (\S+)/m.exec(text);
  if (ver) return { status: 'module-version', module: ver[1], lines: [`It asks for ${ver[1]} ${ver[2]}; the container has ${ver[3]}.`] };
  const file = /Can't locate (\S+) in @INC/.exec(text);
  if (file) return { status: 'needs-context', lines: [`It loads ${file[1]} while compiling, which is not found from its own folder.`] };
  if (r.exit === 124) return { status: 'error', lines: ['It did not finish compiling in time.'] };
  return { status: 'error', lines: reason(text) };
}

function checkPerl(cfg, target, files, opts = {}) {
  if (!files.length) return { env: null, files: {} };
  docker.ready(cfg, opts.log);
  const args = docker.baseArgs(cfg, target.site, opts.overlayDir);
  args.push('-w', `${cfg.serverRoot}/${target.site}`, cfg.image, 'perl', '/cgitest/check.pl');
  const r = docker.exec(cfg, args, { input: files.join('\n') + '\n' });
  const out = r.stdout || '';
  if (r.error || !/^CGITEST-DONE$/m.test(out)) {
    const why = r.error ? r.error.message : (r.stderr || '').trim().split(/\r?\n/).slice(-8).join('\n');
    throw new CgiTestError(`The Perl check did not finish (docker exit ${r.status}).\n${why}`);
  }
  const absent = new Set(cfg.knownAbsentModules || []);
  let env = null;
  const res = {};
  for (const line of out.split(/\r?\n/)) {
    if (line.startsWith('CGITEST-ENV ')) env = JSON.parse(line.slice(8));
    else if (line.startsWith('CGITEST-CHECK ')) { const raw = JSON.parse(line.slice(10)); res[raw.file] = classifyPerl(raw, absent); }
  }
  for (const f of files) if (!res[f]) res[f] = { status: 'error', lines: ['No result came back for this file.'] };
  return { env, files: res };
}

// Scripts are parsed, never run. A browser script is parsed as a plain script; a file that
// uses import/export is parsed as a module.
function checkJsFile(abs) {
  let src = fs.readFileSync(abs, 'utf8');
  if (src.charCodeAt(0) === 0xFEFF) src = src.slice(1);
  try { new vm.Script(src, { filename: abs }); return { status: 'ok' }; } // eslint-disable-line no-new
  catch (e) {
    if (!(e instanceof SyntaxError)) return { status: 'error', lines: [String(e.message)] };
    if (/^\s*(?:import\b[^(]|export\b)/m.test(src)) {
      const r = spawnSync(process.execPath, ['--input-type=module', '--check'], { input: src, encoding: 'utf8', windowsHide: true });
      if (r.status === 0) return { status: 'ok' };
      const msg = /^SyntaxError: .*$/m.exec(r.stderr || '');
      const at = /^\[stdin\]:(\d+)/m.exec(r.stderr || '');
      return { status: 'error', lines: [`${msg ? msg[0] : 'SyntaxError'}${at ? ` (line ${at[1]})` : ''}`] };
    }
    const at = new RegExp(`${abs.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}:(\\d+)`).exec(String(e.stack));
    return { status: 'error', lines: [`SyntaxError: ${e.message}${at ? ` (line ${at[1]})` : ''}`] };
  }
}

function checkJs(target, files, opts = {}) {
  const base = opts.overlayDir || target.siteDir;
  const res = {};
  for (const f of files) {
    try { res[f] = checkJsFile(path.join(base, f)); }
    catch (e) { res[f] = { status: 'error', lines: [`The file could not be read: ${e.message}`] }; }
  }
  return { files: res };
}

module.exports = { checkPerl, checkJs, checkJsFile, classifyPerl };
