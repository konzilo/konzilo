// Forgejo's settings, `app.ini`, read as Forgejo reads them: what each value here is, is what Forgejo
// 17.0.5's own `environment-to-ini` made of the same text.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { settingsOf, valueWritten, withKey } from '../src/forgejo-secrets/settings.js';

const ODD = `; words
[security]
SECRET_KEY = first
A01 = ""
A02 = ''
A03 = \`\`
A05 = 'a key'
A04 = "a key"
A06 = \`a # key;\`
A07 = """a "key" here"""
A08 = a key # and words
A09 = a;key
A10 = "a # key" ; words
A11 = "a" key"
A12: with a colon
A13=   spaced\x20\x20
A14 = """
A15 = kept as it is
"""
A16 = a=b:c
"A17" = named in quotes
A18 = \`over
two lines\` and words
A19 = !#@FDEWREWR&*(
A20 = \`!#@FDEWREWR&*(\`
A21 = """"""
A22 = a\\
  [server] ; words
B01 = in another

[security]
SECRET_KEY = second
A04 = given anew
`;

const READ = {
  SECRET_KEY: 'second', A01: '', A02: '', A03: '', A04: 'given anew', A05: 'a key', A06: 'a # key;', A07: 'a "key" here', A08: 'a key', A09: 'a', A10: 'a # key',
  A11: '"a" key"', A12: 'with a colon', A13: 'spaced', A14: '\nA15 = kept as it is\n', A16: 'a=b:c', A17: 'named in quotes', A18: 'over\ntwo lines', A19: '!',
  A20: '!#@FDEWREWR&*(', A21: '', A22: 'a\\',
};

test('are read as Forgejo reads them, a section given twice as one and what is given last as what counts', () => {
  assert.deepEqual(settingsOf(ODD), { ...Object.fromEntries(Object.entries(READ).map(([name, value]) => [`security\0${name}`, value])), 'server\0B01': 'in another' });
  assert.deepEqual(settingsOf(ODD.replaceAll('\n', '\r\n'))['security\0A05'], 'a key');
  assert.deepEqual(settingsOf(''), {});
  assert.deepEqual(settingsOf('\ufeffRUN_MODE = prod'), { '\0RUN_MODE': 'prod' });
});

test('have each value written so that it is read again as it was', () => {
  for (const value of ['', 'a key', 'a # key;', '"a key"', "'a key'", '`a`', 'eyJhbGciOi.JIUzI1NiIs_-', 'over\ntwo lines', ' spaced ']) {
    assert.equal(settingsOf(`[security]\nSECRET_KEY = ${valueWritten(value)}\nINTERNAL_TOKEN = after\n`)['security\0SECRET_KEY'], value, JSON.stringify(value));
  }
  assert.equal(valueWritten('a key'), 'a key');
  assert.equal(valueWritten(''), '');
  assert.equal(valueWritten('a # key;'), '`a # key;`');
});

const KEY = 'c'.repeat(64);

test('are given a key where Forgejo reads it, and nothing else in them is changed', () => {
  const given = (text) => withKey(text, KEY);
  assert.equal(given('[security]\nINSTALL_LOCK = true\nSECRET_KEY = \n[server]\nA = 1\n'), `[security]\nINSTALL_LOCK = true\nSECRET_KEY = ${KEY}\n[server]\nA = 1\n`);
  // A section given twice, with a line for it in the first, in the last, or in both.
  assert.equal(given('[security]\nSECRET_KEY = \n[server]\nA = 1\n[security]\nINSTALL_LOCK = true\n'), `[security]\nSECRET_KEY = ${KEY}\n[server]\nA = 1\n[security]\nINSTALL_LOCK = true\n`);
  assert.equal(given('[security]\nINSTALL_LOCK = true\n[server]\nA = 1\n[security]\nSECRET_KEY = ""'), `[security]\nINSTALL_LOCK = true\n[server]\nA = 1\n[security]\nSECRET_KEY = ${KEY}\n`);
  assert.equal(given("[security]\nSECRET_KEY = ''\n[security]\nSECRET_KEY = ``\n"), `[security]\nSECRET_KEY = ''\n[security]\nSECRET_KEY = ${KEY}\n`);
  // A line for it over several lines, and a heading that says more.
  assert.equal(given('  [security] ; words\n"SECRET_KEY" : """"""\nA = 1'), `  [security] ; words\nSECRET_KEY = ${KEY}\nA = 1`);
  // No line for it, and no such section.
  assert.equal(given('[security] ; words\nA = 1\n'), `[security] ; words\nSECRET_KEY = ${KEY}\nA = 1\n`);
  assert.equal(given('[security]'), `[security]\nSECRET_KEY = ${KEY}\n`);
  assert.equal(given('RUN_MODE = prod'), `RUN_MODE = prod\n\n[security]\nSECRET_KEY = ${KEY}\n`);
  assert.equal(given(''), `[security]\nSECRET_KEY = ${KEY}\n`);
  // What looks like a heading inside a value is none.
  assert.equal(given('A = """\n[security]\n"""\n[security]\nSECRET_KEY = \n'), `A = """\n[security]\n"""\n[security]\nSECRET_KEY = ${KEY}\n`);
});

test('are given no key where they cannot be written so that Forgejo reads it, which is said', () => {
  assert.throws(() => withKey('[server]\nA = `a value that never ends\n', KEY), /^Error: Forgejo's settings cannot be given a key/);
});
