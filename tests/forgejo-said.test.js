// What `forgejo-secrets` wrote as the site was last started, which whoever starts the site is told,
// read by a stand-in for the site's project that answers as Docker Compose 5 does.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { saidAtStart } from '../src/forgejo-secrets/said.js';

const CONTAINER = `${JSON.stringify({ ID: '0f3c', Service: 'forgejo-secrets', State: 'exited', ExitCode: 0 })}\n`;
const STARTED = '2026-12-28T05:02:11.123456789Z';
const project = ({ listed = CONTAINER, log = '' } = {}) => ({
  compose: (...args) => {
    const asked = args.join(' ');
    if (asked === 'ps --all --format json forgejo-secrets') return listed;
    if (asked === `logs --no-color --no-log-prefix --since ${STARTED} forgejo-secrets`) return log;
    throw new Error(`docker compose ${asked} failed (1)`);
  },
  startedAt: (id) => (id === '0f3c' ? STARTED : assert.fail(id)),
});

test('is each line of the container\'s latest run alone', () => {
  assert.deepEqual(saidAtStart(project({ log: 'Forgejo could not be given a key of its own: no room.\nThe second factor of erik\n' })), ['Forgejo could not be given a key of its own: no room.', 'The second factor of erik']);
  assert.deepEqual(saidAtStart(project()), []);
});

test('is nothing where the release has no such container, or Docker does not say', () => {
  assert.deepEqual(saidAtStart(project({ listed: '' })), []);
  assert.deepEqual(saidAtStart({ compose: () => { throw new Error('no such service: forgejo-secrets'); }, startedAt: assert.fail }), []);
});
