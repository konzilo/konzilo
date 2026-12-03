// The check at Save of a post's other addresses on a site in several languages (ADR 0036): each
// translation has its own list, and an address has one holder, so a list that repeats an address
// another translation's gives is refused, naming the address and that translation's language. The
// intake reads lists the same in each translation, as files written before hold them, with a warning
// (tests/intake-other-addresses.test.js), which this check ends at the post's next save.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { otherAddressesAtSave, sharedOther } from '../src/cms/other-addresses.js';

const lists = (byLanguage) => Object.entries(byLanguage).map(([language, list]) => ({ language, list }));

test('lets each translation have other addresses of its own', () => {
  assert.equal(sharedOther(lists({ 'en-GB': [{ address: '/lamps/', answer: '301' }], 'sv-SE': [{ address: '/lyktor/', answer: 'show' }] })), null);
  assert.equal(sharedOther(lists({ 'en-GB': [], 'sv-SE': [{ address: '/lyktor/' }] })), null);
  assert.equal(sharedOther(lists({ 'en-GB': undefined, 'sv-SE': null })), null);
});

test('finds an address one translation\'s list repeats of another\'s, naming the language whose list gives it first', () => {
  assert.deepEqual(sharedOther(lists({ 'en-GB': [{ address: '/lamps/' }, { address: '/both/' }], 'sv-SE': [{ address: '/both' }] })), { address: '/both', language: 'sv-SE', other: 'en-GB' });
});

test('finds lists the same in each translation, as files written before hold them, whatever their answers', () => {
  const list = [{ address: '/campaign/', answer: '302' }];
  assert.deepEqual(sharedOther(lists({ 'en-GB': list, 'sv-SE': list })), { address: '/campaign/', language: 'sv-SE', other: 'en-GB' });
});

test('leaves a list\'s repeat of its own address, and what is no path, to the intake', () => {
  assert.equal(sharedOther(lists({ 'en-GB': [{ address: '/lamps/' }, { address: '/lamps/' }], 'sv-SE': [{ address: 'lyktor' }, { address: '' }, {}] })), null);
});

test('reads the lists of the entry Sveltia saves: the first language\'s data, and each other language\'s', () => {
  const entry = {
    data: { title: 'Lamps', otherAddresses: [{ address: '/lamps/', answer: '301' }] },
    i18n: { 'sv-SE': { data: { title: 'Lyktor', otherAddresses: [{ address: '/lamps/', answer: '301' }] } } },
  };
  const locales = ['en-GB', 'sv-SE'];
  assert.deepEqual(otherAddressesAtSave(entry, locales), [{ language: 'en-GB', list: [{ address: '/lamps/', answer: '301' }] }, { language: 'sv-SE', list: [{ address: '/lamps/', answer: '301' }] }]);
  assert.deepEqual(otherAddressesAtSave({ data: { title: 'Lamps' } }, locales), [{ language: 'en-GB', list: [] }]);
  // A post whose first language is turned off has its data in the first language it is in.
  const off = { path: 'articles/sv-SE/lampslampsla.md', data: { otherAddresses: [{ address: '/lyktor/' }] }, i18n: { 'de-DE': { data: {} } } };
  assert.deepEqual(otherAddressesAtSave(off, ['en-GB', 'sv-SE', 'de-DE']), [{ language: 'sv-SE', list: [{ address: '/lyktor/' }] }, { language: 'de-DE', list: [] }]);
});
