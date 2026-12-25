'use strict';
// Lists the code files of a target: the Perl files and the site's own script files.
// Libraries that came from somewhere else (jQuery, Bootstrap, plugins, minified files) are left
// out of the script list: they are not our code and they would bury the result.
const fs = require('fs');
const path = require('path');
const { CgiTestError } = require('./util');

const PERL = /\.(cgi|pl|pm)$/i;
const JS = /\.js$/i;
const VENDOR_DIR = /^(node_modules|plugins|jqwidgets|ckeditor|tinymce|vendor|qztray|tablesorter|mdb)$|^bootstrap|^jquery/i;
const VENDOR_FILE = /\.min\.js$|^jquery[.-]|^bootstrap[.-]|^qz-tray\.js$|^Chart\./i;

function walk(dir, rel, out, vendor) {
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    if (d.name.startsWith('.')) continue;
    const r = rel ? `${rel}/${d.name}` : d.name;
    if (d.isDirectory()) {
      if (!rel && d.name === 't') continue; // an old test folder at the top of a site is not site code
      walk(path.join(dir, d.name), r, out, vendor || VENDOR_DIR.test(d.name));
    } else if (d.isFile()) add(r, d.name, out, vendor);
  }
}

function add(rel, name, out, vendor) {
  if (PERL.test(name)) out.perl.push(rel);
  else if (JS.test(name) && !vendor && !VENDOR_FILE.test(name)) out.js.push(rel);
}

// target.rels (or target.rel) are folders or files of the site
function listCode(target) {
  const out = { perl: [], js: [] };
  for (const rel of target.rels || [target.rel]) {
    const abs = path.join(target.siteDir, rel);
    if (!fs.existsSync(abs)) throw new CgiTestError(`Not found in the site: ${target.site}/${rel}`);
    if (fs.statSync(abs).isDirectory()) walk(abs, rel, out, rel.split('/').some((p) => VENDOR_DIR.test(p)));
    else if (PERL.test(rel)) out.perl.push(rel);
    else if (JS.test(rel)) out.js.push(rel); // a file named by hand is checked even if it is a library
    else throw new CgiTestError(`Not a Perl or script file: ${target.site}/${rel}`);
  }
  out.perl = [...new Set(out.perl)].sort();
  out.js = [...new Set(out.js)].sort();
  return out;
}

module.exports = { listCode, VENDOR_DIR, VENDOR_FILE };
