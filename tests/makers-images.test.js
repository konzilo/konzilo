// The newest patch of each image the core takes as its makers build it, as scripts/makers-images.js
// asks each maker's registry for it before a release (ADR 0012), against a registry that stands in
// here: signed out, by the token it gives anyone, a page of tags at a time.

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';

import { parse } from 'yaml';

import { imagesOf, toolImage } from '../scripts/images.js';
import { dockerLines } from '../scripts/reach-recorder.js';
import { askMakers, makersImages } from '../scripts/makers-images.js';
import { pinsNow } from '../scripts/pins.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const digest = (letter) => `sha256:${letter.repeat(64)}`;

// What the registry holds, each repository's tags, tag to digest, and what it was asked.
const held = {
  'library/node': { '26.15.0-bookworm-slim': digest('a'), '26.15.1-bookworm-slim': digest('b'), '26.15.1': digest('c'), '26.15.2-alpine': digest('d'), '26.15-bookworm-slim': digest('b'), '26.9.7-bookworm-slim': digest('e'), '27.0.1-bookworm-slim': digest('f') },
  'forgejo/forgejo': { '17.0.4-rootless': digest('a'), '17.0.10-rootless': digest('b'), '17.0.9-rootless': digest('c'), '17.1.2-rootless': digest('d'), '17.0.11-rc1-rootless': digest('e') },
  'axllent/mailpit': { 'v1.35.1': digest('9'), 'v1.35': digest('9'), latest: digest('9') },
  'typesense/typesense': { 30.2: digest('a'), '30.3': digest('b'), '30.3.rc1': digest('c'), 31.0: digest('d') },
  'gone/from': { '1.0.9': digest('a') },
};
const asked = [];
let server;
let registry;

