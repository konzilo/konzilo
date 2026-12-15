// A form, or the *Datasets* page, across a change of the site's code (ADR 0091): at Save it tells,
// from the configuration it loads and the source's record, whether its own code, or the source, is
// behind the code in use, and only then asks the service which step each has reached, and what it
// saves, in each language, is brought through the steps after the earlier before it is written, and
// its editor is asked, once the save has gone in, to load the page again. Where there is something
// to bring forward and the service cannot be asked, or a step cannot bring it forward, the save is
// refused; a site with no steps, or a form and a source at the code's last step, never asks it. A
// form whose files only the steps' save changed since it opened is not refused as older than the
// latest.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { fromJS } from 'immutable';

import { savedByStepsAlone } from '../src/cms/steps/alone.js';
import { VERSION_WRITER } from '../src/format/version-save.js';
import { broughtForward, codeStepOf, datasetBroughtForward, sourceStepOf } from '../src/cms/steps/forward.js';
import { registerSteps } from '../src/cms/steps/register.js';

// An entry as Sveltia hands one to `preSave`.
const entryOf = ({ path, data, i18n = {} }) => fromJS({ path, data, i18n: Object.fromEntries(Object.entries(i18n).map(([locale, one]) => [locale, { data: one }])) });

const COMMIT = 'a'.repeat(40);

// The service, as a stand-in: the last step of the code in use, the step the source had reached now
// and at COMMIT, and what it brings forward.
const serviceOf = ({ step, reached = step, reachedAt = {}, answer = (body) => ({ status: 200, body: { files: body.files.map(({ path, content, text }) => (text === undefined ? { path, content: { ...content, title: content.title.toUpperCase() } } : { path, text: text.toUpperCase() })) } }) }) => {
  const asked = [];
  const ask = async (address, init) => {
    asked.push({ address, method: init.method ?? 'GET', authorization: init.headers.authorization, body: init.body ? JSON.parse(init.body) : null });
    const at = new URL(address, 'http://editor').searchParams.get('at');
    const { status, body } = init.method === 'POST' ? answer(JSON.parse(init.body)) : { status: 200, body: { step, reached: at === null ? reached : reachedAt[at] } };
    return { ok: status < 400, status, json: async () => body };
  };
  return { asked, ask };
};
const credential = () => 'token mine';

// A service that cannot be asked.
const offline = async () => {
  throw new Error('offline');
};
// What the page tells by itself: the last step of the code in use, and the source's record.
const told = (step) => async () => step;

