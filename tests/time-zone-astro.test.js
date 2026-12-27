// A site's time zone in its static build: a post's page is at the address its date's day in the
// site's zone gives, and says that day, while a field of type `date` says the day it holds, behind
// UTC as well as ahead of it, and still after the zone changes with Astro's data store kept between
// builds; a field of type `moment` reaches a template as a moment, shown by longMoment() in the
// site's zone, the same whatever zone the build runs in; a template is handed the zone beside the
// language tag; the sitemap keeps the moment with its offset.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { astroConfig, astroEnvironment, CACHE_DIR, nodeSync } from './lib/astro.js';
import { post, siteSettingsArgs, writeContent } from './lib/content.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const astro = join(core, 'node_modules/astro/bin/astro.mjs');
const integration = JSON.stringify(join(core, 'src/astro/index.js'));
const helpers = JSON.stringify(join(core, 'src/astro/helpers.js'));
const languages = JSON.stringify(join(core, 'src/astro/site-languages.js'));

const types = {
  story: { label: 'Story', plural: 'Stories', collection: 'stories', address: '/{year}/{month}/{day}/{slug}/', elements: ['paragraph'], fields: { date: {}, opens: { label: 'Opens', type: 'date', control: 'date' }, starts: { label: 'Starts', type: 'moment', control: 'moment' } } },
};

const sources = {
  'astro.config.mjs': astroConfig(join(core, 'src/astro/index.js')),
  'src/content.config.mjs': `import { collections as konziloCollections } from ${integration};\n\nexport const collections = konziloCollections();\n`,
  'src/pages/index.astro': '<h1>Start</h1>\n',
  'src/pages/[...path].astro': [
    '---',
    "import { getCollection } from 'astro:content';",
    `import { longDate, longMoment } from ${helpers};`,
    `import { entryAddress } from ${languages};`,
    'export async function getStaticPaths() {',
    "  return (await getCollection('stories')).map((entry) => ({ params: { path: entryAddress(entry).slice(1, -1) }, props: { entry } }));",
    '}',
    'const { entry } = Astro.props;',
    '---',
    '<p class="title">{entry.data.title}</p>',
    '<p class="date">{longDate(entry.data.date, Astro.url)}</p>',
    '{entry.data.opens && <p class="opens">{longDate(entry.data.opens, Astro.url)}</p>}',
    '{entry.data.opens && <p class="opens-moment">{entry.data.opens.toISOString()}</p>}',
    '{entry.data.starts && <p class="starts">{longMoment(entry.data.starts, Astro.url)}</p>}',
    '{entry.data.starts && <p class="starts-moment">{entry.data.starts.toISOString()}</p>}',
    '',
  ].join('\n'),
  'src/pages/public-site.json.js': `import { publicSite } from ${integration};\n\nexport const GET = () => new Response(JSON.stringify(publicSite()));\n`,
};

// A site repository in `timeZone`, its posts written as the intake writes them, built by Astro.
// Its `rebuild(timeZone)` declares the zone and builds the same files again, keeping Astro's data
// store from the build before, as the builder and a site's own builds keep it. `processZone`: the
// zone the build runs in, its process's `TZ`, this machine's where none is given.
function build(timeZone, posts, processZone = null) {
  const repository = mkdtempSync(join(tmpdir(), `konzilo-time-zone-${process.pid}-`));
  symlinkSync(join(core, 'node_modules'), join(repository, 'node_modules'));
  for (const [path, contents] of Object.entries(sources)) {
    mkdirSync(dirname(join(repository, path)), { recursive: true });
    writeFileSync(join(repository, path), contents);
  }
  const declare = (zone) => writeFileSync(join(repository, 'site-description.json'), JSON.stringify({ language: 'en_GB', timeZone: zone, types }));
  declare(timeZone);
  siteSettingsArgs(repository);
  const exported = writeContent(repository, posts);
  assert.equal(exported.status, 0, exported.stderr);
  const run = () => nodeSync([astro, 'build'], { cwd: repository, encoding: 'utf8', env: processZone === null ? astroEnvironment : { ...astroEnvironment, TZ: processZone } });
  const site = {
    repository,
    built: run(),
    output: (path) => readFileSync(join(repository, 'dist', path), 'utf8'),
    has: (path) => existsSync(join(repository, 'dist', path)),
    store: join(repository, CACHE_DIR, 'data-store.json'),
    rebuild: (zone) => {
      declare(zone);
      site.built = run();
    },
  };
  return site;
}

const story = (slug, date, opens) => post({ ID: slug.length, type: 'story', slug, title: slug, date, meta: { field_opens: [new Date(`${opens}T00:00:00Z`)] } });
const shown = (html, name) => new RegExp(`<p class="${name}">([^<]*)</p>`).exec(html)?.[1];

