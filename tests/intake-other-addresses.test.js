// A post's other addresses on a site in several languages (ADR 0036, ADR 0042): each translation has
// its own, each leading to, or showing, that translation's page, and an address has one holder,
// a translation, over every language. Translations whose lists are the same, address for address,
// as files written while the list was alike in every language hold them, are read as written then:
// the main language's translation holds each address, and the others' copies are left out with a
// warning. tests/two-languages.test.js takes the site the suites share through the build.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { reasonIn } from '../src/refusals.js';
import { run, sourcePost, written } from './lib/intake.js';

const inTwo = {
  languages: ['en_GB', 'sv_SE'],
  images: { smallestWidth: 400, displayWidth: 1280 },
  types: {
    story: { label: 'Article', plural: 'Articles', collection: 'articles', address: { en_GB: '/articles/{slug}/', sv_SE: '/artiklar/{slug}/' }, elements: ['paragraph'] },
  },
};
const inThree = { ...inTwo, languages: ['en_GB', 'sv_SE', 'de_DE'], types: { story: { ...inTwo.types.story, address: { ...inTwo.types.story.address, de_DE: '/artikel/{slug}/' } } } };

const EN = 'articles/en-GB/lampslampsla.md';
const SV = 'articles/sv-SE/lampslampsla.md';
const DE = 'articles/de-DE/lampslampsla.md';
const english = (fields = {}) => sourcePost({ title: 'Lamps', slug: 'lamps', status: 'published', ...fields }, 'Text.');
const swedish = (fields = {}) => sourcePost({ title: 'Lyktor', slug: 'lyktor', status: 'published', ...fields }, 'Text.');
const german = (fields = {}) => sourcePost({ title: 'Laternen', slug: 'laternen', status: 'published', ...fields }, 'Text.');
const othersIn = (result, path) => {
  const line = /^otherAddresses: (.*)$/m.exec(written(result)[path] ?? '')?.[1];
  return line === undefined ? [] : JSON.parse(line);
};
const told = (list) => list.map(({ post, field, reason }) => [post?.title, field?.name, reason]);
// The warnings of posts, the site's own about its settings left out.
const ofPosts = (result) => result.warnings.filter((one) => one.post);
const stateOf = (result, file) => result.posts.find((one) => one.file === file)?.state;

