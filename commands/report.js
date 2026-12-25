'use strict';
// cgitest report [site]: shows the last run again (of that site, or of any site).
const fs = require('fs');
const path = require('path');
const report = require('../lib/report');
const { CgiTestError } = require('../lib/util');

async function main(cfg, opts, args) {
  const dir = report.latest(cfg, args[0]);
  if (!dir) throw new CgiTestError(args[0] ? `No run of ${args[0]} is saved yet.` : 'No run is saved yet. Start one with "cgitest run <site>".');
  const file = path.join(dir, 'report.md');
  if (opts.full) { console.log(fs.readFileSync(file, 'utf8')); return 0; }
  const run = JSON.parse(fs.readFileSync(path.join(dir, 'results.json'), 'utf8'));
  console.log(report.consoleText(run, run.comparison, file));
  return 0;
}

module.exports = { main };
