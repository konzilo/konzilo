// Each translation's own status, date and triggers (ADR 0042, ADR 0076, ADR 0084), on the
// site in two languages the suites share (tests/lib/two-languages.js), through the intake: a
// translation still a draft is absent while its original is live, where the post's translations are
// uncoupled; coupled translations go out together at the moment the last of them is due, each dated
// by it; an uncoupled one goes out at its own moment, dated by it, at an address with its own date
// where its type's address holds one, which a date moved later leaves as an old address (ADR 0036);
// and a translation that waits for a post's publishing counts
// only posts published in its own language, in a build and in a live preview alike.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { demoSource } from '../src/demo-source.js';
import { siteDescription } from '../src/site-description.js';
import { namedImages, sourcePost } from './lib/intake.js';
import { intake } from '../src/intake/index.js';
import { declared, POSTS, twoLanguages, TWO_LANGUAGES_DEMO } from './lib/two-languages.js';

const site = twoLanguages();
const fixture = demoSource(site, TWO_LANGUAGES_DEMO).map(({ path, content }) => ({ path, contents: String(content) }));

const field = (text, key) => new RegExp(`^${key}: "?([^"\\n]*)"?$`, 'm').exec(text ?? '')?.[1];
// A post's source file in a language, by its title there.
const sourceOf = (title) => fixture.find(({ path, contents }) => path.endsWith('.md') && field(contents, 'title') === title).path;
const REPORT = { en_GB: sourceOf(POSTS.report.en_GB.title), sv_SE: sourceOf(POSTS.report.sv_SE.title) };
const ARTICLE = { en_GB: sourceOf(POSTS.article.en_GB.title), sv_SE: sourceOf(POSTS.article.sv_SE.title) };

// A source file with some of its fields changed, given anew, or taken out where undefined.
function changed(contents, fields) {
  const [, head, body] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(contents);
  const lines = head.split('\n').filter((line) => !Object.hasOwn(fields, line.slice(0, line.indexOf(':'))));
  const scalar = (value) => (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value) ? value : JSON.stringify(value));
  for (const [key, value] of Object.entries(fields)) if (value !== undefined) lines.push(`${key}: ${scalar(value)}`);
  return `---\n${lines.join('\n')}\n---\n${body}`;
}

// The fixture's source with the files at `changes` changed, by path, and any new ones `added`.
const sourceWith = (changes, added = {}) => [
  ...fixture.map((file) => (Object.hasOwn(changes, file.path) ? { ...file, contents: changed(file.contents, changes[file.path]) } : file)),
  ...Object.entries(added).map(([path, contents]) => ({ path, contents })),
];

const run = (files, now, options = {}) => intake({ files, site: options.site ?? site, now: new Date(now), images: namedImages(), ...options });
const stateOf = (result, file) => result.posts.find((one) => one.file === file);
const contentFile = (result, path) => result.files.find((one) => one.path === path)?.contents.toString();
const dateIn = (result, path) => field(contentFile(result, path), 'date') ?? null;
const oldIn = (result, path) => /\noldAddresses: (.*)\n/.exec(contentFile(result, path) ?? '')?.[1] ?? null;

describe('a translation\'s own status', () => {
  test('a draft while its original is published, the translations uncoupled: the original live, the translation absent', () => {
    const result = run(sourceWith({
      [ARTICLE.en_GB]: { translationsTogether: false },
      [ARTICLE.sv_SE]: { status: 'draft', translationsTogether: false },
    }), '2026-11-03T12:00:00Z');
    assert.deepEqual(result.refusals, []);
    assert.equal(stateOf(result, ARTICLE.en_GB).state, 'live');
    assert.equal(stateOf(result, ARTICLE.sv_SE).state, 'off');
    assert.equal(stateOf(result, ARTICLE.sv_SE).status, 'draft');
    assert.ok(contentFile(result, POSTS.article.en_GB.file));
    assert.equal(contentFile(result, POSTS.article.sv_SE.file), undefined);
    assert.equal(field(contentFile(result, POSTS.article.en_GB.file), 'translationKey'), undefined, 'the release holds no other translation of it');
  });

  test('a draft while its original is published, the translations coupled: both held until it is scheduled or published', () => {
    const result = run(sourceWith({ [ARTICLE.sv_SE]: { status: 'draft' } }), '2026-11-03T12:00:00Z');
    assert.equal(stateOf(result, ARTICLE.en_GB).state, 'held-back');
    assert.equal(contentFile(result, POSTS.article.en_GB.file), undefined);
  });
});

