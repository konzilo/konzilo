// A candidate's five images, built once in a run and shared by each site that would build them
// alike (acceptance/lib/candidate-images.js, scripts/candidate-images.js): a site takes them under
// its own names only where its Compose files build all five from the same definitions, and builds
// its own otherwise; the gate keeps the images its reading built under names of its own.

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { candidateOf, sharedWith, takenFrom } from '../acceptance/lib/candidate-images.js';
import { candidateImages } from '../scripts/candidate-images.js';

// A site's Compose configuration, as `docker compose config --format json` gives it, for the site
// `name`, its builds from the core at `core`, with `change` made to its services.
const configOf = (name, { core = '/core', change = (services) => services } = {}) => {
  const builder = { context: core, dockerfile: 'compose/builder/Dockerfile', args: { NODE: '26.15.0', GO: '1.27.5' } };
  const service = { args: { NODE: '26.15.0' }, dockerfile: 'compose/service/Dockerfile', context: core };
  return {
    name,
    services: change({
      web: { image: `konzilo-web:${name}`, build: { context: core, dockerfile: 'compose/web/Dockerfile', args: { CADDY: '2.11.9' } } },
      builder: { image: `konzilo-builder:${name}`, build: builder },
      seed: { image: `konzilo-builder:${name}`, build: { ...builder } },
      editors: { image: `konzilo-service:${name}`, build: service },
      visitors: { image: `konzilo-service:${name}`, build: { ...service } },
      typesense: { image: `konzilo-typesense:${name}`, build: { context: core, dockerfile: 'compose/typesense/Dockerfile', args: { TYPESENSE: '30.2' } } },
      backup: { image: `konzilo-backup:${name}`, build: { context: core, dockerfile: 'compose/backup/Dockerfile' } },
      forgejo: { image: 'codeberg.org/forgejo/forgejo:17.0.3-rootless' },
    }),
  };
};

const IDS = { web: 'sha256:1', builder: 'sha256:2', service: 'sha256:3', typesense: 'sha256:4', backup: 'sha256:5' };

// A stand-in for Docker that answers for the probe site `probe`, keeping each tag it is asked for.
const dockerOf = (probe, { failing = null } = {}) => {
  const asked = [];
  const docker = (args) => {
    asked.push(args.join(' '));
    if (args[0] === 'compose') return JSON.stringify(configOf(probe));
    if (args[0] === 'image') return `${IDS[/^konzilo-(\w+):/.exec(args.at(-1))[1]]}\n`;
    if (args[0] === 'tag') return args[2] === failing ? null : '';
    return null;
  };
  return { docker, asked };
};

