// What the editor's session helper lets through of a form's lock as a test ends its page
// (acceptance/lib/editor.js, ADR 0073), in each engine, since each ends a page in its own way:
// the form left by its hash, another page of the editor loaded, the page loaded again, the site's
// public host loaded, the session's context closed and its browser closed. Each time the lock is
// let go by a call that reaches the service at once, and no test waits for the service's sweep of
// a tab that has stopped answering. The page is a stand-in for the editor that keeps its form's
// lock by the editor's own lock client, as the editor wires it, and the service a stand-in that
// records what reaches it, with no Compose.
//
// A tab closed, which the helper leaves to the browser, is the lock client's own: the call that
// ends the tab leaves whole where the browser cuts the closing page's script off, as Firefox does,
// at the first loop it comes to. Here no other listener goes before the page's own, which would
// take that cut in its place, as the editor's preview window's does most times;
// acceptance/lock.test.js closes the editor's own tab against the service itself.

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { ENGINES, openEditor, reported } from './lib/editor.js';

const FORM = 'articles/a-post';
const OPEN = `#/collections/articles/entries/a-post`;

// The editor's own modules, the lock client and whatever it imports, each served at its place below
// src/cms: the file of one, or null where there is none.
const CMS = fileURLToPath(new URL('../src/cms/', import.meta.url));
function moduleAt(path) {
  const file = /^\/cms\/((?:[\w-]+\/)*[\w-]+\.js)$/.exec(path)?.[1];
  return file && existsSync(join(CMS, file)) ? join(CMS, file) : null;
}

// A page that opens and leaves the form its address names, and ends its tab as its page goes, as
// src/cms/lock/register.js does.
const EDITOR = `<!doctype html><title>The editor</title><h1>The editor</h1><script type="module">
  import { lockClient, newTab } from '/cms/lock/client.js';
  const client = lockClient({ tab: newTab(), credential: () => 'token a-token' });
  const formOf = (hash) => {
    const found = /^#\\/collections\\/([^/?]+)\\/entries\\/([^?]+)/.exec(hash);
    return found ? found[1] + '/' + found[2] : null;
  };
  let open = null;
  const follow = () => {
    const form = formOf(location.hash);
    if (open && open !== form) void client.release(open);
    if (form && form !== open) void client.hold(form);
    open = form;
  };
  addEventListener('hashchange', follow);
  follow();
  addEventListener('pagehide', ({ persisted }) => {
    if (!persisted) void client.end();
    else if (open) void client.release(open);
  });
  void client.watch(() => {});
</script>`;

const listen = (server, host) => new Promise((resolve) => {
  server.listen(0, host, () => resolve(server.address().port));
});

