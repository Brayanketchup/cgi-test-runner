'use strict';
// cgitest doctor: is everything a run needs in place? Changes nothing (it does not build the image).
const fs = require('fs');
const { spawnSync } = require('child_process');
const docker = require('../lib/docker');
const { listSites, make } = require('../lib/targets');
const { findTests } = require('../lib/testindex');

async function main(cfg) {
  let bad = 0;
  const ok = (s) => console.log(`  OK       ${s}`);
  const problem = (s) => { bad++; console.log(`  PROBLEM  ${s}`); };
  const note = (s) => console.log(`  note     ${s}`);
  console.log('cgitest doctor');

  const major = Number(process.versions.node.split('.')[0]);
  (major >= 22 ? ok : problem)(`Node ${process.version}${major >= 22 ? '' : ' (22 or newer is needed)'}`);

  const g = spawnSync('git', ['--version'], { encoding: 'utf8', windowsHide: true });
  (g.status === 0 ? ok : problem)(g.status === 0 ? g.stdout.trim() : 'git was not found (needed for --ref and --changed)');

  const bin = docker.find(cfg);
  if (!bin) problem('Docker was not found (the Perl tests need it; the script tests do not)');
  else {
    ok(`Docker found: ${bin}`);
    const v = docker.serverVersion(cfg);
    if (!v) problem('Docker is not running: open Docker Desktop and wait until it says it is running');
    else {
      ok(`Docker is running (${v})`);
      if (!docker.imageExists(cfg)) note(`The image "${cfg.image}" is not built yet: the first "cgitest run" builds it (a few minutes, once)`);
      else {
        const code = 'printf "Perl %vd, Test::More %s, DBI %s, Cpanel::JSON::XS %s", $^V, $Test::More::VERSION, $DBI::VERSION, $Cpanel::JSON::XS::VERSION';
        const r = docker.exec(cfg, ['run', '--rm', '--network', 'none', cfg.image, 'perl', '-MTest::More', '-MDBI', '-MCpanel::JSON::XS', '-e', code]);
        (r.status === 0 ? ok : problem)(r.status === 0 ? `Image ${cfg.image}: ${r.stdout.trim()}` : `Image ${cfg.image} does not answer: ${(r.stderr || '').trim().split('\n').pop()}`);
      }
    }
  }

  let sites = [];
  try { sites = listSites(cfg); ok(`Sites: ${sites.length} in ${cfg.sitesRoot}`); }
  catch (e) { problem(e.message); }

  if (!fs.existsSync(cfg.testsRoot)) problem(`The tests folder was not found: ${cfg.testsRoot}`);
  else {
    ok(`Tests folder: ${cfg.testsRoot}`);
    for (const s of sites) {
      const t = findTests(cfg, make(cfg, s, ''));
      if (t.length) console.log(`           ${s}: ${t.filter((x) => x.kind === 'perl').length} Perl and ${t.filter((x) => x.kind === 'js').length} script test files`);
    }
    for (const f of ['_shared/perl/Loader.pm', '_shared/perl/FakeDBH.pm', '_shared/js/extract.js']) {
      if (!fs.existsSync(`${cfg.testsRoot}/${f}`)) problem(`A shared helper is missing: ${f}`);
    }
  }

  console.log(bad ? `\n  ${bad} problem(s) to fix.` : '\n  Everything a run needs is in place.');
  return bad ? 1 : 0;
}

module.exports = { main };
