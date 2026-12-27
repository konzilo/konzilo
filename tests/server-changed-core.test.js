// What the server test's stand-ins of the newer major change of this checkout's code
// (server/lib/changed-core.js): each change has the effect it is there for on the code as it stands,
// and is mounted in each service that runs it, and nowhere else.

import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parse } from 'yaml';

import { STEPS } from '../src/service/store.js';
import { changedFiles, CHANGES, mountChanged, REFUSED } from '../server/lib/changed-core.js';

const core = fileURLToPath(new URL('../', import.meta.url));
let folder;
before(() => {
  // The core with the changes of the release after in place, as its containers have it.
  folder = mkdtempSync(join(tmpdir(), `konzilo-changed-core-${process.pid}-`));
  for (const part of ['src', 'package.json']) cpSync(join(core, part), join(folder, part), { recursive: true });
  symlinkSync(join(core, 'node_modules'), join(folder, 'node_modules'));
  for (const { path, body } of changedFiles(core, CHANGES.after, '9.8.7')) writeFileSync(join(folder, path.replace(/^changed\//, '')), body);
});
after(() => rmSync(folder, { recursive: true, force: true }));
const changed = (path) => import(pathToFileURL(join(folder, path)).href);

test('takes the service\'s data one step further, which a store as it was takes', async () => {
  const store = await changed('src/service/store.js');
  assert.equal(store.STEPS.length, STEPS.length + 1);
  store.openStore(join(folder, 'service.sqlite')).close();
});

test('refuses the post of the one title, and no other', async () => {
  const { fieldsOf } = await changed('src/intake/post-file.js');
  const problems = (title) => fieldsOf({ type: { name: 'article', fields: [] }, fields: { title } }, {}).problems.map(({ field }) => field);
  assert.deepEqual([problems(REFUSED), problems('Another')], [['title'], []]);
});

// A release's code differs from the one before it by its number at the least, by which a site is built
// anew for it, and takes over what an update's trial made. The images are of one checkout.
test('gives each stand-in a number of its own, as its release has, by which its code is other than the one\'s before it', () => {
  const manifest = JSON.parse(readFileSync(join(core, 'package.json'), 'utf8'));
  for (const [role, changes] of Object.entries(CHANGES)) {
    const made = changedFiles(core, changes, '9.8.7').find(({ path }) => path === 'changed/package.json');
    assert.deepEqual(JSON.parse(made?.body ?? '{}'), { ...manifest, version: '9.8.7' }, role);
  }
  assert.notEqual(manifest.version, '9.8.7');
});

test('mounts each changed file in every service that runs it, read-only', () => {
  const text = readFileSync(join(core, 'compose/compose.yaml'), 'utf8');
  const mounted = (role) => {
    const services = parse(mountChanged(text, CHANGES[role]), { merge: true }).services;
    return Object.fromEntries(CHANGES[role].map(({ path }) => [path, Object.entries(services).filter(([, { volumes = [] }]) => volumes.includes(`\${KONZILO_CORE}/changed/${path}:/konzilo/${path}:ro`)).map(([name]) => name).sort()]));
  };
  const data = ['backup', 'collect', 'editors', 'trial-data', 'visitors'];
  const number = { 'package.json': ['builder', 'trial'] };
  assert.deepEqual(mounted('patch'), number);
  assert.deepEqual(mounted('major'), { ...number, 'src/service/store.js': data });
  assert.deepEqual(mounted('after'), { ...number, 'src/service/store.js': data, 'src/intake/post-file.js': ['builder', 'trial'] });
  assert.throws(() => mountChanged('services: {}\n', CHANGES.major), /no service that runs package\.json/);
});
