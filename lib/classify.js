'use strict';
// Tells a HARNESS problem from a real failure.
//
// A harness problem means the test could not attach to the site code: the file it loads is gone,
// the line a break-it test changes was rewritten, the function it cuts out was renamed, a helper
// or module is missing. The site code may be fine; the test needs to be looked at. It is reported
// apart from failures so the two are not confused.

const RULES = [
  [/Loader: (\S+) does not exist/, (m) => `The site file it loads was not found: ${m[1]}`],
  [/mutation pattern did not match anything in (\S+)/, (m) => `Its break-it change no longer matches the code of ${m[1]} (the line was rewritten).`],
  [/CGITEST_SITE_ROOT is not set/, () => 'The site folder was not given to the test (CGITEST_SITE_ROOT).'],
  [/extract\.js: marker not found: (.+)/, (m) => `The function it cuts out of the script was not found: ${m[1].trim()}`],
  [/extract\.js: (no \{ found|unbalanced braces)/, () => 'The function it cuts out of the script could not be read (its shape changed).'],
  [/FakeDBH: prepare\(\) has no rule/, () => 'The code called prepare() on the fake database and the test has no answer set up for it.'],
  [/Can't locate (\S+?)\.pm in @INC/, (m) => `A Perl module is missing in the container: ${m[1].replace(/\//g, '::')}`],
  [/Can't locate (\S+) in @INC/, (m) => `A file it loads was not found: ${m[1]}`],
  [/ENOENT: no such file or directory, open '([^']+)'/, (m) => `A file it reads was not found: ${m[1]}`],
  [/Cannot find module '([^']+)'/, (m) => `A helper it loads was not found: ${m[1]}`],
];

function harnessReason(text) {
  if (!text) return null;
  for (const [re, say] of RULES) {
    const m = re.exec(text);
    if (m) return say(m);
  }
  return null;
}

module.exports = { harnessReason };
