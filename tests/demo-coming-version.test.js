// Demo content may hold a coming version of one of its posts (ADR 0025, ADR 0098): a file in the
// folder beside its post's collection, which names its post by the post's path in the demo content,
// a draft, or scheduled for a moment. Compose's seed writes it into the source repository as a
// coming version's source file, and a copy without Compose leaves it out of the content folder.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { cmsConfig } from '../src/cms/config.js';
import { versionHead } from '../src/cms/coming-version/model.js';
import { copyDemoContent } from '../src/demo-content.js';
import { demoSource, idOf } from '../src/demo-source.js';
import { intake } from '../src/intake/index.js';
import { siteDescription } from '../src/site-description.js';
import { namedImages } from './lib/intake.js';
import { POSTS, TWO_LANGUAGES_DEMO, twoLanguages } from './lib/two-languages.js';

const command = fileURLToPath(new URL('../bin/konzilo-demo-content.js', import.meta.url));

const BEFORE = new Date('2026-11-12T10:00:30Z');
const MOMENT = '2026-12-01T07:00:00Z';
const AFTER = new Date('2026-12-01T07:00:30Z');
const types = {
  story: { label: 'Article', plural: 'Articles', collection: 'articles', address: '/{slug}/', elements: ['paragraph'], fields: { date: {}, modified: {} } },
  guide: { label: 'Guide', plural: 'Guides', collection: 'pages', address: '/pages/{slug}/', elements: ['paragraph'], fields: { date: {}, modified: {} } },
};
const description = siteDescription({ language: 'en_GB', types });

// A file of demo content: its frontmatter, each value as written, and its body.
const file = (fields, body) => `---\n${Object.entries(fields).map(([key, value]) => `${key}: ${value}`).join('\n')}\n---\n\n${body}\n`;

// A site's own demo content in a fresh folder: `files`, each by its path in demo-content/.
const demoWith = (files) => {
  const site = mkdtempSync(join(tmpdir(), `konzilo-demo-version-${process.pid}-`));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(site, 'demo-content', path, '..'), { recursive: true });
    writeFileSync(join(site, 'demo-content', path), text);
  }
  return site;
};

const HOURS = 'pages/opening-hours.md';
const ABOUT = 'pages/about-the-guild.md';
const SUMMER = 'pages-coming/summer-hours.md';
const REWRITE = 'pages-coming/the-guild-rewritten.md';
const PUBLISHED = '2026-10-20T08:00:00Z';
const hours = () => file({ title: '"Opening hours"', date: PUBLISHED, modified: PUBLISHED }, 'The lamp room is open on weekdays from ten to four.');
const about = () => file({ title: '"About the guild"', date: PUBLISHED, modified: PUBLISHED }, 'The guild has kept the lamps since the harbour was dug.');
const summer = (fields = {}) => file({ title: '"Opening hours"', versionOf: HOURS, moment: MOMENT, ...fields }, 'The lamp room is open every day from nine to six.');
const rewrite = (fields = {}) => file({ title: '"About the lamplighters\' guild"', status: 'draft', versionOf: ABOUT, ...fields }, 'The guild keeps every lamp on the quay. More to come.');
const SETTINGS = { 'settings.json': '{\n  "title": "The Lamplighters\' Almanac"\n}\n' };
const twoVersions = () => ({
  ...SETTINGS,
  [HOURS]: hours(),
  [ABOUT]: about(),
  [SUMMER]: summer(),
  [REWRITE]: rewrite(),
});

const pageId = (slug) => idOf('pages', slug);
const frontmatter = (text) => Object.fromEntries(text.split('---\n')[1].trim().split('\n').map((line) => [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 2)]));
const bodyOf = (text) => text.split('---\n').slice(2).join('---\n').trim();
// The coming versions a seed made, each { path, fields, body }, by the title of the post it names.
const versionsIn = (source) => source.filter(({ path }) => path.startsWith('pages-coming/')).map(({ path, content }) => ({ path, fields: frontmatter(content), body: bodyOf(content) }));
const run = (source, now, ledger = null, on = description) => intake({ files: source.map(({ path, content }) => ({ path, contents: content })), site: on, now, ledger, images: namedImages() });
const written = (result, path) => result.files.find((one) => one.path === path)?.contents;

