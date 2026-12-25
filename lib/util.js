'use strict';
// Small shared pieces: the error type for "you asked for something that cannot be done"
// (exit code 2, message only, no stack trace) and path / text helpers.

class CgiTestError extends Error {
  constructor(message) { super(message); this.name = 'CgiTestError'; this.exitCode = 2; }
}

const toPosix = (p) => String(p).replace(/\\/g, '/');

// 20261214-153012 in local time: run folders sort by name = by time
function stamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : (many || one + 's')}`;

// Perl prints these when a break-it test loads the same file twice on purpose. They hide the
// lines that matter, so they are dropped unless --noise is given.
const NOISE = [/^Subroutine \S+ redefined at /, /^Name "\S+" used only once/];
function dropNoise(text, keep) {
  if (keep || !text) return text || '';
  return text.split(/\r?\n/).filter((l) => !NOISE.some((re) => re.test(l))).join('\n');
}

// One line the Perl side prints for this tool: "CGITEST-<KIND> <json>". Anything else gives null.
function message(line) {
  const m = /^CGITEST-([A-Z]+) (\{.*)$/.exec(line);
  return m ? { kind: m[1], data: JSON.parse(m[2]) } : null;
}

module.exports = { CgiTestError, toPosix, stamp, plural, dropNoise, message };
