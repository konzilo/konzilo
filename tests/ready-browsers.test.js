// The guided script that makes a Mac's browsers ready for `npm run browsers`
// (scripts/ready-browsers.sh, ADR 0014), with stand-ins on its PATH for what it runs, `node`, which
// says whether a browser is ready, `open` and `sudo`: what it finds done it says and leaves alone,
// it does the rest and looks again, and at its end it says what is still to be done.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../scripts/ready-browsers.sh', import.meta.url));

describe('the guided script for the installed browsers', () => {
  let folder;
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'konzilo-ready-'));
    mkdirSync(join(folder, 'bin'));
    // A browser is ready once a file bears its name, which is said after the Node the command runs on.
    standIn('node', 'echo "node: the one it runs on"; if [ -e "$READY/$3" ]; then echo "$3 1.0: ready"; else echo "$3: waits for a person"; exit 2; fi');
    for (const name of ['xdg-open', 'wslview', 'explorer.exe', 'open']) standIn(name, 'echo "open $*" >> "$READY/ran"');
    standIn('sudo', 'echo "sudo $*" >> "$READY/ran"; [ -z "$ALLOWS" ] || : > "$READY/safari"');
  });
  afterEach(() => rmSync(folder, { recursive: true, force: true }));

  const standIn = (name, line) => {
    writeFileSync(join(folder, 'bin', name), `#!/bin/sh\n${line}\n`);
    chmodSync(join(folder, 'bin', name), 0o755);
  };
  const isReady = (...names) => {
    for (const name of names) writeFileSync(join(folder, name), '');
  };
  const run = (env = {}) => {
    const { status, stdout, stderr } = spawnSync('bash', [script], { encoding: 'utf8', input: '\n'.repeat(12), env: { PATH: `${join(folder, 'bin')}:/usr/bin:/bin`, READY: folder, ...env } });
    assert.equal(status, 0, stderr);
    return { said: stdout, ran: existsSync(join(folder, 'ran')) ? readFileSync(join(folder, 'ran'), 'utf8').trim().split('\n') : [] };
  };

  test('says of each browser that it is done, opens nothing and asks for no password, where all are ready', () => {
    isReady('chrome', 'firefox', 'safari');
    const { said, ran } = run();
    assert.deepEqual(ran, []);
    assert.equal(said.match(/Already done/g).length, 3);
    assert.doesNotMatch(said, /still to do/);
  });

  test('allows Safari to be driven, and then finds it ready', () => {
    isReady('chrome', 'firefox');
    const { said, ran } = run({ ALLOWS: 'yes' });
    assert.deepEqual(ran, ['sudo safaridriver --enable']);
    assert.match(said, /✓ safari 1\.0: ready/);
    assert.doesNotMatch(said, /still to do/);
  });

  test('opens the page of the browser that is missing, and names at its end what is still to be done', () => {
    isReady('firefox');
    const { said, ran } = run();
    assert.deepEqual(ran, ['open https://www.google.com/chrome/', 'sudo safaridriver --enable']);
    assert.match(said, /Under Developer, which is there from then on, tick 'Allow remote automation'/);
    assert.match(said, /still to do by hand:\n.*Google Chrome: run this script again.*\n.*Safari: allow remote automation/);
  });
});