describe('a coming version in demo content, a draft and a scheduled one', () => {
  let site;
  before(() => {
    site = demoWith(twoVersions());
  });
  after(() => rmSync(site, { recursive: true, force: true }));

  const seeded = (options = {}) => demoSource(description, join(site, 'demo-content'), { now: BEFORE, ...options });

  test('is seeded as a coming version\'s source file, in the folder beside its post\'s, naming its post by the ID the seed gives it', () => {
    const versions = versionsIn(seeded());
    assert.equal(versions.length, 2);
    for (const { path } of versions) assert.match(path, /^pages-coming\/[0-9a-f]{12}\.md$/);
    const draft = versions.find(({ fields }) => fields.status === '"draft"');
    assert.equal(draft.fields.versionOf, `"${pageId('about-the-guild')}"`);
    assert.equal(draft.fields.title, '"About the lamplighters\' guild"');
    assert.equal(draft.fields.slug, '"about-the-guild"', 'its post\'s slug, so that the post keeps its address');
    assert.equal(draft.body, 'The guild keeps every lamp on the quay. More to come.');
    assert.equal(draft.fields.moment, undefined);
    const scheduled = versions.find(({ fields }) => fields.status === '"scheduled"');
    assert.equal(scheduled.fields.versionOf, `"${pageId('opening-hours')}"`);
    assert.equal(scheduled.fields.moment, MOMENT);
    assert.equal(scheduled.fields.slug, '"opening-hours"');
    assert.equal(scheduled.body, 'The lamp room is open every day from nine to six.');
  });

  test('leaves each post as it is seeded without one, published, and writes no file of the version among the posts', (t) => {
    const source = seeded();
    const other = demoWith({ [HOURS]: hours(), [ABOUT]: about() });
    t.after(() => rmSync(other, { recursive: true, force: true }));
    const without = demoSource(description, join(other, 'demo-content'), { now: BEFORE });
    for (const path of [`pages/${pageId('opening-hours')}.md`, `pages/${pageId('about-the-guild')}.md`]) {
      assert.equal(source.find((one) => one.path === path).content, without.find((one) => one.path === path).content, path);
    }
    assert.deepEqual(source.map(({ path }) => path).filter((path) => path.startsWith('pages/')).sort(), [`pages/${pageId('about-the-guild')}.md`, `pages/${pageId('opening-hours')}.md`].sort());
  });

  test('keeps the post\'s date where it gives none, so that the post is dated as before once the version is out', () => {
    assert.deepEqual(versionsIn(seeded()).map(({ fields }) => fields.date), [PUBLISHED, PUBLISHED]);
  });

  test('shows each post as published until the scheduled one\'s moment, and from it the post as that version, with its date kept', () => {
    const source = seeded();
    const first = run(source, BEFORE);
    assert.deepEqual(first.refusals, []);
    assert.deepEqual(first.warnings, []);
    assert.match(written(first, HOURS), /from ten to four/);
    assert.match(written(first, ABOUT), /since the harbour was dug/);
    const [draft, scheduled] = ['"draft"', '"scheduled"'].map((status) => versionsIn(source).find(({ fields }) => fields.status === status).path);
    const state = (result, path) => result.posts.find((one) => one.file === path);
    assert.equal(state(first, draft).state, 'off');
    assert.equal(state(first, draft).versionOf, pageId('about-the-guild'));
    assert.equal(state(first, scheduled).state, 'waiting');
    assert.equal(state(first, scheduled).at, MOMENT);
    assert.equal(state(first, scheduled).versionOf, pageId('opening-hours'));
    assert.equal(first.next, MOMENT);
    const at = run(source, AFTER, first.ledger);
    assert.deepEqual(at.refusals, []);
    assert.deepEqual(at.warnings, []);
    assert.match(written(at, HOURS), /every day from nine to six/);
    assert.match(written(at, HOURS), new RegExp(`^date: ${PUBLISHED}$`, 'm'));
    assert.match(written(at, ABOUT), /since the harbour was dug/, 'the draft goes nowhere');
    assert.equal(state(at, scheduled).state, 'live');
  });
});

