// The editor's one save of the site's redirect rules (ADR 0036), which the *Redirects* page and
// *Addresses not found* both make: a change to the rules of the source's `redirects.json`, made to
// the file as it stands, checked as the intake checks it, and saved by one commit through
// Forgejo's API with what Sveltia signed in with; made again from the file as it then is where
// another commit came first.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { saveRules } from '../src/cms/rules-save.js';
import { pause, rulesForgejo, SIGNED_IN, SOURCE } from './lib/rules-forgejo.js';

const fileOf = (rules) => `${JSON.stringify({ rules }, null, 2)}\n`;
const GONE = { from: '/gone/', status: 410 };
const MOVED = { from: '/moved/', to: '/here/', status: 301 };
const add = (rule) => (rules) => ({ rules: [...rules, rule] });

describe('a save of the site\'s rules', () => {
  test('changes the rules as the file holds them, by one commit as the Admin, with its message', async () => {
    const source = rulesForgejo({ text: fileOf([GONE]) });
    assert.deepEqual(await saveRules({ ...SOURCE, change: add(MOVED), message: 'Redirect /moved/', ask: source.ask, pause }), { saved: true });
    assert.equal(source.commits.length, 1);
    assert.equal(source.commits[0].message, 'Redirect /moved/');
    assert.equal(source.file().text, fileOf([GONE, MOVED]));
    assert.ok(source.asked.every(({ authorization }) => authorization === SIGNED_IN));
  });

  test('is made again from the file as it then is where another commit came first, keeping what that commit saved', async () => {
    const source = rulesForgejo({ text: fileOf([GONE]), answers: [409], between: () => ({ text: fileOf([GONE, { from: '/theirs/', status: 410 }]) }) });
    assert.deepEqual(await saveRules({ ...SOURCE, change: add(MOVED), message: 'm', ask: source.ask, pause }), { saved: true });
    assert.deepEqual(JSON.parse(source.file().text).rules, [GONE, { from: '/theirs/', status: 410 }, MOVED]);
  });

  test('refuses, with the intake\'s reason, a change the intake would refuse once another commit came first, and saves nothing', async () => {
    const source = rulesForgejo({ text: fileOf([GONE]), answers: [409], between: () => ({ text: fileOf([GONE, { from: '/here/', to: '/moved/', status: 301 }]) }) });
    const { refusal } = await saveRules({ ...SOURCE, change: add(MOVED), message: 'm', ask: source.ask, pause });
    assert.equal(refusal.name, 'refusal.rule-loop');
    assert.equal(source.commits.length, 0);
  });

  test('keeps the file\'s released as it is where a change leaves it, and checks one it changes as the intake does', async () => {
    const released = [{ post: 'aaaaaaaaaaaa', address: '/harbour/' }];
    const source = rulesForgejo({ text: `${JSON.stringify({ rules: [GONE], released }, null, 2)}\n` });
    assert.deepEqual(await saveRules({ ...SOURCE, change: add(MOVED), message: 'm', ask: source.ask, pause }), { saved: true });
    assert.deepEqual(JSON.parse(source.file().text), { rules: [GONE, MOVED], released });
    const { refusal } = await saveRules({ ...SOURCE, change: (rules, listed) => ({ released: [...listed, { post: 'aaaaaaaaaaaa', address: 'harbour' }] }), message: 'm', ask: source.ask, pause });
    assert.equal(refusal.name, 'refusal.released-entry');
    assert.equal(source.commits.length, 1);
  });

  test('gives back a refusal of the change\'s own, and saves nothing where the change leaves the rules as they are', async () => {
    const source = rulesForgejo({ text: fileOf([GONE]) });
    const refusal = { name: 'redirects.gone', values: { source: '/x/' } };
    assert.deepEqual(await saveRules({ ...SOURCE, change: () => ({ refusal }), message: 'm', ask: source.ask, pause }), { refusal });
    assert.deepEqual(await saveRules({ ...SOURCE, change: () => ({ unchanged: true }), message: 'm', ask: source.ask, pause }), { saved: true });
    assert.equal(source.commits.length, 0);
  });

  test('says so, and saves nothing, where the file is one the site cannot read', async () => {
    for (const text of ['not json', '{ "rules": "none" }']) {
      const source = rulesForgejo({ text });
      assert.deepEqual(await saveRules({ ...SOURCE, change: add(GONE), message: 'm', ask: source.ask, pause }), { refusal: { name: 'redirects.unreadable', values: {} } });
      assert.equal(source.commits.length, 0);
    }
  });

  test('may mend a rule the site refuses, and is not blamed for one it leaves as it was', async () => {
    const broken = { from: '/broken/', status: 999 };
    const source = rulesForgejo({ text: fileOf([broken, GONE]) });
    assert.deepEqual(await saveRules({ ...SOURCE, change: (rules) => ({ rules: rules.filter((rule) => rule !== rules[1]) }), message: 'm', ask: source.ask, pause }), { saved: true });
    assert.deepEqual(JSON.parse(source.file().text).rules, [broken]);
    assert.deepEqual(await saveRules({ ...SOURCE, change: () => ({ rules: [] }), message: 'm', ask: source.ask, pause }), { saved: true });
    assert.deepEqual(JSON.parse(source.file().text).rules, []);
  });
});
