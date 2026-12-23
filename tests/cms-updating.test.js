// The editor's notice while an update holds the saves (src/cms/updating/, ADR 0013), in a page under
// jsdom, by what the web server answers, in both interface languages.

import assert from 'node:assert/strict';
import { createRequire, registerHooks } from 'node:module';
import { afterEach, beforeEach, test } from 'node:test';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
registerHooks({
  load: (url, context, next) => (url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : next(url, context)),
});
const { registerUpdating } = await import('../src/cms/updating/notice.js');
const { watchStatus } = await import('../src/cms/publishing/status.js');

beforeEach(() => {
  globalThis.document = new JSDOM('<!doctype html><body></body>').window.document;
});
afterEach(() => {
  delete globalThis.document;
});

test('says that Konzilo is being updated for as long as the web server says so, stands while it does not answer, and is announced', async () => {
  const answers = [
    { ok: true, json: async () => ({ updating: false }) },
    { ok: true, json: async () => ({ updating: true }) },
    new TypeError('Failed to fetch'),
    { ok: false, status: 502 },
    { ok: true, json: async () => ({ updating: false }) },
  ];
  const asked = [];
  const paces = [];
  const shown = [];
  const notice = () => document.querySelector('[role="status"]');
  let next;
  await new Promise((done) => {
    const get = async (path, { cache }) => {
      asked.push(`${path} ${cache}`);
      const answer = answers.shift();
      if (answer instanceof Error) throw answer;
      return answer;
    };
    // The watch's own clock, which goes on as soon as what was shown has been noted.
    const wait = (look, pace) => {
      paces.push(pace);
      shown.push(notice().textContent);
      if (answers.length === 0) done();
      else next = look();
    };
    registerUpdating({ get, watch: (options) => watchStatus({ ...options, wait, stopWaiting: () => {}, hidden: () => false }) });
    assert.equal(notice().textContent, '', 'there before anything is said in it, so that it is announced');
  });
  await next;
  assert.deepEqual([...new Set(asked)], ['/_konzilo/updating no-store']);
  assert.equal(shown[0], '');
  assert.match(shown[1], /^Konzilo is being updated\. /);
  assert.deepEqual(shown.slice(2), [shown[1], shown[1], '']);
  assert.ok(paces[1] < paces[0], 'asked for more often while it stands');
});