describe('the editor\'s session helper, as a test ends its page', () => {
  // Each call that reached the stand-in for the service: its method, its form or none, its tab
  // and whether it was signed in.
  const calls = [];
  let admin;
  let other;
  const site = { origin: {} };

  before(async () => {
    admin = createServer((incoming, outgoing) => {
      const url = new URL(incoming.url, 'http://admin');
      const file = moduleAt(url.pathname);
      if (file) {
        outgoing.writeHead(200, { 'Content-Type': 'text/javascript' });
        outgoing.end(readFileSync(file));
        return;
      }
      if (url.pathname.startsWith('/_konzilo/locks')) {
        const form = url.pathname === '/_konzilo/locks' ? null : decodeURIComponent(url.pathname.slice('/_konzilo/locks/'.length));
        incoming.resume();
        if (incoming.method === 'GET') {
          // The watch, which the service holds until the locks change: here a while, and the same.
          const answer = setTimeout(() => outgoing.writeHead(200, { 'Content-Type': 'application/json' }).end('{"version":1,"locks":[]}'), 1000);
          outgoing.on('close', () => clearTimeout(answer));
          return;
        }
        calls.push({ method: incoming.method, form, tab: url.searchParams.get('tab'), signedIn: incoming.headers.authorization === 'token a-token' });
        if (incoming.method === 'PUT') outgoing.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ since: new Date().toISOString() }));
        else outgoing.writeHead(204).end();
        return;
      }
      outgoing.writeHead(200, { 'Content-Type': 'text/html' });
      outgoing.end(url.pathname === '/' ? EDITOR : '<!doctype html><title>Another page</title><h1>Another page</h1>');
    });
    other = createServer((_incoming, outgoing) => {
      outgoing.writeHead(200, { 'Content-Type': 'text/html' }).end('<!doctype html><title>The site</title><h1>The site</h1>');
    });
    const [adminPort, otherPort] = await Promise.all([listen(admin, '127.0.0.1'), listen(other, '127.0.0.1')]);
    site.origin.admin = `http://localhost:${adminPort}`;
    site.origin.site = `http://localhost:${otherPort}`;
  });

  after(async () => {
    for (const server of [admin, other]) {
      server.closeAllConnections();
      await new Promise((resolve) => {
        server.close(resolve);
      });
    }
  });

  // How a test ends its page, or leaves its form: the session as openEditor() gives it.
  const WAYS = {
    'leaves the form by its hash': ({ page }) => page.evaluate(() => {
      window.location.hash = '#/collections/articles';
    }),
    'loads another page of the editor': ({ page }) => page.goto(`${site.origin.admin}/another/`),
    'loads the page again': ({ page }) => page.reload(),
    'loads the site\'s public host': ({ page }) => page.goto(`${site.origin.site}/`),
    'closes its context': ({ context }) => context.close(),
    'closes its browser': ({ browser }) => browser.close(),
  };

  const heldBy = async (from) => {
    for (let waited = 0; waited < 10_000; waited += 50) {
      const held = calls.slice(from).find(({ method, form }) => method === 'PUT' && form === FORM);
      if (held) return held;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error('the form was never held');
  };
  // The tab's release of the form, or its end, once it reaches the service, or null within a
  // span far longer than any release takes and far shorter than the sweep.
  const letGo = async (tab) => {
    for (let waited = 0; waited < 5000; waited += 50) {
      const call = calls.find((one) => one.tab === tab && one.method === 'DELETE');
      if (call) return call;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return null;
  };

  for (const engine of Object.keys(ENGINES)) {
    for (const [way, end] of Object.entries(WAYS)) {
      test(`lets the form's lock go at once where a test ${way}, in ${engine}`, async () => {
        const from = calls.length;
        const session = await openEditor(engine, site, { start: `${site.origin.admin}/${OPEN}` });
        try {
          const { tab } = await heldBy(from);
          await end(session);
          const call = await letGo(tab);
          assert.ok(call, `the lock was let go: ${JSON.stringify(calls.slice(from))}`);
          assert.ok([FORM, null].includes(call.form), `the form's release, or the tab's end: ${JSON.stringify(call)}`);
          assert.equal(call.signedIn, true, 'signed in as the editor signs in');
          assert.deepEqual(reported(session.seen), { outside: [], refused: [], errors: [] });
        } finally {
          await session.browser.close();
        }
      });
    }

    // Three tabs, since a script that can be cut off is not cut off every time.
    test(`lets the form's lock go at once as its tab is closed, three times of three, in ${engine}`, async () => {
      const session = await openEditor(engine, site, { start: `${site.origin.admin}/another/` });
      try {
        for (const time of ['first', 'second', 'third']) {
          const from = calls.length;
          const page = await session.context.newPage();
          session.watch(page);
          await page.goto(`${site.origin.admin}/${OPEN}`);
          const { tab } = await heldBy(from);
          await page.close();
          const call = await letGo(tab);
          assert.ok(call, `the ${time} tab's lock was let go: ${JSON.stringify(calls.slice(from))}`);
          assert.equal(call.form, null, 'by the tab\'s end');
          assert.equal(call.signedIn, true, 'signed in as the editor signs in');
        }
        assert.deepEqual(reported(session.seen), { outside: [], refused: [], errors: [] });
      } finally {
        await session.browser.close();
      }
    });
  }
});
