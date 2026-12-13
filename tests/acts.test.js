// What would put a refusal right is data, an act of a small closed set that a field knows how to
// do, and never code: whatever is no act of the set is refused (ADR 0027).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ACT_NAMES, actProblem, actsAt, MARKS, nearestLevel, onLevel, setTo, settingActs, takenOut, unmarked } from '../src/format/acts.js';

test('the set is closed: a setting set or taken out, a block added, a heading\'s level changed and a mark taken out', () => {
  assert.deepEqual(ACT_NAMES, ['set', 'unset', 'add', 'level', 'unmark']);
  assert.ok(Object.isFrozen(ACT_NAMES) && Object.isFrozen(MARKS));
});

test('takes each act of the set, done to the block it names by its path', () => {
  for (const act of [
    { act: 'set', path: '2', attribute: 'surface', value: 'raised' },
    { act: 'set', path: '2', attribute: 'columns', value: 3 },
    { act: 'set', path: '2', attribute: 'wide', value: false },
    { act: 'set', path: '2', attribute: 'type', value: '' },
    { act: 'unset', path: '2.1', attribute: 'surface' },
    { act: 'add', path: '2', block: 'heading', at: 'start' },
    { act: 'add', path: '2', block: 'list-directive', at: 'end', attributes: { type: 'actions' } },
    { act: 'add', path: '2', block: 'paragraph', at: 3 },
    { act: 'level', path: '2.1', level: 2 },
    { act: 'unmark', path: '3.2.1', mark: 'strong' },
    { act: 'unmark', path: 'footnote 1', mark: 'a' },
  ]) assert.equal(actProblem(act), null, JSON.stringify(act));
});

test('refuses what is no act of the set, saying why', () => {
  for (const [act, why] of [
    [{ act: 'run', path: '2', code: 'node.remove()' }, /an act is one of set, unset, add, level, unmark, not "run"/],
    [{ path: '2', attribute: 'surface' }, /an act is one of/],
    [() => ({ act: 'unset', path: '2', attribute: 'surface' }), /an act is an object/],
    ['unset', /an act is an object/],
    [null, /an act is an object/],
    [[{ act: 'unset', path: '2', attribute: 'surface' }], /an act is an object/],
    [{ act: 'unset', attribute: 'surface' }, /the act unset names the block it is done to, by its path/],
    [{ act: 'unset', path: 2, attribute: 'surface' }, /by its path/],
    [{ act: 'unset', path: '2' }, /the act unset lacks its attribute/],
    [{ act: 'unset', path: '2', attribute: 'surface', value: 'x' }, /the act unset holds no value/],
    [{ act: 'set', path: '2', attribute: 'surface' }, /the act set lacks its value/],
    [{ act: 'set', path: '2', attribute: 'surface', value: { toString: () => 'x' } }, /the act set cannot take .* as its value/],
    [{ act: 'set', path: '2', attribute: 'surface', value: () => 'x' }, /the act set cannot take function as its value/],
    [{ act: 'set', path: '2', attribute: 'surface', value: 1.5 }, /as its value/],
    [{ act: 'set', path: '2', attribute: '', value: 'x' }, /as its attribute/],
    [{ act: 'add', path: '2', block: 'heading' }, /the act add lacks its at/],
    [{ act: 'add', path: '2', block: 'heading', at: 0 }, /as its at/],
    [{ act: 'add', path: '2', block: 'heading', at: 'middle' }, /as its at/],
    [{ act: 'add', path: '2', block: 'section', at: 'end', attributes: { then: () => {} } }, /as its attributes/],
    [{ act: 'add', path: '2', block: 'section', at: 'end', html: '<script>' }, /the act add holds no html/],
    [{ act: 'level', path: '2', level: 7 }, /as its level/],
    [{ act: 'level', path: '2', level: '2' }, /as its level/],
    [{ act: 'unmark', path: '2', mark: 'footnote' }, /as its mark/],
    [{ act: 'unmark', path: '2', mark: 'script' }, /as its mark/],
  ]) {
    assert.match(actProblem(act) ?? 'taken', why, JSON.stringify(act) ?? String(act));
  }
});

test('an act a check gives is done to the block its refusal stands on, unless it names another', () => {
  assert.deepEqual(actsAt('2.1', [setTo('surface', 'raised'), takenOut('surface'), onLevel(2), unmarked('em'), { act: 'unset', path: '2', attribute: 'symbol' }]), [
    { act: 'set', path: '2.1', attribute: 'surface', value: 'raised' },
    { act: 'unset', path: '2.1', attribute: 'surface' },
    { act: 'level', path: '2.1', level: 2 },
    { act: 'unmark', path: '2.1', mark: 'em' },
    { act: 'unset', path: '2', attribute: 'symbol' },
  ]);
});

test('a setting with a value it does not take offers each value it may be set to, and then to be taken out, unless the directive needs it', () => {
  assert.deepEqual(settingActs('surface', { values: ['page', 'raised'] }), [setTo('surface', 'page'), setTo('surface', 'raised'), takenOut('surface')]);
  assert.deepEqual(settingActs('tone', { values: ['calm', 'loud'], required: true }), [setTo('tone', 'calm'), setTo('tone', 'loud')]);
  assert.deepEqual(settingActs('colour'), [takenOut('colour')]);
  assert.deepEqual(settingActs('name', { required: true }), []);
});

test('the level a heading takes that is nearest another, the higher of two as near', () => {
  assert.equal(nearestLevel([2, 3, 4, 5, 6], 1), 2);
  assert.equal(nearestLevel([2, 3, 4, 5, 6], 4), 4);
  assert.equal(nearestLevel([2, 3], 6), 3);
  assert.equal(nearestLevel([4, 2], 3), 2);
  assert.equal(nearestLevel([], 3), 3);
});

test('imports nothing, so that the body check runs it in the browser', () => {
  const source = readFileSync(fileURLToPath(new URL('../src/format/acts.js', import.meta.url)), 'utf8');
  assert.doesNotMatch(source, /^\s*import\b|\bimport\(|\brequire\(/m);
});
