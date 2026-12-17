// The release's images (ADR 0005, ADR 0011), as scripts/images.js reads and writes them: which
// images the core's Compose file builds, one per role, from which Dockerfile and with which of
// versions.env's pins; the release's Compose files, the core's with each of those images by its
// digest and nothing a checkout of the core holds but what the release carries beside them; and
// the scan's verdict, which stops the release on a known vulnerability rated critical or high for
// which a fix is available, unless the core's maintainers have let that one through, for a time and
// a reason. Building, listing, scanning and signing for real is the server test's
// (server/site.test.js), which runs a site from the images it releases to a registry of its own.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { parse } from 'yaml';

import { coreImagesIn, imagesOf, releaseCompose, releaseFiles, verdict, versionsOf } from '../scripts/images.js';

const read = (path) => readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)), 'utf8');
const versions = versionsOf(read('versions.env'));
const OVERRIDE = [{ tag: '!override', collection: 'seq', resolve: (seq) => seq }];

test('builds an image per role, each from its Dockerfile with the pins versions.env gives it', () => {
  const images = imagesOf(read('compose/compose.yaml'), versions);
  assert.deepEqual(images.map(({ name }) => name), ['konzilo-web', 'konzilo-builder', 'konzilo-typesense', 'konzilo-service', 'konzilo-backup']);
  const byName = Object.fromEntries(images.map((image) => [image.name, image]));
  assert.equal(byName['konzilo-service'].dockerfile, 'compose/service/Dockerfile');
  assert.deepEqual(byName['konzilo-service'].services, ['editors', 'visitors']);
  assert.deepEqual(byName['konzilo-builder'].services, ['seed', 'builder', 'preview', 'sources', 'purge', 'accounts', 'code']);
  // Caddy and Git LFS are built from their makers' tagged source by the pinned Go.
  assert.deepEqual(byName['konzilo-web'].args, { NODE: versions.NODE_RELEASE, NODE_DIGEST: versions.NODE_DIGEST, GO: versions.GO, GO_DIGEST: versions.GO_DIGEST, CADDY: versions.CADDY, CADDY_DIGEST: versions.CADDY_DIGEST });
  assert.deepEqual(byName['konzilo-typesense'].args, { TYPESENSE: versions.TYPESENSE, TYPESENSE_DIGEST: versions.TYPESENSE_DIGEST });
  assert.deepEqual(byName['konzilo-builder'].args, { NODE: versions.NODE_RELEASE, NODE_DIGEST: versions.NODE_DIGEST, GO: versions.GO, GO_DIGEST: versions.GO_DIGEST, GIT_LFS: versions.GIT_LFS });
  assert.deepEqual(byName['konzilo-backup'].services, ['backup']);
  assert.deepEqual(byName['konzilo-backup'].args, { NODE: versions.NODE_RELEASE, NODE_DIGEST: versions.NODE_DIGEST, RESTIC: versions.RESTIC, RESTIC_DIGEST: versions.RESTIC_DIGEST, RCLONE: versions.RCLONE, RCLONE_DIGEST: versions.RCLONE_DIGEST });
  for (const { name, args } of images) for (const [key, value] of Object.entries(args)) assert.doesNotMatch(value, /\$/, `${name} ${key}`);
});

const DIGEST = (letter) => `sha256:${letter.repeat(64)}`;
const references = {
  'konzilo-web': `ghcr.io/konzilo/konzilo-web:1.2.3@${DIGEST('a')}`,
  'konzilo-builder': `ghcr.io/konzilo/konzilo-builder:1.2.3@${DIGEST('b')}`,
  'konzilo-service': `ghcr.io/konzilo/konzilo-service:1.2.3@${DIGEST('c')}`,
  'konzilo-typesense': `ghcr.io/konzilo/konzilo-typesense:1.2.3@${DIGEST('d')}`,
  'konzilo-backup': `ghcr.io/konzilo/konzilo-backup:1.2.3@${DIGEST('e')}`,
};