describe('the moment of a scheduled coming version in demo content', () => {
  const seededWith = (files, now = BEFORE) => {
    const site = demoWith({ ...SETTINGS, [HOURS]: hours(), ...files });
    try {
      return demoSource(description, join(site, 'demo-content'), { now });
    } finally {
      rmSync(site, { recursive: true, force: true });
    }
  };
  const momentOf = (source) => versionsIn(source)[0].fields.moment;

  // A moment written in a file passes. A span is counted from the seeding, so it never does.
  test('given as a span of time is that long after the minute of the seeding, whenever that is', () => {
    assert.equal(momentOf(seededWith({ [SUMMER]: summer({ moment: 'P30D' }) })), '2026-12-12T10:00:00Z');
    assert.equal(momentOf(seededWith({ [SUMMER]: summer({ moment: 'P30D' }) }, new Date('2031-02-27T23:59:59.999Z'))), '2031-03-29T23:59:00Z');
    assert.equal(momentOf(seededWith({ [SUMMER]: summer({ moment: 'P2W' }) })), '2026-11-26T10:00:00Z');
    assert.equal(momentOf(seededWith({ [SUMMER]: summer({ moment: 'PT36H' }) })), '2026-11-13T22:00:00Z');
    assert.equal(momentOf(seededWith({ [SUMMER]: summer({ moment: '"P1DT2H30M"' }) })), '2026-11-13T12:30:00Z');
  });

  test('given as a span waits at the first build, and goes out when that long has passed', () => {
    const source = seededWith({ [SUMMER]: summer({ moment: 'PT20M' }) });
    const first = run(source, BEFORE);
    assert.deepEqual(first.warnings, []);
    assert.equal(first.next, '2026-11-12T10:20:00Z');
    assert.match(written(first, HOURS), /from ten to four/);
    const later = run(source, new Date('2026-11-12T10:20:30Z'), first.ledger);
    assert.deepEqual(later.warnings, []);
    assert.match(written(later, HOURS), /every day from nine to six/);
  });

  test('written as a moment is kept as written, quoted or with a comment after it', () => {
    assert.equal(momentOf(seededWith({ [SUMMER]: summer({ moment: `'${MOMENT}'` }) })), MOMENT);
    assert.equal(momentOf(seededWith({ [SUMMER]: summer({ moment: `${MOMENT} # the first of winter` }) })), MOMENT);
  });

  // The intake takes out a coming version whose moment had passed when it first read it, as from
  // that moment, and says so (ADR 0098), so the seed has no rule of its own for it.
  test('written as a moment that has passed is seeded scheduled all the same, and goes out at the first build, as from its moment', () => {
    const source = seededWith({ [SUMMER]: summer() }, AFTER);
    assert.equal(versionsIn(source)[0].fields.status, '"scheduled"');
    assert.equal(momentOf(source), MOMENT);
    const first = run(source, AFTER);
    assert.deepEqual(first.refusals, []);
    assert.deepEqual(first.warnings.map(({ name, file: path }) => [name, path]), [['warning.version-passed', versionsIn(source)[0].path]]);
    assert.match(written(first, HOURS), /every day from nine to six/);
    assert.match(written(first, HOURS), new RegExp(`^modified: ${MOMENT}$`, 'm'));
  });

  test('dates the post where the version says dateByMoment, and the version then takes no date from its post', () => {
    const source = seededWith({ [SUMMER]: summer({ dateByMoment: 'true' }) });
    const [version] = versionsIn(source);
    assert.equal(version.fields.dateByMoment, 'true');
    assert.equal(version.fields.date, undefined);
    const first = run(source, BEFORE);
    const at = run(source, AFTER, first.ledger);
    assert.match(written(at, HOURS), new RegExp(`^date: ${MOMENT}$`, 'm'));
  });

  test('is kept by a draft that gives one, which stays a draft', () => {
    const [version] = versionsIn(seededWith({ [SUMMER]: summer({ status: 'draft', moment: 'P1D' }) }));
    assert.equal(version.fields.status, '"draft"');
    assert.equal(version.fields.moment, '2026-11-13T10:00:00Z');
  });

  test('keeps a date of the version\'s own, which then dates the post', () => {
    const [version] = versionsIn(seededWith({ [SUMMER]: summer({ date: '2026-11-30T08:00:00Z' }) }));
    assert.equal(version.fields.date, '2026-11-30T08:00:00Z');
  });
});

describe('the ID of a coming version in demo content', () => {
  const LATER = 'pages-coming/winter-hours.md';
  const files = () => ({ [HOURS]: hours(), [ABOUT]: about(), [SUMMER]: summer(), [LATER]: summer({ moment: 'P60D' }), [REWRITE]: rewrite() });
  let site;
  before(() => {
    site = demoWith(files());
  });
  after(() => rmSync(site, { recursive: true, force: true }));
  const pathsAt = (now) => demoSource(description, join(site, 'demo-content'), { now }).map(({ path }) => path).filter((path) => path.startsWith('pages'));

  test('is the same at every seeding, whenever that is', () => {
    assert.deepEqual(pathsAt(new Date('2031-03-01T00:00:00Z')), pathsAt(BEFORE));
  });

  test('is its own: no post\'s, and no other coming version\'s, of the same post or of another', () => {
    const ids = pathsAt(BEFORE).map((path) => /([0-9a-f]{12})\.md$/.exec(path)[1]);
    assert.equal(ids.length, 5);
    assert.equal(new Set(ids).size, 5);
  });

  test('stays as it is when another post or coming version is added to the demo content', () => {
    const more = demoWith({ ...files(), 'pages/a-new-page.md': about(), 'pages-coming/a-new-version.md': rewrite() });
    try {
      const paths = demoSource(description, join(more, 'demo-content'), { now: BEFORE }).map(({ path }) => path);
      for (const path of pathsAt(BEFORE)) assert.ok(paths.includes(path), path);
    } finally {
      rmSync(more, { recursive: true, force: true });
    }
  });
});

