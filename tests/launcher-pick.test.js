// Which core release the launcher takes (src/launcher/pick.js): the newest release of the major a
// site's files name, never a pre-release, never one older than the release in use. `konzilo update`
// on a server and its timer take a release by the same function.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { compareMajors, compareVersions, isMajor, majorOf, releaseToTake, versionOf } from '../src/launcher/pick.js';

const LISTED = ['v0.43.0', 'v0.43.1', 'v0.43.2', 'v0.44.0-rc.1', 'v0.44.0', 'v0.44.1', 'v1.0.0-beta.2', 'v1.0.0', 'v1.0.1', 'v1.1.0', 'v1.2.0-rc.1', 'v2.0.0'];

test('reads a version as Semantic Versioning 2.0.0 writes it, with or without the v of its tag, and nothing else', () => {
  assert.deepEqual(versionOf('v1.2.3'), { major: 1, minor: 2, patch: 3, pre: [] });
  assert.deepEqual(versionOf('0.43.2-rc.1'), { major: 0, minor: 43, patch: 2, pre: ['rc', 1] });
  assert.deepEqual(versionOf('1.0.0+build.5'), { major: 1, minor: 0, patch: 0, pre: [] });
  for (const not of ['1.2', 'v01.2.3', '1.2.3-', '1.2.3-rc..1', 'latest', '', 'v1.2.3.4', ' 1.2.3']) assert.equal(versionOf(not), null, not);
});

test('orders versions by Semantic Versioning\'s precedence, a pre-release before its release', () => {
  const ordered = ['1.0.0-alpha', '1.0.0-alpha.1', '1.0.0-alpha.beta', '1.0.0-beta', '1.0.0-beta.2', '1.0.0-beta.11', '1.0.0-rc.1', '1.0.0', '1.0.1', '1.1.0', '2.0.0', '10.0.0'];
  const shuffled = [...ordered].reverse();
  assert.deepEqual(shuffled.sort(compareVersions), ordered);
  assert.equal(compareVersions('v1.2.3', '1.2.3+other'), 0);
});

test('names a release\'s major, and below 1.0.0 its minor, as a site\'s files name it', () => {
  assert.equal(majorOf('1.4.2'), '1');
  assert.equal(majorOf('v12.0.0'), '12');
  assert.equal(majorOf('0.43.2'), '0.43');
  assert.equal(majorOf('0.0.7'), '0.0');
});

test('orders majors as a site\'s files name them, below 1.0.0 by the minor', () => {
  assert.ok(compareMajors('0.43', '0.44') < 0);
  assert.ok(compareMajors('0.44', '0.43') > 0);
  assert.ok(compareMajors('0.99', '1') < 0);
  assert.ok(compareMajors('2', '10') < 0);
  assert.equal(compareMajors('1', '1'), 0);
});

test('tells a major as a site\'s files name it from anything else, each major a release has among them', () => {
  for (const major of ['1', '12', '0.43', '0.0']) assert.ok(isMajor(major), major);
  for (const not of ['0', '01', '0.01', '1.2', '1.2.0', '^0.43', '~1', 'v1', ' 1', '', 1, null, undefined]) assert.equal(isMajor(not), false, String(not));
  for (const release of LISTED) assert.ok(isMajor(majorOf(release)), release);
});

test('takes a later patch and a later minor of the major in use', () => {
  assert.equal(releaseToTake({ releases: LISTED, major: '0.43', inUse: '0.43.0' }), '0.43.2');
  assert.equal(releaseToTake({ releases: LISTED, major: '1', inUse: '1.0.0' }), '1.1.0');
  assert.equal(releaseToTake({ releases: LISTED, major: '1', inUse: '1.0.1' }), '1.1.0');
});

test('never takes a newer major than the site\'s files name, below 1.0.0 a newer minor among them', () => {
  assert.equal(releaseToTake({ releases: LISTED, major: '1', inUse: '1.1.0' }), '1.1.0');
  assert.equal(releaseToTake({ releases: LISTED, major: '0.43', inUse: '0.43.2' }), '0.43.2');
});

test('takes a newer major where the site\'s files name it', () => {
  assert.equal(releaseToTake({ releases: LISTED, major: '2', inUse: '1.1.0' }), '2.0.0');
  assert.equal(releaseToTake({ releases: LISTED, major: '0.44', inUse: '0.43.2' }), '0.44.1');
});

test('never takes a pre-release', () => {
  assert.equal(releaseToTake({ releases: ['v1.0.0-beta.2', 'v1.0.0-rc.1'], major: '1', inUse: null }), null);
  assert.equal(releaseToTake({ releases: LISTED, major: '1', inUse: null }), '1.1.0');
  assert.equal(releaseToTake({ releases: ['v0.44.0-rc.1'], major: '0.44', inUse: '0.43.2' }), null);
});

test('never takes a release older than the one in use, the one in use staying', () => {
  assert.equal(releaseToTake({ releases: ['v1.0.0', 'v1.0.1'], major: '1', inUse: '1.0.1' }), '1.0.1');
  assert.equal(releaseToTake({ releases: ['v1.0.0'], major: '1', inUse: '1.0.1' }), null);
  // A site's files that name an older major than the release in use get none.
  assert.equal(releaseToTake({ releases: LISTED, major: '0.43', inUse: '0.44.0' }), null);
  // One in use as a pre-release gives way to its release.
  assert.equal(releaseToTake({ releases: LISTED, major: '1', inUse: '1.0.0-beta.2' }), '1.1.0');
});

test('takes the newest of any major where none is named, as outside a site\'s folder, and none where the major has no release', () => {
  assert.equal(releaseToTake({ releases: LISTED, major: null, inUse: null }), '2.0.0');
  assert.equal(releaseToTake({ releases: LISTED, major: '3', inUse: null }), null);
  assert.equal(releaseToTake({ releases: [], major: '1', inUse: null }), null);
  // A tag that is no version is no release.
  assert.equal(releaseToTake({ releases: ['nightly', 'v1.0', 'v1.0.2'], major: '1', inUse: null }), '1.0.2');
});

test('keeps to the minor in use where it is bounded to it, a waiting minor holding no patch back', () => {
  const releases = ['v1.0.0', 'v1.0.1', 'v1.0.2', 'v1.1.0', 'v1.1.1', 'v2.0.0'];
  assert.equal(releaseToTake({ releases, major: '1', inUse: '1.0.0', bound: 'minor' }), '1.0.2');
  assert.equal(releaseToTake({ releases, major: '1', inUse: '1.0.2', bound: 'minor' }), '1.0.2');
  assert.equal(releaseToTake({ releases, major: '1', inUse: '1.0.0', bound: null }), '1.1.1');
  assert.equal(releaseToTake({ releases: ['v1.1.0'], major: '1', inUse: '1.0.0', bound: 'minor' }), null);
  // Below 1.0.0 the minor is the major, so a patch is all there is.
  assert.equal(releaseToTake({ releases: LISTED, major: '0.43', inUse: '0.43.0', bound: 'minor' }), '0.43.2');
  // A bound says nothing where no release is in use, and is one this function knows.
  assert.equal(releaseToTake({ releases, major: '1', inUse: null, bound: 'minor' }), '1.1.1');
  assert.throws(() => releaseToTake({ releases, major: '1', inUse: '1.0.0', bound: 'patch' }), /no bound of a release's pick: patch/);
});
