// Which commits a file is from (src/file-history.js), in histories with merges, whoever made them.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { fileHistory } from '../src/file-history.js';

// A history in memory: each commit with what it stands on and every file it holds.
function historyIn() {
  const held = new Map();
  const add = (sha, parents, files) => {
    held.set(sha, { parents, files });
    return sha;
  };
  const filesAt = (sha) => held.get(sha)?.files ?? {};
  const differing = ([one, other]) => new Set([...Object.keys(filesAt(one)), ...Object.keys(filesAt(other))].filter((path) => filesAt(one)[path] !== filesAt(other)[path]));
  const upTo = (head) => fileHistory([...held].map(([sha, { parents }]) => ({ sha, parents, changed: parents.length > 1 ? [] : differing([parents[0] ?? null, sha]) })), head, (pairs) => pairs.map(differing));
  const from = (head, ...paths) => Object.fromEntries(upTo(head).from(head, paths));
  return { add, filesAt, upTo, from };
}

describe('a file is from', () => {
  test('the commit that last changed it, or took it away, and none where there never was one', () => {
    const { add, from } = historyIn();
    add('a', [], { one: '1', two: '1', three: '1' });
    add('b', ['a'], { one: '2', two: '1', three: '1' });
    add('c', ['b'], { one: '2', two: '1' });
    assert.deepEqual(from('c', 'one', 'two', 'three', 'four'), { one: ['b'], two: ['a'], three: ['c'], four: [] });
    assert.deepEqual(from('b', 'one', 'three'), { one: ['b'], three: ['a'] });
  });

  test('the side of a merge that changed it, or the merge where it holds what neither side would give', () => {
    const { add, from } = historyIn();
    add('base', [], { main: '1', side: '1', both: '1', untouched: '1', alike: '1' });
    add('main', ['base'], { main: '2', side: '1', both: '2', untouched: '1', alike: '2' });
    add('side', ['base'], { main: '1', side: '2', both: '3', untouched: '1', alike: '2' });
    const clean = { main: '2', side: '2', both: '4', untouched: '1', alike: '2' };
    const origins = { main: ['main'], side: ['side'], both: ['merge'], untouched: ['base'] };
    for (const parents of [['main', 'side'], ['side', 'main']]) {
      add('merge', parents, clean);
      const { alike, ...rest } = from('merge', 'main', 'side', 'both', 'untouched', 'alike');
      assert.deepEqual(rest, origins);
      assert.deepEqual(alike.toSorted(), ['main', 'side'], 'both of them, where they made the same of it');
      // The older of the two versions, or one side's where both had changed it.
      add('merge', parents, { ...clean, main: '1', both: '2' });
      assert.deepEqual(from('merge', 'main', 'both'), { main: ['merge'], both: ['merge'] });
      add('merge', parents, { ...clean, untouched: undefined });
      assert.deepEqual(from('merge', 'untouched'), { untouched: ['merge'] });
    }
  });

  test('the merge, where it joins what has nothing in common, or more than two at once, unless all are alike', () => {
    const { add, from } = historyIn();
    add('a', [], { one: '1', two: '1' });
    add('b', [], { one: '2', three: '1' });
    add('c', ['a'], { one: '1', two: '2' });
    add('merge', ['a', 'b'], { one: '2', two: '1', three: '1' });
    assert.deepEqual(from('merge', 'one', 'two', 'three'), { one: ['merge'], two: ['a'], three: ['b'] });
    add('three', ['a', 'c', 'a'], { one: '1', two: '2' });
    assert.deepEqual(from('three', 'one', 'two'), { one: ['a'], two: ['three'] });
  });

  // The two sides parted at two commits, of which one says that the other side left the file as it was.
  test('the merge, where only one of the commits the two sides parted at has the file as the side left out has it', () => {
    const { add, from } = historyIn();
    add('old-0', [], { file: '0' });
    add('old-1', ['old-0'], { file: '1' });
    add('main', ['old-1'], { file: '2' });
    add('theirs', ['old-0'], { file: 'x' });
    add('undone', ['theirs'], { file: '0' });
    add('older', ['undone', 'old-1'], { file: '1' });
    assert.deepEqual(from('older', 'file'), { file: ['old-1'] });
    add('newer', ['main', 'theirs'], { file: 'x' });
    add('merge', ['newer', 'older'], { file: '1' });
    assert.deepEqual(from('merge', 'file'), { file: ['merge'] });
  });

  test('the commit before one that is passed over, and any commit that counts for it', () => {
    const { add, upTo } = historyIn();
    add('a', [], { one: '1', two: '1' });
    add('b', ['a'], { one: '2', two: '1' });
    add('c', ['b'], { one: '3', two: '1' });
    const history = upTo('c');
    assert.deepEqual(Object.fromEntries(history.from('c', ['one', 'two'], { passes: (sha) => sha === 'c' })), { one: ['b'], two: ['a'] });
    assert.deepEqual(Object.fromEntries(history.from('c', ['one', 'two'], { covers: ({ sha }) => (sha === 'b' ? ['two', 'one'] : []) })), { one: ['c'], two: ['b'] });
  });
});

