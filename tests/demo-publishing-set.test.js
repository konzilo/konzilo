// Demo content may say that posts not yet published are set to be published with one another, a
// publishing set (ADR 0084): each member's frontmatter lists the others under `publishedWith`, by
// their paths in the demo content, a key only demo content carries (ADR 0025). Compose's seed
// writes the set into the source repository as a save of its members would leave it, and a copy
// without Compose leaves the key out of the content folder.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { copyDemoContent } from '../src/demo-content.js';
import { demoSource, idOf } from '../src/demo-source.js';
import { intake } from '../src/intake/index.js';
import { siteDescription } from '../src/site-description.js';
import { namedImages } from './lib/intake.js';

const BEFORE = new Date('2026-11-12T10:00:00Z');
const EARLIER = '2026-12-01T07:00:00Z';
const LATER = '2026-12-01T08:00:00Z';
const AFTER = new Date('2026-12-01T08:00:30Z');
const description = siteDescription({
  language: 'en_GB',
  types: { story: { label: 'Article', plural: 'Articles', collection: 'articles', address: '/{slug}/', elements: ['paragraph'], fields: { date: {} } } },
});
const post = (title, { date, draft = false, publishedWith } = {}) => [
  '---',
  `title: ${JSON.stringify(title)}`,
  ...(draft ? ['status: "draft"'] : []),
  ...(date ? [`date: ${date}`] : []),
  ...(publishedWith ? ['publishedWith:', ...publishedWith.map((path) => `  - ${path}`)] : []),
  '---',
  '',
  'The lamps are lit.',
  '',
].join('\n');

// A site's own demo content in a fresh folder: `files`, each by its path in demo-content/.
const demoWith = (files) => {
  const site = mkdtempSync(join(tmpdir(), `konzilo-demo-set-${process.pid}-`));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(site, 'demo-content', path, '..'), { recursive: true });
    writeFileSync(join(site, 'demo-content', path), text);
  }
  return site;
};

const REPORT = 'articles/the-lamp-report.md';
const RELEASE = 'articles/the-lamp-release.md';
const QUAY = 'articles/lamps-along-the-quay.md';
const setOfTwo = () => ({
  'settings.json': '{\n  "title": "The Lamplighters\' Almanac"\n}\n',
  [QUAY]: post('Lamps along the quay', { date: '2026-10-20T08:00:00Z' }),
  [REPORT]: post('The lamp report', { date: LATER }),
  [RELEASE]: post('The lamp release', { date: EARLIER, publishedWith: [REPORT] }),
});
const id = (slug) => idOf('articles', slug);
const setsIn = (source) => {
  const file = source.find(({ path }) => path === 'publishing-sets.json');
  return file ? JSON.parse(file.content) : null;
};

describe('a publishing set of two scheduled posts in demo content', () => {
  let site;
  before(() => {
    site = demoWith(setOfTwo());
  });
  after(() => rmSync(site, { recursive: true, force: true }));

  const seeded = (options = {}) => demoSource(description, join(site, 'demo-content'), { now: BEFORE, ...options });

  test('is seeded as the file of sets a save of its members would leave, each member by the ID the seed gives it', () => {
    assert.deepEqual(setsIn(seeded()), { sets: [{ members: [id('the-lamp-release'), id('the-lamp-report')].sort().map((one) => ({ post: one })) }] });
  });

  test('leaves the mark out of every source file, each member scheduled for its own moment', () => {
    const source = seeded();
    assert.equal(source.some(({ content }) => typeof content === 'string' && content.includes('publishedWith')), false);
    const release = source.find(({ path }) => path === `articles/${id('the-lamp-release')}.md`).content;
    assert.match(release, /^status: "scheduled"$/m);
    assert.match(release, new RegExp(`^date: ${EARLIER}$`, 'm'));
  });

  test('waits off the site as one set, and goes out in one build at the moment the later member is due, both dated by it', () => {
    const files = seeded().map(({ path, content }) => ({ path, contents: content }));
    const run = (now, ledger = null) => intake({ files, site: description, now, ledger, images: namedImages() });
    const waiting = run(BEFORE);
    assert.deepEqual(waiting.refusals, []);
    assert.deepEqual(waiting.files.map(({ path }) => path).filter((path) => path.startsWith('articles/')), [QUAY]);
    const held = waiting.posts.find(({ file }) => file === `articles/${id('the-lamp-release')}.md`);
    assert.equal(held.state, 'held-back');
    assert.equal(held.heldBy.title, 'The lamp report');
    assert.equal(held.heldBy.why, 'moment');
    // The earlier member's moment passes, and it still waits for the later one.
    const between = run(new Date('2026-12-01T07:30:00Z'), waiting.ledger);
    assert.deepEqual(between.files.map(({ path }) => path).filter((path) => path.startsWith('articles/')), [QUAY]);
    const out = run(AFTER, between.ledger);
    assert.deepEqual(out.refusals, []);
    assert.deepEqual(out.warnings, []);
    for (const path of [REPORT, RELEASE]) assert.match(out.files.find((file) => file.path === path).contents, new RegExp(`^date: ${LATER}$`, 'm'), path);
  });
});

