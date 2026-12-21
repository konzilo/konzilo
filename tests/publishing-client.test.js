// What an editor is told of publishing, from what the service answers, before it is React.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { useInterfaceLanguage } from '../src/cms/interface-language.js';
import { languageOf } from '../src/cms/form-language.js';
import { everyFile, filesOf, inPane, readStatus, shortWords, statusWords, watchStatus } from '../src/cms/publishing/status.js';

describe('what a status says', () => {
  test('live, with what to look at', () => {
    assert.deepEqual(statusWords({ status: 'live', warnings: [] }), { tone: 'good', words: 'Live on the site.', details: [] });
    const warned = statusWords({ status: 'live', warnings: [{ reason: 'the image is narrow' }] });
    assert.equal(warned.tone, 'good');
    assert.deepEqual(warned.details, ['the image is narrow']);
  });

  test('failed, with each refusal, and whether visitors still see the last version', () => {
    const refused = statusWords({ status: 'failed', refusals: [{ field: 'title', reason: 'give it a title' }, { reason: 'and this' }], stillShown: true });
    assert.equal(refused.tone, 'bad');
    assert.equal(refused.words, 'Could not be published. Visitors still see the last version.');
    assert.deepEqual(refused.details, ['the field title: give it a title', 'and this']);
    const gone = statusWords({ status: 'failed', reason: 'the site could not be built', stillShown: false });
    assert.equal(gone.words, 'Could not be published. It is not on the site.');
    assert.deepEqual(gone.details, ['the site could not be built']);
  });

  test('held back by its publishing set, whatever its own status, naming the member that holds it and why, and never being published, live or failed (ADR 0084)', () => {
    const moment = (at) => `<${at}>`;
    const heldBy = (why, fields = {}) => ({ file: 'articles/bbbbbbbbbbbb.md', id: 'bbbbbbbbbbbb', type: 'story', title: 'The press release', why, at: null, ...fields });
    const draft = statusWords({ status: 'held-back', at: null, heldBy: heldBy('draft'), stillShown: false }, moment);
    assert.equal(draft.tone, 'quiet');
    assert.equal(draft.words, 'Held back: waits for its publishing set, since ‘The press release’ is still a draft.');
    assert.deepEqual(draft.details, []);
    assert.equal(statusWords({ status: 'held-back', at: '2026-11-10T09:00:00Z', heldBy: heldBy('moment', { at: '2026-11-10T09:00:00Z' }) }, moment).words, 'Held back: goes live <2026-11-10T09:00:00Z> with its publishing set, when ‘The press release’ is due.');
    assert.equal(statusWords({ status: 'held-back', at: null, heldBy: heldBy('refused') }, moment).words, 'Held back: waits for its publishing set, since ‘The press release’ cannot be published.');
    assert.equal(statusWords({ status: 'held-back', at: null, heldBy: heldBy('unconfirmed') }, moment).words, 'Held back: waits for its publishing set, until Forgejo has confirmed who saved ‘The press release’.');
    assert.equal(statusWords({ status: 'held-back', at: null, heldBy: heldBy('triggers') }, moment).words, 'Held back: waits for its publishing set, since ‘The press release’ waits for its triggers.');
    const translation = statusWords({ status: 'held-back', at: null, heldBy: heldBy('draft', { translation: true, title: 'Pressmeddelandet' }) }, moment);
    assert.equal(translation.words, 'Held back: waits for its publishing set, since its translation ‘Pressmeddelandet’ is still a draft. To let it go out alone, turn off ‘Publish the translations together’ on the post.');
    for (const one of [draft, translation]) assert.doesNotMatch(one.words, /Being published|Live|Could not be published/);
    const foreseen = statusWords({ status: 'held-back', at: '2026-11-10T09:00:00Z', heldBy: heldBy('moment', { at: '2026-11-10T09:00:00Z' }), foreseen: [{ hold: true, foreseen: true, at: '2026-11-10T09:00:00Z', holder: { file: 'articles/bbbbbbbbbbbb.md', title: 'The press release' }, refusals: [{ field: 'title', reason: 'give it a title' }] }] }, moment);
    assert.equal(foreseen.tone, 'bad');
    assert.match(foreseen.words, /It will be held back on <2026-11-10T09:00:00Z>, since ‘The press release’ will be refused:$/);
    assert.deepEqual(foreseen.details, ['the field title: give it a title']);
  });

  test('held back by a coming version, which is named by its post\'s title as one, and by one that waits for its post (ADR 0098)', () => {
    const moment = (at) => `<${at}>`;
    const heldBy = (why, fields = {}) => ({ file: 'articles-coming/cccccccccccc.md', id: 'cccccccccccc', type: 'story', title: 'The offer', why, at: null, versionOf: 'aaaaaaaaaaaa', ...fields });
    assert.equal(statusWords({ status: 'held-back', at: null, heldBy: heldBy('draft') }, moment).words, 'Held back: waits for its publishing set, since a coming version of ‘The offer’ is still a draft.');
    assert.equal(statusWords({ status: 'held-back', at: '2026-11-10T09:00:00Z', heldBy: heldBy('moment', { at: '2026-11-10T09:00:00Z' }) }, moment).words, 'Held back: goes live <2026-11-10T09:00:00Z> with its publishing set, when a coming version of ‘The offer’ is due.');
    assert.equal(statusWords({ status: 'held-back', at: null, heldBy: heldBy('post-unpublished') }, moment).words, 'Held back: waits for its publishing set, since a coming version of ‘The offer’ waits for its post to be published.');
    const translation = statusWords({ status: 'held-back', at: null, heldBy: heldBy('draft', { translation: true, title: 'Erbjudandet' }) }, moment);
    assert.equal(translation.words, 'Held back: waits for its publishing set, since its translation ‘Erbjudandet’ is still a draft. To let it go out alone, turn off ‘Publish the translations together’ on the post.');
    const foreseen = statusWords({ status: 'held-back', at: '2026-11-10T09:00:00Z', heldBy: heldBy('moment', { at: '2026-11-10T09:00:00Z' }), foreseen: [{ hold: true, foreseen: true, at: '2026-11-10T09:00:00Z', holder: { file: 'articles-coming/cccccccccccc.md', title: 'The offer', versionOf: 'aaaaaaaaaaaa' }, refusals: [{ field: 'title', reason: 'give it a title' }] }] }, moment);
    assert.match(foreseen.words, /It will be held back on <2026-11-10T09:00:00Z>, since a coming version of ‘The offer’ will be refused:$/);
  });

  test('each refusal and warning in the interface language, by what it names in the post', () => {
    const refusals = [
      { field: 'title', name: 'refusal.title-empty', values: {}, reason: 'the site cannot publish a post without a title; give it one' },
      { block: { path: '2', name: 'heading' }, line: 9, name: 'refusal.heading-level', values: { level: 1, levels: { name: 'about.range', values: { from: 2, to: 6 } } }, reason: 'the site cannot publish a heading at level 1: the post’s title is its level 1; use a level from 2 to 6' },
    ];
    const warnings = [{ field: 'image', name: 'warning.image-narrow', values: { name: 'a.png', width: 800, display: 1280 }, reason: 'the image a.png is 800 pixels wide, narrower than the 1280 the site usually shows images at, so it may look soft' }];
    try {
      useInterfaceLanguage('sv');
      assert.deepEqual(statusWords({ status: 'failed', refusals, stillShown: true }).details, [
        'fältet title: webbplatsen kan inte publicera ett inlägg utan titel; ge det en',
        'block 2 (heading): webbplatsen kan inte publicera en rubrik på nivå 1: inläggets titel är dess nivå 1; använd en nivå från 2 till 6',
      ]);
      assert.deepEqual(statusWords({ status: 'live', warnings }).details, ['fältet image: bilden a.png är 800 pixlar bred, smalare än de 1280 som webbplatsen oftast visar bilder i, så den kan se oskarp ut']);
      useInterfaceLanguage('en');
      assert.deepEqual(statusWords({ status: 'failed', refusals, stillShown: true }).details, [
        'the field title: the site cannot publish a post without a title; give it one',
        'block 2 (heading): the site cannot publish a heading at level 1: the post’s title is its level 1; use a level from 2 to 6',
      ]);
    } finally {
      useInterfaceLanguage('en');
    }
  });

  test('a scheduled post published at once, its moment in the interface language\'s own form', () => {
    const warnings = [{
      field: 'date',
      name: 'warning.scheduled-passed',
      values: { moment: { moment: '2026-01-01T12:00:00Z' } },
      reason: 'the post is scheduled for 1 January 2026 at 12:00 UTC, which had already passed when the site first read it, so it is published at once, with that moment as its date',
    }];
    try {
      useInterfaceLanguage('sv');
      const swedish = statusWords({ status: 'live', warnings });
      assert.equal(swedish.words, 'Publicerad på webbplatsen, men se över det här:');
      assert.match(swedish.details[0], /^fältet date: inlägget är schemalagt till 1 januari 2026 kl\. \d\d:00 \S+, en tidpunkt som redan hade passerat när webbplatsen först läste det, så det publiceras direkt, med den tidpunkten som datum$/);
      useInterfaceLanguage('en');
      assert.match(statusWords({ status: 'live', warnings }).details[0], /^the field date: the post is scheduled for 1 January 2026 at \d\d:00 \S+, which had already passed when the site first read it, so it is published at once, with that moment as its date$/);
    } finally {
      useInterfaceLanguage('en');
    }
  });

  test('a post that waits for its triggers: each in its rows, ticked where it has happened, in the interface language', () => {
    const triggers = [
      [{ moment: '2026-12-01T09:00:00Z', happened: false }, { published: [[{ type: 'story', label: 'Article' }, { words: 'launch' }], [{ term: 'harbours', name: 'Harbours' }]], since: '2026-11-20T10:00:00Z', happened: true, by: 'The launch' }],
      [{ published: [[{ from: '2026-11-21T00:00:00Z', to: '2026-12-31T00:00:00Z' }]], since: '2026-11-20T10:00:00Z', happened: false }],
    ];
    const moment = (at) => `<${at.slice(0, 10)}>`;
    try {
      const said = statusWords({ status: 'scheduled', at: null, triggers }, moment, moment);
      assert.equal(said.tone, 'quiet');
      assert.equal(said.words, 'Scheduled: goes live once a trigger on each row has happened.');
      assert.deepEqual(said.rows, [
        [{ words: 'on <2026-12-01>', happened: false }, { words: 'once a post is published that is of the type article or has ‘launch’ in its title, and has the term Harbours', happened: true }],
        [{ words: 'once a post is published that is published between <2026-11-21> and <2026-12-31>', happened: false }],
      ]);
      assert.equal(statusWords({ status: 'scheduled', at: '2026-12-01T09:00:00Z', triggers }, moment, moment).words, 'Scheduled: goes live <2026-12-01>, once a trigger on each row has happened.');
      useInterfaceLanguage('sv');
      const swedish = statusWords({ status: 'scheduled', at: null, triggers }, moment, moment);
      assert.equal(swedish.words, 'Schemalagd: publiceras när en utlösare på varje rad har inträffat.');
      assert.deepEqual(swedish.rows[0].map(({ words }) => words), ['den <2026-12-01>', 'när ett inlägg publiceras som är av typen article eller har ”launch” i sin titel och har termen Harbours']);
    } finally {
      useInterfaceLanguage('en');
    }
    assert.equal(statusWords({ status: 'scheduled', at: '2026-12-01T09:00:00Z' }, moment).rows, undefined, 'a moment alone is said as it always was');
  });

  test('a scheduled post that will be refused at its moment, or would be as the site stands now, with each refusal', () => {
    const moment = (at) => `<${at.slice(0, 10)}>`;
    const foreseen = (at) => [{ field: 'slug', name: 'refusal.address-held', values: { address: '/news/', holder: 'Another' }, reason: 'the address /news/ belongs to ‘Another’; change this post’s slug or parent', foreseen: true, at }];
    const later = statusWords({ status: 'scheduled', at: '2026-12-24T15:00:00Z', foreseen: foreseen('2026-12-24T15:00:00Z') }, moment);
    assert.equal(later.tone, 'bad');
    assert.equal(later.words, 'Scheduled: goes live <2026-12-24>. It will be refused on <2026-12-24>:');
    assert.deepEqual(later.details, ['the field slug: the address /news/ belongs to ‘Another’; change this post’s slug or parent']);
    const triggers = [[{ published: [[{ words: 'launch' }]], since: '2026-11-20T10:00:00Z', happened: false }]];
    const now = statusWords({ status: 'scheduled', at: null, triggers, foreseen: foreseen(null) }, moment, moment);
    assert.equal(now.words, 'Scheduled: goes live once a trigger on each row has happened. It would be refused as the site stands now:');
    assert.equal(now.rows.length, 1);
    try {
      useInterfaceLanguage('sv');
      assert.equal(statusWords({ status: 'scheduled', at: '2026-12-24T15:00:00Z', foreseen: foreseen('2026-12-24T15:00:00Z') }, moment).words, 'Schemalagd: publiceras <2026-12-24>. Det kommer att avvisas <2026-12-24>:');
      assert.equal(statusWords({ status: 'scheduled', at: null, triggers, foreseen: foreseen(null) }, moment, moment).words, 'Schemalagd: publiceras när en utlösare på varje rad har inträffat. Det skulle avvisas som webbplatsen ser ut nu:');
    } finally {
      useInterfaceLanguage('en');
    }
  });

  test('a refusal by a name these catalogues lack, from a build of another version, in the words it carries', () => {
    const refusals = [{ field: 'title', name: 'refusal.gone-since', values: {}, reason: 'the words it was given' }];
    assert.deepEqual(statusWords({ status: 'failed', refusals, stillShown: true }).details, ['the field title: the words it was given']);
    assert.deepEqual(statusWords({ status: 'failed', reason: { name: 'failure.gone-since', values: {}, reason: 'the build broke' }, stillShown: true }).details, ['the build broke']);
  });

  test('on its way, and what visitors see meanwhile', () => {
    assert.equal(statusWords({ status: 'being-published', stillShown: false }).tone, 'busy');
    assert.match(statusWords({ status: 'being-published', stillShown: true }).words, /visitors see the last version/);
    assert.doesNotMatch(statusWords({ status: 'being-published', stillShown: false }).words, /last version/);
  });

  test('a draft and a scheduled post', () => {
    assert.equal(statusWords({ status: 'draft', stillShown: false }).words, 'A draft, which is not on the site.');
    assert.equal(statusWords({ status: 'draft', stillShown: true }).words, 'A draft, on its way off the site.');
    assert.equal(statusWords({ status: 'scheduled', at: '2026-12-24T15:00:00Z' }, (at) => `at ${at}`).words, 'Scheduled: goes live at 2026-12-24T15:00:00Z.');
  });

  test('in the interface language, the moment of a scheduled post too, whatever the browser\'s', () => {
    try {
      useInterfaceLanguage('sv');
      assert.equal(statusWords({ status: 'live', warnings: [] }).words, 'Publicerad på webbplatsen.');
      assert.equal(statusWords({ status: 'failed', reason: 'x', stillShown: true }).words, 'Kunde inte publiceras. Besökare ser fortfarande den förra versionen.');
      assert.match(statusWords({ status: 'scheduled', at: '2026-12-24T15:00:00Z' }).words, /^Schemalagd: publiceras 2026-12-24 \d\d:00:00\.$/);
      useInterfaceLanguage('en');
      assert.match(statusWords({ status: 'scheduled', at: '2026-12-24T15:00:00Z' }).words, /^Scheduled: goes live 24\/12\/2026, \d\d:00:00\.$/);
    } finally {
      useInterfaceLanguage('en');
    }
  });

  // ADR 0008: a change only an Admin may make waits up to ten minutes for Forgejo's feed to name
  // who pushed it, so it is told apart from a build's minute.
  test('goes live once Forgejo has confirmed that an Admin saved it, with no promise of a minute, in each language', () => {
    assert.deepEqual(statusWords({ status: 'being-published', waitsForFeed: true, stillShown: true }), { tone: 'busy', words: 'Goes live once Forgejo has confirmed that an Admin saved it. Until then visitors see the last version.', details: [] });
    assert.equal(statusWords({ status: 'being-published', waitsForFeed: true, stillShown: false }).words, 'Goes live once Forgejo has confirmed that an Admin saved it.');
    assert.equal(statusWords({ status: 'being-published', stillShown: true }).words, 'Being published, which takes at most about a minute. Until then visitors see the last version.');
    try {
      useInterfaceLanguage('sv');
      assert.equal(statusWords({ status: 'being-published', waitsForFeed: true, stillShown: true }).words, 'Publiceras när Forgejo har bekräftat att en Admin sparade ändringen. Tills dess ser besökare den förra versionen.');
      assert.equal(statusWords({ status: 'being-published', waitsForFeed: true, stillShown: false }).words, 'Publiceras när Forgejo har bekräftat att en Admin sparade ändringen.');
    } finally {
      useInterfaceLanguage('en');
    }
  });

  // A change to a feed's or a data source's post waits for the feed reader or the source to be named.
  test('goes live once Forgejo has confirmed that it comes from the feed or the data source, in each language', () => {
    const waits = (from, stillShown) => statusWords({ status: 'being-published', waitsForFeed: true, from, stillShown });
    const feed = { feed: true };
    const source = { source: { field: { en: 'Stock exchange', sv: 'Börsen' } } };
    assert.deepEqual(waits(feed, true), { tone: 'busy', words: 'Goes live once Forgejo has confirmed that it comes from the feed. Until then visitors see the last version.', details: [] });
    assert.equal(waits(feed, false).words, 'Goes live once Forgejo has confirmed that it comes from the feed.');
    assert.equal(waits(source, true).words, 'Goes live once Forgejo has confirmed that it comes from the data source Stock exchange. Until then visitors see the last version.');
    assert.equal(waits(source, false).words, 'Goes live once Forgejo has confirmed that it comes from the data source Stock exchange.');
    try {
      useInterfaceLanguage('sv');
      assert.equal(waits(feed, false).words, 'Publiceras när Forgejo har bekräftat att inlägget kommer från flödet.');
      assert.equal(waits(source, true).words, 'Publiceras när Forgejo har bekräftat att ändringen kommer från datakällan Börsen. Tills dess ser besökare den förra versionen.');
    } finally {
      useInterfaceLanguage('en');
    }
  });
});

