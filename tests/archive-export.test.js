// `konzilo export` (ADR 0006, ADR 0099), with the project's collection of the parts stood in for:
// an archive whose parts came back without one it cannot be without is refused, as one whose
// collection was stopped before its end would leave out, and nothing is written.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Readable } from 'node:stream';
import { after, test } from 'node:test';

import { ExportRefusal, exportSite } from '../src/archive/export.js';
import { folderTar } from '../src/archive/files.js';

const folder = mkdtempSync(join(tmpdir(), 'konzilo-archive-export-'));
after(() => rmSync(folder, { recursive: true, force: true }));

const git = (cwd, ...args) => execFileSync('git', args, { cwd, env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 'A', GIT_AUTHOR_EMAIL: 'a@example.com', GIT_COMMITTER_NAME: 'A', GIT_COMMITTER_EMAIL: 'a@example.com' } });
const site = join(folder, 'acme');
mkdirSync(site);
git(site, 'init', '-q', '-b', 'main');
writeFileSync(join(site, 'site-description.json'), '{}\n');
git(site, 'add', '.');
git(site, 'commit', '-q', '-m', 'The site');

// The parts the collection hands back, each path with its text.
function partsFolder(parts) {
  const into = mkdtempSync(join(folder, 'parts-'));
  for (const [path, text] of Object.entries(parts)) {
    mkdirSync(join(into, path, '..'), { recursive: true });
    writeFileSync(join(into, path), text);
  }
  return into;
}

// Docker, its collection a child that writes the tar of `parts` and ends with `status`.
function dockerHanding(parts, status = 0) {
  return {
    project: () => ({ site: 'acme', forgejo: '17.0.3', hosts: ['localhost'] }),
    collect() {
      const child = new EventEmitter();
      child.stdin = new PassThrough();
      child.stderr = new PassThrough();
      // It ends once it has written the whole tar, as a program does.
      child.stdout = Readable.from((async function* written() {
        yield* folderTar(partsFolder(parts));
        setImmediate(() => {
          child.stderr.end();
          child.emit('close', status);
        });
      })());
      return child;
    },
  };
}

const WHOLE = { 'site.bundle': 'bundle', 'forgejo/forgejo.db': 'db', 'service/service.sqlite': 'db', 'state/instance-token': 'token', 'release/pages/index.html': '<!doctype html>' };

test('refuses an archive whose parts lack one it cannot be without, and writes nothing', async () => {
  const target = mkdtempSync(join(folder, 'target-'));
  const { 'service/service.sqlite': left, ...without } = WHOLE;
  assert.ok(left);
  await assert.rejects(exportSite({ folder: site, file: target, holds: ['site', 'release'], kind: 'whole', docker: dockerHanding(without) }), (error) => error instanceof ExportRefusal && /without service\/service\.sqlite/.test(error.message));
  assert.deepEqual(readdirSync(target), []);
});

test('refuses an archive whose collection was stopped, whatever it handed back', async () => {
  const target = mkdtempSync(join(folder, 'target-'));
  await assert.rejects(exportSite({ folder: site, file: target, holds: ['site', 'release'], kind: 'whole', docker: dockerHanding(WHOLE, 143) }), /Collecting the site's parts failed \(143\)/);
  assert.deepEqual(readdirSync(target), []);
});
