// The question at *Unpublish* (ADR 0098), in the words a person reads before a post leaves the
// site: what a visitor then meets at its address, how many of its coming versions then wait, what
// they hold back with them, that the share links to them end, and what becomes of the post, each
// said where it is so, in the interface language.

import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';

import { useInterfaceLanguage } from '../src/cms/interface-language.js';
import { rowsOf } from '../src/cms/post-status/model.js';
import { choiceWords, rowWords, unpublishedWords, unpublishQuestion } from '../src/cms/post-status/words.js';

const file = (language, status, more = {}) => ({ language, file: `articles-coming/${language ? `${language}/` : ''}x.md`, status, moment: null, saved: null, draft: status === 'draft', ...more });
const version = (id, ...languages) => ({ id, collection: 'articles-coming', languages });
const asked = (more = {}) => unpublishQuestion({ title: 'The offer', language: null, page: 'not-found', versions: [], sets: [], modified: false, ...more });

beforeEach(() => useInterfaceLanguage('en'));

describe('the question at Unpublish', () => {
  test('names the post by its title, and on a site in several languages the language of the pane', () => {
    assert.equal(asked().title, 'Unpublish ‘The offer’?');
    assert.equal(asked({ language: 'sv-SE' }).title, 'Unpublish ‘The offer’ in Swedish (Sweden)?');
  });

  test('says what a visitor meets at the address once the page has left: the page for addresses not found, the site\'s own start page, or nothing of an address for a post that has none', () => {
    assert.equal(asked().words, 'The page leaves the site within about a minute, and anyone who goes to its address is then told that the page is not found. The post stays here as a draft, and can be published again.');
    assert.equal(asked({ page: 'own-start' }).words, 'The page leaves the site within about a minute, and the site then shows its own start page in its place. The post stays here as a draft, and can be published again.');
    assert.equal(asked({ page: 'none' }).words, 'The post leaves the site within about a minute, wherever the site shows it. The post stays here as a draft, and can be published again.');
  });

  test('counts the coming versions that then wait, those set to go out, and says that the share links to any of them end', () => {
    const versions = [
      version('v1', file(null, 'scheduled')),
      version('v2', file(null, 'draft')),
      version('v3', file(null, 'failed', { draft: false })),
      version('v4', file(null, 'being-published', { draft: true })),
    ];
    assert.equal(asked({ versions }).words, 'The page leaves the site within about a minute, and anyone who goes to its address is then told that the page is not found. One coming version of the post then waits until the post is published again. Open share links to the post’s coming versions end, and stay ended when the post is published again. The post stays here as a draft, and can be published again.');
    const three = [...versions, version('v5', file(null, 'held-back')), version('v6', file(null, 'being-published', { draft: false }))];
    assert.match(asked({ versions: three }).words, / Then 3 coming versions of the post wait until the post is published again\. /);
    assert.doesNotMatch(asked({ versions: [version('v2', file(null, 'draft'))] }).words, /wait/, 'a draft waits for nothing');
    assert.match(asked({ versions: [version('v2', file(null, 'draft'))] }).words, /Open share links/);
  });

  test('says what a coming version that waits holds back with it: what is in a publishing set with it, and its other translations, unless they go out alone', () => {
    const sets = [['v1', 'pppppppppppp']];
    assert.match(asked({ versions: [version('v1', file(null, 'scheduled'))], sets }).words, / A coming version that waits holds back what is in a publishing set with it\. /);
    assert.doesNotMatch(asked({ versions: [version('v1', file(null, 'scheduled'))], sets: [['v9', 'pppppppppppp']] }).words, /holds back/);
    const both = version('v1', file('en-GB', 'scheduled'), file('sv-SE', 'scheduled'));
    assert.match(asked({ language: 'en-GB', versions: [both], sets }).words, / A coming version that waits holds back what goes out together with it: its other translations, unless ‘Publish the translations together’ is turned off in it, and what is in a publishing set with it\. /);
    assert.match(asked({ language: 'en-GB', versions: [both], sets: [] }).words, / A coming version that waits holds back its other translations with it, unless ‘Publish the translations together’ is turned off in it\. /);
    const alone = version('v1', file('en-GB', 'scheduled'), file('sv-SE', 'draft'));
    assert.doesNotMatch(asked({ language: 'en-GB', versions: [alone], sets: [] }).words, /holds back/, 'a translation that is a draft goes out with nothing');
  });

  test('says, on a site in several languages, that the post\'s other translations stay as they are, and that this translation stays as a draft', () => {
    assert.equal(asked({ language: 'en-GB', versions: [version('v1', file('sv-SE', 'scheduled'))] }).words, 'The page leaves the site within about a minute, and anyone who goes to its address is then told that the page is not found. The post’s other translations stay as they are. The translation stays here as a draft, and can be published again.');
  });

  test('says what may be so where the coming versions cannot be read', () => {
    assert.equal(asked({ versions: null, sets: null }).words, 'The page leaves the site within about a minute, and anyone who goes to its address is then told that the page is not found. Any coming version of the post that is scheduled or published then waits until the post is published again. A coming version that waits holds back what is in a publishing set with it. Open share links to the post’s coming versions end, and stay ended when the post is published again. The post stays here as a draft, and can be published again.');
  });

  test('says that the changes not saved stay in the form, where it holds any', () => {
    assert.match(asked({ modified: true }).words, / The changes in this form that are not saved stay in the form, unsaved\.$/);
  });

  test('is in the interface language', () => {
    useInterfaceLanguage('sv');
    const question = unpublishQuestion({ title: 'Erbjudandet', language: null, page: 'not-found', versions: [version('v1', file(null, 'scheduled'))], sets: [], modified: false });
    assert.equal(question.title, 'Avpublicera ”Erbjudandet”?');
    assert.equal(question.words, 'Sidan försvinner från webbplatsen inom ungefär en minut, och den som går till adressen får sedan veta att sidan inte finns. En kommande version av inlägget väntar sedan tills det publiceras igen. Öppna delningslänkar till inläggets kommande versioner upphör, och de gäller inte igen när inlägget publiceras på nytt. Inlägget finns kvar här som utkast och kan publiceras igen.');
  });
});

