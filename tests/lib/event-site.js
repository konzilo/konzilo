// The event fixture (ADR 0089): a site in Stockholm whose type of its own, `event`, offers Event,
// its start and end fields of the type `moment`, its place an office, a hall in its own fields or
// an online address, its status a select whose options name their schema.org values, its offer and
// its speakers; with an office's type and a speaker's. Its content holds, as the intake writes them,
// one event in a hall, one online, one at an office, and one whose chosen office the intake left
// out. Its event page shows the event's start by longMoment(), in the site's zone.
//
// The graph's built test (tests/event-astro.test.js) builds it in a folder of its own, by
// buildEventSite(); the browser engines' (acceptance/event.test.js) take its form alone.

import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { astroConfig, astroEnvironment, nodeSync } from './astro.js';

const core = fileURLToPath(new URL('../../', import.meta.url));
const integration = join(core, 'src/astro/index.js');

const text = (label) => ({ label, type: 'string', control: 'text' });

// The event's type, as a site's developer declares it.
export const eventType = Object.freeze({
  label: 'Event',
  plural: 'Events',
  collection: 'events',
  address: '/events/{slug}/',
  elements: ['paragraph'],
  structuredDataTypes: ['Event'],
  fields: {
    image: {},
    starts: { label: 'Starts', type: 'moment', control: 'moment' },
    ends: { label: 'Ends', type: 'moment', control: 'moment' },
    state: {
      label: 'Status',
      type: 'string',
      control: 'select',
      options: [
        { value: 'planned', label: { en_GB: 'As planned' }, schema: 'EventScheduled' },
        { value: 'cancelled', label: { en_GB: 'Cancelled' }, schema: 'EventCancelled' },
        { value: 'online', label: { en_GB: 'Moved online' }, schema: 'EventMovedOnline' },
        { value: 'postponed', label: { en_GB: 'Postponed' }, schema: 'EventPostponed' },
        { value: 'rescheduled', label: { en_GB: 'Rescheduled' }, schema: 'EventRescheduled' },
      ],
    },
    office: { label: 'Office', type: 'post', control: 'post', postTypes: ['office'], most: 1 },
    hall: text('Hall'),
    street: text('Street'),
    postcode: text('Postcode'),
    city: text('City'),
    country: { label: 'Country', type: 'string', control: 'country' },
    stream: text('Online address'),
    price: { label: 'Price', type: 'number', control: 'number' },
    currency: text('Currency'),
    tickets: text('Tickets'),
    sale: { label: 'Tickets on sale', type: 'string', control: 'select', options: [{ value: 'open', label: { en_GB: 'On sale' }, schema: 'InStock' }, { value: 'sold', label: { en_GB: 'Sold out' }, schema: 'SoldOut' }] },
    speakers: { label: 'Speakers', type: 'post', control: 'post', postTypes: ['speaker'] },
  },
  structuredData: {
    startDate: 'starts',
    endDate: 'ends',
    eventStatus: 'state',
    location: { office: 'office', name: 'hall', address: { streetAddress: 'street', postalCode: 'postcode', addressLocality: 'city', addressCountry: 'country' }, url: 'stream' },
    offers: { price: 'price', priceCurrency: 'currency', url: 'tickets', availability: 'sale' },
    performer: 'speakers',
  },
});

// The fixture's types: the event's, an office's without an address, and a speaker's with one.
export const eventTypes = Object.freeze({
  event: eventType,
  office: { label: 'Office', plural: 'Offices', collection: 'offices', elements: ['paragraph'], structuredDataTypes: ['LocalBusiness'], fields: { street: text('Street'), city: text('City') }, structuredData: { address: { streetAddress: 'street', addressLocality: 'city' } } },
  speaker: { label: 'Speaker', plural: 'Speakers', collection: 'speakers', address: '/speakers/{slug}/', elements: ['paragraph'] },
});

// The fixture's site description.
export const eventSite = Object.freeze({ language: 'en_GB', timeZone: 'Europe/Stockholm', images: { smallestWidth: 400, displayWidth: 1280 }, types: eventTypes });

// A content file, a moment written bare, as the intake writes it.
const yaml = (value) => (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value) ? value : JSON.stringify(value));
const post = (title, fields = {}, body = 'Text.') => ['---', `title: ${JSON.stringify(title)}`, ...Object.entries(fields).map(([name, value]) => `${name}: ${yaml(value)}`), '---', '', body, ''].join('\n');

