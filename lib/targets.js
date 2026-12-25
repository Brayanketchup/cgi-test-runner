'use strict';
// A target names what to test: a site, a folder of a site, or one file.
//   demo-shop
//   demo-shop/cgi-bin/includes
//   demo-shop\cgi-bin\includes\format.cgi
// The first part is the site (the name of its repo folder), the rest is the path inside it.
// From inside a site repo a path may be given without the site name.
const fs = require('fs');
const path = require('path');
const { CgiTestError, toPosix } = require('./util');

// Every folder in sitesRoot is a site, except hidden ones and ones starting with "_".
// A site may be a git repo of its own (then --ref and --changed work on it) or a plain folder.
function listSites(cfg) {
  if (!fs.existsSync(cfg.sitesRoot)) throw new CgiTestError(`The folder with the sites was not found: ${cfg.sitesRoot}`);
  return fs.readdirSync(cfg.sitesRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !/^[._]/.test(d.name))
    .map((d) => d.name)
    .sort();
}

function sitesWithTests(cfg) {
  return listSites(cfg).filter((s) => fs.existsSync(path.join(cfg.testsRoot, s)));
}

function make(cfg, site, rel) {
  rel = path.posix.normalize(rel || '.').replace(/\/+$/, '');
  if (rel === '.') rel = '';
  if (rel.startsWith('..')) throw new CgiTestError(`The path leaves the site folder: ${site}/${rel}`);
  return {
    site,
    rel,
    label: rel ? `${site}/${rel}` : site,
    siteDir: path.join(cfg.sitesRoot, site),
    testsDir: path.join(cfg.testsRoot, site),
  };
}

function resolveTarget(cfg, arg, cwd = process.cwd()) {
  const sites = listSites(cfg);
  let a = toPosix(arg).replace(/\/+$/, '');
  if (path.isAbsolute(arg)) {
    a = toPosix(path.relative(cfg.sitesRoot, path.resolve(arg)));
    if (a.startsWith('..') || path.isAbsolute(a)) throw new CgiTestError(`"${arg}" is not inside ${cfg.sitesRoot}`);
  }
  a = a.replace(/^\.\//, '');
  const [first, ...rest] = a.split('/');
  if (sites.includes(first)) return make(cfg, first, rest.join('/'));

  const here = inSite(cfg, cwd, sites);
  if (here) return make(cfg, here.site, [here.rel, a].filter(Boolean).join('/'));
  throw new CgiTestError(`"${arg}" does not start with a site name.\nSites: ${sites.join(', ')}`);
}

// When the current folder is inside a site repo: which site, and where in it
function inSite(cfg, cwd, sites = listSites(cfg)) {
  const rel = toPosix(path.relative(cfg.sitesRoot, cwd));
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  const [site, ...inside] = rel.split('/');
  return sites.includes(site) ? { site, rel: inside.join('/') } : null;
}

module.exports = { listSites, sitesWithTests, resolveTarget, inSite, make };