// A published post is free of every publishing set (ADR 0084), so a mark on a post the seed makes
// published is read as none, and so is a path to one, or to no post at all, each with a message
// naming the post that holds it.
test('reads a mark on a post seeded published as none, and a path to one or to no post, each with a message naming the post', () => {
  const site = demoWith({
    [QUAY]: post('Lamps along the quay', { date: '2026-10-20T08:00:00Z', publishedWith: [REPORT] }),
    [REPORT]: post('The lamp report', { date: LATER, publishedWith: [QUAY, 'articles/no-such-lamp.md'] }),
  });
  try {
    const said = [];
    const source = demoSource(description, join(site, 'demo-content'), { now: BEFORE, warn: (line) => said.push(line) });
    assert.equal(setsIn(source), null, 'a set of one is none');
    assert.deepEqual(said, [
      'articles/lamps-along-the-quay.md: publishedWith is read as none, since the post is seeded published, and a published post is free of every publishing set',
      'articles/the-lamp-report.md: publishedWith names articles/lamps-along-the-quay.md, which is seeded published, and so free of every publishing set, so it is left out of it',
      'articles/the-lamp-report.md: publishedWith names "articles/no-such-lamp.md", which is no post of the demo content, so it is left out of the publishing set',
    ]);
    assert.equal(source.some(({ content }) => typeof content === 'string' && content.includes('publishedWith')), false);
  } finally {
    rmSync(site, { recursive: true, force: true });
  }
});

// A draft is never published, so it may be a member as a scheduled post may, and a mark on one
// member alone, or on each, gives the same set.
test('seeds a set of a draft and a scheduled post the same, marked on one member or on each', () => {
  const ids = [id('the-lamp-draft'), id('the-lamp-report')].sort().map((one) => ({ post: one }));
  for (const both of [false, true]) {
    const site = demoWith({
      [REPORT]: post('The lamp report', { date: LATER, ...(both ? { publishedWith: ['articles/the-lamp-draft.md'] } : {}) }),
      'articles/the-lamp-draft.md': post('The lamp draft', { draft: true, publishedWith: [REPORT] }),
    });
    try {
      assert.deepEqual(setsIn(demoSource(description, join(site, 'demo-content'), { now: BEFORE })), { sets: [{ members: ids }] });
    } finally {
      rmSync(site, { recursive: true, force: true });
    }
  }
});

test('seeds demo content without a set as before, with no file of sets', () => {
  const { [RELEASE]: _release, ...rest } = setOfTwo();
  const site = demoWith({ ...rest, [RELEASE]: post('The lamp release', { date: EARLIER }) });
  try {
    const source = demoSource(description, join(site, 'demo-content'), { now: BEFORE });
    assert.equal(setsIn(source), null);
    assert.deepEqual(source.map(({ path }) => path), [`articles/${id('lamps-along-the-quay')}.md`, `articles/${id('the-lamp-release')}.md`, `articles/${id('the-lamp-report')}.md`, 'settings.json'].sort());
  } finally {
    rmSync(site, { recursive: true, force: true });
  }
});

// A copy without Compose leaves the members out, scheduled posts or drafts, and the mark out of a
// post it copies published, before or after any moment, so the content folder never holds it.
test('leaves the mark out of the content folder a copy fills, before and after the set\'s moment, and names each post it took it from', () => {
  const site = demoWith({
    ...setOfTwo(),
    [QUAY]: `---\r\ntitle: "Lamps along the quay"\r\ndate: 2026-10-20T08:00:00Z\r\npublishedWith:\r\n- ${REPORT}\r\nmodified: 2026-10-20T08:00:00Z\r\n---\r\n\r\nThe lamps are lit.\r\n`,
  });
  try {
    const before = copyDemoContent(site, join(site, 'content-before'), { now: BEFORE });
    assert.deepEqual([before.scheduled, before.unmarked], [[RELEASE, REPORT], [QUAY]]);
    assert.deepEqual(readdirSync(join(site, 'content-before/articles')), ['lamps-along-the-quay.md']);
    assert.equal(readFileSync(join(site, 'content-before', QUAY), 'utf8'), '---\r\ntitle: "Lamps along the quay"\r\ndate: 2026-10-20T08:00:00Z\r\nmodified: 2026-10-20T08:00:00Z\r\n---\r\n\r\nThe lamps are lit.\r\n');
    const later = copyDemoContent(site, join(site, 'content-after'), { now: AFTER });
    assert.deepEqual([later.scheduled, later.unmarked], [[], [QUAY, RELEASE]]);
    for (const path of [QUAY, RELEASE, REPORT]) assert.doesNotMatch(readFileSync(join(site, 'content-after', path), 'utf8'), /publishedWith|the-lamp-report\.md/, path);
    assert.equal(readFileSync(join(site, 'content-after', RELEASE), 'utf8'), post('The lamp release', { date: EARLIER }));
  } finally {
    rmSync(site, { recursive: true, force: true });
  }
});

