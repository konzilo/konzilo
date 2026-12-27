// The *Publishing* page's word that the source's `main` was moved back in Forgejo, which nobody who
// saves can do (ADR 0008): from the build that found it, through the service, to the page, for a week.

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';

import { buildControl } from '../src/build/record.js';
import { useInterfaceLanguage } from '../src/cms/interface-language.js';
import { publishingPage } from '../src/cms/publishing/view.js';
import { editorsService } from '../src/service/editors.js';
import { aReact, textOf } from './lib/react.js';

const kept = { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout, fetch: globalThis.fetch };
afterEach(() => {
  Object.assign(globalThis, kept);
  delete globalThis.__SVELTIA_CMS_REACT__;
  useInterfaceLanguage('en');
});

// What the service answers an Editor's *Publishing* page, `at` the moment it is asked, of a record that holds `movedBack`.
async function answered(movedBack, at) {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-moved-back-${process.pid}-`));
  const control = buildControl(join(folder, 'control'));
  control.writeRecord({ source: 'a'.repeat(40), at: '2026-12-27T21:00:05Z', outcome: 'live', reason: null, posts: {}, refusals: [], warnings: [], ...(movedBack ? { movedBack } : {}) });
  const answerOf = (body) => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) });
  const get = async (url) => {
    const { pathname } = new URL(url);
    if (pathname === '/api/v1/repos/org/source') return answerOf({ permissions: { push: true, pull: true } });
    if (pathname === '/api/v1/repos/org/source/git/trees/main') return answerOf({ tree: [], truncated: false });
    return answerOf({});
  };
  const service = editorsService({ forgejo: 'http://forgejo', repository: 'org/source', token: 'read-token', control, get, warn: () => {}, now: () => new Date(at) });
  const server = createServer((incoming, outgoing) => service.request(incoming, outgoing));
  await new Promise((go) => server.listen(0, '127.0.0.1', go));
  try {
    const answer = await kept.fetch(`http://127.0.0.1:${server.address().port}/_konzilo/status`, { headers: { authorization: 'token ebba' } });
    assert.equal(answer.status, 200);
    return await answer.json();
  } finally {
    server.closeAllConnections();
    await new Promise((go) => server.close(go));
    rmSync(folder, { recursive: true, force: true });
  }
}

// The page's words for what the service answered, in `language`.
async function wordsOf(answer, language) {
  useInterfaceLanguage(language);
  const { react, draw } = aReact();
  globalThis.__SVELTIA_CMS_REACT__ = react;
  globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => answer });
  Object.assign(globalThis, { setTimeout: () => null, clearTimeout: () => {} });
  const words = textOf(await draw(publishingPage({ site: 'https://www.example.com', collectionOf: (folder) => folder, credential: () => 'token ebba' })));
  Object.assign(globalThis, kept);
  return words;
}

const MOVED = { at: '2026-12-27T21:00:00.000Z' };

test('says when the site\'s content was moved back to an earlier save, by whom that can be done, and what it means, in English and in Swedish', async () => {
  const answer = await answered(MOVED, '2026-12-28T09:00:00Z');
  assert.match(await wordsOf(answer, 'en'), /The site’s content was moved back to an earlier save in Forgejo, as Konzilo found on 27 December 2026 at \d\d:\d\d\. Only whoever runs the server can do that\. The site shows the content as it is now, without what was saved later\./);
  assert.match(await wordsOf(answer, 'sv'), /Webbplatsens innehåll har flyttats tillbaka till en tidigare sparning i Forgejo, vilket Konzilo upptäckte .*27 december 2026.*\. Det kan bara den som driver servern göra\. Webbplatsen visar innehållet som det är nu, utan det som sparades senare\./);
});

test('says it for a week, and nothing where it was not', async () => {
  assert.deepEqual((await answered(MOVED, '2027-01-03T20:59:00Z')).movedBack, MOVED);
  assert.equal((await answered(MOVED, '2027-01-03T21:01:00Z')).movedBack, null);
  const nothing = await answered(null, '2026-12-28T09:00:00Z');
  assert.equal(nothing.movedBack, null);
  assert.doesNotMatch(await wordsOf(nothing, 'en'), /moved back/);
});