// What the seed cannot make a source of stops it, and the words name the file and what is wrong.
describe('a coming version in demo content that the seed cannot make', () => {
  const STORY = 'articles/lamps-along-the-quay.md';
  const story = (fields = {}) => file({ title: '"Lamps along the quay"', date: PUBLISHED, ...fields }, 'Every lamp on the quay is lit by hand at dusk.');
  const stopped = (files, now = BEFORE) => {
    const site = demoWith({ ...SETTINGS, [HOURS]: hours(), ...files });
    try {
      demoSource(description, join(site, 'demo-content'), { now });
      return null;
    } catch (error) {
      return error;
    } finally {
      rmSync(site, { recursive: true, force: true });
    }
  };

  test('stops the seed where it names a post the demo content does not hold, naming both', () => {
    const error = stopped({ [SUMMER]: summer({ versionOf: 'pages/closing-hours.md' }) });
    assert.equal(error?.name, 'DemoContentError');
    assert.equal(error.message, 'pages-coming/summer-hours.md: versionOf names "pages/closing-hours.md", which is no post of the demo content');
  });

  test('stops the seed where it names no post at all', () => {
    assert.equal(stopped({ [SUMMER]: file({ title: '"Opening hours"', moment: MOMENT }, 'Open.') })?.message, 'pages-coming/summer-hours.md: a coming version names the post it is of under versionOf, by the post\'s path in the demo content, such as pages/contact.md');
  });

  test('stops the seed where its post is a draft or a post dated ahead, since only a published post has one', () => {
    assert.equal(
      stopped({ [ABOUT]: file({ title: '"About the guild"', status: 'draft' }, 'Not yet.'), [REWRITE]: rewrite() })?.message,
      'pages-coming/the-guild-rewritten.md: versionOf names pages/about-the-guild.md, which is seeded as a draft, and only a published post has a coming version',
    );
    const ahead = { [ABOUT]: file({ title: '"About the guild"', date: MOMENT }, 'Soon.'), [REWRITE]: rewrite() };
    assert.equal(stopped(ahead)?.message, 'pages-coming/the-guild-rewritten.md: versionOf names pages/about-the-guild.md, which is seeded as a scheduled post, and only a published post has a coming version');
    assert.equal(stopped(ahead, AFTER), null, 'once its date has passed the post is seeded published');
  });

  test('stops the seed where it lies beside another type\'s collection than its post\'s', () => {
    assert.equal(
      stopped({ [STORY]: story(), 'pages-coming/lamps.md': summer({ versionOf: STORY }) })?.message,
      'pages-coming/lamps.md: versionOf names articles/lamps-along-the-quay.md, a post of another type, whose coming versions are in articles-coming/',
    );
  });

  test('stops the seed where it is neither a draft nor given a moment', () => {
    assert.equal(
      stopped({ [SUMMER]: file({ title: '"Opening hours"', versionOf: HOURS }, 'Open.') })?.message,
      'pages-coming/summer-hours.md: a coming version in demo content is a draft, which says status: draft, or scheduled, which gives the moment it goes out under moment',
    );
  });

  test('stops the seed where its moment is neither a moment nor a span of time', () => {
    for (const moment of ['"next week"', 'P1M', 'P', 'PT', 'P1Y', '30', '2026-13-45']) {
      assert.match(stopped({ [SUMMER]: summer({ moment }) })?.message ?? '', /^pages-coming\/summer-hours\.md: moment is .+, which is neither a moment, such as 2027-03-01T07:00:00Z, nor a span of time from the moment a copy is seeded, such as P30D$/, moment);
    }
  });
});