test('nothing is changed between two commits only where the one stands on the other, and none between touched it', () => {
  const { add, upTo } = historyIn();
  add('a', [], { one: '1', two: '1' });
  add('b', ['a'], { one: '1', two: '2' });
  add('side', ['a'], { one: '1', two: '1', three: '1' });
  add('merge', ['side', 'b'], { one: '1', two: '2', three: '1' });
  add('c', ['merge'], { one: '2', two: '2', three: '1' });
  add('d', ['c'], { one: '1', two: '2', three: '1' });
  const history = upTo('d');
  const quiet = (from, to, ...paths) => history.quietBetween(from, to, (path) => paths.includes(path));
  assert.deepEqual([quiet('b', 'merge', 'one', 'two'), quiet('b', 'merge', 'three'), quiet('a', 'merge', 'two')], [true, false, false]);
  assert.deepEqual([quiet('a', 'a', 'one'), quiet('b', 'side', 'one'), quiet('side', 'a', 'one'), quiet('gone', 'a', 'one'), quiet(null, 'a', 'one')], [true, false, false, false, false]);
  assert.equal(quiet('merge', 'd', 'one'), false, 'though it is as it was again');
});

// Whoever may push may stack any commits on main, merges of older ones among them. What they push is
// theirs, so where a file is said to be from others alone, it has to be as main had it before.
test('no history somebody stacks on main makes a file of theirs, or an older one, another\'s', () => {
  // A generator of numbers, the same each time.
  let seed = 7;
  const next = (below) => {
    seed = (seed * 48271) % 2147483647;
    return seed % below;
  };
  let others = 0;
  for (let tried = 0; tried < 20_000; tried += 1) {
    const { add, filesAt, from } = historyIn();
    const old = [add('old-0', [], { file: '0' })];
    for (let at = 1; at < 2 + next(4); at += 1) old.push(add(`old-${at}`, [old.at(-1)], { file: String(next(3)) }));
    const main = old.at(-1);
    const all = [...old];
    let head = main;
    for (let at = 0; at < 2 + next(7); at += 1) {
      const one = all[next(all.length)];
      const other = all[next(all.length)];
      const merges = one !== other && next(3) > 0;
      const file = next(2) === 0 ? filesAt(next(2) === 0 ? one : other).file : String(next(4));
      head = add(`new-${at}`, merges ? [one, other] : [one], { file });
      all.push(head);
    }
    // Main only moves on.
    head = add('last', next(2) === 0 ? [main, head] : [head, main], { file: next(2) === 0 ? filesAt(head).file : filesAt(main).file });
    const { file } = from(head, 'file');
    if (file.every((sha) => sha.startsWith('old-'))) {
      others += 1;
      assert.equal(filesAt(head).file, filesAt(main).file, JSON.stringify({ tried, file }));
    }
  }
  assert.ok(others > 1000, `${others} of them left the file others'`);
});