// The candidate the gate keeps from the probe site's images, as a file of a folder of the test's own.
const kept = (run) => {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-candidate-images-${process.pid}-`));
  try {
    return run(folder);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
};

test('keeps the probe site\'s five images under names of the gate\'s own, by their IDs, and names its file to the files', () => kept((folder) => {
  const { docker, asked } = dockerOf('gate-probe-1');
  const candidate = candidateImages({ folder, docker, name: 'candidate-7' });
  assert.deepEqual(candidate.env(), {}, 'nothing named before it is kept');
  assert.equal(candidate.keep({ directory: '/probe' }), true);
  // Read as each of the site's Compose commands runs, from its folder (src/site-compose.js).
  assert.equal(asked[0], 'compose --project-directory /probe config --format json');
  assert.deepEqual(asked.filter((one) => one.startsWith('tag ')), [
    'tag sha256:1 konzilo-web:candidate-7',
    'tag sha256:2 konzilo-builder:candidate-7',
    'tag sha256:3 konzilo-service:candidate-7',
    'tag sha256:4 konzilo-typesense:candidate-7',
    'tag sha256:5 konzilo-backup:candidate-7',
  ]);
  assert.deepEqual(candidate.tags(), ['konzilo-web:candidate-7', 'konzilo-builder:candidate-7', 'konzilo-service:candidate-7', 'konzilo-typesense:candidate-7', 'konzilo-backup:candidate-7']);
  const named = candidate.env();
  assert.deepEqual(Object.keys(named), ['KONZILO_CANDIDATE_IMAGES']);
  assert.deepEqual(JSON.parse(readFileSync(named.KONZILO_CANDIDATE_IMAGES, 'utf8')).images, IDS);
}));

test('names no file where a tag could not be made, and gives the tags it made to be removed', () => kept((folder) => {
  const { docker } = dockerOf('gate-probe-1', { failing: 'konzilo-service:candidate-7' });
  const candidate = candidateImages({ folder, docker, name: 'candidate-7' });
  assert.equal(candidate.keep({ directory: '/probe' }), false);
  assert.deepEqual(candidate.env(), {});
  assert.deepEqual(candidate.tags(), ['konzilo-web:candidate-7', 'konzilo-builder:candidate-7']);
}));

test('gives a site built alike each image under its own name', () => kept((folder) => {
  const candidate = candidateImages({ folder, docker: dockerOf('gate-probe-1').docker, name: 'candidate-7' });
  candidate.keep({ directory: '/probe' });
  assert.deepEqual(sharedWith(candidateOf(candidate.env()), configOf('accept-feeds-42')), [
    ['sha256:1', 'konzilo-web:accept-feeds-42'],
    ['sha256:2', 'konzilo-builder:accept-feeds-42'],
    ['sha256:3', 'konzilo-service:accept-feeds-42'],
    ['sha256:4', 'konzilo-typesense:accept-feeds-42'],
    ['sha256:5', 'konzilo-backup:accept-feeds-42'],
  ]);
}));

test('gives none to a site that builds any of the five otherwise, or from another core, and the site builds its own', () => kept((folder) => {
  const candidate = candidateImages({ folder, docker: dockerOf('gate-probe-1').docker, name: 'candidate-7' });
  candidate.keep({ directory: '/probe' });
  const given = candidateOf(candidate.env());
  const changed = (change) => sharedWith(given, configOf('accept-1', { change }));
  assert.equal(changed((services) => ({ ...services, web: { ...services.web, build: { ...services.web.build, args: { CADDY: '2.12.0' } } } })), null, 'an argument of its own');
  assert.equal(changed((services) => ({ ...services, seed: { ...services.seed, build: { ...services.seed.build, dockerfile: 'Dockerfile.seed' } } })), null, 'two services that build one image otherwise');
  assert.equal(changed(({ backup, ...services }) => services), null, 'one of the five built by no service');
  assert.equal(sharedWith(given, configOf('accept-1', { core: '/another-core' })), null, 'another core');
  assert.equal(sharedWith(null, configOf('accept-1')), null, 'no candidate named');
}));

test('reads no candidate where the run names none, or its file cannot be read', () => {
  assert.equal(candidateOf({}), null);
  assert.equal(candidateOf({ KONZILO_CANDIDATE_IMAGES: '/no/such/file.json' }), null);
});

test('takes each of the candidate\'s images under the site\'s own name, and none where the site builds otherwise', () => kept((folder) => {
  const candidate = candidateImages({ folder, docker: dockerOf('gate-probe-1').docker, name: 'candidate-7' });
  candidate.keep({ directory: '/probe' });
  const given = candidateOf(candidate.env());
  const tagged = [];
  const tag = (id, image) => {
    tagged.push(`${id} ${image}`);
    return true;
  };
  assert.equal(takenFrom(given, configOf('accept-coming-9'), { tag }), true);
  assert.deepEqual(tagged, [
    'sha256:1 konzilo-web:accept-coming-9',
    'sha256:2 konzilo-builder:accept-coming-9',
    'sha256:3 konzilo-service:accept-coming-9',
    'sha256:4 konzilo-typesense:accept-coming-9',
    'sha256:5 konzilo-backup:accept-coming-9',
  ]);
  tagged.length = 0;
  assert.equal(takenFrom(given, configOf('accept-1', { core: '/another-core' }), { tag }), false, 'built from another core');
  assert.equal(takenFrom(null, configOf('accept-1'), { tag }), false, 'no candidate named');
  assert.equal(takenFrom(given, null, { tag }), false, 'files Compose could not read');
  assert.deepEqual(tagged, [], 'and no name made for any of them');
  assert.equal(takenFrom(given, configOf('accept-2'), { tag: (id, image) => !image.startsWith('konzilo-service:') }), false, 'a name that could not be made');
}));