describe('a coming version in demo content, as a whole post of its type', () => {
  const articles = siteDescription({
    language: 'en_GB',
    images: { smallestWidth: 400, displayWidth: 1280 },
    types: {
      story: { label: 'Article', plural: 'Articles', collection: 'articles', address: '/{slug}/', elements: ['paragraph', 'image'], fields: { date: {}, image: {}, topics: { taxonomy: 'topics' } } },
      page: { label: 'Page', plural: 'Pages', collection: 'pages', hierarchical: true, address: '/pages/{path}/', elements: ['paragraph'] },
    },
    taxonomies: { topics: { label: 'Topic', plural: 'Topics', collection: 'topics', hierarchical: false } },
  });
  const STORY = 'articles/lamps-along-the-quay.md';
  const CHILD = 'pages/the-guild/its-keepers.md';
  let site;
  let source;
  const said = [];
  before(() => {
    site = demoWith({
      ...SETTINGS,
      'topics/lamps.json': '{\n  "name": "Lamps"\n}\n',
      [STORY]: file({ title: '"Lamps along the quay"', date: PUBLISHED, topics: '["lamps"]' }, 'Every lamp on the quay is lit by hand at dusk.'),
      'pages/the-guild.md': file({ title: '"The guild"', date: PUBLISHED }, 'The guild.'),
      [CHILD]: file({ title: '"Its keepers"', date: PUBLISHED }, 'The keepers.'),
      'articles-coming/lamps-with-a-picture.md': file({
        title: '"Lamps along the quay"',
        status: 'draft',
        versionOf: STORY,
        image: '{"src":"../media/lit-lamps-898a545757.webp","alt":"Lit lamps"}',
        topics: '["lamps"]',
        modified: PUBLISHED,
        oldAddresses: '["/lamps/"]',
        publishedWith: '[pages/the-guild.md]',
      }, 'See [the guild](/pages/the-guild/) and ![a lamp](../media/a-lamp-48f5709f6b.webp)'),
      'pages-coming/the-keepers-named.md': file({ title: '"Its keepers, by name"', versionOf: CHILD, moment: 'P7D' }, 'Mira and Rut.'),
    });
    source = demoSource(articles, join(site, 'demo-content'), { now: BEFORE, warn: (line) => said.push(line) });
  });
  after(() => rmSync(site, { recursive: true, force: true }));
  const versionOf = (folder) => {
    const { path, content } = source.find((one) => one.path.startsWith(`${folder}/`));
    return { path, fields: frontmatter(content), body: bodyOf(content) };
  };

  test('names its terms, its images and the posts its body links to as its post\'s source file does', () => {
    const { fields, body } = versionOf('articles-coming');
    assert.equal(fields.topics, `["${idOf('topics', 'lamps')}"]`);
    assert.equal(fields.image, '{"src":"/media/lit-lamps-898a545757.webp","alt":"Lit lamps"}');
    assert.equal(body, `See [the guild](konzilo:${idOf('pages', 'the-guild')}) and ![a lamp](/media/a-lamp-48f5709f6b.webp)`);
  });

  test('holds nothing only a content file or demo content holds', () => {
    const { fields } = versionOf('articles-coming');
    assert.deepEqual(Object.keys(fields), ['title', 'slug', 'status', 'versionOf', 'image', 'topics', 'date']);
  });

  test('has a picture only it shows in the image library, as an upload in its form leaves one', () => {
    const library = source.filter(({ path }) => path.startsWith('image-library/')).map(({ content }) => JSON.parse(content));
    assert.deepEqual(library, [{ src: '/media/lit-lamps-898a545757.webp', alt: 'Lit lamps' }]);
  });

  test('is in no publishing set, a mark on it read as none, with a line naming it', () => {
    assert.equal(source.some(({ path }) => path === 'publishing-sets.json'), false);
    assert.deepEqual(said, ['articles-coming/lamps-with-a-picture.md: publishedWith is read as none, since demo content sets no coming version to be published with other posts']);
  });

  test('is no member of a set a post names it in either, the path read as one to no post, with a line naming the post', () => {
    const lines = [];
    const marked = demoWith({
      ...SETTINGS,
      [STORY]: file({ title: '"Lamps along the quay"', date: PUBLISHED }, 'Every lamp on the quay is lit by hand at dusk.'),
      'articles/the-press-release.md': file({ title: '"The press release"', status: 'draft', publishedWith: '[articles-coming/lamps-anew.md]' }, 'The lamps are lit anew.'),
      'articles-coming/lamps-anew.md': file({ title: '"Lamps along the quay"', status: 'draft', versionOf: STORY }, 'Every lamp on the quay is lit anew.'),
    });
    try {
      const seeded = demoSource(articles, join(marked, 'demo-content'), { now: BEFORE, warn: (line) => lines.push(line) });
      assert.equal(seeded.some(({ path }) => path === 'publishing-sets.json'), false);
      assert.equal(seeded.filter(({ path }) => path.startsWith('articles-coming/')).length, 1, 'the coming version is seeded all the same');
      assert.deepEqual(lines, ['articles/the-press-release.md: publishedWith names "articles-coming/lamps-anew.md", which is no post of the demo content, so it is left out of the publishing set']);
    } finally {
      rmSync(marked, { recursive: true, force: true });
    }
  });

  test('of a child page holds its post\'s parent, by its ID', () => {
    const { fields } = versionOf('pages-coming');
    assert.equal(fields.slug, '"its-keepers"');
    assert.equal(fields.parent, `"${idOf('pages', 'the-guild')}"`);
    assert.equal(fields.versionOf, `"${idOf('pages', 'the-guild/its-keepers')}"`);
  });

  test('is taken by the intake with nothing refused', () => {
    const result = run(source, BEFORE, null, articles);
    assert.deepEqual(result.refusals, []);
    assert.deepEqual(result.posts.filter(({ versionOf: named }) => named).map(({ state }) => state).sort(), ['off', 'waiting']);
  });
});

