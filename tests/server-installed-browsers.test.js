// The installed browsers after the server test's live run (server/lib/installed-browsers.js,
// ADR 0014): when they are asked, what the run says of them, and that a turn that does not come, a
// browser that hangs or a command that breaks is told of and throws nothing. The command that asks
// them is a stand-in's.

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';

import { askInstalled, besideTheVerdict, installedLine, unaskedWhy } from '../server/lib/installed-browsers.js';

const firefox = { name: 'Firefox', version: '162.0.2', outcome: 'passed', seconds: 41 };
const safari = { name: 'Safari', version: '27.2', outcome: 'passed', but: 'its session handed over', seconds: 30 };
const chrome = { name: 'Google Chrome', version: null, outcome: 'waits', why: 'it to be installed: bash scripts/ready-browsers.sh' };
const broken = { name: 'Firefox', version: '162.0.2', outcome: 'failed', why: 'waited in vain for the button "Save"\nCall log: much more' };

describe('the installed browsers after the live run', () => {
  let folder;
  before(() => {
    folder = mkdtempSync(join(tmpdir(), `konzilo-installed-${process.pid}-`));
  });
  after(() => rmSync(folder, { recursive: true, force: true }));

  test('are asked on a Mac, with certificates every computer trusts, once the live run has passed', () => {
    assert.equal(unaskedWhy({ roots: [], platform: 'darwin', passed: true }), null);
    assert.match(unaskedWhy({ roots: ['/roots/one.pem'], platform: 'darwin', passed: true }), /roots only the test knows/);
    assert.match(unaskedWhy({ roots: [], platform: 'linux', passed: true }), /on a Mac/);
    assert.match(unaskedWhy({ roots: [], platform: 'darwin', passed: false }), /the live run before them did not pass/);
  });

  // `text`: the stand-in's, which tells as scripts/browsers.js tells.
  const ask = async (name, text, within = { turn: 5000, browsers: 5000 }) => {
    const command = join(folder, `${name}.mjs`);
    writeFileSync(command, text);
    let said = '';
    const result = await askInstalled({ core: folder, copy: join(folder, 'copy.json'), command, within, say: (chunk) => { said += chunk; } });
    return { ...result, said };
  };

  test('are run against the live copy, and what each came to is kept', async () => {
    const { asked, unasked, said } = await ask('all', `
      console.log('against', process.env.KONZILO_LIVE_COPY.split('/').at(-1), process.env.NODE_TEST_CONTEXT);
      process.send({ turn: true });
      process.send({ browser: ${JSON.stringify(firefox)} });
      process.send({ browser: ${JSON.stringify(chrome)} }, () => process.exit(2));
    `);
    assert.deepEqual([asked, unasked], [[firefox, chrome], null]);
    assert.match(said, /against copy\.json undefined/);
  });

  // Whoever starts the server test has the leave to give, or has not.
  test('are handed the leave to open Safari as it was given to the run, and never given one', async () => {
    const text = 'console.log(`leave: ${process.env.KONZILO_MAY_OPEN_SAFARI}`); process.send({ turn: true });';
    const before = process.env.KONZILO_MAY_OPEN_SAFARI;
    try {
      delete process.env.KONZILO_MAY_OPEN_SAFARI;
      assert.match((await ask('without', text)).said, /leave: undefined/);
      process.env.KONZILO_MAY_OPEN_SAFARI = '1';
      assert.match((await ask('with', text)).said, /leave: 1/);
    } finally {
      if (before === undefined) delete process.env.KONZILO_MAY_OPEN_SAFARI;
      else process.env.KONZILO_MAY_OPEN_SAFARI = before;
    }
  });

  test('may wait for the machine\'s turn longer than they may take once they have it', async () => {
    const { asked, unasked } = await ask('patient', `
      setTimeout(() => {
        process.send({ turn: true });
        process.send({ browser: ${JSON.stringify(firefox)} }, () => process.exit(0));
      }, 1200);
    `, { turn: 5000, browsers: 1000 });
    assert.deepEqual([asked, unasked], [[firefox], null]);
  });

  test('are given up where the turn does not come, or they are not done in time, which keeps what was told', async () => {
    const waiting = await ask('waiting', 'setInterval(() => {}, 1000);', { turn: 300, browsers: 5000 });
    assert.deepEqual(waiting.asked, []);
    assert.match(waiting.unasked, /the machine's turn did not come to them/);
    const hanging = await ask('hanging', `process.send({ turn: true }); process.send({ browser: ${JSON.stringify(firefox)} }); setInterval(() => {}, 1000);`, { turn: 5000, browsers: 500 });
    assert.deepEqual(hanging.asked, [firefox]);
    assert.match(hanging.unasked, /they were not done/);
  });

  test('that say nothing are told of, and throw nothing', async () => {
    const { asked, unasked } = await ask('broken', 'throw new Error("broken");');
    assert.deepEqual([asked, unasked], [[], 'the run ended with 1 and said nothing of any']);
  });

  test('are each named, one that waits as waiting, beside what the run certifies where not all passed', () => {
    assert.equal(besideTheVerdict({ asked: [firefox, safari], unasked: null }), '');
    assert.equal(besideTheVerdict(undefined), '');
    assert.equal(
      besideTheVerdict({ asked: [chrome, broken, safari], unasked: null }),
      '; but not every installed browser is proved over HTTPS: Google Chrome waits for it to be installed: bash scripts/ready-browsers.sh; Firefox 162.0.2 failed: waited in vain for the button "Save"',
    );
    assert.equal(besideTheVerdict({ asked: [], unasked: 'the browsers checked are those installed on a Mac' }), '; but not every installed browser is proved over HTTPS: none was asked, since the browsers checked are those installed on a Mac');
    assert.equal(installedLine({ asked: [firefox, safari], unasked: 'they were not done in time' }), 'the installed browsers over HTTPS: Firefox 162.0.2 passed; Safari 27.2 passed, its session handed over; no other was asked, since they were not done in time');
  });
});
