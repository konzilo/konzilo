// The accounts' program (ADR 0008): it sleeps until the service for editors asks, in the folder
// only the two of them share, for a colleague to be added or sent a new link, or a new link sent to
// each of several who have not signed in yet, does it by its own
// credential, and answers in the same folder; what it cannot read it answers as refused, and what
// breaks it answers as failed, so that the service never waits for it in vain.

import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';

import { accountsControl } from '../src/accounts/control.js';
import { accountsOnRequest } from '../src/accounts/program.js';

const folder = mkdtempSync(join(tmpdir(), `konzilo-accounts-program-${process.pid}-`));
after(() => rmSync(folder, { recursive: true, force: true }));
let count = 0;
const controlOf = () => {
  count += 1;
  return accountsControl(join(folder, String(count)));
};

// Runs the program until it has looked `looks` times with nothing to do.
const running = async (control, accounts, { looks = 1 } = {}) => {
  let left = looks;
  const warned = [];
  await accountsOnRequest({
    control,
    accounts,
    warn: (line) => warned.push(line),
    sleep: async () => {
      left -= 1;
    },
    going: () => left > 0,
  });
  return warned;
};

const EBBA = { login: 'ebba', name: 'Ebba Editor', email: 'ebba@example.org', role: 'editor' };

describe('the accounts\' program', () => {
  test('adds the colleague asked for, and answers with what came of it, by the request\'s name', async () => {
    const control = controlOf();
    const seen = [];
    control.ask({ id: 'a1', kind: 'add', colleague: EBBA });
    await running(control, { add: async (colleague) => (seen.push(colleague), { added: true, sent: true }) });
    assert.deepEqual(seen, [EBBA]);
    assert.deepEqual(control.answerTo('a1'), { id: 'a1', added: true, sent: true });
    assert.equal(control.request(), null, 'taken as it is read');
  });

  test('sends the new link asked for, and answers with a refusal by its reason', async () => {
    const control = controlOf();
    control.ask({ id: 'l1', kind: 'link', login: 'ebba' });
    await running(control, { sendLink: async (login) => (login === 'ebba' ? { refused: 'tooSoon' } : null) });
    assert.deepEqual(control.answerTo('l1'), { id: 'l1', refused: 'tooSoon' });
  });

  test('sends a new link to each of several in turn, and answers what came of each, one that broke as failed and said why in its own log alone', async () => {
    const control = controlOf();
    const seen = [];
    control.ask({ id: 'm1', kind: 'links', logins: ['olle', 'ebba', 'stig', 'ivar'] });
    const warned = await running(control, {
      sendLink: async (login) => {
        seen.push(login);
        if (login === 'stig') throw new Error('Forgejo answered 500');
        return login === 'ebba' ? { refused: 'tooSoon' } : { sent: true };
      },
    });
    assert.deepEqual(seen, ['olle', 'ebba', 'stig', 'ivar']);
    assert.deepEqual(control.answerTo('m1'), { id: 'm1', links: [{ login: 'olle', sent: true }, { login: 'ebba', refused: 'tooSoon' }, { login: 'stig', failed: true }, { login: 'ivar', sent: true }] });
    assert.match(warned.join('\n'), /stig: Error: Forgejo answered 500/);
  });

  test('changes a role, removes a colleague, lists the removed accounts, gives one a role and deletes one, each as asked', async () => {
    const control = controlOf();
    const seen = [];
    const accounts = {
      setRole: async (login, role) => (seen.push(['role', login, role]), { changed: true }),
      remove: async (login) => (seen.push(['remove', login]), { refused: 'lastAdmin' }),
      removed: async () => (seen.push(['removed']), { removed: [{ login: 'olle', name: 'olle', email: 'olle@example.org' }] }),
      restore: async (login, role) => (seen.push(['restore', login, role]), { restored: true }),
      delete: async (login, typed) => (seen.push(['delete', login, typed]), { deleted: true }),
    };
    const asked = [
      ['r1', { kind: 'role', login: 'ebba', role: 'admin' }, { changed: true }],
      ['r2', { kind: 'remove', login: 'anna' }, { refused: 'lastAdmin' }],
      ['r3', { kind: 'removed' }, { removed: [{ login: 'olle', name: 'olle', email: 'olle@example.org' }] }],
      ['r4', { kind: 'restore', login: 'olle', role: 'reviewer' }, { restored: true }],
      ['r5', { kind: 'delete', login: 'stig', confirmation: 'Stig' }, { deleted: true }],
    ];
    for (const [id, request, answer] of asked) {
      control.ask({ id, ...request });
      await running(control, accounts);
      assert.deepEqual(control.answerTo(id), { id, ...answer }, id);
    }
    assert.deepEqual(seen, [['role', 'ebba', 'admin'], ['remove', 'anna'], ['removed'], ['restore', 'olle', 'reviewer'], ['delete', 'stig', 'Stig']]);
  });

  test('answers a request it cannot read as refused, and does nothing of it', async () => {
    const control = controlOf();
    let asked = false;
    const asking = async () => { asked = true; };
    const accounts = { add: asking, sendLink: asking, setRole: asking, remove: asking, removed: asking, restore: asking, delete: asking };
    for (const [id, request] of [['b1', { kind: 'purge', login: 'ebba' }], ['b2', { kind: 'add', colleague: { ...EBBA, role: 'owner' } }], ['b3', { kind: 'add', colleague: { ...EBBA, login: '../x' } }], ['b4', { kind: 'link', login: 42 }], ['b5', { kind: 'role', login: 'ebba', role: 'owner' }], ['b6', { kind: 'role', login: '../x', role: 'admin' }], ['b7', { kind: 'remove', login: '' }], ['b8', { kind: 'restore', login: 'olle' }], ['b9', { kind: 'delete', login: '../x' }], ['b10', { kind: 'links', logins: 'olle' }], ['b11', { kind: 'links', logins: [] }], ['b12', { kind: 'links', logins: ['olle', '../x'] }]]) {
      control.ask({ id, ...request });
      await running(control, accounts);
      assert.deepEqual(control.answerTo(id), { id, refused: 'malformed' }, id);
    }
    assert.equal(asked, false);
  });

  test('answers what broke as failed, and says why in its own log alone', async () => {
    const control = controlOf();
    control.ask({ id: 'f1', kind: 'add', colleague: EBBA });
    const warned = await running(control, { add: async () => { throw new Error('Forgejo answered 500'); } });
    assert.deepEqual(control.answerTo('f1'), { id: 'f1', failed: true });
    assert.match(warned.join('\n'), /Forgejo answered 500/);
  });

  test('keeps nothing in the folder once the service has taken its answer', async () => {
    const control = controlOf();
    control.ask({ id: 'k1', kind: 'link', login: 'ebba' });
    await running(control, { sendLink: async () => ({ sent: true }) });
    assert.deepEqual(control.answerTo('k1'), { id: 'k1', sent: true });
    control.takeAnswer('k1');
    assert.deepEqual(readdirSync(join(folder, String(count))), []);
  });
});
