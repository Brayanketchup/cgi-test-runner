'use strict';
// Everything that talks to Docker. The Perl tests and the Perl syntax check run in a container,
// so the Perl version and modules match the server's, not this PC's; nothing else needs Docker. Commands are started with their arguments as
// a list (no shell), so Windows paths with spaces need no quoting.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { CgiTestError } = require('./util');

const DESKTOP = 'C:\\Program Files\\Docker\\Docker\\resources\\bin\\docker.exe';

function find(cfg) {
  if (cfg._docker !== undefined) return cfg._docker;
  let found = null;
  if (cfg.docker) found = fs.existsSync(cfg.docker) ? cfg.docker : null;
  else if (spawnSync('docker', ['--version'], { encoding: 'utf8', windowsHide: true }).status === 0) found = 'docker';
  else if (fs.existsSync(DESKTOP)) found = DESKTOP;
  cfg._docker = found;
  return found;
}

function exec(cfg, args, opts = {}) {
  const bin = find(cfg);
  if (!bin) throw new CgiTestError('Docker was not found. Install Docker Desktop, or put the full path of docker in cgitest.config.json ("docker").');
  return spawnSync(bin, args, { encoding: 'utf8', maxBuffer: 512 * 1024 * 1024, windowsHide: true, env: envFor(bin), ...opts });
}

// Docker starts helper programs that sit next to it (docker-credential-desktop for a build).
// When docker is used by its full path, its folder is not on PATH and they are not found.
function envFor(bin) {
  if (!path.isAbsolute(bin)) return process.env;
  const key = Object.keys(process.env).find((k) => k.toLowerCase() === 'path') || 'PATH';
  return { ...process.env, [key]: `${path.dirname(bin)}${path.delimiter}${process.env[key] || ''}` };
}

// The server version answers only when Docker is running
function serverVersion(cfg) {
  const r = exec(cfg, ['version', '--format', '{{.Server.Version}}']);
  return r.status === 0 ? r.stdout.trim() : null;
}

function imageExists(cfg) {
  return exec(cfg, ['image', 'inspect', cfg.image, '--format', '{{.Id}}']).status === 0;
}

function buildImage(cfg) {
  // docker\modern = a current Perl (default); docker\legacy = CentOS 7 with Perl 5.16, for old code
  const r = exec(cfg, ['build', '-t', cfg.image, path.join(cfg.toolDir, 'docker', cfg.imageBuild || 'modern')], { stdio: 'inherit', encoding: undefined });
  return r.status === 0;
}

// Makes sure a Perl run can start: Docker answers and the image is there (built once if not)
function ready(cfg, log = () => {}) {
  if (!find(cfg)) throw new CgiTestError('Docker was not found. Perl needs it (run "cgitest doctor"). The script side works without it: add --js.');
  if (!serverVersion(cfg)) throw new CgiTestError('Docker is not running. Open Docker Desktop, wait until it says it is running, and try again. The script side works without it: add --js.');
  if (!imageExists(cfg)) {
    log(`The image "${cfg.image}" is not built yet. Building it now (a few minutes, once)...`);
    if (!buildImage(cfg)) throw new CgiTestError(`The image "${cfg.image}" could not be built.`);
  }
}

// The mounts every Perl command gets. All read-only, and the container has no network.
//   the folder with all sites      -> serverRoot (/var/www/sites by default; set it to your server's
//                                     own layout when the code has absolute paths written in it)
//   overlay (a --ref copy)         -> on top of that site's folder
//   the tests                      -> /tests
//   this tool's perl folder        -> /cgitest
function baseArgs(cfg, site, overlayDir) {
  const args = ['run', '--rm', '-i', '--network', 'none',
    '-v', `${cfg.sitesRoot}:${cfg.serverRoot}:ro`];
  if (overlayDir) args.push('-v', `${overlayDir}:${cfg.serverRoot}/${site}:ro`);
  args.push(
    '-v', `${cfg.testsRoot}:/tests:ro`,
    '-v', `${path.join(cfg.toolDir, 'perl')}:/cgitest:ro`,
    '-e', `CGITEST_SITE_ROOT=${cfg.serverRoot}/${site}`,
    '-e', 'PERL5LIB=/tests/_shared/perl',
  );
  return args;
}

module.exports = { find, exec, serverVersion, imageExists, buildImage, ready, baseArgs };
