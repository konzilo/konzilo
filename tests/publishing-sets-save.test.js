// The editor's save of the publishing sets (ADR 0084): a change to the sets of the source's
// `publishing-sets.json`, made to the file as it stands, and saved by one commit through Forgejo's
// API with what Sveltia signed in with, which writes no post's source file; made again from the
// file as it then is where another commit came first.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { changedSets, othersOf, readSets } from '../src/format/publishing-sets.js';
import { memberNamed, membersShown, postsKnown } from '../src/cms/publishing-sets/model.js';
import { readSetsFile, saveSetOf, saveSets } from '../src/cms/publishing-sets/save.js';
import { pause, rulesForgejo, SIGNED_IN, SOURCE } from './lib/rules-forgejo.js';

const PATH = 'publishing-sets.json';
const fileOf = (...lists) => `${JSON.stringify({ sets: lists.map((ids) => ({ members: ids.map((post) => ({ post })) })) }, null, 2)}\n`;
const picking = (id, change) => (sets) => changedSets(sets, id, change);

describe('a save of a post\'s publishing set', () => {
  test('saving post A with B picked writes the file of sets alone, by one commit, and B\'s set then lists A', async () => {
    const source = rulesForgejo({ path: PATH });
    assert.deepEqual(await saveSets({ ...SOURCE, change: picking('aaaaaaaaaaaa', { added: ['bbbbbbbbbbbb'] }), message: 'Publish together', ask: source.ask, pause }), { saved: true });
    assert.equal(source.commits.length, 1);
    assert.deepEqual(source.commits[0].files.map(({ path, operation }) => ({ path, operation })), [{ path: PATH, operation: 'create' }], 'no post\'s source file is written');
    assert.equal(source.file().text, fileOf(['aaaaaaaaaaaa', 'bbbbbbbbbbbb']));
    assert.ok(source.asked.every(({ authorization }) => authorization === SIGNED_IN));
    assert.deepEqual(othersOf(await readSetsFile({ ...SOURCE, ask: source.ask }), 'bbbbbbbbbbbb'), ['aaaaaaaaaaaa']);
  });

  test('is made again from the file as it then is where another commit came first, keeping what that commit saved', async () => {
    const source = rulesForgejo({ path: PATH, text: fileOf(['cccccccccccc', 'dddddddddddd']), answers: [409], between: () => ({ text: fileOf(['cccccccccccc', 'dddddddddddd'], ['eeeeeeeeeeee', 'ffffffffffff']) }) });
    await saveSets({ ...SOURCE, change: picking('aaaaaaaaaaaa', { added: ['bbbbbbbbbbbb'] }), message: 'm', ask: source.ask, pause });
    assert.equal(source.file().text, fileOf(['aaaaaaaaaaaa', 'bbbbbbbbbbbb'], ['cccccccccccc', 'dddddddddddd'], ['eeeeeeeeeeee', 'ffffffffffff']));
  });

  test('is not made where Forgejo gives nothing of a file too large for its answer, so that no set is lost', async () => {
    const source = rulesForgejo({ path: PATH, text: fileOf(['cccccccccccc', 'dddddddddddd']), most: 10 });
    await assert.rejects(saveSets({ ...SOURCE, change: picking('aaaaaaaaaaaa', { added: ['bbbbbbbbbbbb'] }), message: 'm', ask: source.ask, pause }), /Forgejo gave nothing of a file of \d+ bytes/);
    assert.equal(source.commits.length, 0);
  });

  test('keeps a member the service knows not yet, such as a post created since the last build, while its source file is there', async () => {
    const source = rulesForgejo({ path: PATH, text: fileOf(['nnnnnnnnnnnn', 'rrrrrrrrrrrr']), tree: ['articles/aaaaaaaaaaaa.md', 'articles/bbbbbbbbbbbb.md', 'pages/nnnnnnnnnnnn.md', 'articles/rrrrrrrrrrrr.md'] });
    await saveSetOf({ ...SOURCE, id: 'aaaaaaaaaaaa', added: ['bbbbbbbbbbbb'], known: ['aaaaaaaaaaaa', 'bbbbbbbbbbbb', 'rrrrrrrrrrrr'], message: 'm', ask: source.ask, pause });
    assert.equal(source.file().text, fileOf(['aaaaaaaaaaaa', 'bbbbbbbbbbbb'], ['nnnnnnnnnnnn', 'rrrrrrrrrrrr']));
  });

  // A set names a coming version by its own ID, as it names a post (ADR 0098).
  test('keeps a member that is a coming version, whose source file is in the folder beside its type\'s collection, in a language\'s folder too', async () => {
    const source = rulesForgejo({ path: PATH, text: fileOf(['cccccccccccc', 'rrrrrrrrrrrr'], ['dddddddddddd', 'gone00000000', 'ssssssssssss']), tree: ['articles/aaaaaaaaaaaa.md', 'articles/bbbbbbbbbbbb.md', 'articles-coming/cccccccccccc.md', 'pages-coming/sv-SE/dddddddddddd.md', 'articles/rrrrrrrrrrrr.md', 'articles/ssssssssssss.md'] });
    await saveSetOf({ ...SOURCE, id: 'aaaaaaaaaaaa', added: ['bbbbbbbbbbbb'], known: ['aaaaaaaaaaaa', 'bbbbbbbbbbbb', 'rrrrrrrrrrrr', 'ssssssssssss'], message: 'm', ask: source.ask, pause });
    assert.equal(source.file().text, fileOf(['aaaaaaaaaaaa', 'bbbbbbbbbbbb'], ['cccccccccccc', 'rrrrrrrrrrrr'], ['dddddddddddd', 'ssssssssssss']));
  });

  test('leaves out a member no source file is, in any language, a post deleted', async () => {
    const source = rulesForgejo({ path: PATH, text: fileOf(['aaaaaaaaaaaa', 'dddddddddddd', 'eeeeeeeeeeee', 'rrrrrrrrrrrr']), tree: ['articles/sv-SE/aaaaaaaaaaaa.md', 'articles/en-GB/eeeeeeeeeeee.md', 'articles/sv-SE/rrrrrrrrrrrr.md'] });
    await saveSetOf({ ...SOURCE, id: 'aaaaaaaaaaaa', removed: ['rrrrrrrrrrrr'], known: ['aaaaaaaaaaaa', 'rrrrrrrrrrrr'], message: 'm', ask: source.ask, pause });
    assert.equal(source.file().text, fileOf(['aaaaaaaaaaaa', 'eeeeeeeeeeee']));
  });

  test('leaves every member in where the source\'s files cannot be read, or the service cannot be asked', async () => {
    const source = rulesForgejo({ path: PATH, text: fileOf(['aaaaaaaaaaaa', 'dddddddddddd']) });
    await saveSetOf({ ...SOURCE, id: 'aaaaaaaaaaaa', added: ['bbbbbbbbbbbb'], known: ['aaaaaaaaaaaa', 'bbbbbbbbbbbb'], message: 'm', ask: source.ask, pause });
    assert.equal(source.file().text, fileOf(['aaaaaaaaaaaa', 'bbbbbbbbbbbb', 'dddddddddddd']));
    const unasked = rulesForgejo({ path: PATH, text: fileOf(['aaaaaaaaaaaa', 'dddddddddddd']), tree: ['articles/aaaaaaaaaaaa.md'] });
    await saveSetOf({ ...SOURCE, id: 'aaaaaaaaaaaa', added: ['bbbbbbbbbbbb'], known: null, message: 'm', ask: unasked.ask, pause });
    assert.equal(unasked.file().text, fileOf(['aaaaaaaaaaaa', 'bbbbbbbbbbbb', 'dddddddddddd']));
  });

  test('reads a source with no file of sets as no sets, asking Forgejo for nothing that is not there', async () => {
    const source = rulesForgejo({ path: PATH });
    assert.deepEqual(await readSetsFile({ ...SOURCE, ask: source.ask }), []);
    assert.deepEqual(source.asked.filter(({ status }) => status >= 400), [], 'no answer a browser shows as failed');
  });

  test('saves nothing where the change leaves the sets as they are', async () => {
    const source = rulesForgejo({ path: PATH, text: fileOf(['aaaaaaaaaaaa', 'bbbbbbbbbbbb']) });
    await saveSets({ ...SOURCE, change: (sets) => sets, message: 'm', ask: source.ask, pause });
    const none = rulesForgejo({ path: PATH });
    await saveSets({ ...SOURCE, change: () => [], message: 'm', ask: none.ask, pause });
    assert.equal(source.commits.length + none.commits.length, 0);
  });
});

