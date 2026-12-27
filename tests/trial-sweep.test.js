// What a trial left in Docker, removed by the project's Docker (src/archive/compose-project.js), a
// stand-in for it on the PATH.

import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

import { dockerOf } from '../src/archive/compose-project.js';

const LEFT = { services: ['trial'], volumes: ['trial-work'], networks: ['trial'] };

let folder;
let count = 0;
before(() => {
  folder = mkdtempSync(join(tmpdir(), `konzilo-trial-sweep-${process.pid}-`));
});
after(() => rmSync(folder, { recursive: true, force: true }));

// The project of a site whose Docker has a container of the trial's until it has been listed
// `listed` times, and answers its removal by `removal`, a shell command; and what it was asked.
function projectWith({ listed, removal }) {
  const bin = mkdtempSync(join(folder, `bin-${(count += 1)}-`));
  const asked = join(bin, 'asked');
  writeFileSync(join(bin, 'docker'), `#!/bin/sh
echo "$*" >> '${asked}'
case "$*" in
  *'config --format json'*) echo '{"name":"acme"}' ;;
  'ps --all'*) if [ "$(grep -c '^ps --all' '${asked}')" -le ${listed} ]; then echo 0a1b2c; fi ;;
  'rm --force'*) ${removal} ;;
  'volume ls'*) echo acme_trial-work; echo acme_state ;;
  'network ls'*) echo acme_trial ;;
esac
`);
  chmodSync(join(bin, 'docker'), 0o755);
  writeFileSync(join(bin, '.env'), 'KONZILO_SITE=acme\n');
  return { docker: dockerOf({ folder: bin, env: { PATH: `${bin}:/usr/bin:/bin`, HOME: bin, KONZILO_CORE: bin } }), asked: () => readFileSync(asked, 'utf8').trim().split('\n') };
}
const refusing = (words) => `echo 'Error response from daemon: ${words}' >&2; exit 1`;

test('removes a trial\'s container, and then its volume and its network, and none of the site\'s', () => {
  const { docker, asked } = projectWith({ listed: 1, removal: 'exit 0' });
  docker.sweep(LEFT);
  assert.deepEqual(asked().filter((words) => /\brm\b/.test(words)), ['rm --force --volumes 0a1b2c', 'volume rm acme_trial-work', 'network rm acme_trial']);
});

// Each container of a trial goes by itself as it ends, which Docker may still be about.
test('waits for a container that is going already, and fails where one cannot be removed', () => {
  for (const words of ['removal of container 0a1b2c is already in progress', 'No such container: 0a1b2c']) {
    const { docker, asked } = projectWith({ listed: 2, removal: refusing(words) });
    docker.sweep(LEFT);
    assert.deepEqual(asked().slice(-2).map((one) => one.split(' ')[0]), ['network', 'network'], words);
    assert.ok(asked().includes('volume rm acme_trial-work'), words);
  }
  const { docker, asked } = projectWith({ listed: 9, removal: refusing('cannot remove container 0a1b2c: permission denied') });
  assert.throws(() => docker.sweep(LEFT), /permission denied/);
  assert.ok(!asked().includes('volume rm acme_trial-work'));
});
