// Every collection of the demo content, saved in the editor and built by the site: each entry as it
// stands, each with its optional fields cleared, and a new entry of each collection with its
// required fields alone, each traced to what became of it on the site, its public page or what its
// status says of one that is not out. A field the site refuses to be without, though its form says
// that it may be left empty, fails here, by the collection's name and the field's.
//
// Which collections and which fields there are is read from the site's description, so that a
// collection added to the demo content is covered as it is added (lib/collections.js,
// lib/collections-editor.js). The saves of each of the three are gathered into one build, with the
// site's builder held still while they are made, since a build after each save would take the
// file's time many times over and prove no more. The other two menus that change a whole form are
// pressed once each, where they could take what the form gives nobody a way to put back. It runs in
// Chromium alone: what it holds is the form's values, Sveltia's save and the site's reading of it,
// and no engine's way with a page.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';

import { readSiteDescription } from '../src/site-description.js';
import { plainImage, sharp } from '../tests/lib/images.js';
import { pdfOf } from '../tests/lib/pdf.js';
import { keptByTheMenus, savedAnew, savedAsTheyStand, savedCleared } from './lib/collections-editor.js';
import { reported } from './lib/editor.js';
import { makeSite, sessionAs } from './lib/site.js';
import { until } from './lib/waits.js';

// The web server closes the connections that wait for a request as it takes new rules, which one
// asked for at that moment meets: it is asked once more.
const ask = async (url, init) => {
  try {
    return await fetch(url, init);
  } catch (error) {
    if (!['ECONNRESET', 'UND_ERR_SOCKET'].includes(error.cause?.code)) throw error;
    return fetch(url, init);
  }
};
const hashOf = (bytes) => createHash('sha256').update(bytes).digest('hex');

describe('every collection of the demo content, saved in the editor', () => {
  let site;
  let browser;
  let seen;
  let session;
  // The originals of images and documents in the source repository, by their paths.
  let originals;
  // The builder's record of the build of the demo content as it was seeded.
  let first;

  before(async () => {
    site = await makeSite({ name: `accept-collections-${process.pid}`, people: 'anna:admin' });
    site.up('--build');
    const token = site.state('instance-token');
    const api = async (path) => {
      const answer = await ask(`${site.origin.git}/api/v1/repos/${site.name}/source/${path}`, { headers: { authorization: `token ${token}` } });
      assert.equal(answer.status, 200, path);
      return answer.json();
    };
    const record = () => JSON.parse(site.compose('exec', '-T', 'builder', 'cat', '/control/published.json'));
    const built = async () => {
      const head = (await api('branches/main')).commit.id;
      return until(`the build of the source at ${head}`, () => {
        const now = record();
        return now.source === head ? now : null;
      }, { within: 180_000 });
    };
    // The pages of the release of the last build, each by its address with its hash. The web server
    // takes a release's rules, and with them its pages, a second or two after it is out (ADR 0051),
    // and answers with the release before until then.
    let pages = {};
    const pagesOf = ({ release }) => {
      if (!release) return {};
      const listed = site.compose('exec', '-T', 'web', 'sh', '-c', `cd /srv/site/releases/${release.name}/pages && find . -name index.html -exec sha256sum {} +`);
      return Object.fromEntries(listed.trim().split('\n').map((line) => /^([0-9a-f]{64}) [ *]\.(\/.*)index\.html$/.exec(line).slice(1)).map(([hash, address]) => [address, hash]));
    };
    first = await built();
    // They are in Git LFS, and are no text to read.
    const isOriginal = ({ path }) => /^(?:media|documents)\//.test(path);
    const filesNow = async () => (await api('git/trees/main?recursive=true')).tree.filter(({ type, path }) => type === 'blob' && !path.startsWith('.'));
    originals = async () => (await filesNow()).filter(isOriginal).map(({ path }) => path);

    const opened = await sessionAs('chromium', site, 'anna');
    ({ browser, seen } = opened);
    const { page } = opened;
    // The menus and the questions of the form come and go at once.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    session = {
      page,
      description: readSiteDescription(join(site.directory, 'site-description.json')),
      source: async () => {
        const files = (await filesNow()).filter((one) => !isOriginal(one));
        return Object.fromEntries(await Promise.all(files.map(async ({ path, sha }) => [path, Buffer.from((await api(`git/blobs/${sha}`)).content, 'base64').toString()])));
      },
      together: async (work) => {
        site.compose('pause', 'builder');
        let result;
        try {
          result = await work();
        } finally {
          site.compose('unpause', 'builder');
        }
        const record = await built();
        pages = pagesOf(record);
        return { result, record };
      },
      // The page as that release has it, or, where it has none, what is there.
      get: (address) => until(`the page ${address} as the release that is out has it`, async () => {
        const answer = await ask(new URL(address, site.origin.site));
        const bytes = Buffer.from(await answer.arrayBuffer());
        const released = pages[decodeURI(address)];
        return released === undefined || hashOf(bytes) === released ? { status: answer.status, text: bytes.toString() } : null;
      }),
    };
  });

  after(async () => {
    await browser?.close();
    site?.remove();
  });

  test('takes each entry as it stands, and then says and shows what it did', async () => {
    const { faults, saved, record } = await savedAsTheyStand(session);
    assert.deepEqual(faults, []);
    assert.ok(saved > 0, 'the demo content has entries');
    assert.equal(record.release.name, first.release.name, 'the build finds nothing changed for a visitor, and keeps the release that is out');
  });

  test('takes each entry with its optional fields cleared', async () => {
    const { faults, saved, record } = await savedCleared(session);
    assert.deepEqual(faults, []);
    assert.ok(saved > 0, 'the demo content fills optional fields');
    assert.notEqual(record.release.name, first.release.name, 'the site shows the entries without them');
  });

  test('takes a new entry of each collection, with its required fields alone', async () => {
    const had = await originals();
    const { faults } = await savedAnew(session, {
      image: { name: 'A new image.png', mimeType: 'image/png', buffer: await plainImage(sharp, { width: 1600, height: 1000 }) },
      document: { name: 'A new document.pdf', mimeType: 'application/pdf', buffer: pdfOf() },
    });
    // The editor looks for each file a save uploads in the source first, where it is not yet.
    const met = seen.errors.splice(0).sort();
    const added = (await originals()).filter((path) => !had.includes(path));
    assert.deepEqual(faults, []);
    assert.ok(added.length > 0, 'a new image and a new document are uploaded');
    assert.deepEqual(met, added.map((path) => `404 ${site.origin.git}/api/v1/repos/${site.name}/source/contents/${path}?ref=main`).sort());
  });

  test('keeps a published post published by Restore Default, and a coming version its post by Revert All Changes', async () => {
    assert.deepEqual(await keptByTheMenus(session), []);
  });

  test('has the browser report nothing else', () => {
    assert.deepEqual(reported(seen), { outside: [], refused: [], errors: [] });
  });
});