describe('a translation\'s own moment', () => {
  // The report in each language, scheduled at a moment of its own.
  const scheduled = (english, swedish, together) => sourceWith({
    [REPORT.en_GB]: { status: 'scheduled', date: english, translationsTogether: together },
    [REPORT.sv_SE]: { status: 'scheduled', date: swedish, translationsTogether: together },
  });

  test('coupled translations scheduled at different moments go out together at the later, each dated by it', () => {
    const files = scheduled('2026-11-05T08:00:00Z', '2026-11-07T08:00:00Z', undefined);
    const between = run(files, '2026-11-06T12:00:00Z');
    assert.equal(stateOf(between, REPORT.en_GB).state, 'held-back');
    assert.equal(stateOf(between, REPORT.sv_SE).state, 'waiting');
    assert.equal(contentFile(between, POSTS.report.en_GB.file), undefined);
    const after = run(files, '2026-11-08T12:00:00Z', { ledger: between.ledger });
    assert.equal(dateIn(after, POSTS.report.en_GB.file), '2026-11-07T08:00:00Z');
    assert.equal(dateIn(after, POSTS.report.sv_SE.file), '2026-11-07T08:00:00Z');
  });

  test('an uncoupled translation scheduled later than its original goes out at its own moment, dated by it', () => {
    const files = scheduled('2026-11-05T08:00:00Z', '2026-11-07T08:00:00Z', false);
    const between = run(files, '2026-11-06T12:00:00Z');
    assert.equal(dateIn(between, POSTS.report.en_GB.file), '2026-11-05T08:00:00Z');
    assert.equal(stateOf(between, REPORT.sv_SE).state, 'waiting');
    assert.equal(stateOf(between, REPORT.sv_SE).at, '2026-11-07T08:00:00Z');
    assert.equal(contentFile(between, POSTS.report.sv_SE.file), undefined);
    const after = run(files, '2026-11-08T12:00:00Z', { ledger: between.ledger });
    assert.equal(dateIn(after, POSTS.report.en_GB.file), '2026-11-05T08:00:00Z');
    assert.equal(dateIn(after, POSTS.report.sv_SE.file), '2026-11-07T08:00:00Z');
  });

  describe('where its type\'s address holds the date', () => {
    const dated = declared();
    dated.types.report.address = { en_GB: '/reports/{year}/{month}/{slug}/', sv_SE: '/rapporter/{year}/{month}/{slug}/' };
    const onSite = siteDescription(dated);
    const addressOf = (result, file) => stateOf(result, file).address;

    test('an uncoupled translation\'s address holds its own date', () => {
      const result = run(scheduled('2026-10-30T08:00:00Z', '2026-11-02T08:00:00Z', false), '2026-11-03T12:00:00Z', { site: onSite });
      assert.equal(addressOf(result, REPORT.en_GB), '/en/reports/2026/10/the-lamp-count/');
      assert.equal(addressOf(result, REPORT.sv_SE), '/sv/rapporter/2026/11/lyktrakningen/');
    });

    test('an uncoupled translation\'s date moved later leaves its address before, in its language, as an old address, and the other translation keeps its own', () => {
      const published = (english, swedish) => sourceWith({
        [REPORT.en_GB]: { status: 'published', date: english, translationsTogether: false },
        [REPORT.sv_SE]: { status: 'published', date: swedish, translationsTogether: false },
      });
      const before = run(published('2026-10-29T08:00:00Z', '2026-10-30T08:00:00Z'), '2026-11-03T12:00:00Z', { site: onSite });
      assert.equal(addressOf(before, REPORT.sv_SE), '/sv/rapporter/2026/10/lyktrakningen/');
      const later = run(published('2026-10-29T08:00:00Z', '2026-11-02T08:00:00Z'), '2026-11-03T12:00:00Z', { site: onSite, ledger: before.ledger });
      assert.deepEqual(later.refusals, []);
      assert.equal(addressOf(later, REPORT.sv_SE), '/sv/rapporter/2026/11/lyktrakningen/');
      assert.equal(oldIn(later, POSTS.report.sv_SE.file), '["/sv/rapporter/2026/10/lyktrakningen/"]');
      assert.equal(addressOf(later, REPORT.en_GB), '/en/reports/2026/10/the-lamp-count/');
      // The English keeps what it held, the main language's address without its prefix (ADR 0042).
      assert.equal(oldIn(later, POSTS.report.en_GB.file), oldIn(before, POSTS.report.en_GB.file));
      assert.equal(oldIn(later, POSTS.report.en_GB.file), '["/reports/2026/10/the-lamp-count/"]');
    });

    test('coupled translations share the set\'s moment, and so its date', () => {
      const result = run(scheduled('2026-10-30T08:00:00Z', '2026-11-02T08:00:00Z', undefined), '2026-11-03T12:00:00Z', { site: onSite });
      assert.equal(addressOf(result, REPORT.en_GB), '/en/reports/2026/11/the-lamp-count/');
      assert.equal(addressOf(result, REPORT.sv_SE), '/sv/rapporter/2026/11/lyktrakningen/');
    });
  });
});