describe('what is said once a post is unpublished', () => {
  test('names the post, or on a site in several languages the translation', () => {
    assert.equal(unpublishedWords(null), 'Unpublished. The post is now a draft.');
    assert.equal(unpublishedWords('en-GB'), 'Unpublished. The translation is now a draft.');
  });
});

// Two coming versions of one post may stand alike in every other way, as two drafts begun in one
// minute do: each is named by its own title too, as the live preview's toolbar names one.
describe('a coming version as the list and the choice of what to begin from name it', () => {
  const saved = { moment: '2026-12-14T15:10:00Z', account: { login: 'ebba', name: 'Ebba Editor' } };
  const row = (one, language = null) => rowsOf([one], language)[0];

  test('by how it stands, its own title and its moment where it has one', () => {
    assert.equal(rowWords(row(version('v1', file(null, 'draft', { ownTitle: 'The offer, rewritten' })))).link, 'Draft: ‘The offer, rewritten’');
    assert.match(rowWords(row(version('v1', file(null, 'scheduled', { ownTitle: 'The offer, later', moment: '2031-03-01T08:00:00Z', at: '2031-03-01T08:00:00Z' })))).link, /^Scheduled: ‘The offer, later’, .*2031/);
    assert.equal(rowWords(row(version('v1', file(null, 'draft', { ownTitle: null })))).link, 'Draft', 'one with no title of its own by how it stands alone');
  });

  test('a draft whose post is not published as waiting for its post, by its own title', () => {
    assert.equal(rowWords(row(version('v1', file(null, 'draft', { ownTitle: 'The offer, reworked', waitsForPost: true })))).link, 'Draft, waits for its post: ‘The offer, reworked’');
  });

  test('in another language by the title it has in its first, where it has no file in the pane\'s', () => {
    const one = version('v1', file('en-GB', 'draft', { ownTitle: 'The offer, new' }));
    assert.equal(rowWords(row(one, 'sv-SE'), 'sv-SE').link, 'Not written in Swedish (Sweden): ‘The offer, new’');
  });

  test('with who saved it last apart, which the choice parts from it by a full stop', () => {
    const named = row(version('v1', file(null, 'draft', { ownTitle: 'The offer, rewritten', saved })));
    assert.match(rowWords(named).saved, /^Last saved .*2026.* by Ebba Editor\.$/);
    assert.match(choiceWords(named), /^Draft: ‘The offer, rewritten’\. Last saved .*2026.* by Ebba Editor\.$/);
    assert.equal(choiceWords(row(version('v1', file(null, 'draft', { ownTitle: 'The offer' })))), 'Draft: ‘The offer’');
  });

  test('in the interface language', () => {
    useInterfaceLanguage('sv');
    assert.equal(rowWords(row(version('v1', file(null, 'draft', { ownTitle: 'Erbjudandet, nytt' })))).link, 'Utkast: ”Erbjudandet, nytt”');
  });
});