// A site in several languages: one coming version is a file in each language's folder that has it,
// each naming its language's file of the post, under one ID, as the post's translations are.
describe('a coming version in demo content in two languages', () => {
  const { en_GB: english, sv_SE: swedish } = POSTS.page;
  let site;
  let source;
  before(() => {
    site = mkdtempSync(join(tmpdir(), `konzilo-demo-version-languages-${process.pid}-`));
    cpSync(TWO_LANGUAGES_DEMO, join(site, 'demo-content'), { recursive: true });
    for (const [path, text] of Object.entries({
      'pages-coming/en-GB/the-guild-today.md': file({ title: '"About us"', versionOf: english.file, moment: MOMENT }, 'The guild keeps forty lamps today.'),
      'pages-coming/sv-SE/the-guild-today.md': file({ title: '"Om oss"', versionOf: swedish.file, moment: MOMENT }, 'Gillet sköter fyrtio lyktor i dag.'),
      'pages-coming/sv-SE/only-in-swedish.md': file({ title: '"Om oss"', status: 'draft', versionOf: swedish.file }, 'Ett utkast.'),
    })) {
      mkdirSync(join(site, 'demo-content', path, '..'), { recursive: true });
      writeFileSync(join(site, 'demo-content', path), text);
    }
    source = demoSource(twoLanguages(), join(site, 'demo-content'), { now: BEFORE });
  });
  after(() => rmSync(site, { recursive: true, force: true }));
  const versions = () => source.filter(({ path }) => path.startsWith('pages-coming/')).map(({ path, content }) => ({ path, fields: frontmatter(content) }));
  const postId = () => /([0-9a-f]{12})\.md$/.exec(source.find(({ path, content }) => path.startsWith('pages/en-GB/') && content.includes('title: "About us"')).path)[1];

  test('is seeded as one file in each language\'s folder under one ID, each naming the post\'s ID', () => {
    const scheduled = versions().filter(({ fields }) => fields.status === '"scheduled"');
    assert.deepEqual(scheduled.map(({ path }) => path.replace(/[0-9a-f]{12}\.md$/, '')).sort(), ['pages-coming/en-GB/', 'pages-coming/sv-SE/']);
    assert.equal(new Set(scheduled.map(({ path }) => path.split('/').at(-1))).size, 1, 'one ID');
    for (const { fields } of scheduled) assert.equal(fields.versionOf, `"${postId()}"`);
    assert.deepEqual(scheduled.map(({ fields }) => fields.slug).sort(), ['"about-us"', '"om-oss"']);
  });

  test('may be given in one language alone, under an ID of its own', () => {
    const drafts = versions().filter(({ fields }) => fields.status === '"draft"');
    assert.equal(drafts.length, 1);
    assert.match(drafts[0].path, /^pages-coming\/sv-SE\/[0-9a-f]{12}\.md$/);
    assert.equal(versions().filter(({ path }) => path.endsWith(drafts[0].path.split('/').at(-1))).length, 1);
  });

  test('replaces the post in each language at its moment', () => {
    const first = run(source, BEFORE, null, twoLanguages());
    assert.deepEqual(first.refusals, []);
    assert.match(written(first, english.file), /since the harbour was dug/);
    const at = run(source, AFTER, first.ledger, twoLanguages());
    assert.deepEqual(at.refusals, []);
    assert.match(written(at, english.file), /forty lamps today/);
    assert.match(written(at, swedish.file), /fyrtio lyktor i dag/);
  });

  test('stops the seed where it names a post in another language than its folder\'s', () => {
    const wrong = join(site, 'demo-content/pages-coming/sv-SE/in-the-wrong-folder.md');
    writeFileSync(wrong, file({ title: '"About us"', status: 'draft', versionOf: english.file }, 'A draft.'));
    try {
      assert.throws(() => demoSource(twoLanguages(), join(site, 'demo-content'), { now: BEFORE }), {
        name: 'DemoContentError',
        message: 'pages-coming/sv-SE/in-the-wrong-folder.md: versionOf names pages/en-GB/about-us.md, a post in another language, whose coming versions are in pages-coming/en-GB/',
      });
    } finally {
      rmSync(wrong);
    }
  });
});