describe('a build of a site in Europe/Stockholm', () => {
  let site;
  before(() => {
    site = build('Europe/Stockholm', [story('late', '2026-11-04 23:30:00', '2026-11-05')]);
  });
  after(() => rmSync(site.repository, { recursive: true, force: true }));

  test('puts a post dated 23:30 UTC on 4 November at the next day\'s address, and says that day', () => {
    assert.equal(site.built.status, 0, `${site.built.stdout}\n${site.built.stderr}`);
    const page = site.output('2026/11/05/late/index.html');
    assert.equal(shown(page, 'date'), '5 November 2026');
    assert.equal(shown(page, 'opens'), '5 November 2026');
    assert.equal(site.has('2026/11/04/late/index.html'), false);
  });

  test('hands a template the site\'s time zone beside its language tag', () => {
    assert.deepEqual(JSON.parse(site.output('public-site.json')), { locale: 'en_GB', languageTag: 'en-GB', timeZone: 'Europe/Stockholm', origin: 'https://www.example.com' });
  });
});

describe('a build of a site in America/New_York', () => {
  let site;
  before(() => {
    site = build('America/New_York', [story('early', '2026-11-05 03:00:00', '2026-11-05')]);
  });
  after(() => rmSync(site.repository, { recursive: true, force: true }));

  test('says the day before of a post dated 03:00 UTC, and a field of type date the day it holds', () => {
    assert.equal(site.built.status, 0, `${site.built.stdout}\n${site.built.stderr}`);
    const page = site.output('2026/11/04/early/index.html');
    assert.equal(shown(page, 'date'), '4 November 2026');
    assert.equal(shown(page, 'opens'), '5 November 2026');
  });
});

describe('a build of the same files after the site\'s zone changes, its data store kept', () => {
  let site;
  before(() => {
    site = build('Europe/Stockholm', [{ ...story('noon', '2026-11-05 12:00:00', '2026-11-05'), title: 'Read from the file' }]);
  });
  after(() => rmSync(site.repository, { recursive: true, force: true }));

  test('writes a field of type date the day it holds in Europe/Stockholm, at midnight UTC', () => {
    assert.equal(site.built.status, 0, `${site.built.stdout}\n${site.built.stderr}`);
    const page = site.output('2026/11/05/noon/index.html');
    assert.equal(shown(page, 'opens'), '5 November 2026');
    assert.equal(shown(page, 'opens-moment'), '2026-11-05T00:00:00.000Z');
  });

  test('reuses the stored entries when the zone has not changed', () => {
    // A title only the data store holds, never the post's file: a page that says it was made from
    // the stored entry, not from the file read again.
    const stored = readFileSync(site.store, 'utf8');
    assert.ok(stored.includes('"Read from the file"'), 'the data store holds the post\'s title');
    writeFileSync(site.store, stored.replaceAll('"Read from the file"', '"Kept in the store"'));
    site.rebuild('Europe/Stockholm');
    assert.equal(site.built.status, 0, `${site.built.stdout}\n${site.built.stderr}`);
    assert.equal(shown(site.output('2026/11/05/noon/index.html'), 'title'), 'Kept in the store');
  });

  test('writes the same day in America/New_York, its Date at noon UTC, with no store to clear', () => {
    site.rebuild('America/New_York');
    assert.equal(site.built.status, 0, `${site.built.stdout}\n${site.built.stderr}`);
    const page = site.output('2026/11/05/noon/index.html');
    assert.equal(shown(page, 'opens'), '5 November 2026');
    assert.equal(shown(page, 'opens-moment'), '2026-11-05T12:00:00.000Z');
    assert.equal(shown(page, 'title'), 'Read from the file');
  });
});

// A post whose field of type `moment` holds 17:30 UTC on 5 November, 18:30 in Stockholm.
const evening = { ...story('evening', '2026-11-01 08:00:00', '2026-11-05'), meta: { field_opens: [new Date('2026-11-05T00:00:00Z')], field_starts: [new Date('2026-11-05T17:30:00Z')] } };

for (const processZone of ['America/Los_Angeles', 'Asia/Tokyo']) {
  describe(`a build of a site in Europe/Stockholm, run in ${processZone}`, () => {
    let site;
    before(() => {
      site = build('Europe/Stockholm', [evening], processZone);
    });
    after(() => rmSync(site.repository, { recursive: true, force: true }));

    test('hands a template a field of type moment as the moment its file holds, and longMoment() shows its day and time in the site\'s zone', () => {
      assert.equal(site.built.status, 0, `${site.built.stdout}\n${site.built.stderr}`);
      const page = site.output('2026/11/01/evening/index.html');
      assert.equal(shown(page, 'starts-moment'), '2026-11-05T17:30:00.000Z');
      assert.equal(shown(page, 'starts'), '5 November 2026 at 18:30');
      assert.equal(shown(page, 'opens'), '5 November 2026', 'a field of type date stays a day');
    });
  });
}