const route = (collection, layout = '../../layouts/Page.astro') => [
  '---',
  "import Body from '@konzilo/core/astro/Body.astro';",
  "import { longMoment } from '@konzilo/core/astro/helpers';",
  `import Page from '${layout}';`,
  "import { getCollection, render } from 'astro:content';",
  'export async function getStaticPaths() {',
  `  return (await getCollection('${collection}')).map((entry) => ({ params: { slug: entry.id }, props: { entry } }));`,
  '}',
  'const { entry } = Astro.props;',
  'const { Content } = await render(entry);',
  '---',
  '<Page entry={entry}><h1>{entry.data.title}</h1>{entry.data.starts && <p>Starts <time class="starts" datetime={entry.data.starts.toISOString()}>{longMoment(entry.data.starts, Astro.url)}</time></p>}<Body post={entry}><Content /></Body></Page>',
  '',
].join('\n');

// The fixture's files, its content among them.
export const eventFiles = Object.freeze({
  'astro.config.mjs': astroConfig(integration),
  'src/content.config.mjs': `import { collections as konziloCollections } from ${JSON.stringify(integration)};\n\nexport const collections = konziloCollections();\n`,
  'site-description.json': JSON.stringify(eventSite),
  'src/layouts/Page.astro': "---\nimport Head from '@konzilo/core/astro/Head.astro';\nconst { entry = null, title } = Astro.props;\n---\n<html lang=\"en-GB\"><head><meta charset=\"utf-8\" /><Head entry={entry} title={title} /></head><body><main><slot /></main></body></html>\n",
  'src/pages/events/[slug].astro': route('events'),
  'src/pages/speakers/[slug].astro': route('speakers'),
  'content/offices/stockholm.md': post('Stockholm', { street: 'Sveavägen 1', city: 'Stockholm' }),
  'content/speakers/ada.md': post('Ada Lind'),
  'content/speakers/ines.md': post('Ines Holm'),
  // In a hall, in winter, Stockholm an hour ahead of UTC, with every property a field may give.
  'content/events/lanterns.md': post('Lantern night', {
    starts: '2027-02-05T17:30:00Z',
    ends: '2027-02-05T21:00:00Z',
    state: 'planned',
    hall: 'The Glasshouse',
    street: 'Strandvägen 3',
    postcode: '114 56',
    city: 'Stockholm',
    country: 'SE',
    price: 150,
    currency: 'SEK',
    tickets: 'https://tickets.example.com/lanterns',
    sale: 'open',
    speakers: [{ title: 'Ada Lind', url: '/speakers/ada/', file: 'speakers/ada.md' }, { title: 'Ines Holm', url: '/speakers/ines/', file: 'speakers/ines.md' }],
  }, 'Lanterns by the water.'),
  // Online, in summer, Stockholm two hours ahead of UTC.
  'content/events/webinar.md': post('Tides online', { starts: '2027-06-10T11:00:00Z', ends: '2027-06-10T12:00:00Z', state: 'online', stream: 'https://stream.example.com/tides' }),
  // At an office.
  'content/events/open-house.md': post('Open house', { starts: '2027-03-01T08:00:00Z', office: { title: 'Stockholm', file: 'offices/stockholm.md' } }),
  // One whose chosen office the intake left out, as a deleted or a draft office is.
  'content/events/moved.md': post('Moved away', { starts: '2027-04-01T08:00:00Z' }),
});

// The fixture built by Astro in a folder of its own, in the process's zone `processZone`, this
// machine's where none is given: { result, graph(path), html(path), dist, remove() }, `result`
// what the build's command gave, and `graph` a page's structured data's nodes, or null for none.
export function buildEventSite({ processZone = null } = {}) {
  const repository = mkdtempSync(join(tmpdir(), `konzilo-events-${process.pid}-`));
  mkdirSync(join(repository, 'node_modules/@konzilo'), { recursive: true });
  for (const name of readdirSync(join(core, 'node_modules'))) {
    if (name !== '@konzilo' && !name.startsWith('.')) symlinkSync(join(core, 'node_modules', name), join(repository, 'node_modules', name));
  }
  symlinkSync(core, join(repository, 'node_modules/@konzilo/core'));
  for (const [path, contents] of Object.entries(eventFiles)) {
    mkdirSync(dirname(join(repository, path)), { recursive: true });
    writeFileSync(join(repository, path), contents);
  }
  const env = processZone === null ? astroEnvironment : { ...astroEnvironment, TZ: processZone };
  const result = nodeSync([join(core, 'node_modules/astro/bin/astro.mjs'), 'build'], { cwd: repository, encoding: 'utf8', env });
  const dist = join(repository, 'dist');
  const html = (path) => {
    const file = join(dist, path, 'index.html');
    return existsSync(file) ? readFileSync(file, 'utf8') : null;
  };
  return {
    result,
    dist,
    html,
    graph: (path) => {
      const page = html(path);
      return page === null ? null : JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/s.exec(page)[1])['@graph'];
    },
    remove: () => rmSync(repository, { recursive: true, force: true }),
  };
}
