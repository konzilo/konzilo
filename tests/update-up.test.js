// Whether a release is up on a server (src/update/up.js), by which an update that was stopped
// before it had passed is told to have come up all the same: its containers, as `docker compose ps`
// lists them, against the project as the release's Compose files resolve it.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { containersIn, untilUp, notUp } from '../src/update/up.js';

const image = (name, version = '0.43.1') => `ghcr.io/konzilo/konzilo-${name}:${version}@sha256:${'a'.repeat(64)}`;
const config = { services: {
  web: { image: image('web'), restart: 'unless-stopped' },
  forgejo: { image: 'data.forgejo.org/forgejo/forgejo:17.0.4-rootless', restart: 'unless-stopped' },
  seed: { image: image('builder'), restart: 'no' },
  // It runs on, and Docker never starts it again by itself (compose/compose.yaml).
  builder: { image: image('builder'), restart: 'no', healthcheck: { test: ['CMD', 'test', '-f', '/tmp/built'] } },
  editors: { image: image('service'), restart: 'unless-stopped' },
} };
// The containers as Compose lists them, those of `change` otherwise than up.
const containers = (change = {}) => containersIn(Object.entries({
  web: { State: 'running', ExitCode: 0, Health: 'healthy' },
  forgejo: { State: 'running', ExitCode: 0, Health: '' },
  seed: { State: 'exited', ExitCode: 0, Health: '' },
  builder: { State: 'running', ExitCode: 0, Health: 'healthy' },
  editors: { State: 'running', ExitCode: 0, Health: 'healthy' },
  ...change,
}).filter(([, one]) => one !== null).map(([Service, one]) => JSON.stringify({ Service, Image: config.services[Service].image, CreatedAt: '2026-12-17 13:05:00 +0100 CET', ...one })).join('\n'));

test('tells a release that is up on the server, each of its containers up, or done where it runs once', () => {
  assert.deepEqual(notUp({ config, containers: containers() }), []);
});

test('names each container that is not up, that is another version\'s, or that is not there', () => {
  const said = (change) => notUp({ config, containers: containers(change) }).map((one) => one.said);
  assert.deepEqual(said({ editors: { State: 'running', ExitCode: 0, Health: 'starting' } }), ['editors is starting']);
  assert.deepEqual(said({ editors: { State: 'running', ExitCode: 0, Health: 'unhealthy' }, web: { State: 'restarting', ExitCode: 1, Health: '' } }), ['web is restarting', 'editors is unhealthy']);
  assert.deepEqual(said({ editors: { State: 'created', ExitCode: 0, Health: '' } }), ['editors has not started']);
  assert.deepEqual(said({ seed: { State: 'exited', ExitCode: 1, Health: '' } }), ['seed stopped with status 1']);
  // A program that runs on ends with 0 where the site is stopped, and is not up.
  assert.deepEqual(said({ web: { State: 'exited', ExitCode: 0, Health: '' } }), ['web stopped with status 0']);
  assert.deepEqual(said({ web: { State: 'running', ExitCode: 0, Health: 'healthy', Image: image('web', '0.43.0') } }), [`web runs another version, ${image('web', '0.43.0')}`]);
  assert.deepEqual(said({ editors: null }), ['editors has no container']);
});

// As a restart of the server leaves it: every program but the builder started again by Docker, and
// the builder, stopped as it made its first build, ended with 0.
test('takes the builder, which runs on and which Docker does not start again after a restart of the server, for down where it ended, however it did, and says that it may be started again', () => {
  for (const ExitCode of [0, 255]) assert.deepEqual(notUp({ config, containers: containers({ builder: { State: 'exited', ExitCode, Health: '' } }) }), [{ service: 'builder', said: `builder stopped with status ${ExitCode}`, again: true }]);
  // One that ran once and failed is no such thing, nor is another version's.
  assert.deepEqual(notUp({ config, containers: containers({ seed: { State: 'exited', ExitCode: 1, Health: '' } }) }), [{ service: 'seed', said: 'seed stopped with status 1', again: false }]);
  assert.deepEqual(notUp({ config, containers: containers({ builder: { State: 'exited', ExitCode: 0, Health: '', Image: image('builder', '0.43.0') } }) }), [{ service: 'builder', said: `builder runs another version, ${image('builder', '0.43.0')}`, again: false }]);
});

test('names each program that reads the site\'s files as it starts, and was made before these moved', () => {
  const said = (since) => notUp({ config, containers: containers({ seed: { State: 'exited', ExitCode: 0, Health: '', CreatedAt: '2026-12-17 13:00:01 +0100 CET' } }), reading: ['editors', 'seed'], since }).map((one) => one.said);
  assert.deepEqual(said('2026-12-17T12:00:00Z'), []);
  assert.deepEqual(said('2026-12-17T12:00:02Z'), ['seed has not read the site\'s files since they moved']);
  assert.deepEqual(said(null), [], 'where they did not move');
  // One whose making Compose does not say is not known to have read them.
  assert.deepEqual(notUp({ config, containers: containers({ editors: { State: 'running', ExitCode: 0, Health: '', CreatedAt: '' } }), reading: ['editors'], since: '2026-12-17T12:00:00Z' }).map((one) => one.said), ['editors has not read the site\'s files since they moved']);
});

test('waits for a container that is starting, such as after a reboot, and gives what is not up once none is', async () => {
  const looks = [{ State: 'running', ExitCode: 0, Health: 'starting' }, { State: 'running', ExitCode: 0, Health: 'starting' }, { State: 'running', ExitCode: 0, Health: 'healthy' }];
  let looked = 0;
  const look = () => containers({ editors: looks[Math.min(looked++, looks.length - 1)] });
  assert.deepEqual(await untilUp(look, { config }, { every: 1, within: 1000 }), []);
  assert.equal(looked, 3);
  // One that never comes up is waited for as long as an update waits, and no longer; one that stopped, not at all.
  assert.deepEqual(await untilUp(() => containers({ editors: { State: 'running', ExitCode: 0, Health: 'starting' } }), { config }, { every: 1, within: 20 }), [{ service: 'editors', said: 'editors is starting', again: false }]);
  looked = 0;
  assert.deepEqual(await untilUp(() => (looked += 1) && containers({ editors: { State: 'exited', ExitCode: 1, Health: '' } }), { config }, { every: 1, within: 1000 }), [{ service: 'editors', said: 'editors stopped with status 1', again: false }]);
  assert.equal(looked, 1);
});
