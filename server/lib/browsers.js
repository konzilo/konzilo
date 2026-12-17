// The server test's browsers (ADR 0014): Chromium, Firefox and WebKit, run on the throwaway server
// from Playwright's image, pinned in versions.env, each trusting the CA's roots as Linux tells it
// to (server/browsers/Dockerfile), and driven from this machine by the core's own playwright-core,
// of the same version, through a tunnel to Playwright's server on the server's loopback. A browser
// there reaches the site by its public names, as a visitor's does.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { chromium, firefox, webkit } from 'playwright-core';

import { version } from '../../acceptance/lib/own-server.js';
import { PLACES, upload } from './prepare.js';

const ENGINES = { chromium, firefox, webkit };
const IMAGE = 'konzilo-test-browsers';

// Builds the browsers' image on the server with the roots `roots`, each a PEM file here, and
// starts them, at the port 3000 of the server's loopback, where they stay until the server goes. Gives
// { connect(port) }, which gives, for a tunnel that forwards `port` here to that one, each
// engine's browser there.
export async function serverBrowsers(remote, core, roots) {
  const context = `${PLACES.test}/browsers`;
  await remote.run(`rm -rf ${context} && mkdir -p ${context}/roots`, { quiet: true });
  await upload(remote, join(core, 'server/browsers'), ['Dockerfile'], context);
  await upload(remote, join(core, 'node_modules'), ['playwright-core'], context);
  for (const root of roots) await remote.write(`${context}/roots/${root.split('/').at(-1)}`, readFileSync(root, 'utf8'));
  await remote.run(`docker build -q -t ${IMAGE} --build-arg PLAYWRIGHT=${version('PLAYWRIGHT')} --build-arg PLAYWRIGHT_DIGEST=${version('PLAYWRIGHT_DIGEST')} ${context}`);
  // In a network of its own, with its port on the server's loopback alone: under user namespaces a
  // container in the server's own network runs as the server's root, to whom the image's files,
  // its home among them, then belong to no one, which Firefox refuses.
  await remote.run(`docker rm -f ${IMAGE} >/dev/null 2>&1 || true; docker run -d --name ${IMAGE} --publish 127.0.0.1:3000:3000 --init --shm-size 1g ${IMAGE} >/dev/null`);
  return {
    // Each browser of `engine` there, through the tunnel at `port` here.
    connect: (port) => (engine) => ENGINES[engine].connect(`ws://127.0.0.1:${port}/`, { timeout: 60_000 }),
  };
}