describe('a form\'s save across a change of the site\'s code', () => {
  test('is left as it is where the form\'s code is the code in use, and the source has been through its steps', async () => {
    const { asked, ask } = serviceOf({ step: 2 });
    const entry = entryOf({ path: 'articles/aaaaaaaaaaaa.md', data: { title: 'Lamps', body: '' } });
    assert.equal(await broughtForward(entry, { own: 2, ask, credential }), null);
    assert.deepEqual(asked.map(({ address, method }) => [address, method]), [['/_konzilo/steps', 'GET']]);
  });

  test('is brought through the steps after the form\'s own code\'s, in each language, before it is saved', async () => {
    const { asked, ask } = serviceOf({ step: 3 });
    const entry = entryOf({ path: 'articles/en-GB/aaaaaaaaaaaa.md', data: { title: 'Lamps', body: 'Text.' }, i18n: { 'sv-SE': { title: 'Lyktor', body: 'Text.' } } });
    const brought = await broughtForward(entry, { own: 1, ask, credential });
    assert.deepEqual(asked[1], {
      address: '/_konzilo/steps',
      method: 'POST',
      authorization: 'token mine',
      body: { from: 1, files: [{ path: 'articles/en-GB/aaaaaaaaaaaa.md', content: { title: 'Lamps', body: 'Text.' } }, { path: 'articles/sv-SE/aaaaaaaaaaaa.md', content: { title: 'Lyktor', body: 'Text.' } }] },
    });
    assert.deepEqual(brought.toJS().data, { title: 'LAMPS', body: 'Text.' });
    assert.deepEqual(brought.toJS().i18n['sv-SE'].data, { title: 'LYKTOR', body: 'Text.' });
  });

  test('of the new code, over a file the steps have not brought forward yet, is brought through them from the source\'s step', async () => {
    const { asked, ask } = serviceOf({ step: 2, reached: 1 });
    const entry = entryOf({ path: 'articles/aaaaaaaaaaaa.md', data: { title: 'Lamps', summary: 'Old.', body: '' } });
    const brought = await broughtForward(entry, { own: 2, ask, credential });
    assert.equal(asked[1].body.from, 1);
    assert.equal(brought.toJS().data.title, 'LAMPS');
  });

  test('whose files only the steps\' save changed since it opened is brought forward from the step the source had reached as it opened them', async () => {
    const { asked, ask } = serviceOf({ step: 2, reached: 2, reachedAt: { [COMMIT]: 0 } });
    const entry = entryOf({ path: 'articles/aaaaaaaaaaaa.md', data: { title: 'Lamps', body: '' } });
    await broughtForward(entry, { own: 1, at: [COMMIT], ask, credential });
    assert.equal(asked[0].address, `/_konzilo/steps?at=${COMMIT}`);
    assert.equal(asked[1].body.from, 0);
  });

  test('that the steps leave as it is is saved as it is', async () => {
    const { ask } = serviceOf({ step: 2, answer: (body) => ({ status: 200, body: { files: body.files } }) });
    const entry = entryOf({ path: 'articles/aaaaaaaaaaaa.md', data: { title: 'Lamps', body: '' } });
    assert.equal(await broughtForward(entry, { own: 1, ask, credential }), null);
  });

  test('is refused, with words for the editor alone, where a step cannot bring it forward', async () => {
    const { ask } = serviceOf({ step: 2, answer: () => ({ status: 422, body: {} }) });
    const entry = entryOf({ path: 'articles/aaaaaaaaaaaa.md', data: { title: 'Lamps', body: '' } });
    await assert.rejects(broughtForward(entry, { own: 1, ask, credential }), (error) => error.refusal?.name === 'steps.notBrought' && error.above === 'steps.refused' && Object.keys(error.refusal.values).length === 0);
  });

  test('is refused, to be tried again, where the service cannot be asked, or answers otherwise', async () => {
    const entry = entryOf({ path: 'articles/aaaaaaaaaaaa.md', data: { title: 'Lamps', body: '' } });
    const offline = async () => {
      throw new Error('offline');
    };
    const failing = async () => ({ ok: false, status: 502, json: async () => ({}) });
    for (const ask of [offline, failing]) {
      await assert.rejects(broughtForward(entry, { own: 1, ask, credential }), (error) => error.refusal?.name === 'steps.notAsked' && error.above === 'steps.unchecked');
    }
    const { ask: postFails } = serviceOf({ step: 2, answer: () => ({ status: 502, body: {} }) });
    await assert.rejects(broughtForward(entry, { own: 1, ask: postFails, credential }), (error) => error.refusal?.name === 'steps.notAsked');
  });
});

