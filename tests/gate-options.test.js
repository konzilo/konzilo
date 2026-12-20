// The gate's options (scripts/gate-options.js): the Linux part runs in every gate but a short
// check, unless --linux-by-workflow leaves it to the workflow `Linux` on the commit, and the
// gate's last line says which (ADR 0010).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { linuxSaid, optionsOf } from '../scripts/gate-options.js';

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