// ADR 0098: a coming version's status is a post's, in a post's words, but for what is its own.
describe('what a coming version\'s status says', () => {
  const moment = (at) => `<${at}>`;
  const version = (fields) => ({ file: 'articles-coming/cccccccccccc.md', versionOf: 'aaaaaaaaaaaa', title: 'The offer', stillShown: false, ...fields });

  test('what a post\'s says, as a draft, scheduled, held back and being published', () => {
    assert.equal(statusWords(version({ status: 'draft' })).words, 'A draft, which is not on the site.');
    assert.equal(statusWords(version({ status: 'scheduled', at: '2027-01-01T08:00:00Z' }), moment).words, 'Scheduled: goes live <2027-01-01T08:00:00Z>.');
    assert.equal(statusWords(version({ status: 'held-back', at: null, heldBy: { title: 'The press release', why: 'draft', at: null } }), moment).words, 'Held back: waits for its publishing set, since ‘The press release’ is still a draft.');
    assert.equal(statusWords(version({ status: 'being-published' })).words, 'Being published, which takes at most about a minute.');
  });

  test('that a failed one leaves the post as it is, with each refusal', () => {
    const failed = statusWords(version({ status: 'failed', refusals: [{ field: 'title', reason: 'give it a title' }] }));
    assert.deepEqual(failed, { tone: 'bad', words: 'Could not be published. The post is left as it is.', details: ['the field title: give it a title'] });
  });

  test('that it waits for its post, with the moment it then goes live at the earliest, or its triggers, and what would refuse it', () => {
    assert.deepEqual(statusWords(version({ status: 'waiting-for-post', at: null }), moment), { tone: 'quiet', words: 'Waits for its post to be published.', details: [] });
    assert.equal(statusWords(version({ status: 'waiting-for-post', at: '2027-01-01T08:00:00Z' }), moment).words, 'Waits for its post to be published, and goes out <2027-01-01T08:00:00Z> at the earliest.');
    const triggers = [[{ moment: '2027-01-01T08:00:00Z', happened: false }]];
    const byTriggers = statusWords(version({ status: 'waiting-for-post', at: null, triggers }), moment);
    assert.equal(byTriggers.words, 'Waits for its post to be published, and goes out once a trigger on each row has happened.');
    assert.equal(byTriggers.rows.length, 1);
    const foreseen = [{ field: 'title', reason: 'give it a title', foreseen: true, at: '2027-01-01T08:00:00Z' }];
    const refused = statusWords(version({ status: 'waiting-for-post', at: '2027-01-01T08:00:00Z', foreseen }), moment);
    assert.deepEqual(refused, { tone: 'bad', words: 'Waits for its post to be published, and goes out <2027-01-01T08:00:00Z> at the earliest. It will be refused on <2027-01-01T08:00:00Z>:', details: ['the field title: give it a title'] });
  });

  test('that it has gone out and is now the post, of one whose file still stands', () => {
    assert.deepEqual(statusWords({ file: 'articles-coming/cccccccccccc.md', status: 'went-out', post: 'articles/aaaaaaaaaaaa.md' }), { tone: 'good', words: 'Has gone out and is now the post.', details: [] });
  });

  test('that a draft whose post is not published will wait for its post, in its sentence and in its short words', () => {
    const draft = version({ status: 'draft', waitsForPost: true });
    assert.deepEqual(statusWords(draft), { tone: 'quiet', words: 'A draft. Its post is not published, so once this version is scheduled or published, it waits for its post.', details: [] });
    assert.deepEqual(shortWords(draft), { tone: 'quiet', words: 'Draft, waits for its post' });
    assert.deepEqual(shortWords(version({ status: 'draft' })), { tone: 'quiet', words: 'Draft' });
  });

  test('that it has no post, and never goes out', () => {
    assert.deepEqual(statusWords(version({ status: 'no-post', versionOf: 'gone00000000' })), { tone: 'quiet', words: 'Its post is no longer there, so it never goes out.', details: [] });
  });
});

