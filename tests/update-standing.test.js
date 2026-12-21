// Whether a release stands on a server (src/update/standing.js), by which an update that was stopped
// before it had passed is told to have come up all the same: its containers, as `docker compose ps`
// lists them, against the project as the release's Compose files resolve it.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { containersIn, untilStanding, whatDoesNotStand } from '../src/update/standing.js';

const image = (name, version = '0.43.1') => `ghcr.io/konzilo/konzilo-${name}:${version}@sha256:${'a'.repeat(64)}`;
const config = { services: {
  web: { image: image('web'), restart: 'unless-stopped' },
  forgejo: { image: 'data.forgejo.org/forgejo/forgejo:17.0.4-rootless', restart: 'unless-stopped' },
  seed: { image: image('builder'), restart: 'no' },
  editors: { image: image('service'), restart: 'unless-stopped' },
} };
// The containers as Compose lists them, those of `change` otherwise than up.
const containers = (change = {}) => containersIn(Object.entries({
  web: { State: 'running', ExitCode: 0, Health: 'healthy' },
  forgejo: { State: 'running', ExitCode: 0, Health: '' },
  seed: { State: 'exited', ExitCode: 0, Health: '' },
  editors: { State: 'running', ExitCode: 0, Health: 'healthy' },
  ...change,
}).filter(([, one]) => one !== null).map(([Service, one]) => JSON.stringify({ Service, Image: config.services[Service].image, CreatedAt: '2026-12-17 13:05:00 +0100 CET', ...one })).join('\n'));

test('tells a release that stands on the server, each of its containers up, or done where it runs once', () => {
  assert.deepEqual(whatDoesNotStand({ config, containers: containers() }), []);
});

test('names each container that is not up, that is another version\'s, or that is not there', () => {
  const said = (change) => whatDoesNotStand({ config, containers: containers(change) });
  assert.deepEqual(said({ editors: { State: 'running', ExitCode: 0, Health: 'starting' } }), ['editors is starting']);
  assert.deepEqual(said({ editors: { State: 'running', ExitCode: 0, Health: 'unhealthy' }, web: { State: 'restarting', ExitCode: 1, Health: '' } }), ['web is restarting', 'editors is unhealthy']);
  assert.deepEqual(said({ editors: { State: 'created', ExitCode: 0, Health: '' } }), ['editors has not started']);
  assert.deepEqual(said({ seed: { State: 'exited', ExitCode: 1, Health: '' } }), ['seed stopped with status 1']);
  // A program that runs on ends with 0 where the site is stopped, and is not up.
  assert.deepEqual(said({ web: { State: 'exited', ExitCode: 0, Health: '' } }), ['web stopped with status 0']);
  assert.deepEqual(said({ web: { State: 'running', ExitCode: 0, Health: 'healthy', Image: image('web', '0.43.0') } }), [`web runs another version, ${image('web', '0.43.0')}`]);
  assert.deepEqual(said({ editors: null }), ['editors has no container']);
});

test('names each program that reads the site\'s files as it starts, and was made before these moved', () => {
  const said = (since) => whatDoesNotStand({ config, containers: containers({ seed: { State: 'exited', ExitCode: 0, Health: '', CreatedAt: '2026-12-17 13:00:01 +0100 CET' } }), reading: ['editors', 'seed'], since });
  assert.deepEqual(said('2026-12-17T12:00:00Z'), []);
  assert.deepEqual(said('2026-12-17T12:00:02Z'), ['seed has not read the site\'s files since they moved']);
  assert.deepEqual(said(null), [], 'where they did not move');
  // One whose making Compose does not say is not known to have read them.
  assert.deepEqual(whatDoesNotStand({ config, containers: containers({ editors: { State: 'running', ExitCode: 0, Health: '', CreatedAt: '' } }), reading: ['editors'], since: '2026-12-17T12:00:00Z' }), ['editors has not read the site\'s files since they moved']);
});

test('waits for a container that is starting, such as after a reboot, and gives what does not stand once none is', async () => {
  const looks = [{ State: 'running', ExitCode: 0, Health: 'starting' }, { State: 'running', ExitCode: 0, Health: 'starting' }, { State: 'running', ExitCode: 0, Health: 'healthy' }];
  let looked = 0;
  const look = () => containers({ editors: looks[Math.min(looked++, looks.length - 1)] });
  assert.deepEqual(await untilStanding(look, { config }, { every: 1, within: 1000 }), []);
  assert.equal(looked, 3);
  // One that never comes up is waited for as long as a host is, and no longer; one that stopped, not at all.
  assert.deepEqual(await untilStanding(() => containers({ editors: { State: 'running', ExitCode: 0, Health: 'starting' } }), { config }, { every: 1, within: 20 }), ['editors is starting']);
  looked = 0;
  assert.deepEqual(await untilStanding(() => (looked += 1) && containers({ editors: { State: 'exited', ExitCode: 1, Health: '' } }), { config }, { every: 1, within: 1000 }), ['editors stopped with status 1']);
  assert.equal(looked, 1);
});