describe('a post\'s other addresses on a site in several languages', () => {
  test('are each translation\'s own, each leading to, or showing, that translation\'s page', () => {
    const result = run({
      [EN]: english({ otherAddresses: [{ address: '/lamps/', answer: '301' }] }),
      [SV]: swedish({ otherAddresses: [{ address: '/lyktor/', answer: 'show' }] }),
    }, inTwo);
    assert.deepEqual(result.refusals, []);
    assert.deepEqual(ofPosts(result), []);
    assert.deepEqual(othersIn(result, 'articles/en-GB/lamps.md'), [{ address: '/lamps/', answer: 301 }]);
    assert.deepEqual(othersIn(result, 'articles/sv-SE/lyktor.md'), [{ address: '/lyktor/', answer: 'show' }]);
  });

  test('may be any path, whatever language\'s prefix it lies below', () => {
    const result = run({
      [EN]: english({ otherAddresses: [{ address: '/sv/lamps/' }] }),
      [SV]: swedish({ otherAddresses: [{ address: '/en/lyktor/' }] }),
    }, inTwo);
    assert.deepEqual(result.refusals, []);
    assert.deepEqual(othersIn(result, 'articles/en-GB/lamps.md'), [{ address: '/sv/lamps/', answer: 301 }]);
    assert.deepEqual(othersIn(result, 'articles/sv-SE/lyktor.md'), [{ address: '/en/lyktor/', answer: 301 }]);
  });

  test('refuse one address that two translations give where their lists are not the same, naming the post and the address', () => {
    const result = run({
      [EN]: english({ otherAddresses: [{ address: '/lamps/' }, { address: '/both/' }] }),
      [SV]: swedish({ otherAddresses: [{ address: '/both/' }] }),
    }, inTwo);
    assert.deepEqual(told(result.refusals), [['Lyktor', 'otherAddresses', 'the address /both/ belongs to ‘Lamps’; choose another']]);
    assert.deepEqual(result.refusals[0].file, SV);
    // Coupled, as translations are by default, the refused one holds the other back, and stays
    // refused, though nothing then holds the address it gave (ADR 0084).
    assert.equal(stateOf(result, EN), 'held-back');
    assert.equal(stateOf(result, SV), 'refused');
    assert.deepEqual(result.files.filter(({ path }) => path.startsWith('articles/')), []);
  });

  test('refuse one address that two uncoupled translations give, the other translation published with it', () => {
    const result = run({
      [EN]: english({ translationsTogether: false, otherAddresses: [{ address: '/lamps/' }, { address: '/both/' }] }),
      [SV]: swedish({ translationsTogether: false, otherAddresses: [{ address: '/both/' }] }),
    }, inTwo);
    assert.deepEqual(told(result.refusals), [['Lyktor', 'otherAddresses', 'the address /both/ belongs to ‘Lamps’; choose another']]);
    assert.deepEqual(othersIn(result, 'articles/en-GB/lamps.md'), [{ address: '/both/', answer: 301 }, { address: '/lamps/', answer: 301 }]);
  });

  test('refuse one address two translations give with different answers', () => {
    const result = run({
      [EN]: english({ otherAddresses: [{ address: '/both/', answer: '301' }] }),
      [SV]: swedish({ otherAddresses: [{ address: '/both/', answer: '302' }] }),
    }, inTwo);
    assert.deepEqual(told(result.refusals), [['Lyktor', 'otherAddresses', 'the address /both/ belongs to ‘Lamps’; choose another']]);
  });

  test('read lists the same in each translation as written before: the main language\'s holds each address, and the others\' copies are left out with a warning naming the post and the address', () => {
    const list = [{ address: '/campaign/', answer: '302' }, { address: '/lamps/' }];
    const result = run({ [SV]: swedish({ otherAddresses: list }), [EN]: english({ otherAddresses: [...list].reverse() }) }, inTwo);
    assert.deepEqual(result.refusals, []);
    assert.deepEqual(othersIn(result, 'articles/en-GB/lamps.md'), [{ address: '/campaign/', answer: 302 }, { address: '/lamps/', answer: 301 }]);
    assert.deepEqual(othersIn(result, 'articles/sv-SE/lyktor.md'), []);
    assert.deepEqual(told(ofPosts(result)), [
      ['Lyktor', 'otherAddresses', 'the other address /campaign/ is the English (UK) translation’s too, which holds it, so it is left out here; take it out of this translation’s list'],
      ['Lyktor', 'otherAddresses', 'the other address /lamps/ is the English (UK) translation’s too, which holds it, so it is left out here; take it out of this translation’s list'],
    ]);
  });

  test('read lists the same in two translations as written before, while a third\'s that repeats one of their addresses is refused', () => {
    const list = [{ address: '/lamps/' }];
    const apart = { translationsTogether: false };
    const first = run({ [EN]: english({ ...apart, otherAddresses: list }), [SV]: swedish({ ...apart, otherAddresses: list }) }, inThree);
    // The German translation, added later, is refused, since the address is the English one's first.
    const result = run({ [EN]: english({ ...apart, otherAddresses: list }), [SV]: swedish({ ...apart, otherAddresses: list }), [DE]: german({ ...apart, otherAddresses: [...list, { address: '/laternen/' }] }) }, inThree, { ledger: first.ledger });
    assert.deepEqual(told(result.refusals), [['Laternen', 'otherAddresses', 'the address /lamps/ belongs to ‘Lamps’; choose another']]);
    assert.deepEqual(othersIn(result, 'articles/en-GB/lamps.md'), [{ address: '/lamps/', answer: 301 }]);
    assert.deepEqual(othersIn(result, 'articles/sv-SE/lyktor.md'), []);
    assert.equal(ofPosts(result).length, 1);
  });

  test('give the first of the site\'s languages that has a translation the addresses of lists the same, where the main language has none', () => {
    const list = [{ address: '/lamps/' }];
    const result = run({ [SV]: swedish({ otherAddresses: list }), [DE]: german({ otherAddresses: list }) }, inThree);
    assert.deepEqual(result.refusals, []);
    assert.deepEqual(othersIn(result, 'articles/sv-SE/lyktor.md'), [{ address: '/lamps/', answer: 301 }]);
    assert.deepEqual(othersIn(result, 'articles/de-DE/laternen.md'), []);
    assert.deepEqual(told(ofPosts(result)), [['Laternen', 'otherAddresses', 'the other address /lamps/ is the Swedish (Sweden) translation’s too, which holds it, so it is left out here; take it out of this translation’s list']]);
    assert.equal(reasonIn('sv', ofPosts(result)[0]), 'den andra adressen /lamps/ hör också till översättningen på svenska (Sverige), som har den, så den utelämnas här; ta bort den ur den här översättningens lista', 'in the language an editor reads it in');
  });

  test('answer as a gone post\'s do where their translation is absent, a draft of a post whose translations are uncoupled', () => {
    const result = run({
      [EN]: english({ translationsTogether: false, otherAddresses: [{ address: '/lamps/' }] }),
      [SV]: swedish({ status: 'draft', translationsTogether: false, otherAddresses: [{ address: '/kampanj/', answer: 'show' }] }),
    }, inTwo);
    assert.deepEqual(result.refusals, []);
    assert.equal(written(result)['articles/sv-SE/lyktor.md'], undefined);
    assert.ok(result.files.every(({ contents }) => typeof contents !== 'string' || !contents.includes('/kampanj/')), 'no file holds the absent translation\'s other address');
    assert.deepEqual(othersIn(result, 'articles/en-GB/lamps.md'), [{ address: '/lamps/', answer: 301 }]);
  });

  test('answer as a gone post\'s do where their translation is deleted', () => {
    const before = run({ [EN]: english(), [SV]: swedish({ otherAddresses: [{ address: '/kampanj/' }] }) }, inTwo);
    assert.deepEqual(othersIn(before, 'articles/sv-SE/lyktor.md'), [{ address: '/kampanj/', answer: 301 }]);
    const after = run({ [EN]: english() }, inTwo, { ledger: before.ledger });
    assert.deepEqual(after.refusals, []);
    assert.equal(written(after)['articles/sv-SE/lyktor.md'], undefined);
    assert.ok(after.files.every(({ contents }) => typeof contents !== 'string' || !contents.includes('/kampanj/')));
  });
});