describe('the files a form looks for its own among', () => {
  test('are the posts\' and the coming versions\', so that a coming version\'s form finds its status', () => {
    const status = { posts: [{ file: 'articles/aaaaaaaaaaaa.md' }], coming: [{ file: 'articles-coming/cccccccccccc.md' }, { file: 'articles-coming/sv-SE/dddddddddddd.md' }] };
    assert.deepEqual(filesOf(everyFile(status), 'articles-coming', 'cccccccccccc').map(({ file }) => file), ['articles-coming/cccccccccccc.md']);
    assert.deepEqual(filesOf(everyFile(status), 'articles-coming', 'dddddddddddd').map(({ file }) => file), ['articles-coming/sv-SE/dddddddddddd.md']);
    assert.deepEqual(filesOf(everyFile(status), 'articles', 'aaaaaaaaaaaa').map(({ file }) => file), ['articles/aaaaaaaaaaaa.md']);
    assert.deepEqual(everyFile({ posts: [{ file: 'articles/aaaaaaaaaaaa.md' }] }), [{ file: 'articles/aaaaaaaaaaaa.md' }]);
    const out = { file: 'articles-coming/eeeeeeeeeeee.md', status: 'went-out', post: 'articles/aaaaaaaaaaaa.md' };
    assert.deepEqual(filesOf(everyFile({ ...status, wentOut: [out] }), 'articles-coming', 'eeeeeeeeeeee'), [out], 'and those of the coming versions that have gone out, while they stand');
  });
});