before(async () => {
  server = createServer((request, response) => {
    const url = new URL(request.url, registry && `http://${registry}`);
    asked.push(`${request.method} ${url.pathname}`);
    if (url.pathname === '/token') return response.end(JSON.stringify({ token: `for ${url.searchParams.get('scope')}` }));
    const [, repository, kind, name] = /^\/v2\/(.+)\/(tags|manifests)\/(.+)$/.exec(url.pathname) ?? [];
    if (repository === 'refused/one') return response.writeHead(503).end();
    const scope = `repository:${repository}:pull`;
    if (request.headers.authorization !== `Bearer for ${scope}`) return response.writeHead(401, { 'www-authenticate': `Bearer realm="http://${registry}/token",service="stand-in",scope="${scope}"` }).end();
    const tags = held[repository];
    if (!tags) return response.writeHead(404).end();
    if (kind === 'manifests') return tags[name] && /image\.index/.test(request.headers.accept) ? response.writeHead(200, { 'docker-content-digest': tags[name] }).end() : response.writeHead(404).end();
    // Two tags a page, the next by the link the answer names, with one after the last, and empty.
    const names = Object.keys(tags).sort();
    const from = url.searchParams.has('last') ? names.indexOf(url.searchParams.get('last')) + 1 : 0;
    const page = names.slice(from, from + 2);
    const more = page.length === 0 || from < names.length ? { link: `</v2/${repository}/tags/list?last=${encodeURIComponent(page.at(-1) ?? names.at(-1))}&n=2>; rel="next"` } : {};
    return response.writeHead(200, more).end(JSON.stringify({ name: repository, tags: page }));
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  registry = `127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const image = (name, repository, version, pinned, { before: start = '', after: end = '' } = {}) => ({ name, pins: [name.toUpperCase(), `${name.toUpperCase()}_DIGEST`], repository: `${registry}/${repository}`, tag: [start, end], version, digest: pinned });

test("names a pin a patch behind its line, with the newest one's version and digest", async () => {
  const { behind, unknown, text } = await askMakers([
    image('Node', 'library/node', '26.15.0', digest('a'), { after: '-bookworm-slim' }),
    image('Forgejo', 'forgejo/forgejo', '17.0.4', digest('a'), { after: '-rootless' }),
    image('Typesense', 'typesense/typesense', '30.2', digest('a')),
  ]);
  assert.deepEqual(behind, [
    { name: 'Node', from: '26.15.0', version: '26.15.1', digest: digest('b') },
    // By number, 17.0.10 after 17.0.9, and never one its makers only try out.
    { name: 'Forgejo', from: '17.0.4', version: '17.0.10', digest: digest('b') },
    { name: 'Typesense', from: '30.2', version: '30.3', digest: digest('b') },
  ]);
  assert.deepEqual(unknown, []);
  assert.match(text, new RegExp(`Node 26\\.15\\.0: 26\\.15\\.1 is out, ${digest('b')}, for NODE and NODE_DIGEST in versions\\.env`));
  // A later line of the same major is told beside, since a maker may mend the last one alone.
  assert.match(text, /Forgejo 17\.0\.4: 17\.0\.10 is out, .*; the last of its major is 17\.1\.2/);
  assert.doesNotMatch(text, /27\.0\.1|31\.0/);
  // Asked by HEAD, which a registry counts as no pull.
  assert.ok(asked.some((line) => line === 'HEAD /v2/library/node/manifests/26.15.1-bookworm-slim'), asked.join('\n'));
  assert.ok(!asked.some((line) => /^GET .*manifests/.test(line)));
});

test('names a pin at the newest patch as that, and one its makers have built anew since by its new digest', async () => {
  const { behind, unknown, text } = await askMakers([
    image('Node', 'library/node', '26.15.1', digest('b'), { after: '-bookworm-slim' }),
    image('Mailpit', 'axllent/mailpit', 'v1.35.1', digest('8')),
  ]);
  assert.deepEqual(behind, [{ name: 'Mailpit', from: 'v1.35.1', version: 'v1.35.1', digest: digest('9') }]);
  assert.deepEqual(unknown, []);
  assert.match(text, /Node 26\.15\.1: the newest patch of its line\n/);
  assert.match(text, new RegExp(`Mailpit v1\\.35\\.1: built anew since by its makers, ${digest('9')}, for MAILPIT_DIGEST in versions\\.env`));
});

test('says of which image it cannot tell, and why, and tells of the rest', async () => {
  const { behind, unknown, text } = await askMakers([
    image('Refused', 'refused/one', '1.0.0', digest('a')),
    image('Missing', 'not/there', '1.0.0', digest('a')),
    image('Withdrawn', 'gone/from', '1.0.0', digest('a')),
    image('Node', 'library/node', '26.15.0', digest('a'), { after: '-bookworm-slim' }),
  ], { pause: 0 });
  assert.deepEqual(unknown.map(({ name }) => name), ['Refused', 'Missing', 'Withdrawn']);
  assert.deepEqual(behind.map(({ name }) => name), ['Node']);
  assert.match(text, /Refused 1\.0\.0: cannot tell: .*answered 503/);
  assert.match(text, /Missing 1\.0\.0: cannot tell: .*answered 404/);
  // A list without the pinned version is no list to read the newest from.
  assert.match(text, /Withdrawn 1\.0\.0: cannot tell: .*lists no 1\.0\.0/);
  // Asked again before it gives up, since a name or a registry fails now and then.
  assert.equal(asked.filter((line) => line === 'GET /v2/refused/one/tags/list').length, 3);
});

test("asks after every image versions.env pins by its digest, by the tag that the core's files name it by", async () => {
  const pins = pinsNow();
  const images = makersImages(pins);
  assert.deepEqual(images.map(({ pins: [, key] }) => key).sort(), Object.keys(pins).filter((key) => key.endsWith('_DIGEST')).sort());
  for (const { name, version, digest: pinned, repository } of images) {
    assert.match(version ?? '', /^v?\d+(\.\d+)+$/, name);
    assert.match(pinned ?? '', /^sha256:[0-9a-f]{64}$/, name);
    assert.match(repository, /^[a-z0-9.-]+\.[a-z]+\/[a-z0-9/-]+$/, name);
  }

  // As the core's Dockerfiles and its Compose file name them, Docker Hub's in full.
  const known = new Set(images.map(({ repository, tag: [start, end], version, digest: pinned }) => `${repository}:${start}${version}${end}@${pinned}`));
  const full = (reference) => (/^[^/]+\.[^/]+\//.test(reference) ? reference : `docker.io/${reference.includes('/') ? '' : 'library/'}${reference}`);
  const compose = read('compose/compose.yaml');
  const named = [...imagesOf(compose, pins).flatMap(({ dockerfile, args }) => [...read(dockerfile).matchAll(/^FROM (?:--platform=\S+ )?(\S+@sha256:\S+)/gm)].map(([, reference]) => reference.replace(/\$\{(\w+)\}/g, (_, key) => args[key]))),
    ...Object.values(parse(compose, { merge: true }).services).map(({ image: one }) => one).filter((one) => /@sha256:/.test(one ?? '')).map((one) => one.replace(/\$\{(\w+)\}/g, (_, key) => pins[key]))];
  assert.ok(named.length >= 10, named.join('\n'));
  // And as the release's own tools are run.
  named.push(...['cosign', 'syft', 'grype', 'registry'].map((name) => toolImage(name)));
  for (const reference of named) assert.ok(known.has(full(reference)), reference);
});

// Which of them hold no Node, and so run none of the core's code, the recorder of a run's reach
// knows by their names (ADR 0103).
test('an image taken as its maker builds it is known to the record of what a run reaches', () => {
  const pins = pinsNow();
  const lines = (name) => {
    const { repository, tag, version, digest } = makersImages(pins).find((one) => one.name === name);
    return dockerLines(['run', '--volume', 'site:/site', `${repository}:${tag.join(version)}@${digest}`], {}, { roots: ['/clone'], cwd: '/clone' });
  };
  for (const { name } of makersImages(pins)) {
    if (['Node', 'Go', 'Playwright'].includes(name)) assert.match(lines(name)[0], /^u docker run/, name);
    else assert.deepEqual(lines(name), [], name);
  }
});
