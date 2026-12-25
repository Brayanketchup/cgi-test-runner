'use strict';
// cgitest baseline save <site>   runs the whole site now and keeps the result as the accepted state
// cgitest baseline show <site>   says what is accepted
// Every later run is compared with it: newly failing, newly passing, new tests, gone tests.
// Failing tests can be accepted too: they are then known, and only a change is reported.
const { resolveTarget } = require('../lib/targets');
const { runTarget } = require('./run');
const report = require('../lib/report');
const { CgiTestError } = require('../lib/util');

async function main(cfg, opts, args) {
  const [action, siteArg] = args;
  if (!['save', 'show'].includes(action) || !siteArg) throw new CgiTestError('Use: cgitest baseline save <site>   or   cgitest baseline show <site>');
  const target = resolveTarget(cfg, siteArg);
  if (target.rel) throw new CgiTestError('The accepted state is kept per site: give the site name only.');

  if (action === 'show') {
    const b = report.readBaseline(cfg, target.site);
    if (!b) { console.log(`${target.site}: nothing accepted yet. Save it with "cgitest baseline save ${target.site}".`); return 0; }
    const n = Object.values(b.tests).reduce((m, s) => { m[s] = (m[s] || 0) + 1; return m; }, {});
    console.log(`${target.site}: accepted ${b.saved} (${b.code})`);
    console.log(`  ${Object.keys(b.tests).length} tests: ${Object.entries(n).map(([s, c]) => `${c} ${s}`).join(', ')}`);
    console.log(`  file: ${report.baselineFile(cfg, target.site)}`);
    return 0;
  }

  if (opts.ref || opts.changed) throw new CgiTestError('The accepted state is saved from the whole site in the working folder (no --ref, no --changed).');
  const { run } = await runTarget(cfg, target, { noise: opts.noise });
  if (!run) return 1;
  const file = report.saveBaseline(cfg, run);
  console.log(`\n  accepted as the known state of ${target.site}: ${Object.keys(run.flat).length} tests (${run.result})`);
  console.log(`  file: ${file}`);
  return 0;
}

module.exports = { main };
