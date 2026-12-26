// The gate's options (scripts/gate-options.js): the Linux part runs in every gate but a short
// check, unless --linux-by-workflow leaves it to the workflow `Linux` on the commit, and the
// gate's last line says which (ADR 0010).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { linuxSaid, modeOf, optionsOf } from '../scripts/gate-options.js';

test('runs the Linux part here by default, with --linux or any mode, and leaves it to the workflow only by --linux-by-workflow', () => {
  for (const given of [[], ['--linux'], ['--whole'], ['--release'], ['--checks'], ['--checks', '--linux']]) assert.deepEqual(optionsOf(given), { short: null, linux: 'here', usage: null }, given.join(' '));
  for (const given of [['--linux-by-workflow'], ['--checks', '--linux-by-workflow'], ['--whole', '--linux-by-workflow']]) assert.deepEqual(optionsOf(given), { short: null, linux: 'workflow', usage: null }, given.join(' '));
});

test('a short check runs no checks, so neither Linux option goes with it', () => {
  assert.deepEqual(optionsOf(['--short', './acceptance/field.test.js', 'acceptance/lock.test.js']), { short: ['acceptance/field.test.js', 'acceptance/lock.test.js'], linux: null, usage: null });
  assert.equal(optionsOf(['--short', 'acceptance/field.test.js', '--linux']).usage, '--short runs no checks, so no --linux');
  assert.equal(optionsOf(['--short', 'acceptance/field.test.js', '--linux-by-workflow']).usage, '--short runs no checks, so no --linux-by-workflow');
  assert.equal(optionsOf(['--short']).usage, '--short names the acceptance files it runs');
});

test('names an option it does not know, with those it does, and refuses both Linux options at once', () => {
  assert.equal(optionsOf(['--no-such-option']).usage, 'no option --no-such-option: --whole, --release, --checks, --short, --linux or --linux-by-workflow');
  assert.match(optionsOf(['acceptance/field.test.js']).usage, /^no option acceptance\/field\.test\.js: /);
  assert.match(optionsOf(['--linux', '--linux-by-workflow']).usage, /one of them$/);
});

test('says in the last line whether Linux ran here or the merge rests on the workflow green on the commit', () => {
  assert.equal(linuxSaid('here', 'abc1234'), 'in Linux here, as the workflow `Linux` runs it');
  assert.equal(linuxSaid('workflow', 'abc1234'), 'not in Linux here, by --linux-by-workflow: a merge rests on the workflow `Linux` green on abc1234');
});

test("takes a commit for a release's by its message or by --release, and by neither for a gate as any other", () => {
  assert.deepEqual(modeOf([], 'Release 0.45.0: Mend'), { mode: 'release', release: true });
  assert.deepEqual(modeOf(['--release', '--linux-by-workflow'], 'Mend a wait'), { mode: 'release', release: true });
  for (const [given, subject] of [[['--release', '--whole'], 'Mend a wait'], [['--whole'], 'Release 0.45.0: Mend']]) assert.deepEqual(modeOf(given, subject), { mode: 'whole', release: true }, 'whole, and a release\'s gate in all else');
  for (const subject of ['Release the turn at the exit', 'Say what Release 0.45.0: holds']) assert.deepEqual(modeOf([], subject), { mode: 'gate', release: false });
  assert.deepEqual(modeOf(['--whole'], 'Mend a wait'), { mode: 'whole', release: false });
});

test('runs a short check and the checks alone as such, whatever the commit', () => {
  assert.equal(modeOf(['--short', 'acceptance/field.test.js'], 'Release 0.45.0: Mend').mode, 'short');
  assert.equal(modeOf(['--checks', '--whole'], 'Release 0.45.0: Mend').mode, 'checks');
});