// A copy without Compose has no editor to hold a coming version in and no intake to take one out,
// and its content folder holds published content files alone.
describe('a coming version in demo content, in a copy without Compose', () => {
  let site;
  before(() => {
    site = demoWith({ ...twoVersions(), 'pages-coming/notes.txt': 'What the summer hours wait for.\n' });
  });
  after(() => rmSync(site, { recursive: true, force: true }));

  test('is left out of the content folder, with its folder, before its moment and after it, and named', () => {
    for (const [name, now] of [['content-before', BEFORE], ['content-after', AFTER]]) {
      const content = join(site, name);
      const copied = copyDemoContent(site, content, { now });
      assert.deepEqual(copied.versions, [SUMMER, REWRITE].sort());
      assert.deepEqual([copied.drafts, copied.scheduled], [[], []]);
      assert.deepEqual(readdirSync(content).sort(), ['pages', 'settings.json']);
      assert.equal(readFileSync(join(content, HOURS), 'utf8'), hours(), 'the post as it is published');
    }
  });

  test('is said by the command that fills a local copy, each by its path', () => {
    const cwd = join(site, 'a-site');
    mkdirSync(cwd);
    cpSync(join(site, 'demo-content'), join(cwd, 'demo-content'), { recursive: true });
    const env = { ...process.env };
    delete env.KONZILO_ORIGIN;
    delete env.KONZILO_CONTENT;
    const { status, stdout, stderr } = spawnSync(process.execPath, [command], { cwd, env, encoding: 'utf8' });
    assert.equal(status, 0, stderr);
    for (const path of [SUMMER, REWRITE]) assert.ok(stdout.includes(`konzilo: left out ${path}, a coming version, which only the editor in Compose holds\n`), stdout);
    assert.equal(existsSync(join(cwd, 'content/pages-coming')), false);
    assert.equal(existsSync(join(cwd, 'content', HOURS)), true);
  });
});

