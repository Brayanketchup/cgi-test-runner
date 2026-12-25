'use strict';
// Test helper: takes named functions out of a browser script, so they can be tested in Node
// without a browser, without the page's HTML and without running the rest of the file.
//
//   const { SITE_ROOT, load } = require('../../../_shared/js/extract');
//   const { formatPrice, cartSummary } = load(path.join(SITE_ROOT, 'web/js/cart.js'),
//     ['function formatPrice', 'function cartSummary']);
//
// Each marker is the text a function starts with. The function is cut out from there to its
// matching closing brace, and all cut functions are put together in one fresh context, so they
// can call each other. Anything else they use (window, document, a constant of the file) goes in
// the optional third argument: load(file, markers, { TAX_RATE: 0.07 }).
//
// A marker that is no longer in the file is reported by cgitest as "could not run", apart from
// failures: the function was renamed, the test needs a look.
// "cgitest cover" counts a function as called by the tests when a test cuts it out here.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SITE_ROOT = process.env.CGITEST_SITE_ROOT_HOST;

// From the first { after the marker to its matching }, skipping strings, template strings and comments
function cut(src, marker, file) {
  const at = src.indexOf(marker);
  if (at < 0) throw new Error(`extract.js: marker not found: ${marker}`);
  const open = src.indexOf('{', at);
  if (open < 0) throw new Error('extract.js: no { found after the marker');
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    const c = src[i];
    if (c === '"' || c === "'" || c === '`') {
      for (i++; i < src.length && src[i] !== c; i++) if (src[i] === '\\') i++;
      continue;
    }
    if (c === '/' && src[i + 1] === '/') { i = src.indexOf('\n', i); if (i < 0) break; continue; }
    if (c === '/' && src[i + 1] === '*') { i = src.indexOf('*/', i + 2) + 1; if (i <= 0) break; continue; }
    if (c === '{') depth++;
    else if (c === '}' && --depth === 0) {
      note(file, marker);
      return src.slice(at, i + 1);
    }
  }
  throw new Error('extract.js: unbalanced braces');
}

function note(file, marker) {
  if (process.env.CGITEST_COVER_OUT) fs.appendFileSync(process.env.CGITEST_COVER_OUT, `${path.resolve(file)}\t${marker}\n`);
}

function load(file, markers, globals = {}) {
  if (!SITE_ROOT) throw new Error('CGITEST_SITE_ROOT is not set: run the tests with cgitest');
  let src = fs.readFileSync(file, 'utf8');
  if (src.charCodeAt(0) === 0xFEFF) src = src.slice(1);
  const parts = markers.map((m) => cut(src, m, file));
  const names = markers.map((m) => (/function\s*\*?\s*([A-Za-z_$][\w$]*)/.exec(m) || [])[1]).filter(Boolean);
  const context = vm.createContext({ ...globals });
  vm.runInContext(`${parts.join('\n\n')}\n;globalThis.__cut = { ${names.join(', ')} };`, context, { filename: file });
  return context.__cut;
}

module.exports = { SITE_ROOT, load, cut };
