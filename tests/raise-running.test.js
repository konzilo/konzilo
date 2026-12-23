// How a raise reads what a site runs (raise/lib/running.js), from what Docker says of its containers: each
// service with its image by its digest and how it stands, stopped ones too.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { runningIn } from '../raise/lib/running.js';

test('reads each service\'s image and how it stands, one that stopped and one with no health check too', async () => {
  let asked;
  const running = await runningIn('site', async (script) => {
    asked = script;
    return 'web w:1@sha256:11 running 0 healthy\nbackup b:1@sha256:22 restarting 1 -\nseed s:1@sha256:33 exited 0 -\n';
  });
  assert.deepEqual(running, {
    web: { image: 'w:1@sha256:11', status: 'running', exit: 0, health: 'healthy' },
    backup: { image: 'b:1@sha256:22', status: 'restarting', exit: 1, health: null },
    seed: { image: 's:1@sha256:33', status: 'exited', exit: 0, health: null },
  });
  assert.match(asked, /com\.docker\.compose\.project=site /);
});
