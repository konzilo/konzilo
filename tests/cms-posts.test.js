// What the editor's field of the type `post` offers and shows (ADR 0088), from the service's list
// of titles with every post in it: the posts of the types the field chooses among, one by ID, in
// the language of the pane where it has one; what words typed find; and each chosen post by its
// name in breadcrumbs, a deleted one as such.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { aboutPost, choicesShown, nameAmong, postNames, postShown, postsAmong, postsMatching } from '../src/cms/posts/choices.js';

const titles = [
  { id: 'aaaaaaaaaaa1', language: 'en-GB', type: 'industry', title: 'Energy', breadcrumb: 'Energy', status: 'published', published: true, address: '/en/industries/energy/' },
  { id: 'aaaaaaaaaaa1', language: 'sv-SE', type: 'industry', title: 'Energi', breadcrumb: 'Energi', status: 'draft', published: false, address: null },
  { id: 'aaaaaaaaaaa2', language: 'en-GB', type: 'industry', title: 'Retail', breadcrumb: 'Retail', status: 'scheduled', published: false, address: null },
  { id: 'bbbbbbbbbbb1', language: 'en-GB', type: 'speaker', title: 'Ada Lind', breadcrumb: 'Ada Lind', status: 'published', published: true, address: null },
  { id: 'ccccccccccc1', language: 'en-GB', type: 'study', title: 'Energy at sea', breadcrumb: 'Energy at sea', status: 'published', published: true, address: '/en/cases/energy-at-sea/' },
  { id: 'ccccccccccc2', language: 'en-GB', type: 'study', title: 'Distribution centres and their fleets', breadcrumb: 'Logistics', status: 'published', published: true, address: '/en/cases/logistics/' },
  { id: 'eeeeeeeeeeee', language: 'en-GB', taxonomy: 'topics', title: 'Energy topic', published: true, address: '/en/topics/energy/' },
  { id: 'd0c000000001', kind: 'document', title: 'Energy report', address: '/documents/energy.pdf' },
];

describe('the choice of posts in the editor', () => {
  test('offers the posts of the types it chooses among alone, one by ID, in the pane\'s language where it has one', () => {
    const among = postsAmong(titles, ['industry', 'speaker'], 'sv-SE');
    assert.deepEqual([...among.values()].map(({ id, title }) => [id, title]), [['aaaaaaaaaaa1', 'Energi'], ['aaaaaaaaaaa2', 'Retail'], ['bbbbbbbbbbb1', 'Ada Lind']]);
    assert.equal(postsAmong(titles, ['industry'], 'en-GB').get('aaaaaaaaaaa1').title, 'Energy');
    assert.equal(postsAmong(titles, ['industry'], null).get('aaaaaaaaaaa1').title, 'Energy', 'the first listed, where no language is asked for');
  });

  test('finds the posts whose title holds every word typed, leaving out those chosen', () => {
    const among = postsAmong(titles, ['industry', 'speaker', 'study'], 'en-GB');
    assert.deepEqual(postsMatching(among, 'energy', []).map(({ id }) => id), ['aaaaaaaaaaa1', 'ccccccccccc1']);
    assert.deepEqual(postsMatching(among, 'energy', ['aaaaaaaaaaa1']).map(({ id }) => id), ['ccccccccccc1']);
    assert.deepEqual(postsMatching(among, '', []).map(({ id }) => id), ['aaaaaaaaaaa1', 'aaaaaaaaaaa2', 'bbbbbbbbbbb1', 'ccccccccccc1', 'ccccccccccc2'], 'every post, where nothing is typed');
  });

  test('finds a post by a word of its name in breadcrumbs or of its title', () => {
    const among = postsAmong(titles, ['study'], 'en-GB');
    assert.deepEqual(postsMatching(among, 'logist', []).map(({ id }) => id), ['ccccccccccc2'], 'by its name');
    assert.deepEqual(postsMatching(among, 'fleets', []).map(({ id }) => id), ['ccccccccccc2'], 'by its title');
    assert.deepEqual(postsMatching(among, 'logistics fleets', []).map(({ id }) => id), ['ccccccccccc2'], 'by words of both');
    assert.deepEqual(postsMatching(among, 'logistics sea', []).map(({ id }) => id), [], 'but each word typed is in it');
  });

  test('shows a post by its name in breadcrumbs, with its title beside where the two differ', () => {
    const among = postsAmong(titles, ['industry', 'study'], 'en-GB');
    const labels = { industry: 'Industry', study: 'Case study' };
    assert.deepEqual(postShown(among.get('ccccccccccc2'), labels, 'en-GB'), { name: 'Logistics', about: 'Case study · published', detail: 'Distribution centres and their fleets · Case study · published' });
    assert.deepEqual(postShown(among.get('aaaaaaaaaaa1'), labels, 'en-GB'), { name: 'Energy', about: 'Industry · published', detail: 'Industry · published' }, 'a post whose name is its title looks as it did');
    assert.equal(postShown({ ...among.get('aaaaaaaaaaa2'), breadcrumb: undefined }, labels, 'en-GB').name, 'Retail', 'by its title, in a list that gives no name');
  });

  test('names a post by its ID by its name in breadcrumbs, the same in the field and in a post list\'s sentence', () => {
    const among = postsAmong(titles, ['study'], 'en-GB');
    assert.equal(nameAmong(among, 'ccccccccccc2'), 'Logistics');
    assert.equal(nameAmong(among, 'gggggggggggg'), null, 'none for a post not listed');
    assert.equal(nameAmong(null, 'ccccccccccc2'), null, 'nor before the list has come');
    assert.equal(postNames(titles, ['study'], 'en-GB')('ccccccccccc2'), 'Logistics');
  });

  test('says of each its type, by its label, its language where it is another than the pane\'s, and its state', () => {
    const among = postsAmong(titles, ['industry', 'speaker'], 'sv-SE');
    const labels = { industry: 'Industry', speaker: 'Speaker' };
    assert.equal(aboutPost(among.get('aaaaaaaaaaa1'), labels, 'sv-SE'), 'Industry · draft');
    assert.equal(aboutPost(among.get('aaaaaaaaaaa2'), labels, 'sv-SE'), 'Industry · en-GB · scheduled');
    assert.equal(aboutPost(among.get('bbbbbbbbbbb1'), labels, 'sv-SE'), 'Speaker · en-GB · published');
  });

  test('shows each chosen post by its entry, in the order chosen, and one since deleted as such', () => {
    const among = postsAmong(titles, ['industry'], 'en-GB');
    assert.deepEqual(choicesShown(['aaaaaaaaaaa2', 'gggggggggggg', 'aaaaaaaaaaa1'], among).map(({ id, entry }) => [id, entry?.title ?? null]), [['aaaaaaaaaaa2', 'Retail'], ['gggggggggggg', null], ['aaaaaaaaaaa1', 'Energy']]);
    assert.deepEqual(choicesShown(['aaaaaaaaaaa1'], null).map(({ entry }) => entry), [undefined], 'nothing is known of any before the list has come');
  });
});
