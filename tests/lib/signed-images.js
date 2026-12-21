// A registry the suite serves on the loopback, with one of the core's images, an index of a
// platform's image each, and what cosign prints of the lists of their contents, attested: what the
// check of a release's images asks for before a command on a server runs any of them.

import { createHash } from 'node:crypto';
import { createServer } from 'node:http';

const PLATFORMS = ['amd64', 'arm64'].map((architecture, at) => ({ digest: `sha256:${String(at + 1).repeat(64)}`, platform: { os: 'linux', architecture } }));
const INDEX = JSON.stringify({ schemaVersion: 2, manifests: PLATFORMS });
export const ATTESTED = `${PLATFORMS.map(({ digest }) => JSON.stringify({ payload: Buffer.from(JSON.stringify({ predicateType: 'https://spdx.dev/Document', subject: [{ digest: { sha256: digest.slice('sha256:'.length) } }] })).toString('base64') })).join('\n')}\n`;

// { image, close }: the image's reference, by its index's digest, as a release's Compose
// file names it, tagged `tag`.
export async function imageRegistry(tag = '0.1.0') {
  const registry = createServer((request, response) => response.end(INDEX));
  await new Promise((done) => registry.listen(0, '127.0.0.1', done));
  return {
    image: `127.0.0.1:${registry.address().port}/konzilo/konzilo-web:${tag}@sha256:${createHash('sha256').update(INDEX).digest('hex')}`,
    close: () => new Promise((done) => {
      registry.closeAllConnections();
      registry.close(done);
    }),
  };
}
