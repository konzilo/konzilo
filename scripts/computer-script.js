#!/usr/bin/env node
// Writes the part of Konzilo's script for a developer's computer, compose/konzilo-computer.sh, that
// it carries of the core: the major of Node versions.env pins, NODE_RELEASE's, which it checks the
// computer's against; the release it is of, package.json's version, which it records beside the
// launcher, so that a script of an older release never puts back an older launcher; and
// launcher_files(), which writes the launcher, each module of src/launcher/ as it is, a package.json
// that makes them modules, and the core's maintainers' public key, compose/image-signing-key.pub,
// into the folder it is given. The script is one file, which a person
// fetches and checks by its SHA-256 alone, so it carries them rather than reading them; a test
// holds that part to what this writes (tests/computer-script.test.js).
//
//   node scripts/computer-script.js           writes it
//   node scripts/computer-script.js --check   exits 1 where it differs

import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
export const SCRIPT = join(ROOT, 'compose', 'konzilo-computer.sh');
const BEGIN = '# >>> Written by scripts/computer-script.js';
const END = '# <<< Written by scripts/computer-script.js.';
const DELIMITER = 'KONZILO_FILE';

// The files the launcher is, by their names in its folder: each module of src/launcher/, and the
// public key it checks releases by.
export function launcherFiles(root = ROOT) {
  const folder = join(root, 'src', 'launcher');
  const files = { 'package.json': '{"type":"module"}\n' };
  for (const name of readdirSync(folder).filter((one) => one.endsWith('.js')).sort()) files[name] = readFileSync(join(folder, name), 'utf8');
  files['image-signing-key.pub'] = readFileSync(join(root, 'compose', 'image-signing-key.pub'), 'utf8');
  for (const [name, text] of Object.entries(files)) {
    if (text.split('\n').includes(DELIMITER)) throw new Error(`${name} holds a line ${DELIMITER}, which ends a file in the script`);
    if (!text.endsWith('\n')) throw new Error(`${name} does not end with a new line`);
  }
  return files;
}

// The release the tree at `root` is of, its package.json's version.
const releaseOf = (root) => JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;

// The major of Node versions.env pins, by scripts/versions.
function nodeMajor(root) {
  const read = spawnSync('sh', [join(root, 'scripts', 'versions'), 'NODE_RELEASE'], { encoding: 'utf8' });
  if (read.status !== 0) throw new Error(`scripts/versions: ${read.stderr.trim()}`);
  return read.stdout.trim().split('.')[0];
}

// The script `text` with the part this writes written anew from the tree at `root`.
export function written(text, root = ROOT) {
  const begin = text.indexOf(BEGIN);
  const end = text.indexOf(END);
  if (begin < 0 || end < begin) throw new Error(`the script holds no part between "${BEGIN}" and "${END}"`);
  const head = text.slice(begin, text.indexOf('\n', text.indexOf('\n', begin) + 1) + 1);
  const files = Object.entries(launcherFiles(root)).map(([name, body]) => `\tcat >"$1/${name}" <<'${DELIMITER}'\n${body}${DELIMITER}\n`).join('');
  const part = [
    head,
    '# The major of Node the release pins, versions.env\'s NODE_RELEASE, which the computer\'s is checked',
    '# against.',
    `NODE_MAJOR=${nodeMajor(root)}`,
    '',
    '# The release this script is of, package.json\'s version, which it records beside the launcher.',
    `RELEASE=${releaseOf(root)}`,
    '',
    '# Writes the launcher into the folder `$1`: src/launcher/, a package.json that makes its files',
    '# modules, and the core\'s maintainers\' public key, which it checks each release\'s files against.',
    'launcher_files() {',
    `${files}}`,
    '',
  ].join('\n');
  return `${text.slice(0, begin)}${part}${text.slice(end)}`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const text = readFileSync(SCRIPT, 'utf8');
  const made = written(text);
  if (process.argv[2] === '--check') {
    if (made !== text) {
      console.error('computer-script: compose/konzilo-computer.sh is not as src/launcher/, compose/image-signing-key.pub, versions.env and package.json write it: run node scripts/computer-script.js');
      process.exitCode = 1;
    }
  } else if (made !== text) {
    writeFileSync(SCRIPT, made);
    console.log('computer-script: wrote compose/konzilo-computer.sh');
  }
}
