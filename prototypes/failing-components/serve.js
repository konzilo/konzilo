#!/usr/bin/env node
// PROTOTYPE, throwaway: a failing component shown where it stands, in the structure field and in
// the preview. Three variants of the editor's side, switched by `?variant=`, on the real structure
// field, a site's real start page and the real body check. README.md says what it asks.
//
//   node prototypes/failing-components/serve.js [site folder]
//
// The site folder, a sibling `konzilo-demo` by default, gives the site description, the Swedish
// start page and its built pages, `dist/`, which stand in for the live preview: they are never
// drawn again, so the page shown is always the last one that went.

import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildEditor } from '../../scripts/build-editor.js';
import { cmsConfig } from '../../src/cms/config.js';
import { checkBody } from '../../src/format/body.js';
import { embedOf } from '../../src/format/embeds.js';
import { componentChecksOf } from '../../src/intake/component-checks.js';
import { reader } from '../../src/intake/reader.js';
import { wordsIn } from '../../src/refusals.js';
import { declaredNames, readSiteDescription, siteRules } from '../../src/site-description.js';

const here = fileURLToPath(new URL('./', import.meta.url));
const core = resolve(here, '../..');
const siteFolder = resolve(process.argv[2] ?? join(core, '../konzilo-demo'));
const EDITOR_PORT = 4310;
const PREVIEW_PORT = 4311;
const LANGUAGE = 'sv';
const START_PAGE = 'demo-content/start/sv-SE.page.md';
const PREVIEW_ADDRESS = '/sv/';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.ico': 'image/x-icon', '.pdf': 'application/pdf', '.xml': 'application/xml', '.txt': 'text/plain; charset=utf-8' };

const built = join(siteFolder, 'dist');
if (!existsSync(join(built, PREVIEW_ADDRESS, 'index.html'))) {
  console.error(`No built page at ${join(built, PREVIEW_ADDRESS)}: build the site in ${siteFolder} first.`);
  process.exit(2);
}

const site = readSiteDescription(join(siteFolder, 'site-description.json'));
const config = cmsConfig(site, { forgejo: 'http://localhost:1', repository: 'prototype/prototype', clientId: 'prototype', site: `http://localhost:${PREVIEW_PORT}`, language: LANGUAGE });
const body = readFileSync(join(siteFolder, START_PAGE), 'utf8').replace(/^---\n[\s\S]*?\n---\n/, '').trim();
const componentCheck = await componentChecksOf(site, siteFolder);
const hands = {
  reader,
  rules: siteRules(site),
  embedOf,
  adminHost: null,
  ...(componentCheck ? { components: componentCheck } : {}),
  elements: site.types.page.elements,
  declared: declaredNames(site),
  link: (id) => ({ href: `/${id}/` }),
  image: (address) => ({ src: address }),
};

// What the site refuses of a body, each with its block's path, its directive, its line and its
// reason, in the interface language where the core has the words, else as the site gave them.
function problemsOf(text) {
  return checkBody(text, hands).problems.map(({ path, name, line, reason }) => ({
    path,
    name,
    line,
    words: typeof reason === 'string' ? reason : wordsIn(LANGUAGE, reason),
    reason: typeof reason === 'string' ? null : reason,
  }));
}

const data = {
  body,
  language: LANGUAGE,
  components: config.konzilo.components,
  elements: site.types.page.elements,
  forms: Object.keys(site.forms ?? {}),
  preview: `http://localhost:${PREVIEW_PORT}${PREVIEW_ADDRESS}`,
};

const fileIn = (folder, asked) => {
  const path = normalize(decodeURIComponent(asked));
  for (const candidate of [path, join(path, 'index.html')]) {
    try {
      return { path: candidate, body: readFileSync(join(folder, candidate)) };
    } catch {
      // The next candidate.
    }
  }
  return null;
};

const folder = realpathSync(mkdtempSync(join(tmpdir(), 'konzilo-prototype-failing-components-')));
console.log('Building the prototype\'s page…');
await buildEditor(folder, { input: join(here, 'index.html'), onMissing: () => {} });

// What whoever tries the prototype says of it, each comment with the place it was made at, kept
// in a file beside the prototype for the one who built it to read.
const COMMENTS = join(here, 'comments.json');
const comments = () => (existsSync(COMMENTS) ? JSON.parse(readFileSync(COMMENTS, 'utf8')) : []);
const keep = (list) => {
  writeFileSync(COMMENTS, `${JSON.stringify(list, null, 2)}\n`);
  return list;
};

const editor = createServer((request, response) => {
  const { pathname, searchParams } = new URL(request.url, 'http://x');
  if (pathname === '/__comments') {
    const answer = (list) => response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(list));
    if (request.method === 'DELETE') {
      answer(keep(comments().filter((one) => one.id !== searchParams.get('id'))));
      return;
    }
    if (request.method !== 'POST') {
      answer(comments());
      return;
    }
    const chunks = [];
    request.on('data', (chunk) => chunks.push(chunk));
    request.on('end', () => {
      const sent = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      const list = comments();
      const at = list.findIndex((one) => one.id === sent.id);
      if (at === -1) list.push({ ...sent, number: Math.max(0, ...list.map((one) => one.number)) + 1 });
      else list[at] = { ...list[at], comment: sent.comment, changed: sent.changed };
      answer(keep(list));
    });
    return;
  }
  if (pathname === '/__data') {
    response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));
    return;
  }
  if (pathname === '/__check' && request.method === 'POST') {
    const chunks = [];
    request.on('data', (chunk) => chunks.push(chunk));
    request.on('end', () => {
      let answer;
      try {
        answer = { problems: problemsOf(Buffer.concat(chunks).toString('utf8')) };
      } catch (error) {
        answer = { problems: [], failed: error.message };
      }
      response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(answer));
    });
    return;
  }
  const found = fileIn(folder, pathname);
  if (!found) {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, { 'Content-Type': TYPES[extname(found.path)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' }).end(found.body);
});

// The built site, each page with the prototype's script, as the preview's gate puts its own into
// every page it serves.
const preview = createServer((request, response) => {
  const { pathname } = new URL(request.url, 'http://x');
  if (pathname === '/__prototype/overlay.js') {
    response.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' }).end(readFileSync(join(here, 'overlay.js')));
    return;
  }
  const found = fileIn(built, pathname);
  if (!found) {
    response.writeHead(404).end();
    return;
  }
  const type = TYPES[extname(found.path)] ?? 'application/octet-stream';
  const page = type.startsWith('text/html') ? found.body.toString('utf8').replace('</body>', '<script src="/__prototype/overlay.js"></script></body>') : found.body;
  response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' }).end(page);
});

editor.listen(EDITOR_PORT, '127.0.0.1');
preview.listen(PREVIEW_PORT, '127.0.0.1');
console.log(`The prototype: http://localhost:${EDITOR_PORT}/?variant=A   (also B and C; Ctrl+C stops it)`);

process.on('SIGINT', () => {
  rmSync(folder, { recursive: true, force: true });
  process.exit(0);
});
process.on('SIGTERM', () => {
  rmSync(folder, { recursive: true, force: true });
  process.exit(0);
});
