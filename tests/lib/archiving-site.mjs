// A server's site with no backup destination, by serverOf() (src/update/update.js), in a folder of a
// test's own, with stand-ins for Compose and the export, for tests/update-archive.test.js and the
// processes it starts and has killed.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { serverOf } from '../../src/update/update.js';

// A server's site in `folder`, whose export writes `half` where it is given, and then does it.
export function siteIn(folder, half = null) {
  const site = join(folder, 'site');
  mkdirSync(site, { recursive: true });
  writeFileSync(join(site, 'server.env'), 'KONZILO_PUBLIC_HOST=example.org\n');
  const docker = { compose: () => 'KONZILO_PUBLIC_HOST=example.org\n', project: () => ({ site: 'www', volumes: {} }) };
  const exportArchive = async ({ file }) => {
    writeFileSync(file, 'half', { flag: 'wx' });
    half?.();
    writeFileSync(file, 'the whole site');
    return { file, manifest: { holds: ['site'] }, withoutRelease: null };
  };
  return serverOf({ folder: site, docker, git: {}, exportArchive });
}
