// What a run made, removed by its names and looked for again (scripts/teardown.js, ADR 0014): a
// site's Compose project, its images and its folder, and the gate's container and clones. A
// stand-in Docker answers here, holding what a machine would, two projects among it.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

import { removeByName } from '../scripts/teardown.js';

const made = [];
after(() => {
  for (const folder of made) rmSync(folder, { recursive: true, force: true });
});
const folderOf = () => {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-teardown-${process.pid}-`));
  made.push(folder);
  writeFileSync(join(folder, 'compose.yaml'), 'services: {}\n');
  return folder;
};

// A Docker that holds the containers, volumes and networks of each project in `projects`, by name,
// each project's images, `konzilo-web:<name>` and `konzilo-builder:<name>`, and the containers of
// no project in `containers`, and `untagged`, each { id, project }, an image a build by the project
// made that no name holds any more; it removes what it is asked to by name, but what `refuses`
// names, and answers nothing else, a prune least of all. `asked` lists what it was asked.
const dockerOf = ({ projects = [], containers = [], refuses = [], untagged = [] } = {}) => {
  const held = {
    containers: [...projects.flatMap((project) => [`${project}-web-1`, `${project}-builder-1`].map((name) => ({ id: `id-${name}`, name, project }))), ...containers.map((name) => ({ id: `id-${name}`, name, project: null }))],
    volumes: projects.flatMap((project) => [`${project}_site-data`].map((name) => ({ name, project }))),
    networks: projects.map((project) => ({ id: `id-${project}_default`, name: `${project}_default`, project })),
    images: projects.flatMap((project) => [`konzilo-web:${project}`, `konzilo-builder:${project}`]),
    ...(untagged.length > 0 ? { untagged } : {}),
  };
  const asked = [];
  const answer = (stdout = '', status = 0) => ({ status, stdout, stderr: status === 0 ? '' : 'refused\n' });
  const removing = (kind, which, by) => {
    const refused = which.filter((one) => refuses.includes(one));
    held[kind] = held[kind].filter((item) => !which.includes(by(item)) || refuses.includes(by(item)));
    return answer('', refused.length > 0 ? 1 : 0);
  };
  const labelled = (args) => /^label=com\.docker\.compose\.project=(.+)$/.exec(args[args.indexOf('--filter') + 1])?.[1];
  const docker = (args, { cwd } = {}) => {
    asked.push(args);
    const line = args.join(' ');
    // As every Compose command of a site runs, from its folder (src/site-compose.js).
    if (line.startsWith(`compose --project-directory ${cwd} down --volumes --remove-orphans`)) {
      const project = cwd.split('/').at(-1);
      for (const kind of ['containers', 'volumes', 'networks']) held[kind] = held[kind].filter((item) => item.project !== project || refuses.includes(item.name));
      return answer();
    }
    if (args[0] === 'rm' && args[1] === '--force') return removing('containers', args.slice(3), (item) => item.name);
    if (args[0] === 'container' && args[1] === 'rm') return removing('containers', args.slice(4), (item) => item.id);
    if (args[0] === 'image' && args[1] === 'rm') {
      if (held.untagged) removing('untagged', args.slice(2), (item) => item.id);
      return removing('images', args.slice(2), (item) => item);
    }
    if (args[0] === 'volume' && args[1] === 'rm') return removing('volumes', args.slice(3), (item) => item.name);
    if (args[0] === 'network' && args[1] === 'rm') return removing('networks', args.slice(2), (item) => item.id);
    if (args[0] === 'ps') {
      const name = /^name=\^(.+)\$$/.exec(args[args.indexOf('--filter') + 1])?.[1];
      const project = labelled(args);
      return answer(held.containers.filter((item) => (project ? item.project === project : item.name === name)).map((item) => `${item.id} ${item.name}\n`).join(''));
    }
    if (args[0] === 'volume' && args[1] === 'ls') return answer(held.volumes.filter((item) => item.project === labelled(args)).map((item) => `${item.name}\n`).join(''));
    if (args[0] === 'network' && args[1] === 'ls') return answer(held.networks.filter((item) => item.project === labelled(args)).map((item) => `${item.id} ${item.name}\n`).join(''));
    if (args[0] === 'image' && args[1] === 'ls' && args.includes('dangling=true')) return answer(held.untagged.filter((item) => item.project === labelled(args)).map((item) => `${item.id}\n`).join(''));
    if (args[0] === 'image' && args[1] === 'ls') {
      const asked = args.flatMap((arg, at) => (args[at - 1] === '--filter' ? [arg.replace(/^reference=/, '')] : []));
      return answer(held.images.filter((image) => asked.includes(image)).map((image) => `${image}\n`).join(''));
    }
    throw new Error(`a stand-in Docker does not answer: docker ${line}`);
  };
  return { docker, held, asked };
};

test('a site\'s removal takes its Compose project, its images and its folder by name, and says nothing where nothing is left', () => {
  const folder = folderOf();
  const directory = join(folder, 'accept-1');
  mkdirSync(directory);
  const { docker, held } = dockerOf({ projects: ['accept-1'] });
  const said = [];
  const left = removeByName({ project: { name: 'accept-1', directory }, images: ['konzilo-web:accept-1', 'konzilo-builder:accept-1'], folders: [folder] }, { docker, say: (line) => said.push(line) });
  assert.deepEqual(left, []);
  assert.deepEqual(said, []);
  assert.deepEqual(held, { containers: [], volumes: [], networks: [], images: [] });
  assert.equal(existsSync(folder), false);
});

test('a Compose project of another name, its images and the containers of none are still there after a site\'s removal, and nothing is pruned', () => {
  const folder = folderOf();
  const directory = join(folder, 'accept-1');
  mkdirSync(directory);
  const { docker, held, asked } = dockerOf({ projects: ['accept-1', 'demo'], containers: ['registry'] });
  removeByName({ project: { name: 'accept-1', directory }, images: ['konzilo-web:accept-1', 'konzilo-builder:accept-1'], folders: [folder] }, { docker, say: () => {} });
  assert.deepEqual(held.containers.map((item) => item.name), ['demo-web-1', 'demo-builder-1', 'registry']);
  assert.deepEqual(held.volumes.map((item) => item.name), ['demo_site-data']);
  assert.deepEqual(held.networks.map((item) => item.name), ['demo_default']);
  assert.deepEqual(held.images, ['konzilo-web:demo', 'konzilo-builder:demo']);
  assert.ok(asked.every((args) => !args.includes('prune')), JSON.stringify(asked));
});

test('what the first removal left is removed again by name, and what still remains is named', () => {
  const folder = folderOf();
  const directory = join(folder, 'accept-1');
  mkdirSync(directory);
  const { docker, held } = dockerOf({ projects: ['accept-1'], refuses: ['accept-1_site-data', 'konzilo-builder:accept-1'] });
  const said = [];
  const left = removeByName({ project: { name: 'accept-1', directory }, images: ['konzilo-web:accept-1', 'konzilo-builder:accept-1'], folders: [folder] }, { docker, say: (line) => said.push(line) });
  assert.deepEqual(left, ['volume accept-1_site-data', 'image konzilo-builder:accept-1']);
  assert.deepEqual(said, ['accept-1 left behind what could not be removed: volume accept-1_site-data, image konzilo-builder:accept-1']);
  assert.deepEqual(held.containers, []);
});

test('takes the images its projects\' builds left without a name, by the project each was built by, and no other', () => {
  const folder = folderOf();
  const directory = join(folder, 'accept-1');
  mkdirSync(directory);
  const untagged = [['a', 'accept-1'], ['b', 'accept-1-b'], ['c', 'accept-12'], ['d', 'demo'], ['e', 'accept-1-b']].map(([id, project]) => ({ id, project }));
  const { docker, held } = dockerOf({ projects: ['accept-1'], untagged, refuses: ['e'] });
  const said = [];
  const left = removeByName({ project: { name: 'accept-1', directory }, untagged: ['accept-1', 'accept-1-b'], folders: [folder] }, { docker, say: (line) => said.push(line) });
  assert.deepEqual(held.untagged.map(({ id }) => id), ['c', 'd', 'e']);
  assert.deepEqual(left, ['image e, which a build by accept-1-b left without a name']);
  assert.deepEqual(said, ['accept-1 left behind what could not be removed: image e, which a build by accept-1-b left without a name']);
});

test('the gate\'s removal takes its container and its folder by name, and names a container it could not remove', () => {
  const folder = folderOf();
  const { docker, held } = dockerOf({ containers: ['konzilo-gate-1', 'konzilo-gate-2'], refuses: ['konzilo-gate-1'] });
  const said = [];
  const left = removeByName({ containers: ['konzilo-gate-1'], folders: [folder] }, { docker, say: (line) => said.push(line) });
  assert.deepEqual(left, ['container konzilo-gate-1']);
  assert.deepEqual(said, ['the run left behind what could not be removed: container konzilo-gate-1']);
  assert.deepEqual(held.containers.map((item) => item.name), ['konzilo-gate-1', 'konzilo-gate-2']);
  assert.equal(existsSync(folder), false);
});

test('a removal that cannot look for what is left says so', () => {
  const folder = folderOf();
  const directory = join(folder, 'accept-1');
  mkdirSync(directory);
  const docker = (args) => (args[0] === 'compose' || args[1] === 'rm' ? { status: 0, stdout: '', stderr: '' } : { status: 1, stdout: '', stderr: 'Cannot connect to the Docker daemon\n' });
  const said = [];
  const left = removeByName({ project: { name: 'accept-1', directory }, images: ['konzilo-web:accept-1'], folders: [folder] }, { docker, say: (line) => said.push(line) });
  const failed = (command) => `docker ${command} failed: Cannot connect to the Docker daemon`;
  const commands = ['ps -a --filter label=com.docker.compose.project=accept-1', 'volume ls --filter label=com.docker.compose.project=accept-1', 'network ls --filter label=com.docker.compose.project=accept-1', 'image ls --filter reference=konzilo-web:accept-1'];
  assert.deepEqual(left, commands.map((command) => `unchecked: ${failed(command)}`));
  assert.deepEqual(said, [`what accept-1 left could not be looked for: ${commands.map(failed).join('; ')}`]);
});