describe('a change of the sets', () => {
  const sets = readSets({ sets: [{ members: [{ post: 'a' }, { post: 'b' }] }, { members: [{ post: 'c' }, { post: 'd' }] }] }).sets;

  test('picking a post already in another set joins the two sets', () => {
    assert.deepEqual(changedSets(sets, 'a', { added: ['c'] }), [['a', 'b', 'c', 'd']]);
  });

  test('taking a member out leaves the rest together, and a set of one is no set', () => {
    assert.deepEqual(changedSets(sets, 'a', { removed: ['b'] }), [['c', 'd']]);
    assert.deepEqual(changedSets([['a', 'b', 'e']], 'a', { removed: ['b'] }), [['a', 'e']]);
  });

  test('leaves out the posts that are no more', () => {
    assert.deepEqual(changedSets([['a', 'b', 'e']], 'a', { gone: ['e'] }), [['a', 'b']]);
  });

  test('a member of another kind than a post is passed over as read', () => {
    assert.deepEqual(readSets({ sets: [{ members: [{ post: 'a' }, { row: 'x' }, { post: 'b' }] }] }).sets, [['a', 'b']]);
  });
});

describe('what a post\'s form shows of its set', () => {
  const status = { posts: [
    { file: 'articles/sv-SE/aaaaaaaaaaaa.md', title: 'Rapporten', type: 'article' },
    { file: 'articles/en-GB/aaaaaaaaaaaa.md', title: 'The report', type: 'article', wentOut: true },
    { file: 'pages/bbbbbbbbbbbb.md', title: 'Press', type: 'page' },
    { file: 'pages/cccccccccccc.md', title: 'Third', type: 'page' },
  ] };

  test('knows each post once, by its ID, gone out where any of its translations has', () => {
    const posts = postsKnown(status);
    assert.deepEqual(posts.get('aaaaaaaaaaaa'), { id: 'aaaaaaaaaaaa', title: 'Rapporten', type: 'article', collection: 'articles', wentOut: true });
    assert.deepEqual(posts.get('bbbbbbbbbbbb'), { id: 'bbbbbbbbbbbb', title: 'Press', type: 'page', collection: 'pages', wentOut: false });
  });

  // A coming version is a member by its own ID, and is named by its post's title, as one (ADR 0098).
  test('knows a coming version as one, by the post it names, and names it by its post\'s title', () => {
    const posts = postsKnown({ posts: [
      ...status.posts,
      { file: 'pages-coming/dddddddddddd.md', title: 'Press, as it will read', type: 'page', versionOf: 'bbbbbbbbbbbb' },
      { file: 'pages-coming/eeeeeeeeeeee.md', title: 'Of a post that is gone', type: 'page', versionOf: 'zzzzzzzzzzzz' },
    ] });
    assert.deepEqual(posts.get('dddddddddddd'), { id: 'dddddddddddd', title: 'Press, as it will read', type: 'page', collection: 'pages-coming', wentOut: false, versionOf: 'bbbbbbbbbbbb' });
    assert.deepEqual(memberNamed(posts, 'dddddddddddd'), { title: 'Press', version: true });
    assert.deepEqual(memberNamed(posts, 'bbbbbbbbbbbb'), { title: 'Press', version: false });
    assert.deepEqual(memberNamed(posts, 'eeeeeeeeeeee'), { title: 'Of a post that is gone', version: true }, 'by its own where its post is not known');
    assert.deepEqual(memberNamed(posts, 'unknownunkno'), { title: 'unknownunkno', version: false }, 'and a member nothing is known of by its ID');
  });

  test('knows the coming versions the service tells apart from the posts, each file named by its post\'s title there', () => {
    const posts = postsKnown({ posts: status.posts, coming: [{ file: 'pages-coming/dddddddddddd.md', title: 'Press', type: 'page', versionOf: 'bbbbbbbbbbbb' }] });
    assert.deepEqual(posts.get('dddddddddddd'), { id: 'dddddddddddd', title: 'Press', type: 'page', collection: 'pages-coming', wentOut: false, versionOf: 'bbbbbbbbbbbb' });
    assert.deepEqual(memberNamed(posts, 'dddddddddddd'), { title: 'Press', version: true });
    assert.equal(posts.size, 4);
  });

  test('lists the file\'s members with what is picked and without what is taken out, and none that has gone out', () => {
    const posts = postsKnown(status);
    assert.deepEqual(membersShown({ others: ['aaaaaaaaaaaa', 'bbbbbbbbbbbb'], added: ['cccccccccccc'], removed: ['bbbbbbbbbbbb'], posts }), ['cccccccccccc']);
  });
});
