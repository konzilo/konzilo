// The account a command that changes a server's site runs as, the one that owns the site's folder
// (src/launcher/owner.js, src/update/site-account.js): any other is refused, root among them, with
// the whole command to run instead. That each command asks, before it changes anything,
// tests/hand-over.test.js holds, and that the launcher does, before it takes a release,
// tests/launcher.test.js.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { asOwner } from '../src/launcher/owner.js';
import { mustOwn, WrongAccount } from '../src/update/site-account.js';

const konzilo = { uid: 999, name: 'konzilo' };

test('refuses another account than the one that owns the site\'s folder, saying the whole command to run, as it was given', () => {
  assert.equal(mustOwn('/srv/konzilo/site', ['start'], { uid: 999, owner: konzilo }), undefined);
  const refused = (args, owner = konzilo) => {
    try {
      mustOwn('/srv/konzilo/site', args, { uid: 0, owner });
    } catch (error) {
      assert.ok(error instanceof WrongAccount, error.stack);
      return error.message;
    }
    return assert.fail('taken');
  };
  assert.equal(refused(['start', '--replace']), 'konzilo start runs as the account that owns the site\'s folder, konzilo, so nothing is changed: run it so:\n  sudo -u konzilo -i sh -c \'cd /srv/konzilo/site && konzilo start --replace\'');
  // One with no name, by its number, quoted, since a shell reads a word that begins with # as a comment.
  assert.equal(refused(['restore'], { uid: 999, name: null }), 'konzilo restore runs as the account that owns the site\'s folder, the user 999, so nothing is changed: run it so:\n  sudo -u \'#999\' -i sh -c \'cd /srv/konzilo/site && konzilo restore\'');
});

test('gives the command so that a shell runs it with the words it was given, whatever they hold', () => {
  const bin = mkdtempSync(join(tmpdir(), 'konzilo-site-account-'));
  try {
    writeFileSync(join(bin, 'konzilo'), '#!/bin/sh\npwd\nprintf \'%s\\n\' "$@"\n', { mode: 0o755 });
    const words = ['import', '--replace', '/srv/konzilo/Anna\'s site; $HOME.konzilo'];
    // The shell sudo runs, without sudo.
    const line = asOwner('/', konzilo, words).replace(/^sudo -u konzilo -i /, '');
    assert.deepEqual(execFileSync('sh', ['-c', line], { encoding: 'utf8', env: { PATH: `${bin}:${process.env.PATH}` } }).trimEnd().split('\n'), ['/', ...words]);
  } finally {
    rmSync(bin, { recursive: true, force: true });
  }
});
