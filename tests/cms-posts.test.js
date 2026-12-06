// What the editor's field of the type `post` offers and shows (ADR 0088), from the service's list
// of titles with every post in it: the posts of the types the field chooses among, one by ID, in
// the language of the pane where it has one; what words typed find; and each chosen post by its
// title, a deleted one as such.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { aboutPost, choicesShown, postsAmong, postsMatching } from '../src/cms/posts/choices.js';

const titles = [
  { id: 'aaaaaaaaaaa1', language: 'en-GB', type: 'industry', title: 'Energy', status: 'published', published: true, address: '/en/industries/energy/' },
  { id: 'aaaaaaaaaaa1', language: 'sv-SE', type: 'industry', title: 'Energi', status: 'draft', published: false, address: null },
  { id: 'aaaaaaaaaaa2', language: 'en-GB', type: 'industry', title: 'Retail', status: 'scheduled', published: false, address: null },
  { id: 'bbbbbbbbbbb1', language: 'en-GB', type: 'speaker', title: 'Ada Lind', status: 'published', published: true, address: null },
  { id: 'ccccccccccc1', language: 'en-GB', type: 'study', title: 'Energy at sea', status: 'published', published: true, address: '/en/cases/energy-at-sea/' },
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
    assert.deepEqual(postsMatching(among, '', []).map(({ id }) => id), ['aaaaaaaaaaa1', 'aaaaaaaaaaa2', 'bbbbbbbbbbb1', 'ccccccccccc1'], 'every post, where nothing is typed');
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