test('names each image of the release\'s Compose file by its digest, and builds none', () => {
  const { compose, server } = releaseCompose({ compose: read('compose/compose.yaml'), server: read('compose/server.yaml'), references, version: '1.2.3' });
  const services = parse(compose, { merge: true }).services;
  assert.equal(services.visitors.image, references['konzilo-service']);
  assert.equal(services.editors.image, references['konzilo-service']);
  assert.equal(services.builder.image, references['konzilo-builder']);
  assert.equal(services.web.image, references['konzilo-web']);
  assert.equal(services.typesense.image, references['konzilo-typesense']);
  assert.equal(services.backup.image, references['konzilo-backup']);
  for (const [name, service] of Object.entries(services)) {
    assert.equal(service.build, undefined, `${name} builds nothing`);
    assert.match(service.image, /@sha256:(\$\{[A-Z_]+_DIGEST\}|[0-9a-f]{64})$/, `${name}: ${service.image}`);
  }
  assert.equal(parse(server, { customTags: OVERRIDE }).services.settings.image, references['konzilo-builder']);
  // Each says which release it is, above what the core's says.
  assert.match(compose.split('\n')[0], /^# The Compose file of Konzilo 1\.2\.3's release/);
  assert.match(server.split('\n')[0], /^# The server overlay of Konzilo 1\.2\.3's release/);
});

// What a server checks the signatures of before it starts a release's images: the core's, each
// once, by the reference the release's Compose file names it by; never a vendor's, such as Forgejo.
test('names the core\'s images in a release\'s Compose file, each once, for a server to check their signatures', () => {
  const { compose, server } = releaseCompose({ compose: read('compose/compose.yaml'), server: read('compose/server.yaml'), references, version: '1.2.3' });
  assert.deepEqual(coreImagesIn(compose), Object.values(references).sort());
  assert.deepEqual(coreImagesIn(server), [references['konzilo-builder']]);
  assert.throws(() => coreImagesIn(read('compose/compose.yaml')), /builds/);
});

// A core pinned by a release is the package in the site's vendor/, which Compose mounts with the
// site's folder, so that nothing mounts a checkout of the core.
test('mounts no checkout of the core, and changes nothing else of the core\'s Compose files', () => {
  const { compose, server } = releaseCompose({ compose: read('compose/compose.yaml'), server: read('compose/server.yaml'), references, version: '1.2.3' });
  assert.doesNotMatch(compose, /\$\{KONZILO_CORE\}:\$\{KONZILO_CORE\}/);
  assert.doesNotMatch(compose, /^\s+build:/m);
  assert.doesNotMatch(compose, /konzilo-[a-z]+:\$\{KONZILO_SITE\}/);
  // The source's lines in their order, but a build's, an image the release names by its digest in
  // its place, and a checkout's mount; the release's, after its own words above the source's.
  const GONE = /^\s+(build:|context:|dockerfile:|args:|NODE:|NODE_DIGEST:|GO:|GO_DIGEST:|CADDY:|CADDY_DIGEST:|TYPESENSE:|TYPESENSE_DIGEST:|GIT_LFS:|RESTIC:|RESTIC_DIGEST:|RCLONE:|RCLONE_DIGEST:|- \$\{KONZILO_CORE\}:\$\{KONZILO_CORE\}:ro$)/;
  for (const [made, path] of [[compose, 'compose/compose.yaml'], [server, 'compose/server.yaml']]) {
    const source = read(path);
    const body = made.slice(made.indexOf(source.split('\n')[0]));
    const named = (line) => line.replace(/image: konzilo-([a-z]+):\$\{KONZILO_SITE\}$/, (_, role) => `image: ${references[`konzilo-${role}`]}`);
    assert.deepEqual(body.split('\n'), source.split('\n').filter((line) => !GONE.test(line)).map(named), path);
  }
});

test('refuses to write a release\'s Compose file without the digest of an image it builds', () => {
  const { 'konzilo-service': _, ...fewer } = references;
  assert.throws(() => releaseCompose({ compose: read('compose/compose.yaml'), server: read('compose/server.yaml'), references: fewer, version: '1.2.3' }), /konzilo-service/);
  assert.throws(() => releaseCompose({ compose: read('compose/compose.yaml'), server: read('compose/server.yaml'), references: { ...references, 'konzilo-web': 'ghcr.io/konzilo/konzilo-web:1.2.3' }, version: '1.2.3' }), /digest/);
});

// The release carries, beside its Compose files, every file of the core they name below
// KONZILO_CORE, and versions.env, which a site's compose.yaml reads with them, so that a site that
// pins a release runs with no checkout of the core.
test('carries every file of the core its Compose files name, and versions.env', () => {
  const { compose, server } = releaseCompose({ compose: read('compose/compose.yaml'), server: read('compose/server.yaml'), references, version: '1.2.3' });
  const files = releaseFiles(fileURLToPath(new URL('../', import.meta.url)));
  assert.ok(files.includes('versions.env'));
  assert.ok(files.includes('compose/compose.yaml'));
  assert.ok(files.includes('compose/server.yaml'));
  const named = [...`${compose}\n${server}`.matchAll(/\$\{KONZILO_CORE\}\/([^\s:}]+)/g)].map(([, path]) => path);
  assert.ok(named.length >= 3, named.join(', '));
  for (const path of named) assert.ok(files.some((file) => file === path || file.startsWith(`${path}/`)), path);
  assert.ok(files.includes('compose/forgejo/templates/custom/footer.tmpl'));
  assert.ok(!files.some((file) => /Dockerfile$|\.js$/.test(file)), 'nothing an image is built of');
});

// What grype says of an image's list of contents, as it writes its findings.
const finding = (id, severity, name, version, state = 'fixed', fixed = ['9.9.9']) => ({ vulnerability: { id, severity, fix: { state, versions: fixed } }, artifact: { name, version, type: 'deb', locations: [{ path: '/var/lib/dpkg/status' }] } });
const TODAY = '2026-12-17';

test('stops the release on a known vulnerability rated critical or high for which a fix is available', () => {
  const said = verdict({
    scans: [{ image: 'konzilo-web', platform: 'linux/amd64', matches: [
      finding('CVE-1', 'Critical', 'zlib', '1.3'),
      finding('CVE-2', 'High', 'busybox', '1.37'),
      finding('CVE-3', 'Medium', 'busybox', '1.37'),
      finding('CVE-4', 'High', 'musl', '1.2', 'not-fixed', []),
      finding('CVE-5', 'Low', 'musl', '1.2'),
    ] }],
    accepted: [],
    today: TODAY,
  });
  assert.deepEqual(said.stops.map(({ id }) => id), ['CVE-1', 'CVE-2']);
  assert.deepEqual(said.stale, []);
  assert.match(said.text, /konzilo-web, linux\/amd64: zlib 1\.3, CVE-1, Critical, fixed in 9\.9\.9/);
});

test('lets through one the maintainers accepted, until the day they gave, and stops on it after', () => {
  const scans = [{ image: 'konzilo-builder', platform: 'linux/arm64', matches: [finding('GHSA-1', 'High', 'tar', '7.5.22'), finding('GHSA-2', 'High', 'tar', '7.5.22')] }];
  const accepted = [{ image: 'konzilo-builder', package: 'tar', version: '7.5.22', vulnerabilities: ['GHSA-1', 'GHSA-2'], until: '2027-01-31', why: 'npm holds tar 7, and the fix is in tar 8.' }];
  assert.deepEqual(verdict({ scans, accepted, today: TODAY }).stops, []);
  assert.deepEqual(verdict({ scans, accepted, today: '2027-01-31' }).stops, []);
  const later = verdict({ scans, accepted, today: '2027-02-01' });
  assert.deepEqual(later.stops.map(({ id }) => id), ['GHSA-1', 'GHSA-2']);
  assert.match(later.text, /accepted until 2027-01-31/);
  // Another vulnerability of the same package is no part of what was accepted.
  const more = verdict({ scans: [{ ...scans[0], matches: [...scans[0].matches, finding('GHSA-3', 'Critical', 'tar', '7.5.22')] }], accepted, today: TODAY });
  assert.deepEqual(more.stops.map(({ id }) => id), ['GHSA-3']);
  // Nor the same package at another version, or in another image.
  assert.deepEqual(verdict({ scans: [{ ...scans[0], matches: [finding('GHSA-1', 'High', 'tar', '7.5.24')] }], accepted, today: TODAY }).stops.map(({ id }) => id), ['GHSA-1']);
  assert.deepEqual(verdict({ scans: [{ ...scans[0], image: 'konzilo-service' }], accepted, today: TODAY }).stops.length, 2);
});

// An acceptance that meets nothing any more, since the package or its version has gone, stops the
// release too, until it is removed, so that the list says only what is let through now.
test('stops the release on an acceptance that meets no finding, and says what to remove', () => {
  const said = verdict({ scans: [{ image: 'konzilo-web', platform: 'linux/amd64', matches: [] }], accepted: [{ image: 'konzilo-web', package: 'zlib', version: '1.3', vulnerabilities: ['CVE-1'], until: '2027-01-01', why: 'waits' }], today: TODAY });
  assert.deepEqual(said.stops, []);
  assert.equal(said.stale.length, 1);
  assert.match(said.text, /meets nothing.*konzilo-web.*zlib 1\.3/s);
});

test('says, for what stops it, the entry that would let each package through, for a maintainer to give a reason and a day', () => {
  const said = verdict({ scans: [{ image: 'konzilo-web', platform: 'linux/amd64', matches: [finding('CVE-1', 'High', 'zlib', '1.3'), finding('CVE-2', 'Critical', 'zlib', '1.3')] }, { image: 'konzilo-web', platform: 'linux/arm64', matches: [finding('CVE-1', 'High', 'zlib', '1.3')] }], accepted: [], today: TODAY });
  const entries = JSON.parse(said.text.slice(said.text.indexOf('[')));
  assert.deepEqual(entries, [{ image: 'konzilo-web', package: 'zlib', version: '1.3', vulnerabilities: ['CVE-1', 'CVE-2'], until: 'YYYY-MM-DD', why: '' }]);
});

test('holds the list of what is let through to its shape, each with a reason and a day', () => {
  const accepted = JSON.parse(read('compose/accepted-vulnerabilities.json'));
  assert.ok(Array.isArray(accepted));
  const images = imagesOf(read('compose/compose.yaml'), versions).map(({ name }) => name);
  for (const entry of accepted) {
    assert.deepEqual(Object.keys(entry), ['image', 'package', 'version', 'vulnerabilities', 'until', 'why']);
    assert.ok(images.includes(entry.image), entry.image);
    assert.match(entry.until, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(entry.vulnerabilities.length > 0);
    assert.ok(entry.why.length > 20, `${entry.package}: a reason`);
  }
});
