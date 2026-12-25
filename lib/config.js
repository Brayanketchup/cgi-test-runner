'use strict';
// Where things are. Out of the box the tool points at its own example/ folder (two demo sites
// and their tests), so "cgitest run demo-shop" works right after cloning. To test your own code,
// put the paths in cgitest.config.json next to cgitest.js (not in git) or in CGITEST_*
// environment variables.
const fs = require('fs');
const path = require('path');
const { CgiTestError } = require('./util');

const TOOL_DIR = path.resolve(__dirname, '..');

// The long form of a path (no PROGRA~1 style short names): Docker mounts need it
function full(p) {
  const abs = path.resolve(p);
  try { return fs.realpathSync.native(abs); } catch (e) { return abs; }
}

function load() {
  const cfg = {
    sitesRoot: path.join(TOOL_DIR, 'example', 'sites'), // one folder per site (a git repo of its own, or not)
    testsRoot: path.join(TOOL_DIR, 'example', 'tests'), // one folder per site, kept apart from the site code
    image: 'cgitest-perl',                              // the container the Perl side runs in
    imageBuild: 'modern',                               // which folder of docker\ builds it: modern or legacy
    serverRoot: '/var/www/sites',                       // where the sites sit inside the container
    baseBranch: 'main',                                 // what --changed compares with
    knownAbsentModules: [],                             // modules your server does not have either (check reports them apart)
    docker: '',                                         // full path of docker, if it is not found by itself
    testTimeoutSec: 120,                                // one test file may run this long
  };
  const file = path.join(TOOL_DIR, 'cgitest.config.json');
  if (fs.existsSync(file)) {
    try { Object.assign(cfg, JSON.parse(fs.readFileSync(file, 'utf8'))); }
    catch (e) { throw new CgiTestError(`cgitest.config.json cannot be read: ${e.message}`); }
  }
  if (process.env.CGITEST_SITES) cfg.sitesRoot = process.env.CGITEST_SITES;
  if (process.env.CGITEST_TESTS) cfg.testsRoot = process.env.CGITEST_TESTS;
  if (process.env.CGITEST_IMAGE) cfg.image = process.env.CGITEST_IMAGE;
  if (process.env.CGITEST_DOCKER) cfg.docker = process.env.CGITEST_DOCKER;
  cfg.sitesRoot = full(cfg.sitesRoot);
  cfg.testsRoot = full(cfg.testsRoot);
  cfg.toolDir = TOOL_DIR;
  cfg.runsDir = path.join(cfg.testsRoot, '_runs');
  cfg.version = require('../package.json').version;
  return cfg;
}

module.exports = { load };
