#!/usr/bin/env node
'use strict';
// cgitest - syntax-check and unit-test Perl CGI sites (and their browser scripts), per site or per folder.
// This file only reads the command line and hands over to one file in commands\.
const { parseArgs } = require('node:util');
const { CgiTestError } = require('./lib/util');

const HELP = `cgitest - syntax-check and unit-test Perl CGI sites, per site, folder or file

  cgitest doctor                       is everything a run needs in place?
  cgitest check <target> [...]         syntax only, no test needed: does every Perl and script file load?
  cgitest check --all                  every site
  cgitest run <target> [<target>...]   run the tests of a site, a folder or one file
  cgitest run --all                    every site that has tests
  cgitest cover <target> [...]         per code file: how many subs it has and which ones the tests call
  cgitest report [site]                show the last run again (--full: the whole report)
  cgitest baseline save <site>         accept the site's result of now as the known state
  cgitest baseline show <site>         what is accepted

A target starts with the site's folder name:
  demo-shop
  demo-shop/cgi-bin/includes
  demo-shop/cgi-bin/includes/format.cgi
Inside a site folder the site name can be left out; "cgitest run" alone means that site.

Options for run and check:
  --ref <branch|commit>   use the code as it is at that branch or commit (the working folder is not touched)
  --perl / --js           only Perl / only scripts
Options for run:
  --changed               only the tests of site files that differ from baseBranch (--base <branch> for another one)
  --db                    list in the report the queries the fake database had no answer for
  --noise                 keep Perl's "Subroutine redefined" warnings in the error output

Exit code: 0 nothing failed, 1 a test failed or could not run, 2 the command could not be done.`;

const OPTIONS = {
  all: { type: 'boolean' },
  ref: { type: 'string' },
  changed: { type: 'boolean' },
  base: { type: 'string' },
  perl: { type: 'boolean' },
  js: { type: 'boolean' },
  noise: { type: 'boolean' },
  db: { type: 'boolean' },
  full: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean', short: 'v' },
};

const COMMANDS = {
  doctor: './commands/doctor',
  check: './commands/check',
  run: './commands/run',
  cover: './commands/cover',
  report: './commands/report',
  baseline: './commands/baseline',
};

async function main(argv) {
  let parsed;
  try { parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true }); }
  catch (e) { throw new CgiTestError(`${e.message}\n\n${HELP}`); }
  const { values: opts, positionals } = parsed;
  const [command, ...args] = positionals;
  const cfg = require('./lib/config').load();
  if (opts.version) { console.log(`cgitest ${cfg.version}`); return 0; }
  if (opts.help || !command) { console.log(HELP); return 0; }
  if (!COMMANDS[command]) throw new CgiTestError(`"${command}" is not a command.\n\n${HELP}`);
  return require(COMMANDS[command]).main(cfg, opts, args);
}

main(process.argv.slice(2)).then(
  (code) => { process.exitCode = code || 0; },
  (err) => {
    if (err instanceof CgiTestError) console.error(err.message);
    else console.error(err && err.stack ? err.stack : String(err));
    process.exitCode = err && err.exitCode ? err.exitCode : 2;
  },
);