describe('a post\'s files', () => {
  const posts = [{ file: 'articles/aaa.md' }, { file: 'articles/sv-SE/bbb.md' }, { file: 'articles/en-GB/bbb.md' }, { file: 'pages/aaa.md' }, { file: 'articles/xaaa.md' }];

  test('are its own, in its type, by its ID, in each language', () => {
    assert.deepEqual(filesOf(posts, 'articles', 'aaa').map(({ file }) => file), ['articles/aaa.md']);
    assert.deepEqual(filesOf(posts, 'articles', 'bbb').map(({ file }) => file), ['articles/sv-SE/bbb.md', 'articles/en-GB/bbb.md']);
    assert.deepEqual(filesOf(posts, 'pages', 'bbb'), []);
  });

  test('say which language they are in', () => {
    assert.equal(languageOf({ file: 'articles/sv-SE/bbb.md' }), 'sv-SE');
    assert.equal(languageOf({ file: 'articles/aaa.md' }), null);
  });

  // Each translation's status is its own, so the form in a language shows that language's (ADR 0042).
  test('are those in the language of the form\'s pane, or every one where the pane has none', () => {
    const files = filesOf(posts, 'articles', 'bbb');
    assert.deepEqual(inPane(files, 'en-GB').map(({ file }) => file), ['articles/en-GB/bbb.md']);
    assert.deepEqual(inPane(files, 'de-DE'), [], 'a translation not saved yet');
    assert.deepEqual(inPane(files, null), files);
  });

  // Sveltia names the one pane of a site in one language `_default`, which is no language's tag.
  test('are every one in the one pane of a site in one language, whose files are in no language\'s folder', () => {
    const files = filesOf(posts, 'articles', 'aaa');
    assert.deepEqual(inPane(files, '_default').map(({ file }) => file), ['articles/aaa.md']);
  });
});

