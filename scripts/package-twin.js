// The twin of a release's package (ADR 0011): the package `npm pack` made, under the name it had
// before, `@kntnt/konzilo`, in its manifest and in its file's name, and otherwise the same to the
// byte. A launcher that knows the former name alone sees a release only where it carries a package of
// that name. Nothing tells when the last such launcher has been renewed, which only running the line
// that installs a site again does, so every release below 1.0.0 carries one. It is made of the
// package itself, so that what was proved of the one holds for the other, by scripts/images.js as it
// signs a release's files, and is the same bytes on every machine with the same build of Node.

import { readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';

import { FORMER, PACKAGE, packageFile } from '../src/launcher/release-package.js';

const BLOCK = 512;
const MANIFEST = 'package/package.json';
const padded = (size) => Math.ceil(size / BLOCK) * BLOCK;

// Where the tar `bytes` holds the package's manifest: { header, body, size }, two offsets and the
// body's length; or null.
function manifestIn(bytes) {
  for (let at = 0; at + BLOCK <= bytes.length && bytes[at] !== 0;) {
    const text = (from, length) => bytes.toString('latin1', at + from, at + from + length).replace(/\0.*$/s, '');
    const size = Number.parseInt(text(124, 12).trim() || '0', 8);
    if (text(0, 100) === MANIFEST && ['0', ''].includes(text(156, 1))) return { header: at, body: at + BLOCK, size };
    at += BLOCK + padded(size);
  }
  return null;
}

// The tar header `header` for a body of `size` bytes, its sum reckoned again.
function resized(header, size) {
  const made = Buffer.from(header);
  made.write(`${size.toString(8).padStart(11, '0')}\0`, 124, 12, 'latin1');
  made.fill(0x20, 148, 156);
  const sum = made.reduce((total, byte) => total + byte, 0);
  made.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 8, 'latin1');
  return made;
}

// Makes the twin of the package in `file` beside it: its path, or null from 1.0.0 on.
export function makeTwin(file) {
  const bytes = gunzipSync(readFileSync(file));
  const at = manifestIn(bytes);
  const text = at ? bytes.toString('utf8', at.body, at.body + at.size) : '{}';
  const manifest = JSON.parse(text);
  if (manifest.name !== PACKAGE) throw new Error(`${basename(file)} is no package of ${PACKAGE}`);
  if (Number(manifest.version.split('.')[0]) >= 1) return null;
  const named = text.replace(/("name":\s*)"[^"]*"/, (_, key) => `${key}${JSON.stringify(FORMER)}`);
  if (JSON.stringify(JSON.parse(named)) !== JSON.stringify({ ...manifest, name: FORMER })) throw new Error(`the manifest in ${basename(file)} does not begin with the package's name`);
  const body = Buffer.from(named);
  const twin = gzipSync(Buffer.concat([
    bytes.subarray(0, at.header),
    resized(bytes.subarray(at.header, at.body), body.length),
    body,
    Buffer.alloc(padded(body.length) - body.length),
    bytes.subarray(at.body + padded(at.size)),
  ]), { level: 9 });
  // The system that packed it, unknown, as npm writes it, whichever this one is.
  twin[9] = 255;
  const made = join(dirname(file), packageFile(FORMER, manifest.version));
  writeFileSync(made, twin);
  return made;
}
