#!/usr/bin/env node
// Writes the part of the line that installs a site on a server, compose/konzilo-install.sh, that it
// carries of its release: the pins of versions.env it installs by, Docker Engine's and Compose's,
// and Node's image, which it takes the Node that runs Konzilo's command from; and launcher_files(),
// which writes the launcher, each module of src/launcher/ as it is and a package.json that makes
// them modules, into the folder it is given. The line is one file, which a person fetches and
// checks by its SHA-256 alone, so it carries them rather than reading them from a site; a test
// holds that part to what this writes (tests/install-line.test.js).
//
//   node scripts/install-script.js           writes it
//   node scripts/install-script.js --check   exits 1 where it differs

import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { launcherFiles } from './computer-script.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
export const LINE = join(ROOT, 'compose', 'konzilo-install.sh');
const BEGIN = '# >>> Written by scripts/install-script.js';
const END = '# <<< Written by scripts/install-script.js.';
const DELIMITER = 'KONZILO_FILE';

// The pins the line carries, each by its name in versions.env.
export const PINS = Object.freeze(['DOCKER', 'DOCKER_COMPOSE', 'NODE_RELEASE', 'NODE_DIGEST']);

// The pin `name` of versions.env at `root`, by scripts/versions.
function pinOf(root, name) {
  const read = spawnSync('sh', [join(root, 'scripts', 'versions'), name], { encoding: 'utf8' });
  if (read.status !== 0) throw new Error(`scripts/versions: ${read.stderr.trim()}`);
  return read.stdout.trim();
}

// The line `text` with the part this writes written anew from the tree at `root`. The public key
// is the line's own, IMAGE_SIGNING_KEY, which it writes beside the launcher, so the line holds it
// once.
export function written(text, root = ROOT) {
  const begin = text.indexOf(BEGIN);
  const end = text.indexOf(END);
  if (begin < 0 || end < begin) throw new Error(`the line holds no part between "${BEGIN}" and "${END}"`);
  const head = text.slice(begin, text.indexOf('\n', text.indexOf('\n', begin) + 1) + 1);
  const { 'image-signing-key.pub': _key, ...launcher } = launcherFiles(root);
  const files = Object.entries(launcher).map(([name, body]) => `\tcat >"$1/${name}" <<'${DELIMITER}'\n${body}${DELIMITER}\n`).join('');
  const part = [
    head,
    '# The pins of the release the line is of, from its versions.env: Docker Engine and Compose, which',
    '# it installs, and Node\'s image, which it takes the Node that runs Konzilo\'s command from.',
    ...PINS.map((name) => `readonly ${name}=${pinOf(root, name)}`),
    '',
    '# Writes the launcher into the folder `$1`: src/launcher/, and a package.json that makes its files',
    '# modules.',
    'launcher_files() {',
    `${files}}`,
    '',
  ].join('\n');
  return `${text.slice(0, begin)}${part}${text.slice(end)}`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const text = readFileSync(LINE, 'utf8');
  const made = written(text);
  if (process.argv[2] === '--check') {
    if (made !== text) {
      console.error('install-script: compose/konzilo-install.sh is not as src/launcher/ and versions.env write it: run node scripts/install-script.js');
      process.exitCode = 1;
    }
  } else if (made !== text) {
    writeFileSync(LINE, made);
    console.log('install-script: wrote compose/konzilo-install.sh');
  }
}
