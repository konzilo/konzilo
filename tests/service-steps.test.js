// A site's migration steps in the service's role for editors (ADR 0091): the step the code in use
// has reached, which a form opened before the code changed holds its own against, and what such a
// form saves, brought through the steps after its own, so that it reaches the source in the shape
// of the code in use. Only someone who may write asks.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';

import { buildControl } from '../src/build/record.js';
import { editorsService } from '../src/service/editors.js';
import { siteSteps } from '../src/service/steps.js';

const PEOPLE = {
  'token ebba': { login: 'ebba', full_name: 'Ebba Editor', push: true },
  'token rut': { login: 'rut', full_name: 'Rut Reviewer', push: false },
};
const SITE = {
  languages: [{ locale: 'en_GB', tag: 'en-GB', main: true }, { locale: 'sv_SE', tag: 'sv-SE', main: false }],
  types: { article: { collection: 'articles' } },
  taxonomies: {},
  datasets: { prices: {} },
};
// The record of the step the source had reached, by commit, and as its branch stands now.
const RECORDS = { main: '{"step":2}\n', ['a'.repeat(40)]: '{"step":1}\n', ['b'.repeat(40)]: null };

describe('the migration steps a form asks the service for', () => {
  let folder;
  let service;
  let server;
  let origin;
  before(async () => {
    folder = mkdtempSync(join(tmpdir(), `konzilo-service-steps-${process.pid}-`));
    mkdirSync(join(folder, 'migrations'));
    writeFileSync(join(folder, 'migrations', '0001-rename-summary.js'), `export const posts = {
      article: ({ data: { summary, ...data }, body }) => ({ data: summary === undefined ? data : { ...data, standfirst: summary }, body }),
    };`);
    writeFileSync(join(folder, 'migrations', '0002-broken.js'), `export const posts = {
      article: (post) => { if (post.data.title === 'Bad') throw new Error('cannot'); return post; },
    };
    export const datasets = {
      prices: ({ columns, rows }) => ({ columns: columns.map((one) => (one === 'price' ? 'close' : one)), rows: rows.map(({ price, ...row }) => (price === undefined ? row : { ...row, close: price })) }),
    };`);
    const answerOf = (body, status = 200) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) });
    const get = async (url, { headers }) => {
      const { pathname } = new URL(url);
      const person = PEOPLE[headers.authorization];
      if (pathname === '/api/v1/user') return person ? answerOf({ login: person.login, full_name: person.full_name }) : answerOf({}, 401);
      if (pathname === '/api/v1/repos/org/source') return person ? answerOf({ permissions: { push: person.push, pull: true } }) : answerOf({}, 404);
      if (pathname === '/api/v1/repos/org/source/git/trees/main') return answerOf({ tree: [], truncated: false });
      if (pathname === '/api/v1/repos/org/source/raw/migrations.json') {
        const text = RECORDS[new URL(url).searchParams.get('ref')];
        return text === null || text === undefined ? answerOf({}, 404) : { ok: true, status: 200, text: async () => text };
      }
      throw new Error(`nothing to say of ${pathname}`);
    };
    service = editorsService({ forgejo: 'http://forgejo', repository: 'org/source', token: 'read-token', control: buildControl(join(folder, 'control')), get, steps: siteSteps({ siteFolder: folder, site: () => SITE }), warn: () => {}, now: () => new Date('2026-12-08T10:00:00Z') });
    server = createServer((incoming, outgoing) => service.request(incoming, outgoing));
    await new Promise((go) => server.listen(0, '127.0.0.1', go));
    origin = `http://127.0.0.1:${server.address().port}`;
  });
  after(async () => {
    await new Promise((go) => {
      server.closeAllConnections();
      server.close(go);
    });
    rmSync(folder, { recursive: true, force: true });
  });

  const ask = async (who, body, query = '') => {
    const answer = await fetch(`${origin}/_konzilo/steps${query}`, body === undefined
      ? { headers: who ? { authorization: `token ${who}` } : {} }
      : { method: 'POST', headers: { ...(who ? { authorization: `token ${who}` } : {}), 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const text = await answer.text();
    return { status: answer.status, body: text ? JSON.parse(text) : null };
  };

  test('names the last step of the code in use, and the step the source had reached now or at a commit', async () => {
    assert.deepEqual(await ask('ebba'), { status: 200, body: { step: 2, reached: 2 } });
    assert.deepEqual(await ask('ebba', undefined, `?at=${'a'.repeat(40)}`), { status: 200, body: { step: 2, reached: 1 } });
    assert.deepEqual(await ask('ebba', undefined, `?at=${'b'.repeat(40)}`), { status: 200, body: { step: 2, reached: 0 } }, 'a commit with no record had been through no step');
    assert.equal((await ask('ebba', undefined, '?at=main')).status, 400);
  });

  test('brings the Datasets page\'s file through the steps as text', async () => {
    const answer = await ask('ebba', { from: 1, files: [{ path: 'datasets/prices.csv', text: 'share,price\nKNZ A,1.5\n' }] });
    assert.equal(answer.status, 200);
    assert.deepEqual(answer.body, { files: [{ path: 'datasets/prices.csv', text: 'share,close\nKNZ A,1.5\n' }] });
  });

  test('brings what a form opened before a step saves through every step after its own, in each language', async () => {
    const answer = await ask('ebba', {
      from: 0,
      files: [
        { path: 'articles/en-GB/aaaaaaaaaaaa.md', content: { title: 'Lamps', summary: 'Lit.', body: 'Text.' } },
        { path: 'articles/sv-SE/aaaaaaaaaaaa.md', content: { title: 'Lyktor', summary: 'Tända.', body: 'Text.' } },
      ],
    });
    assert.equal(answer.status, 200);
    assert.deepEqual(answer.body, { files: [
      { path: 'articles/en-GB/aaaaaaaaaaaa.md', content: { title: 'Lamps', standfirst: 'Lit.', body: 'Text.' } },
      { path: 'articles/sv-SE/aaaaaaaaaaaa.md', content: { title: 'Lyktor', standfirst: 'Tända.', body: 'Text.' } },
    ] });
    const current = await ask('ebba', { from: 2, files: [{ path: 'articles/en-GB/aaaaaaaaaaaa.md', content: { title: 'Lamps', summary: 'Kept.', body: '' } }] });
    assert.deepEqual(current.body.files[0].content, { title: 'Lamps', summary: 'Kept.', body: '' }, 'a form of the code in use is left as it is');
  });

  // The core's own steps (migrations/core-settings.js) run before the site's, whatever step the form
  // names, as at a build: a form opened before the core changed the publisher's country saves its
  // code, never refused for its shape.
  test('brings the settings a form saves through the core\'s steps, before the site\'s, whatever step the form names', async () => {
    for (const from of [0, 2]) {
      const answer = await ask('ebba', { from, files: [{ path: 'settings.json', content: { title: 'Lanterns', search: { publisher: { name: 'Lyktgillet AB', country: { en_GB: 'Sweden', sv_SE: 'Sverige' }, email: 'hej@lyktgillet.example' } } } }] });
      assert.equal(answer.status, 200, `from ${from}`);
      assert.deepEqual(answer.body, { files: [{ path: 'settings.json', content: { title: 'Lanterns', search: { publisher: { name: 'Lyktgillet AB', country: 'SE', email: 'hej@lyktgillet.example' } } } }] }, `from ${from}`);
    }
    const unknown = await ask('ebba', { from: 2, files: [{ path: 'settings.json', content: { search: { publisher: { name: 'Lyktgillet AB', country: { sv_SE: 'Lyktland' } } } } }] });
    assert.deepEqual(unknown, { status: 200, body: { files: [{ path: 'settings.json', content: { search: { publisher: { name: 'Lyktgillet AB' } } } }] } }, 'a name the step cannot turn is left empty');
  });

  // On the built-in templates the core's steps name a post's lists too (migrations/core-lists.js), so
  // that a revision restored into a form, and a form opened before the update, save them as they are now.
  test('names the lists of a post a form saves as Konzilo does, on the built-in templates alone', async () => {
    const saved = (list) => [{ path: 'articles/en-GB/aaaaaaaaaaaa.md', content: { title: 'News', standfirst: 'All of it.', body: `One.\n\n${list}\n` } }];
    const given = { from: 2, files: saved('::post-list{type="article" presentation="list" date="true"}') };
    assert.deepEqual(await ask('ebba', given), { status: 200, body: { files: saved('::post-list{type="article" presentation="rows"}') } });
    writeFileSync(join(folder, 'astro.config.mjs'), 'export default {};\n');
    try {
      assert.deepEqual(await ask('ebba', given), { status: 200, body: { files: given.files } });
    } finally {
      rmSync(join(folder, 'astro.config.mjs'));
    }
  });

  test('refuses a save a step cannot bring forward, telling the editor nothing of the step, and lists it on Publishing until a save of the file is brought forward', async () => {
    const answer = await ask('ebba', { from: 0, files: [{ path: 'articles/en-GB/aaaaaaaaaaaa.md', content: { title: 'Bad', body: '' } }] });
    assert.deepEqual(answer, { status: 422, body: {} });
    const status = async () => (await (await fetch(`${origin}/_konzilo/status`, { headers: { authorization: 'token ebba' } })).json()).steps;
    assert.deepEqual(await status(), [{ step: '0002-broken', file: 'articles/en-GB/aaaaaaaaaaaa.md', message: 'cannot', at: '2026-12-08T10:00:00.000Z' }]);
    assert.equal((await ask('ebba', { from: 0, files: [{ path: 'articles/en-GB/aaaaaaaaaaaa.md', content: { title: 'Good', body: '' } }] })).status, 200);
    assert.deepEqual(await status(), []);
  });

  test('answers only someone who may write, and what is no form\'s save is refused', async () => {
    assert.equal((await ask('rut')).status, 401);
    assert.equal((await ask(null, { from: 0, files: [] })).status, 401);
    assert.equal((await ask('ebba', { from: -1, files: [] })).status, 400);
    assert.equal((await ask('ebba', { from: 0, files: [{ path: '../x.md', content: {} }] })).status, 400);
    assert.equal((await ask('ebba', { from: 0, files: [{ path: 'articles/en-GB/a.md', content: 'text' }] })).status, 400);
    assert.equal((await ask('ebba', { from: 0, files: [{ path: 'articles/en-GB/a.md', content: {}, text: 'both' }] })).status, 400);
  });
});