describe('whether a save asks the service at all', () => {
  const entry = entryOf({ path: 'articles/aaaaaaaaaaaa.md', data: { title: 'Lamps', body: '' } });

  test('never asks it on a site with no steps, and so is never refused for want of it', async () => {
    const { asked, ask } = serviceOf({ step: 0 });
    assert.equal(await broughtForward(entry, { own: 0, ask, credential, code: told(0), source: told(0) }), null);
    assert.equal(await broughtForward(entry, { own: 0, ask: offline, credential, code: told(0), source: offline }), null);
    assert.deepEqual(await datasetBroughtForward({ path: 'datasets/prices.csv', text: 'x\n', own: 0, ask: offline, credential, code: told(0), source: offline }), { text: 'x\n' });
    assert.equal(asked.length, 0);
  });

  test('never asks it where the form\'s code and the source are at the code\'s last step', async () => {
    assert.equal(await broughtForward(entry, { own: 2, ask: offline, credential, code: told(2), source: told(2) }), null);
    assert.equal(await broughtForward(entry, { own: 2, ask: offline, credential, code: told(2), source: told(3) }), null, 'a source past the code waits at the build');
    assert.deepEqual(await datasetBroughtForward({ path: 'datasets/prices.csv', text: 'x\n', own: 2, ask: offline, credential, code: told(2), source: told(2) }), { text: 'x\n' });
  });

  test('asks it, and is refused where it cannot be asked, where the form\'s code is behind the code in use', async () => {
    const { ask } = serviceOf({ step: 2 });
    assert.equal((await broughtForward(entry, { own: 1, ask, credential, code: told(2), source: told(2) })).toJS().data.title, 'LAMPS');
    await assert.rejects(broughtForward(entry, { own: 1, ask: offline, credential, code: told(2), source: told(2) }), (error) => error.refusal?.name === 'steps.notAsked');
    assert.deepEqual(await datasetBroughtForward({ path: 'datasets/prices.csv', text: 'x\n', own: 1, ask: offline, credential, code: told(2), source: told(2) }), { refusal: { name: 'steps.datasetNotAsked', values: {} } });
  });

  test('asks it, and is refused where it cannot be asked, where the source\'s record is behind the code in use', async () => {
    const { asked, ask } = serviceOf({ step: 2, reached: 1 });
    assert.equal((await broughtForward(entry, { own: 2, ask, credential, code: told(2), source: told(1) })).toJS().data.title, 'LAMPS');
    assert.equal(asked[1].body.from, 1);
    await assert.rejects(broughtForward(entry, { own: 2, ask: offline, credential, code: told(2), source: told(1) }), (error) => error.refusal?.name === 'steps.notAsked');
    assert.deepEqual(await datasetBroughtForward({ path: 'datasets/prices.csv', text: 'x\n', own: 2, ask: offline, credential, code: told(2), source: told(1) }), { refusal: { name: 'steps.datasetNotAsked', values: {} } });
  });

  test('asks it where the page cannot tell the code\'s last step or the source\'s record', async () => {
    for (const [code, source] of [[offline, told(2)], [told(2), offline], [told(undefined), told(2)]]) {
      const { asked, ask } = serviceOf({ step: 2 });
      assert.equal(await broughtForward(entry, { own: 2, ask, credential, code, source }), null);
      assert.equal(asked.length, 1);
    }
  });

  test('asks it where only the steps\' save changed the form\'s files since it opened', async () => {
    const { asked, ask } = serviceOf({ step: 2, reached: 2, reachedAt: { [COMMIT]: 1 } });
    await broughtForward(entry, { own: 2, at: [COMMIT], ask, credential, code: told(2), source: told(2) });
    assert.equal(asked[0].address, `/_konzilo/steps?at=${COMMIT}`);
    assert.equal(asked[1].body.from, 1);
  });

  test('reads the code\'s last step from the configuration as it now stands, and the source\'s from its record', async () => {
    const configs = [];
    const get = (konzilo, ok = true) => async (address, init) => {
      configs.push([address, init.cache]);
      return { ok, status: ok ? 200 : 404, json: async () => ({ backend: {}, konzilo }) };
    };
    assert.equal(await codeStepOf(get({ steps: 3 }))(), 3);
    assert.equal(await codeStepOf(get({}))(), 0, 'a configuration names no step where the code has none');
    await assert.rejects(codeStepOf(get({ steps: 3 }, false))());
    assert.deepEqual(configs[0], ['./config.json', 'no-store']);
    const reader = (text) => ({ text: async (path) => (path === 'migrations.json' ? text : null) });
    assert.equal(await sourceStepOf(reader('{ "step": 2 }\n'))(), 2);
    assert.equal(await sourceStepOf(reader(null))(), 0, 'a source with no record has been through no step');
    await assert.rejects(sourceStepOf(reader('{ "step": "two" }'))());
  });
});