describe('a translation\'s own triggers', () => {
  const SAVED = '2026-11-01T00:00:00Z';
  // The report in each language waits, uncoupled, for an article's publishing: the English for one
  // with "snow" in its title, the Swedish for one with "snön".
  const waiting = {
    [REPORT.en_GB]: { status: 'scheduled', date: undefined, triggers: [[{ published: [[{ type: 'article' }], [{ words: 'snow' }]], since: SAVED }]], translationsTogether: false },
    [REPORT.sv_SE]: { status: 'scheduled', date: undefined, triggers: [[{ published: [[{ type: 'article' }], [{ words: 'snön' }]], since: SAVED }]], translationsTogether: false },
  };
  const article = (title, slug, status = 'published') => sourcePost({ title, slug, status, date: '2026-11-02T08:00:00Z', headline: title }, 'Text.');
  const ENGLISH = 'articles/en-GB/aaaaaaaaaaaa.md';
  const SWEDISH = 'articles/sv-SE/bbbbbbbbbbbb.md';

  test('are met by a post published in the translation\'s language, and not by one in another', () => {
    const english = run(sourceWith(waiting, { [ENGLISH]: article('Lamps in the snow', 'lamps-in-the-snow') }), '2026-11-03T12:00:00Z');
    assert.deepEqual(english.refusals, []);
    assert.equal(stateOf(english, REPORT.en_GB).state, 'live');
    assert.equal(dateIn(english, POSTS.report.en_GB.file), '2026-11-02T08:00:00Z');
    assert.equal(stateOf(english, REPORT.sv_SE).state, 'waiting');
    // A Swedish article whose title holds the English words meets neither.
    const swedish = run(sourceWith(waiting, { [SWEDISH]: article('Lyktor i snön, snow', 'lyktor-i-snon') }), '2026-11-03T12:00:00Z');
    assert.equal(stateOf(swedish, REPORT.sv_SE).state, 'live');
    assert.equal(stateOf(swedish, REPORT.en_GB).state, 'waiting');
  });

  test('are met so in a live preview too, at a moment of its timeline', () => {
    // The preview at 5 November, of a site that stands at 3 November, with an English article due
    // between them.
    const files = sourceWith(waiting, { [ENGLISH]: changed(article('Lamps in the snow, snön', 'lamps-in-the-snow', 'scheduled'), { date: '2026-11-04T08:00:00Z' }) });
    const result = run(files, '2026-11-05T12:00:00Z', { assume: '2026-11-03T12:00:00Z' });
    assert.equal(stateOf(result, REPORT.en_GB).state, 'live');
    assert.equal(dateIn(result, POSTS.report.en_GB.file), '2026-11-04T08:00:00Z');
    assert.equal(stateOf(result, REPORT.sv_SE).state, 'waiting');
  });

  test('are shown ticked in their own language, each term by its name there', () => {
    // The topic Lamps, by the ID the seed gives it, from the key its files in the two languages share.
    const TERM = fixture.find(({ path, contents }) => path.startsWith('topics/en-GB/') && JSON.parse(contents).name === 'Lamps').path.split('/').at(-1).slice(0, -'.json'.length);
    const byTerm = {
      [REPORT.en_GB]: { ...waiting[REPORT.en_GB], triggers: [[{ published: [[{ term: TERM }]], since: SAVED }]] },
      [REPORT.sv_SE]: { ...waiting[REPORT.sv_SE], triggers: [[{ published: [[{ term: TERM }]], since: SAVED }]] },
    };
    const result = run(sourceWith(byTerm, { [ENGLISH]: sourcePost({ title: 'Lamps in the snow', slug: 'lamps-in-the-snow', status: 'published', date: '2026-11-02T08:00:00Z', headline: 'Lamps', topics: [TERM] }, 'Text.') }), '2026-11-03T12:00:00Z');
    assert.equal(stateOf(result, REPORT.en_GB).state, 'live');
    const swedish = stateOf(result, REPORT.sv_SE);
    assert.equal(swedish.state, 'waiting');
    assert.deepEqual(swedish.triggers, [[{ published: [[{ term: TERM, name: 'Lyktor' }]], since: SAVED, happened: false }]]);
  });
});
