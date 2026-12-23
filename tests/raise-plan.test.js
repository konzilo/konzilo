// What a raise of a site goes from, to and by (raise/lib/plan.js), by the releases that are out and
// the version of the checkout.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { pathOf, raiseOf, releaseBefore } from '../raise/lib/plan.js';
import { versionsAfter } from '../server/lib/candidate.js';

describe('the release before', () => {
  test('is the newest published one before the version, no pre-release, whatever order they are listed in', () => {
    const listed = ['0.43.0', '0.44.0-rc.1', '0.43.10', '0.43.9', '0.45.0'];
    assert.equal(releaseBefore({ listed, version: '0.44.0' }), '0.43.10');
    assert.equal(releaseBefore({ listed, version: '0.43.0' }), null);
  });
});

describe('a raise', () => {
  test('of a version not yet out goes to the candidate itself, from the release before', () => {
    const listed = ['0.43.1', '0.43.0'];
    assert.deepEqual(raiseOf({ versions: versionsAfter('0.44.0'), listed }), { from: '0.43.1', made: null, to: { version: '0.44.0', role: 'candidate' }, broken: '0.45.1' });
    assert.deepEqual(raiseOf({ versions: versionsAfter('0.43.2'), listed }), { from: '0.43.1', made: null, to: { version: '0.43.2', role: 'candidate' }, broken: '0.44.1' });
  });

  test('of a version that is out already, as between two releases, goes from that to the stand-in of the next major', () => {
    assert.deepEqual(raiseOf({ versions: versionsAfter('0.43.1'), listed: ['0.43.1', '0.43.0'] }), { from: '0.43.1', made: null, to: { version: '0.44.0', role: 'major' }, broken: '0.44.1' });
  });

  test('within the major, asked for by name, goes from the candidate to the stand-in of its next patch, whatever is out', () => {
    assert.deepEqual(raiseOf({ versions: versionsAfter('0.44.0'), listed: [], within: true }), { from: '0.44.0', made: 'candidate', to: { version: '0.44.1', role: 'patch' }, broken: '0.45.1' });
  });

  test('is refused where nothing is out before the version', () => {
    assert.throws(() => raiseOf({ versions: versionsAfter('0.43.0'), listed: ['0.44.0'] }), /no release before 0\.43\.0/);
  });
});

describe('the path of a raise', () => {
  const own = { design: 'own' };
  const builtIn = { design: 'built-in' };

  test('within a major leaves the files, and goes by the timer where the release before has one, else by the owner\'s command', () => {
    const within = { from: '0.43.1', to: '0.43.2' };
    for (const design of [own, builtIn]) {
      assert.deepEqual(pathOf({ ...within, ...design, place: 'server', timer: true }), { way: 'timer', names: null, changes: [] });
      assert.deepEqual(pathOf({ ...within, ...design, place: 'server', timer: false }), { way: 'update', names: null, changes: [] });
      assert.deepEqual(pathOf({ ...within, ...design, place: 'computer' }), { way: 'up', names: null, changes: [] });
    }
    assert.equal(pathOf({ from: '1.2.0', to: '1.3.0', ...own, place: 'server', timer: true }).way, 'timer');
  });

  test('across a major goes by the site\'s files naming the new one, or, on the built-in design on a server, by the owner\'s --major, timer or none', () => {
    const across = { from: '0.43.1', to: '0.44.0' };
    for (const timer of [true, false]) {
      assert.deepEqual(pathOf({ ...across, ...own, place: 'server', timer }), { way: 'files', names: '0.44', changes: ['package.json'] });
      assert.deepEqual(pathOf({ ...across, ...builtIn, place: 'server', timer }), { way: 'owner', names: '0.44', changes: ['package.json'] });
    }
    for (const design of [own, builtIn]) assert.deepEqual(pathOf({ ...across, ...design, place: 'computer' }), { way: 'files', names: '0.44', changes: ['package.json'] });
    assert.equal(pathOf({ from: '1.9.0', to: '2.0.0', ...own, place: 'server', timer: true }).names, '2');
  });
});
