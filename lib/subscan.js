'use strict';
// Lists the subs a site file defines, by reading its text. This is the "how many subs are there"
// side of cgitest cover; the "which ones do the tests call" side is measured while the tests run.
//
// Perl: every "sub NAME" outside the documentation blocks, with the package it sits in.
// Scripts: every "function NAME(" declaration, at any depth - the form a test can cut out with
// extract.js. Functions without a name of their own (x = function () {}, arrow functions, object
// methods) are not listed: a test cannot take them out alone.
const fs = require('fs');

function perlSubs(src) {
  const out = [];
  let pkg = 'main';
  let pod = false;
  const lines = src.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/^=cut\b/.test(l)) { pod = false; continue; }
    if (/^=[a-zA-Z]/.test(l)) { pod = true; continue; }
    if (pod) continue;
    if (/^__(END|DATA)__\s*$/.test(l)) break;
    const p = /^\s*package\s+([\w:]+)\s*[;{]/.exec(l);
    if (p) { pkg = p[1]; continue; }
    const s = /^\s*sub\s+([A-Za-z_]\w*)\b(?!\s*;)/.exec(l); // "sub name;" alone is only an announcement
    if (s) out.push({ name: s[1], pkg, line: i + 1 });
  }
  return out;
}

function jsFunctions(src) {
  const out = [];
  const starts = [0];
  for (let i = 0; i < src.length; i++) if (src.charCodeAt(i) === 10) starts.push(i + 1);
  const lineOf = (pos) => { let lo = 0, hi = starts.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= pos) lo = mid; else hi = mid - 1; } return lo + 1; };
  const re = /(?:^|[^\w$.])function\s*\*?\s+([A-Za-z_$][\w$]*)\s*\(/g;
  let m;
  while ((m = re.exec(src))) {
    const lineStart = starts[lineOf(m.index + 1) - 1];
    if (/^\s*(\/\/|\*)/.test(src.slice(lineStart, m.index + 1))) continue; // inside a comment line
    out.push({ name: m[1], line: lineOf(m.index + 1) });
  }
  return out;
}

function scanFile(abs) {
  const src = fs.readFileSync(abs, 'utf8');
  return /\.js$/i.test(abs) ? jsFunctions(src) : perlSubs(src);
}

module.exports = { perlSubs, jsFunctions, scanFile };