// The core's demo content gives a local copy something to find in each post's list of coming
// versions and on the Publishing page: a page being rewritten, a draft, and a page whose opening
// hours change, scheduled for thirty days after the seeding, so that it waits in every fresh copy.
describe('the core\'s demo content', () => {
  const template = siteDescription(JSON.parse(readFileSync(fileURLToPath(new URL('../site-template/files/site-description.json', import.meta.url)), 'utf8')));
  const core = fileURLToPath(new URL('../site-template/demo-content', import.meta.url));
  const LIBRARY = 'pages/early-lanterns-and-the-library.md';
  const HARBOURS = 'pages/patient-harbours-and-the-lantern.md';
  const published = (path) => readFileSync(join(core, path), 'utf8');
  // Whenever a copy is seeded.
  for (const now of [new Date('2026-12-15T09:30:10Z'), new Date('2029-07-01T22:00:00Z')]) {
    test(`holds two coming versions, a draft and a scheduled one that still waits, each naming its post, seeded at ${now.toISOString()}`, () => {
      const source = demoSource(template, core, { now });
      const versions = versionsIn(source);
      assert.equal(source.filter(({ path }) => /-coming\//.test(path)).length, 2, 'two, both of pages');
      const draft = versions.find(({ fields }) => fields.status === '"draft"');
      const scheduled = versions.find(({ fields }) => fields.status === '"scheduled"');
      assert.equal(draft.fields.versionOf, `"${pageId('patient-harbours-and-the-lantern')}"`);
      assert.equal(scheduled.fields.versionOf, `"${pageId('early-lanterns-and-the-library')}"`);
      assert.equal(new Date(scheduled.fields.moment).getTime(), Math.floor(now.getTime() / 60_000) * 60_000 + 30 * 24 * 60 * 60_000);
      const result = run(source, now, null, template);
      assert.deepEqual(result.refusals, []);
      assert.deepEqual(result.warnings, []);
      // The public site shows each post as published.
      assert.equal(written(result, LIBRARY), published(LIBRARY));
      assert.equal(written(result, HARBOURS), published(HARBOURS));
      const state = (path) => result.posts.find((one) => one.file === path);
      assert.equal(state(draft.path).state, 'off');
      assert.equal(state(scheduled.path).state, 'waiting');
      assert.equal(state(scheduled.path).at, scheduled.fields.moment);
      // At its moment the page reads as the version, its date kept.
      const out = run(source, new Date(new Date(scheduled.fields.moment).getTime() + 30_000), result.ledger, template);
      assert.deepEqual(out.refusals, []);
      assert.deepEqual(out.warnings, []);
      assert.match(written(out, LIBRARY), /on Saturdays/);
      assert.doesNotMatch(published(LIBRARY), /on Saturdays/);
      assert.match(written(out, LIBRARY), /^date: 2025-12-15T08:00:00Z$/m);
      assert.equal(written(out, HARBOURS), published(HARBOURS));
    });
  }

  // The editor's form of a page's coming version (ADR 0098), which opens a seeded one as it opens
  // one it saved: its collection, and what its own reading of a coming version's file finds.
  test('seeds each where its form opens it and as its form saves one: in the folder of its type\'s collection of coming versions, under an ID, with the form\'s keys alone, its post, its status and its moment as the form reads them', () => {
    const now = new Date('2026-12-15T09:30:10Z');
    const source = demoSource(template, core, { now });
    const form = cmsConfig(template, { forgejo: 'http://localhost:4403', repository: 'lantern/source', clientId: 'the-client', site: 'http://localhost:4401', preview: 'http://localhost:4404' }).collections.find(({ name }) => name === 'pages-coming');
    const keys = form.fields.flatMap((field) => (field.name.startsWith('group-') && field.fields ? field.fields.map(({ name }) => name) : [field.name]));
    for (const key of ['versionOf', 'status', 'moment', 'dateByMoment', 'date']) assert.ok(keys.includes(key), key);
    const seeded = source.filter(({ path }) => /-coming\//.test(path));
    assert.equal(seeded.length, 2);
    const read = seeded.map(({ path, content }) => {
      assert.match(path, new RegExp(`^${form.folder}/[0-9a-f]{12}\\.${form.extension}$`));
      const held = Object.keys(frontmatter(content));
      assert.deepEqual(held.filter((key) => !keys.includes(key)), [], `${path} holds nothing its form does not`);
      for (const key of ['title', 'slug', 'status', 'versionOf', 'date']) assert.ok(held.includes(key), `${path} holds ${key}`);
      assert.equal(held.includes('dateByMoment'), false, 'the post keeps its date');
      const head = versionHead(content);
      assert.ok(source.some((one) => one.path === `pages/${head.versionOf}.md`), `${path} names a page of the same seeding`);
      return head;
    });
    assert.deepEqual(read.map(({ title, versionOf, status, moment, triggers }) => ({ title, versionOf, status, moment, triggers })).sort((a, b) => (a.status < b.status ? -1 : 1)), [
      { title: 'Patient harbours and the lantern', versionOf: pageId('patient-harbours-and-the-lantern'), status: 'draft', moment: null, triggers: null },
      { title: 'Early lanterns and the library', versionOf: pageId('early-lanterns-and-the-library'), status: 'scheduled', moment: '2027-01-14T09:30:00Z', triggers: null },
    ]);
  });

  test('gives its coming versions the same IDs at every seeding', () => {
    const paths = (now) => demoSource(template, core, { now }).map(({ path }) => path).filter((path) => path.startsWith('pages-coming/'));
    assert.equal(paths(new Date('2026-12-15T09:30:10Z')).length, 2);
    assert.deepEqual(paths(new Date('2029-07-01T22:00:00Z')), paths(new Date('2026-12-15T09:30:10Z')));
  });

  test('is copied without them, each named', () => {
    const site = mkdtempSync(join(tmpdir(), `konzilo-demo-core-versions-${process.pid}-`));
    try {
      const copied = copyDemoContent(site, join(site, 'content'), { now: new Date('2026-12-15T09:30:10Z') });
      assert.equal(copied.versions.length, 2);
      assert.equal(existsSync(join(site, 'content/pages-coming')), false);
      assert.equal(readFileSync(join(site, 'content', LIBRARY), 'utf8'), published(LIBRARY));
    } finally {
      rmSync(site, { recursive: true, force: true });
    }
  });
});