// The mark is taken out of the text, so the rest of the file stays as the demo content wrote it,
// and the content folder holds what YAML reads there: no key that YAML reads as the mark, and
// frontmatter that YAML still reads.
test('leaves the mark out of a copied post however YAML may write it, a blank line in its list or its key quoted', () => {
  const site = demoWith({
    [QUAY]: '---\ntitle: "Lamps along the quay"\npublishedWith:\n  - articles/a.md\n\n  - articles/b.md\ndate: 2026-10-20T08:00:00Z\n---\n\nThe lamps are lit.\n',
    [REPORT]: '---\ntitle: "The lamp report"\n"publishedWith" : [articles/x.md]\ndate: 2026-10-20T08:00:00Z\n---\n\nThe lamps are lit.\n',
    [RELEASE]: '---\ntitle: "The lamp release"\n\'publishedWith\': articles/y.md\ndate: 2026-10-20T08:00:00Z\n---\n\nThe lamps are lit.\n',
  });
  try {
    const { unmarked } = copyDemoContent(site, join(site, 'content'), { now: AFTER });
    assert.deepEqual(unmarked, [QUAY, RELEASE, REPORT]);
    assert.equal(readFileSync(join(site, 'content', RELEASE), 'utf8'), '---\ntitle: "The lamp release"\ndate: 2026-10-20T08:00:00Z\n---\n\nThe lamps are lit.\n');
    assert.equal(readFileSync(join(site, 'content', QUAY), 'utf8'), '---\ntitle: "Lamps along the quay"\ndate: 2026-10-20T08:00:00Z\n---\n\nThe lamps are lit.\n');
    assert.equal(readFileSync(join(site, 'content', REPORT), 'utf8'), '---\ntitle: "The lamp report"\ndate: 2026-10-20T08:00:00Z\n---\n\nThe lamps are lit.\n');
  } finally {
    rmSync(site, { recursive: true, force: true });
  }
});

// Where the mark is written in a way the copy cannot take out line by line, such as inside
// frontmatter written as one flow mapping, the copy stops, naming the post, and leaves no content
// folder behind, so that the next run copies the demo content again once the post is mended.
test('stops a copy, naming the post, and leaves no content folder, where it cannot take the mark out', () => {
  const site = demoWith({
    [QUAY]: post('Lamps along the quay', { date: '2026-10-20T08:00:00Z' }),
    [REPORT]: '---\n{ title: "The lamp report", publishedWith: [articles/x.md], date: 2026-10-20T08:00:00Z }\n---\n\nThe lamps are lit.\n',
  });
  try {
    assert.throws(() => copyDemoContent(site, join(site, 'content'), { now: AFTER }), /articles\/the-lamp-report\.md.*publishedWith/);
    assert.equal(existsSync(join(site, 'content')), false);
  } finally {
    rmSync(site, { recursive: true, force: true });
  }
});

test('says, as the command that fills a content folder, of each post it copied without its publishing set', () => {
  const site = demoWith({ [QUAY]: post('Lamps along the quay', { date: '2026-10-20T08:00:00Z', publishedWith: ['articles/the-last-lamp.md'] }), 'articles/the-last-lamp.md': post('The last lamp', { date: '2999-01-01T07:00:00Z' }) });
  try {
    const env = { ...process.env };
    delete env.KONZILO_ORIGIN;
    delete env.KONZILO_CONTENT;
    const { status, stdout, stderr } = spawnSync(process.execPath, [fileURLToPath(new URL('../bin/konzilo-demo-content.js', import.meta.url))], { cwd: site, env, encoding: 'utf8' });
    assert.equal(status, 0, stderr);
    assert.match(stdout, /^konzilo: left publishedWith out of articles\/lamps-along-the-quay\.md, copied published, and so free of every publishing set$/m);
    assert.doesNotMatch(readFileSync(join(site, 'content', QUAY), 'utf8'), /publishedWith/);
  } finally {
    rmSync(site, { recursive: true, force: true });
  }
});
