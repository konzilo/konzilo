// The release's images (ADR 0005, ADR 0011), as scripts/images.js reads and writes them: which
// images the core's Compose file builds, one per role, from which Dockerfile and with which of
// versions.env's pins; the release's Compose files, the core's with each of those images by its
// digest and nothing a checkout of the core holds but what the release carries beside them; and
// the scan's verdict, which stops the release on a known vulnerability rated critical or high for
// which a fix is available, unless the core's maintainers have let that one through, for a time and
// a reason; and the order of a release's steps, which publishes nothing before the scan and tags
// nothing before it is signed. Building, listing, scanning and signing for real is the server
// test's (server/site.test.js), which runs a site from the images it releases to a registry of its
// own.

import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { parse } from 'yaml';

import { contentsOf, endedBySignal, filesNamed, imagesOf, pins, release, releaseCompose, releaseFiles, run, scanAlone, serviceImageOf, verdict } from '../scripts/images.js';
import { coreImagesIn } from '../src/core-signatures.js';

const read = (path) => readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)), 'utf8');
const versions = pins();
const OVERRIDE = [{ tag: '!override', collection: 'seq', resolve: (seq) => seq }];

test('builds an image per role, each from its Dockerfile with the pins versions.env gives it', () => {
  const images = imagesOf(read('compose/compose.yaml'), versions);
  assert.deepEqual(images.map(({ name }) => name), ['konzilo-backup', 'konzilo-web', 'konzilo-builder', 'konzilo-typesense', 'konzilo-service']);
  const byName = Object.fromEntries(images.map((image) => [image.name, image]));
  assert.equal(byName['konzilo-service'].dockerfile, 'compose/service/Dockerfile');
  assert.deepEqual(byName['konzilo-service'].services, ['editors', 'visitors']);
  assert.deepEqual(byName['konzilo-builder'].services, ['seed', 'builder', 'preview', 'sources', 'purge', 'accounts', 'code', 'develop', 'trial']);
  // Caddy, Git LFS, restic and rclone are built from their makers' tags by the pinned Go, with the
  // modules raised that carry a fix their makers have not released.
  assert.deepEqual(byName['konzilo-web'].args, { NODE: versions.NODE_RELEASE, NODE_DIGEST: versions.NODE_DIGEST, GO: versions.GO, GO_DIGEST: versions.GO_DIGEST, X_NET: versions.X_NET, KLAUSPOST_COMPRESS: versions.KLAUSPOST_COMPRESS, CADDY: versions.CADDY, CADDY_DIGEST: versions.CADDY_DIGEST });
  assert.deepEqual(byName['konzilo-typesense'].args, { TYPESENSE: versions.TYPESENSE, TYPESENSE_DIGEST: versions.TYPESENSE_DIGEST });
  assert.deepEqual(byName['konzilo-builder'].args, { NODE: versions.NODE_RELEASE, NODE_DIGEST: versions.NODE_DIGEST, GO: versions.GO, GO_DIGEST: versions.GO_DIGEST, X_NET: versions.X_NET, KLAUSPOST_COMPRESS: versions.KLAUSPOST_COMPRESS, GIT_LFS: versions.GIT_LFS });
  assert.deepEqual(byName['konzilo-backup'].services, ['forgejo-secrets', 'backup', 'collect', 'trial-data']);
  assert.deepEqual(byName['konzilo-backup'].args, { NODE: versions.NODE_RELEASE, NODE_DIGEST: versions.NODE_DIGEST, GO: versions.GO, GO_DIGEST: versions.GO_DIGEST, X_NET: versions.X_NET, RESTIC: versions.RESTIC, RCLONE: versions.RCLONE, PIERREC_LZ4: versions.PIERREC_LZ4, MIMETYPE: versions.MIMETYPE });
  for (const key of ['GO', 'X_NET', 'KLAUSPOST_COMPRESS', 'PIERREC_LZ4', 'MIMETYPE', 'RESTIC', 'RCLONE']) assert.match(versions[key] ?? '', /^\d+\.\d+\.\d+$/, key);
  // restic's and rclone's tags require github.com/pierrec/lz4/v4 4.1.28, which its makers retracted,
  // [v4.1.23, v4.1.29], since its Reader.WriteTo drops data after a partial read: both are built
  // with it raised past them, as each of their builds raises it.
  assert.ok(Number(versions.PIERREC_LZ4.split('.')[2]) >= 30 && versions.PIERREC_LZ4.startsWith('4.1.'), versions.PIERREC_LZ4);
  const backup = read('compose/backup/Dockerfile');
  for (const program of ['restic/restic/cmd/restic@v$RESTIC', 'rclone/rclone@v$RCLONE']) assert.match(backup, new RegExp(`go get "github\\.com/${program.replaceAll('$', '\\$')}" .*"github\\.com/pierrec/lz4/v4@v\\$PIERREC_LZ4"`), program);
  // rclone's tag requires github.com/gabriel-vasile/mimetype 1.4.15, which its maker retracted, since
  // it spends quadratic time on a CDF file made for it: rclone is built with it raised past it.
  assert.ok(versions.MIMETYPE.startsWith('1.4.') && Number(versions.MIMETYPE.split('.')[2]) >= 16, versions.MIMETYPE);
  assert.match(backup, /go get "github\.com\/rclone\/rclone@v\$RCLONE" .*"github\.com\/gabriel-vasile\/mimetype@v\$MIMETYPE"/);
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
  const { compose, server, person } = releaseCompose({ compose: read('compose/compose.yaml'), server: read('compose/server.yaml'), person: read('compose/person.yaml'), references, version: '1.2.3' });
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
  assert.equal(parse(person, { customTags: OVERRIDE }).services.person.image, references['konzilo-builder']);
  // Each says which release it is, above what the core's says, and where it is kept and read.
  assert.match(compose.split('\n')[0], /^# The Compose file of Konzilo 1\.2\.3's release/);
  assert.match(server.split('\n')[0], /^# The server overlay of Konzilo 1\.2\.3's release/);
  assert.match(person.split('\n')[0], /^# The overlay for a person's own files of Konzilo 1\.2\.3's release/);
  for (const text of [compose, server, person]) {
    const header = text.slice(0, text.indexOf('\n#\n')).replace(/\n# /g, ' ');
    assert.match(header, /The release store keeps it, with the files of the core it names, as the release's core\/, and Konzilo's command runs every Compose command on a site with it, so that a site holds no Compose file of Konzilo's \(compose\/README\.md, Konzilo's command on a computer\)\.$/);
    assert.doesNotMatch(header, /vendor/);
  }
});

// What a server checks the signatures of before it starts a release's images: the core's, each
// once, by the reference the release's Compose file names it by; never a vendor's, such as Forgejo.
test('names the core\'s images in a release\'s Compose file, each once, for a server to check their signatures', () => {
  const { compose, server, person } = releaseCompose({ compose: read('compose/compose.yaml'), server: read('compose/server.yaml'), person: read('compose/person.yaml'), references, version: '1.2.3' });
  assert.deepEqual(coreImagesIn(compose), Object.values(references).sort());
  assert.deepEqual(coreImagesIn(server), [references['konzilo-builder']]);
  assert.deepEqual(coreImagesIn(person), [references['konzilo-builder']], 'none a server has not checked');
  assert.throws(() => coreImagesIn(read('compose/compose.yaml')), /builds/);
});

// A release's core is the package and the Compose files in the release store, which Konzilo's
// command runs a site with, so that nothing mounts a checkout of the core.
test('mounts no checkout of the core, and changes nothing else of the core\'s Compose files', () => {
  const { compose, server, person } = releaseCompose({ compose: read('compose/compose.yaml'), server: read('compose/server.yaml'), person: read('compose/person.yaml'), references, version: '1.2.3' });
  assert.doesNotMatch(compose, /\$\{KONZILO_CORE\}:\$\{KONZILO_CORE\}/);
  assert.doesNotMatch(compose, /^\s+build:/m);
  assert.doesNotMatch(compose, /konzilo-[a-z]+:\$\{KONZILO_SITE\}/);
  // The source's lines in their order, but a build's, an image the release names by its digest in
  // its place, and a checkout's mount; the release's, after its own words above the source's.
  const args = [...new Set(imagesOf(read('compose/compose.yaml'), versions).flatMap((image) => Object.keys(image.args)))];
  const GONE = new RegExp(`^\\s+(build:|context:|dockerfile:|args:|${args.map((arg) => `${arg}:`).join('|')}|- \\$\\{KONZILO_CORE\\}:\\$\\{KONZILO_CORE\\}:ro$)`);
  for (const [made, path] of [[compose, 'compose/compose.yaml'], [server, 'compose/server.yaml'], [person, 'compose/person.yaml']]) {
    const source = read(path);
    const body = made.slice(made.indexOf(source.split('\n')[0]));
    const named = (line) => line.replace(/image: konzilo-([a-z]+):\$\{KONZILO_SITE\}$/, (_, role) => `image: ${references[`konzilo-${role}`]}`);
    assert.deepEqual(body.split('\n'), source.split('\n').filter((line) => !GONE.test(line)).map(named), path);
  }
});

// What of a change to a Compose file is comments or layout alone runs no acceptance file again
// (scripts/gate-effect.js), so what makes the release's file must read the core's as Compose does.
test('makes the same of the core\'s Compose files whatever comments and layout they have', () => {
  const sources = { compose: read('compose/compose.yaml'), server: read('compose/server.yaml'), person: read('compose/person.yaml') };
  const made = (texts) => Object.values(releaseCompose({ ...sources, ...texts, references, version: '1.2.3' })).map((text) => parse(text, { merge: true, logLevel: 'error' }));
  const plain = made({});
  const changed = (from, to) => {
    const compose = sources.compose.replaceAll(from, to);
    assert.notEqual(compose, sources.compose, String(from));
    assert.deepEqual(made({ compose }), plain, to);
  };
  changed('image: konzilo-web:${KONZILO_SITE}', 'image: konzilo-web:${KONZILO_SITE} # the web server');
  changed('image: konzilo-web:${KONZILO_SITE}', 'image: "konzilo-web:${KONZILO_SITE}"');
  changed('image: konzilo-web:${KONZILO_SITE}', 'image:   konzilo-web:${KONZILO_SITE}  ');
  changed('- ${KONZILO_CORE}:${KONZILO_CORE}:ro', '- ${KONZILO_CORE}:${KONZILO_CORE}:ro # for the reach');
  changed('- ${KONZILO_CORE}:${KONZILO_CORE}:ro', "-  '${KONZILO_CORE}:${KONZILO_CORE}:ro'");
  changed(/^( +)build:(.*)$/gm, '$1# How it is built.\n$1build:$2 # by its Dockerfile');
  changed(/^( +)dockerfile:(.*)$/gm, '\n$1# Its own.\n\n$1dockerfile:$2');
  // What it cannot make its own is refused, never let through.
  for (const [from, to] of [
    ['image: konzilo-web:${KONZILO_SITE}', 'image: konzilo-web:${KONZILO_SITE:-x}'],
    ['- ${KONZILO_CORE}:${KONZILO_CORE}:ro', '- { type: bind, source: "${KONZILO_CORE}", target: /core }'],
    ['- ${KONZILO_CORE}:${KONZILO_CORE}:ro', '- ${KONZILO_CORE}:/core'],
  ]) {
    const compose = sources.compose.replace(from, to);
    assert.notEqual(compose, sources.compose, from);
    assert.throws(() => releaseCompose({ ...sources, compose, references, version: '1.2.3' }), /the release's/, to);
  }
});

test('refuses to write a release\'s Compose file without the digest of an image it builds', () => {
  const { 'konzilo-service': _, ...fewer } = references;
  assert.throws(() => releaseCompose({ compose: read('compose/compose.yaml'), server: read('compose/server.yaml'), person: read('compose/person.yaml'), references: fewer, version: '1.2.3' }), /konzilo-service/);
  assert.throws(() => releaseCompose({ compose: read('compose/compose.yaml'), server: read('compose/server.yaml'), person: read('compose/person.yaml'), references: { ...references, 'konzilo-web': 'ghcr.io/konzilo/konzilo-web:1.2.3' }, version: '1.2.3' }), /digest/);
});

// The release carries, beside its Compose files, every file of the core they name below
// KONZILO_CORE, and versions.env, which a site's compose.yaml reads with them, so that a site that
// pins a release runs with no checkout of the core, with scripts/versions, which reads it on a
// server.
test('carries every file of the core its Compose files name, and versions.env', () => {
  const { compose, server, person } = releaseCompose({ compose: read('compose/compose.yaml'), server: read('compose/server.yaml'), person: read('compose/person.yaml'), references, version: '1.2.3' });
  const files = releaseFiles(fileURLToPath(new URL('../', import.meta.url)));
  assert.ok(files.includes('versions.env'));
  assert.ok(files.includes('scripts/versions'), 'and its one reader');
  assert.ok(files.includes('package-lock.json'), 'and the lock of the package\'s dependencies, which the konzilo command on a server installs them by');
  assert.ok(files.includes('compose/compose.yaml'));
  assert.ok(files.includes('compose/server.yaml'));
  assert.ok(files.includes('compose/person.yaml'), 'and the overlay of a local copy for a person of another user ID than the containers\' user\'s');
  const named = [...`${compose}\n${server}\n${person}`.matchAll(/\$\{KONZILO_CORE\}\/([^\s:}]+)/g)].map(([, path]) => path);
  assert.ok(named.length >= 3, named.join(', '));
  for (const path of named) assert.ok(files.some((file) => file === path || file.startsWith(`${path}/`)), path);
  assert.ok(files.includes('compose/forgejo/templates/custom/footer.tmpl'));
  assert.ok(!files.some((file) => /Dockerfile$|\.js$/.test(file)), 'nothing an image is built of');
  // By what the files say, and never by a comment in them.
  assert.deepEqual(filesNamed(['# ${KONZILO_CORE}/docs\nservices:\n  a:\n    # As ${KONZILO_CORE}/src is.\n    volumes: ["${KONZILO_CORE}/compose/forgejo:/a:ro"] # not ${KONZILO_CORE}/bin\n    x: ${A:-${KONZILO_CORE}/compose/b}\n']), ['compose/forgejo', 'compose/b']);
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

// A list that names an image's distribution, from its os-release, and none of the packages the
// distribution's records hold, says the records are gone, and a scan of it would find nothing of
// them, so it stops the release rather than pass it; an image with no distribution has none to name.
test('stops the release on a list that names its image\'s distribution and none of that distribution\'s packages', () => {
  const said = verdict({
    scans: [
      { image: 'konzilo-service', platform: 'linux/amd64', matches: [], distribution: 'Debian GNU/Linux 13 (trixie)', osPackages: 0 },
      { image: 'konzilo-service', platform: 'linux/arm64', matches: [], distribution: 'Debian GNU/Linux 13 (trixie)', osPackages: 6 },
      { image: 'konzilo-web', platform: 'linux/amd64', matches: [], distribution: 'Alpine Linux v3.24', osPackages: 32 },
      { image: 'konzilo-scratch', platform: 'linux/amd64', matches: [], distribution: null, osPackages: 0 },
    ],
    accepted: [],
    today: TODAY,
  });
  assert.equal(said.passed, false);
  assert.deepEqual(said.blind, [{ image: 'konzilo-service', platform: 'linux/amd64', distribution: 'Debian GNU/Linux 13 (trixie)' }]);
  assert.match(said.text, /names its distribution and none of its packages.*\n- konzilo-service, linux\/amd64: Debian GNU\/Linux 13 \(trixie\)$/s);
});

// An acceptance is a promise to look again within six weeks (docs/agents/release.md), so one whose
// day lies further from the release's day than that stops the release, though it meets what it lets
// through.
test('stops the release on an acceptance whose day is more than six weeks after the release\'s', () => {
  const scans = [{ image: 'konzilo-builder', platform: 'linux/arm64', matches: [finding('GHSA-1', 'High', 'tar', '7.5.22')] }];
  const until = (day) => [{ image: 'konzilo-builder', package: 'tar', version: '7.5.22', vulnerabilities: ['GHSA-1'], until: day, why: 'npm holds tar 7, and the fix is in tar 8.' }];
  const sixWeeks = verdict({ scans, accepted: until('2027-01-28'), today: TODAY });
  assert.equal(sixWeeks.passed, true, sixWeeks.text);
  const further = verdict({ scans, accepted: until('2027-01-29'), today: TODAY });
  assert.equal(further.passed, false);
  assert.deepEqual(further.stops, []);
  assert.deepEqual(further.ahead.map(({ until: day }) => day), ['2027-01-29']);
  assert.match(further.text, /more than six weeks after the release's day, 2026-12-17; give it 2027-01-28 at the latest:\n- konzilo-builder: tar 7\.5\.22, GHSA-1, until 2027-01-29/);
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

// What scan() gives the verdict of each platform's list: the distribution syft read from the
// image's os-release, and how many of the list's packages are a distribution's, by their purls.
test('reads from a list of contents the distribution it names and how many of its packages are a distribution\'s', () => {
  const spdx = { packages: [
    { name: 'busybox', externalRefs: [{ referenceCategory: 'PACKAGE-MANAGER', referenceType: 'purl', referenceLocator: 'pkg:apk/alpine/busybox@1.37.0-r32?arch=aarch64&distro=alpine-3.24.0' }] },
    { name: 'libc6', externalRefs: [{ referenceCategory: 'PACKAGE-MANAGER', referenceType: 'purl', referenceLocator: 'pkg:deb/debian/libc6@2.41-12?arch=arm64&distro=debian-13' }] },
    { name: 'stdlib', externalRefs: [{ referenceCategory: 'PACKAGE-MANAGER', referenceType: 'purl', referenceLocator: 'pkg:golang/stdlib@1.27.3' }] },
    { name: 'docker.io/library/caddy', externalRefs: [{ referenceCategory: 'PACKAGE-MANAGER', referenceType: 'purl', referenceLocator: 'pkg:oci/caddy@sha256%3Aabc' }] },
    { name: 'a file', externalRefs: [] },
  ] };
  assert.deepEqual(contentsOf({ spdx, syft: { distro: { prettyName: 'Alpine Linux v3.24', id: 'alpine', versionID: '3.24.0' } } }), { distribution: 'Alpine Linux v3.24', osPackages: 2 });
  assert.deepEqual(contentsOf({ spdx: { packages: [] }, syft: { distro: {} } }), { distribution: null, osPackages: 0 });
});

// A step that fails says which tool did what, and how it ended, its own words on standard error.
test('names the tool, what it did and how it ended where a step fails, a signal by its name', () => {
  assert.throws(() => run('sh', ['-c', 'exit 3'], { what: 'syft, listing konzilo-web for linux/arm64' }), { message: 'syft, listing konzilo-web for linux/arm64: exit status 3' });
  assert.throws(() => run('sh', ['-c', 'kill -TERM $$'], { what: 'grype, scanning konzilo-web for linux/amd64' }), { message: 'grype, scanning konzilo-web for linux/amd64: stopped by SIGTERM' });
});

// The release's steps, each a stand-in that says when it runs: nothing reaches the registry the
// release publishes to before the scan passes, nothing there is tagged before it is signed, and the
// release's own registry, the stage, goes whatever happened.
describe('a release\'s steps', () => {
  const stepsOf = (passed) => {
    const ran = [];
    const built = { 'konzilo-web': { digest: DIGEST('a'), platforms: { 'linux/amd64': DIGEST('1'), 'linux/arm64': DIGEST('2') } } };
    const steps = {
      stage: async () => {
        ran.push('stage');
        return { registry: '127.0.0.1:5999/konzilo', network: 'container:stage', remove: () => ran.push('stage gone') };
      },
      build: () => ran.push('build') && built,
      list: () => ran.push('list'),
      scan: () => ran.push('scan') && { passed, text: passed ? '' : 'A known vulnerability … stops the release:' },
      publish: ({ registry }) => ran.push('publish') && { 'konzilo-web': { reference: `${registry}/konzilo-web:1.2.3@${DIGEST('a')}`, platforms: built['konzilo-web'].platforms } },
      sign: () => ran.push('sign'),
      tag: () => ran.push('tag'),
      compose: ({ out }) => ran.push('compose') && `${out}/konzilo-compose-1.2.3.tgz`,
      installLine: ({ out }) => ran.push('install line') && `${out}/konzilo-install.sh`,
      computerScript: ({ out }) => ran.push('computer\'s script') && `${out}/konzilo-computer.sh`,
      twin: ({ package: pack }) => ran.push('twin') && pack.replace('konzilo-core', 'kntnt-konzilo'),
      signFiles: ({ files }) => ran.push(`sign ${files.map((file) => file.split('/').at(-1)).join(' and ')}`),
    };
    return { ran, steps };
  };
  let out;
  before(() => {
    out = mkdtempSync(join(tmpdir(), `konzilo-release-steps-${process.pid}-`));
  });
  after(() => rmSync(out, { recursive: true, force: true }));

  test('lists and scans in its own registry, then copies to the registry by digest, signs, tags, and signs its files, the install line and the computer\'s script among them', async () => {
    const { ran, steps } = stepsOf(true);
    await release({ registry: 'ghcr.io/konzilo', version: '1.2.3', out, key: '/k/cosign.key', package: '/p/konzilo-core-1.2.3.tgz', say: () => {} }, steps);
    assert.deepEqual(ran, ['stage', 'build', 'list', 'scan', 'publish', 'sign', 'tag', 'compose', 'install line', 'computer\'s script', 'twin', 'sign konzilo-compose-1.2.3.tgz and konzilo-install.sh and konzilo-computer.sh and konzilo-core-1.2.3.tgz and kntnt-konzilo-1.2.3.tgz', 'stage gone']);
    assert.equal(JSON.parse(readFileSync(join(out, 'images.json'), 'utf8')).images['konzilo-web'].reference, `ghcr.io/konzilo/konzilo-web:1.2.3@${DIGEST('a')}`);
  });

  test('signs the package alone where it has no twin, as from 1.0.0 on', async () => {
    const { ran, steps } = stepsOf(true);
    const { files } = await release({ registry: 'ghcr.io/konzilo', version: '1.2.3', out, key: '/k/cosign.key', package: '/p/konzilo-core-1.2.3.tgz', say: () => {} }, { ...steps, twin: () => null });
    assert.deepEqual(files.map((file) => file.split('/').at(-1)), ['konzilo-compose-1.2.3.tgz', 'konzilo-install.sh', 'konzilo-computer.sh', 'konzilo-core-1.2.3.tgz']);
    assert.ok(ran.includes('sign konzilo-compose-1.2.3.tgz and konzilo-install.sh and konzilo-computer.sh and konzilo-core-1.2.3.tgz'));
  });

  test('publishes, signs and tags nothing where the scan stops it', async () => {
    const { ran, steps } = stepsOf(false);
    await assert.rejects(release({ registry: 'ghcr.io/konzilo', version: '1.2.3', out, key: '/k/cosign.key', say: () => {} }, steps), /the scan stops the release:\nA known vulnerability/);
    assert.deepEqual(ran, ['stage', 'build', 'list', 'scan', 'stage gone']);
  });

  test('scans alone, before a gate, as the release does, publishes and signs nothing, and says what would stop the release', async () => {
    const passing = stepsOf(true);
    assert.deepEqual(await scanAlone({ version: '1.2.3', out, say: () => {} }, passing.steps), { passed: true, text: '' });
    assert.deepEqual(passing.ran, ['stage', 'build', 'list', 'scan', 'stage gone']);
    const stopped = stepsOf(false);
    const said = await scanAlone({ version: '1.2.3', out, say: () => {} }, stopped.steps);
    assert.deepEqual([said.passed, said.text], [false, 'A known vulnerability … stops the release:']);
    assert.deepEqual(stopped.ran, ['stage', 'build', 'list', 'scan', 'stage gone']);
    // A step that fails is no verdict, and the stage goes all the same.
    const broken = stepsOf(true);
    await assert.rejects(scanAlone({ version: '1.2.3', out, say: () => {} }, { ...broken.steps, list: () => {
      throw new Error('syft, listing konzilo-web: exit status 1');
    } }), /syft, listing/);
    assert.deepEqual(broken.ran, ['stage', 'build', 'stage gone']);
  });

  test('tags nothing where signing fails', async () => {
    const { ran, steps } = stepsOf(true);
    await assert.rejects(release({ registry: 'ghcr.io/konzilo', version: '1.2.3', out, key: '/k/cosign.key', say: () => {} }, { ...steps, sign: () => {
      throw new Error('cosign, signing konzilo-web: exit status 1');
    } }), /cosign, signing konzilo-web/);
    assert.deepEqual(ran, ['stage', 'build', 'list', 'scan', 'publish', 'stage gone']);
  });
});

test('a scan stopped by a signal takes its registry with it', () => {
  const said = [];
  const listeners = {};
  endedBySignal('konzilo-release-stage-1', { once: (signal, run) => (listeners[signal] = run), exit: (status) => said.push(status), removeContainer: (name) => said.push(name) });
  for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) listeners[signal]();
  assert.deepEqual(said, ['konzilo-release-stage-1', 143, 'konzilo-release-stage-1', 130, 'konzilo-release-stage-1', 129]);
});

// A vendor's image a site on a server runs, such as Forgejo's, which the gate holds to its size
// budget beside the core's (acceptance/image-sizes.test.js), by the reference the Compose file names.
test('names the image a service runs as the core\'s Compose file names it, with the pins versions.env gives it', () => {
  assert.equal(serviceImageOf(read('compose/compose.yaml'), 'forgejo', versions), `data.forgejo.org/forgejo/forgejo:${versions.FORGEJO}-rootless@sha256:${versions.FORGEJO_DIGEST}`);
  assert.throws(() => serviceImageOf(read('compose/compose.yaml'), 'elsewhere', versions), /no service elsewhere/);
});