describe('asking the service', () => {
  test('sends the editor\'s credential, and is told', async () => {
    const asked = [];
    const status = await readStatus({
      credential: () => 'token a-token',
      get: async (path, { headers }) => {
        asked.push({ path, authorization: headers.authorization });
        return { ok: true, json: async () => ({ posts: [] }) };
      },
    });
    assert.deepEqual(status, { posts: [] });
    assert.deepEqual(asked, [{ path: '/_konzilo/status', authorization: 'token a-token' }]);
  });

  test('cannot tell without a credential, a service, or an answer it may have', async () => {
    assert.equal(await readStatus({ credential: () => null, get: () => assert.fail('asks nothing') }), null);
    assert.equal(await readStatus({ credential: () => 'token a', get: async () => { throw new Error('away'); } }), null);
    assert.equal(await readStatus({ credential: () => 'token a', get: async () => ({ ok: false }) }), null);
  });
});

describe('watching', () => {
  // A clock that runs what waits only when told to, and says how long it was asked to wait.
  const clock = () => {
    const waiting = [];
    return {
      waited: () => waiting.map(({ ms }) => ms),
      wait: (run, ms) => {
        const one = { run, ms };
        waiting.push(one);
        return one;
      },
      stopWaiting: (one) => {
        const at = waiting.indexOf(one);
        if (at !== -1) waiting.splice(at, 1);
      },
      next: async () => {
        await waiting.shift().run();
      },
    };
  };
  const settled = () => new Promise((go) => setImmediate(go));

  test('asks often while something is on its way, and seldom otherwise', async () => {
    const time = clock();
    const answers = [{ posts: [{ status: 'being-published' }] }, { posts: [{ status: 'live' }] }];
    const told = [];
    const watch = watchStatus({ read: async () => answers.shift(), changed: (one) => told.push(one), wait: time.wait, stopWaiting: time.stopWaiting, hidden: () => false, soon: 1, later: 2 });
    await settled();
    assert.deepEqual(time.waited(), [1]);
    await time.next();
    assert.deepEqual(time.waited(), [2]);
    assert.equal(told.length, 2);
    watch.close();
    assert.deepEqual(time.waited(), []);
  });

  test('asks often while a coming version is on its way too', async () => {
    const time = clock();
    const watch = watchStatus({ read: async () => ({ posts: [{ status: 'live' }], coming: [{ status: 'being-published' }] }), changed: () => {}, wait: time.wait, stopWaiting: time.stopWaiting, hidden: () => false, soon: 1, later: 2 });
    await settled();
    assert.deepEqual(time.waited(), [1]);
    watch.close();
  });

  test('asks often while a file waits for Forgejo to name who saved it (ADR 0008)', async () => {
    const time = clock();
    const watch = watchStatus({ read: async () => ({ posts: [{ status: 'live' }], others: { refusals: [], warnings: [], unconfirmed: [{ file: 'settings.json' }] } }), changed: () => {}, wait: time.wait, stopWaiting: time.stopWaiting, hidden: () => false, soon: 1, later: 2 });
    await settled();
    assert.deepEqual(time.waited(), [1]);
    watch.close();
  });

  test('asks nothing while the page is hidden', async () => {
    const time = clock();
    let reads = 0;
    let hidden = true;
    const watch = watchStatus({ read: async () => { reads += 1; return { posts: [] }; }, changed: () => {}, wait: time.wait, stopWaiting: time.stopWaiting, hidden: () => hidden, soon: 1, later: 2 });
    await settled();
    assert.equal(reads, 0);
    hidden = false;
    await time.next();
    assert.equal(reads, 1);
    watch.close();
  });

  test('tells nobody once it is closed, though an answer was on its way', async () => {
    const time = clock();
    let answer;
    const told = [];
    const watch = watchStatus({ read: () => new Promise((go) => { answer = go; }), changed: (one) => told.push(one), wait: time.wait, stopWaiting: time.stopWaiting, hidden: () => false });
    await settled();
    watch.close();
    answer({ posts: [] });
    await settled();
    assert.deepEqual(told, []);
    assert.deepEqual(time.waited(), []);
  });

  test('looks at once when told to, and goes on from there', async () => {
    const time = clock();
    let reads = 0;
    const watch = watchStatus({ read: async () => { reads += 1; return { posts: [] }; }, changed: () => {}, wait: time.wait, stopWaiting: time.stopWaiting, hidden: () => false });
    await settled();
    await watch.look();
    assert.equal(reads, 2);
    assert.equal(time.waited().length, 1, 'one wait, not two');
    watch.close();
  });
});
