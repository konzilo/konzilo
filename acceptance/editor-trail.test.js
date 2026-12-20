// What the editor's session helper keeps of what a browser met (acceptance/lib/editor.js,
// acceptance/lib/trail.js, ADR 0101), in each engine, on two small pages of this test's own: an
// editor with the live preview's frame in it, from an origin of its own, whose page leaves a
// promise rejected with nothing to handle it, as a view transition the browser skips does. The
// rejection is noted with the frame it was in, and the error the page reports with the trail
// before it, where the frame went and how its size changed, and the error is still reported.

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, describe, test } from 'node:test';

import { ENGINES, openEditor } from './lib/editor.js';

const listen = (server) => new Promise((resolve) => {
  server.listen(0, '127.0.0.1', () => resolve(server.address().port));
});

describe('the editor\'s session helper', () => {
  let admin;
  let preview;
  const site = { origin: {} };

  before(async () => {
    preview = createServer((_incoming, outgoing) => {
      outgoing.writeHead(200, { 'Content-Type': 'text/html' });
      outgoing.end(`<!doctype html><title>A page</title><h1>A page</h1><script>
        addEventListener('message', ({ data }) => {
          if (data === 'reject') Promise.reject(new DOMException('Viewport size changed', 'InvalidStateError'));
        });
      </script>`);
    });
    admin = createServer((_incoming, outgoing) => {
      outgoing.writeHead(200, { 'Content-Type': 'text/html' });
      outgoing.end(`<!doctype html><title>The editor</title><iframe id="frame" src="${site.origin.preview}/a-post/?draft=1" style="border: 0; width: 640px; height: 400px"></iframe>`);
    });
    const [adminPort, previewPort] = await Promise.all([admin, preview].map(listen));
    site.origin.admin = `http://localhost:${adminPort}`;
    site.origin.preview = `http://localhost:${previewPort}`;
  });

  after(async () => {
    for (const server of [admin, preview]) {
      server.closeAllConnections();
      await new Promise((resolve) => {
        server.close(resolve);
      });
    }
  });

  for (const engine of Object.keys(ENGINES)) {
    test(`notes a frame's rejection with its frame, and the error with the trail before it, in ${engine}`, async () => {
      const { browser, page, seen } = await openEditor(engine, site, { start: `${site.origin.admin}/` });
      try {
        await page.frameLocator('#frame').locator('h1').waitFor();
        await page.evaluate(() => {
          document.getElementById('frame').style.height = '440px';
        });
        await page.frames().find((frame) => frame !== page.mainFrame()).waitForFunction(() => innerHeight === 440);
        // The frame tells the trail of its new size a moment after it has it.
        for (let waited = 0; waited < 5000 && !seen.trail.some(({ kind, size }) => kind === 'resized' && size === '640×440'); waited += 50) await page.waitForTimeout(50);
        await page.evaluate(() => document.getElementById('frame').contentWindow.postMessage('reject', '*'));
        for (let waited = 0; waited < 5000 && !(seen.errors.length > 0 && seen.details.some(({ kind }) => kind === 'rejection')); waited += 50) await page.waitForTimeout(50);

        assert.equal(seen.errors.length, 1, 'the error is still reported');
        assert.match(seen.errors[0], /Viewport size changed/);
        const rejection = seen.details.find(({ kind }) => kind === 'rejection');
        assert.equal(rejection.engine, engine);
        assert.equal(rejection.frame, 'preview /a-post/?draft=…');
        assert.equal(rejection.top, false);
        assert.equal(rejection.name, 'InvalidStateError');
        assert.equal(rejection.message, 'Viewport size changed');
        assert.equal(rejection.size, '640×440');
        const reported = seen.details.find(({ kind }) => kind === 'pageerror');
        assert.match(reported.message, /Viewport size changed/);
        const before = reported.before.map(({ kind, frame, size }) => [kind, frame ?? null, size ?? null]);
        assert.ok(before.some(([kind, frame]) => kind === 'navigated' && frame === 'preview /a-post/?draft=…'), `where the frame went, in ${JSON.stringify(before)}`);
        assert.ok(before.some(([kind, frame, size]) => kind === 'resized' && frame === 'preview /a-post/?draft=…' && size === '640×440'), `the frame's new size, in ${JSON.stringify(before)}`);
        assert.ok(seen.trail.some(({ kind, size }) => kind === 'viewport' && size === '1400×900'), 'the viewport');
        assert.deepEqual(seen.refused, [], 'and nothing the policy would refuse');
      } finally {
        await browser.close();
      }
    });
  }
});
