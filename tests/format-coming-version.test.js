// A coming version as the source holds it (ADR 0098), in the parts of it that the editor, the
// service and the live preview read alike: the order a post's coming versions stand in.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { comingOrder } from '../src/format/coming-version.js';

test('a post\'s coming versions stand by their moments, earliest first, then those on their way whose moment nothing tells, then the drafts, each kind by its key', () => {
  const versions = [
    { key: 'e', draft: true, at: null },
    { key: 'd', draft: false, at: null },
    { key: 'c', draft: false, at: '2099-03-01T08:00:00Z' },
    { key: 'a', draft: true, at: null },
    { key: 'b', draft: false, at: '2099-01-01T08:00:00Z' },
    { key: 'f', draft: false, at: null },
    { key: 'g', draft: false, at: '2099-01-01T08:00:00Z' },
  ];
  assert.deepEqual([...versions].sort(comingOrder((one) => one)).map(({ key }) => key), ['b', 'g', 'c', 'd', 'f', 'a', 'e']);
  const told = [{ id: 'y', moment: null }, { id: 'x', moment: '2099-01-01T08:00:00Z' }];
  assert.deepEqual([...told].sort(comingOrder(({ id, moment }) => ({ key: id, draft: false, at: moment }))).map(({ id }) => id), ['x', 'y'], 'by what each caller tells of its own');
});
