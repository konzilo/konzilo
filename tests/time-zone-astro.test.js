// A site's time zone in its static build: a post's page is at the address its date's day in the
// site's zone gives, and says that day, while a field of type `date` says the day it holds, behind
// UTC as well as ahead of it; a template is handed the zone beside the language tag; the sitemap
// keeps the moment with its offset.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { astroConfig, astroEnvironment, nodeSync } from './lib/astro.js';
import { post, siteSettingsArgs, writeContent } from './lib/content.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const astro = join(core, 'node_modules/astro/bin/astro.mjs');
const integration = JSON.stringify(join(core, 'src/astro/index.js'));
const helpers = JSON.stringify(join(core, 'src/astro/helpers.js'));
const languages = JSON.stringify(join(core, 'src/astro/site-languages.js'));

const types = {
  story: { label: 'Story', plural: 'Stories', collection: 'stories', address: '/{year}/{month}/{day}/{slug}/', elements: ['paragraph'], fields: { date: {}, opens: { label: 'Opens', type: 'date', control: 'date' } } },
};

const sources = {
  'astro.config.mjs': astroConfig(join(core, 'src/astro/index.js')),
  'src/content.config.mjs': `import { collections as konziloCollections } from ${integration};\n\nexport const collections = konziloCollections();\n`,
  'src/pages/index.astro': '<h1>Start</h1>\n',
  'src/pages/[...path].astro': [
    '---',
    "import { getCollection } from 'astro:content';",
    `import { longDate } from ${helpers};`,
    `import { entryAddress } from ${languages};`,
    'export async function getStaticPaths() {',
    "  return (await getCollection('stories')).map((entry) => ({ params: { path: entryAddress(entry).slice(1, -1) }, props: { entry } }));",
    '}',
    'const { entry } = Astro.props;',
    '---',
    '<p class="date">{longDate(entry.data.date, Astro.url)}</p>',
    '{entry.data.opens && <p class="opens">{longDate(entry.data.opens, Astro.url)}</p>}',
    '',
  ].join('\n'),
  'src/pages/public-site.json.js': `import { publicSite } from ${integration};\n\nexport const GET = () => new Response(JSON.stringify(publicSite()));\n`,
};

// A site repository in `timeZone`, its posts written as the intake writes them, built by Astro.
function build(timeZone, posts) {
  const repository = mkdtempSync(join(tmpdir(), 'konzilo-time-zone-'));
  symlinkSync(join(core, 'node_modules'), join(repository, 'node_modules'));
  for (const [path, contents] of Object.entries({ ...sources, 'site-description.json': JSON.stringify({ language: 'en_GB', timeZone, types }) })) {
    mkdirSync(dirname(join(repository, path)), { recursive: true });
    writeFileSync(join(repository, path), contents);
  }
  siteSettingsArgs(repository);
  const exported = writeContent(repository, posts);
  assert.equal(exported.status, 0, exported.stderr);
  const built = nodeSync([astro, 'build'], { cwd: repository, encoding: 'utf8', env: astroEnvironment });
  const output = (path) => readFileSync(join(repository, 'dist', path), 'utf8');
  return { repository, built, output, has: (path) => existsSync(join(repository, 'dist', path)) };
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
