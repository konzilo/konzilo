// What a release changes on purpose of a site's source as a raise takes it (ADR 0014): the core's own
// migration steps (ADR 0091), which its builder runs at every build and saves as the account of the
// steps, run here over the files as the site held them before the raise. A raise so tells what the
// release brings forward from what it loses, with no list to keep: a file that then holds anything
// but what the steps make of it was lost, and so was one they were to change and did not.

import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { coreSteps } from '../../src/migrations/core-steps.js';
import { readSiteDescription } from '../../src/site-description.js';
import { forgejo } from './answers.js';

// The originals, in Git LFS, which no step is given.
const ORIGINALS = ['media/', 'documents/'];
const BLOBS_AT_ONCE = 50;

// The ID Git gives a file that holds `text`.
const idOf = (text) => createHash('sha1').update(`blob ${Buffer.byteLength(text)}\0`).update(text).digest('hex');

// What the steps make of the files `source`, { path: ID }, as raise/lib/held.js reads them, asked of the
// site with `credential`: { path: ID } of each they change, of a site in the built-in templates'
// language, as every site of a raise is.
export async function broughtForward(site, credential, source) {
  const paths = Object.keys(source).filter((path) => !ORIGINALS.some((folder) => path.startsWith(folder)));
  const ids = [...new Set(paths.map((path) => source[path]))];
  const texts = new Map();
  for (let at = 0; at < ids.length; at += BLOBS_AT_ONCE) {
    const blobs = await forgejo(site, `/git/blobs?shas=${ids.slice(at, at + BLOBS_AT_ONCE).join(',')}`, { credential });
    for (const { sha, content } of blobs) texts.set(sha, Buffer.from(content, 'base64').toString('utf8'));
  }
  const files = paths.map((path) => ({ path, text: texts.get(source[path]) }));
  const { changed } = coreSteps(files, readSiteDescription(fileURLToPath(new URL('../../site-template/files/site-description.json', import.meta.url))));
  return Object.fromEntries(changed.map(({ path, text }) => [path, idOf(text)]));
}