describe('the Datasets page\'s save across a change of the site\'s code', () => {
  test('brings the file\'s text through the steps after the earlier of its own code\'s and the source\'s', async () => {
    const { asked, ask } = serviceOf({ step: 2, reached: 1 });
    assert.deepEqual(await datasetBroughtForward({ path: 'datasets/prices.csv', text: 'share,price\n', own: 2, ask, credential }), { text: 'SHARE,PRICE\n' });
    assert.deepEqual(asked[1].body, { from: 1, files: [{ path: 'datasets/prices.csv', text: 'share,price\n' }] });
    const { ask: current } = serviceOf({ step: 2 });
    assert.deepEqual(await datasetBroughtForward({ path: 'datasets/prices.csv', text: 'share,close\n', own: 2, ask: current, credential }), { text: 'share,close\n' });
  });

  test('is refused where a step cannot bring it forward, or the service cannot be asked', async () => {
    const { ask } = serviceOf({ step: 2, answer: () => ({ status: 422, body: {} }) });
    assert.deepEqual(await datasetBroughtForward({ path: 'datasets/prices.csv', text: 'x\n', own: 1, ask, credential }), { refusal: { name: 'steps.datasetNotBrought', values: {} } });
    const offline = async () => {
      throw new Error('offline');
    };
    assert.deepEqual(await datasetBroughtForward({ path: 'datasets/prices.csv', text: 'x\n', own: 1, ask: offline, credential }), { refusal: { name: 'steps.datasetNotAsked', values: {} } });
  });
});

describe('a form whose files a save changed since it opened', () => {
  const draft = { collectionName: 'articles', fileName: undefined, originalEntry: { locales: { 'en-GB': { path: 'articles/en-GB/a.md', content: { title: 'Lamps', summary: 'Lit.' } }, 'sv-SE': { path: 'articles/sv-SE/a.md', content: { title: 'Lyktor' } } } } };
  const current = { locales: { 'en-GB': { path: 'articles/en-GB/a.md', content: { title: 'Lamps', standfirst: 'Lit.' } }, 'sv-SE': { path: 'articles/sv-SE/a.md', content: { title: 'Lyktor' } } } };
  const texts = { [COMMIT]: 'title: Lamps\nsummary: Lit.' };
  const parse = async ({ text }) => Object.fromEntries(text.split('\n').map((line) => line.split(': ')));
  const readAt = async (path, commit) => texts[commit];
  const revisionsBy = (...logins) => async () => logins.map((login, at) => ({ commit: at === logins.length - 1 ? COMMIT : String(at).repeat(40), account: login ? { login, name: login } : null }));

  test('is the steps\' alone where every save since is the migrator\'s, and the file before them held what the form opened', async () => {
    assert.deepEqual(await savedByStepsAlone({ draft, current, revisions: revisionsBy('migrator', 'ebba'), readAt, parse }), [COMMIT]);
    assert.deepEqual(await savedByStepsAlone({ draft, current, revisions: revisionsBy('migrator', 'migrator', 'ebba'), readAt, parse }), [COMMIT]);
  });

  test('is someone else\'s where they saved it last, saved it between the steps\' saves, or the file before the steps held something else', async () => {
    assert.equal(await savedByStepsAlone({ draft, current, revisions: revisionsBy('ebba', 'migrator', 'ebba'), readAt, parse }), null);
    assert.equal(await savedByStepsAlone({ draft, current, revisions: revisionsBy('migrator', 'rut', 'ebba'), readAt: async () => 'title: Lamps\nsummary: Changed.', parse }), null);
    assert.equal(await savedByStepsAlone({ draft, current, revisions: revisionsBy('migrator'), readAt, parse }), null, 'a file only the steps ever saved was never opened before them');
  });

  // The save that brings a coming version that went out into its post's own file changes what the
  // post holds, so a form of the post opened before it is older than the latest save (ADR 0073),
  // also where the file before that save held what the form opened (ADR 0098).
  test('is no save of the steps\' where the version writer brought a coming version into the file, alone or beside the steps\' saves', async () => {
    assert.equal(await savedByStepsAlone({ draft, current, revisions: revisionsBy(VERSION_WRITER, 'ebba'), readAt, parse }), null);
    // The steps' save after it: the file before the steps' save is then the one the version writer left.
    const brought = { ...texts, [String(1).repeat(40)]: 'title: Lamps\nsummary: Lit anew.' };
    assert.equal(await savedByStepsAlone({ draft, current, revisions: revisionsBy('migrator', VERSION_WRITER, 'ebba'), readAt: async (path, commit) => brought[commit], parse }), null);
    assert.equal(await savedByStepsAlone({ draft, current, revisions: revisionsBy(VERSION_WRITER, 'migrator', 'ebba'), readAt, parse }), null);
  });
});

