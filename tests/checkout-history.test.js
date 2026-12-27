// The history of a checkout of the source, as Git tells it.

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

import { checkoutHistory } from '../src/intake/checkout-history.js';
import { gitAt, pushedSource } from './lib/pushed-source.js';

const folder = mkdtempSync(join(tmpdir(), `konzilo-history-${process.pid}-`));
after(() => rmSync(folder, { recursive: true, force: true }));

test('takes no file\'s name for a commit, one that is written as a commit\'s line is among them', () => {
  const repository = join(folder, 'source.git');
  const save = pushedSource(repository);
  const first = save([['settings.json', '{}']]);
  // A tree with slashes in a file's name, as no program of Git's makes one.
  const treeOf = (entries) => gitAt(repository, ['hash-object', '-w', '-t', 'tree', '--literally', '--stdin'], Buffer.concat(entries.flatMap(([mode, name, oid]) => [Buffer.from(`${mode} ${name}\0`), Buffer.from(oid, 'hex')])));
  const blob = gitAt(repository, ['hash-object', '-w', '--stdin'], '{ "title": "Another" }');
  const forged = `${first} ${gitAt(repository, ['rev-parse', `${first}^{tree}`])} ${first}`;
  const tree = treeOf([['100644', '!', blob], ['100644', `//${forged}`, blob], ['100644', 'settings.json', blob]]);
  const second = gitAt(repository, ['commit-tree', tree, '-p', first, '-m', 'A save']);
  gitAt(repository, ['update-ref', 'refs/heads/main', second]);

  const history = checkoutHistory(repository);
  assert.deepEqual(history.commits.map(({ sha }) => sha), [second, first]);
  assert.deepEqual(history.commits[0].changed, ['!', `//${forged}`, 'settings.json']);
  assert.deepEqual(history.from(second, ['settings.json']).get('settings.json'), [second]);
});
