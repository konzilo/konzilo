// What a developer does to a site's own files as they take a release of another major (ADR 0011): names
// the major in its package.json, and writes each import of the core's package anew where the site's code
// has it by the package's former name, as the release's refusal tells them to (src/former-name.js).

import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { formerImports } from '../../src/former-name.js';

// Names `major` in the package.json of the site in `folder`.
export function nameMajor(folder, major) {
  const file = join(folder, 'package.json');
  const manifest = JSON.parse(readFileSync(file, 'utf8'));
  writeFileSync(file, `${JSON.stringify({ ...manifest, engines: { ...manifest.engines, konzilo: major } }, null, 2)}\n`);
}

// Writes each import of the core's package by its former name in the site's own files in `folder` anew:
// each file written, { path: its SHA-256 }, none where no file has one.
export function writeImports(folder) {
  const written = {};
  for (const file of new Set(formerImports(folder).map((one) => one.file))) {
    const lines = readFileSync(join(folder, file), 'utf8').split('\n');
    for (const { line, former, now } of formerImports(folder).filter((one) => one.file === file)) lines[line - 1] = lines[line - 1].replace(former, now);
    const text = lines.join('\n');
    writeFileSync(join(folder, file), text);
    written[file] = createHash('sha256').update(text).digest('hex');
  }
  return written;
}