describe('the question to load the page again', () => {
  // A page with just enough of a document for the question, and a CMS that keeps its handlers.
  const pageOf = () => {
    const shown = [];
    const element = (tag) => ({
      tag, children: [], attributes: {}, textContent: '', focused: false,
      append(...more) { this.children.push(...more); },
      setAttribute(name, value) { this.attributes[name] = value; },
      addEventListener() {},
      focus() { globalThis.document.activeElement = this; },
      showModal() { shown.push(this); },
      close() {},
    });
    globalThis.document = { createElement: element, body: element('body'), activeElement: null };
    const handlers = {};
    const CMS = { registerEventListener: ({ name, handler }) => { handlers[name] = handler; } };
    return { shown, handlers, CMS };
  };

  test('opens only once the save has gone in, with the words in focus and no button', async () => {
    const { shown, handlers, CMS } = pageOf();
    const { ask } = serviceOf({ step: 2 });
    registerSteps(CMS, {}, { own: 1, ask, credential, code: told(2), source: told(2) });
    const brought = await handlers.preSave({ entry: entryOf({ path: 'articles/aaaaaaaaaaaa.md', data: { title: 'Lamps', body: '' } }) });
    assert.equal(brought.toJS().data.title, 'LAMPS');
    await new Promise((go) => setTimeout(go, 10));
    assert.equal(shown.length, 0, 'nothing is asked while the save is under way');
    handlers.postSave({});
    assert.equal(shown.length, 1);
    assert.equal(globalThis.document.activeElement?.tag, 'p');
    handlers.postSave({});
    assert.equal(shown.length, 1, 'once');
    delete globalThis.document;
  });

  test('is not asked after a save that needed nothing brought forward', async () => {
    const { shown, handlers, CMS } = pageOf();
    const { ask } = serviceOf({ step: 2 });
    registerSteps(CMS, {}, { own: 2, ask, credential, code: told(2), source: told(2) });
    assert.equal(await handlers.preSave({ entry: entryOf({ path: 'articles/aaaaaaaaaaaa.md', data: { title: 'Lamps', body: '' } }) }), undefined);
    handlers.postSave({});
    assert.equal(shown.length, 0);
    delete globalThis.document;
  });

  test('is not asked, nor the save refused, on a site with no steps where the service cannot be asked', async () => {
    const { shown, handlers, CMS } = pageOf();
    registerSteps(CMS, {}, { ask: offline, credential, code: told(0), source: offline });
    assert.equal(await handlers.preSave({ entry: entryOf({ path: 'articles/aaaaaaaaaaaa.md', data: { title: 'Lamps', body: '' } }) }), undefined);
    handlers.postSave({});
    assert.equal(shown.length, 0);
    delete globalThis.document;
  });
});
