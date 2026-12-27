// A site's own type drawn as cards by the core's parts, CardGrid and Card, in Astro's own build: a type with no page and
// fields no core card shows, a presentation of the site's that hands them on, and a post's card beside them in one grid,
// with no stylesheet of the site's, and whatever an editor leaves empty or writes in a field, the site is built.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { astroEnvironment, CACHE_DIR, nodeSync } from './lib/astro.js';
import { unprinted } from './lib/html.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const from = (path) => JSON.stringify(join(core, 'src/astro', path));
const repository = mkdtempSync(join(tmpdir(), `konzilo-card-parts-${process.pid}-`));
after(() => rmSync(repository, { recursive: true, force: true }));

const text = (label) => ({ label, type: 'string', control: 'text' });
const site = {
  language: 'en_GB',
  images: { smallestWidth: 400, displayWidth: 1280 },
  types: {
    article: { collection: 'articles', address: '/{slug}/', elements: ['paragraph'] },
    page: { collection: 'pages', hierarchical: true, address: '/pages/{path}/', elements: ['paragraph', 'post-list'] },
    office: { label: 'Office', plural: 'Offices', collection: 'offices', elements: ['paragraph'], fields: { street: text('Street'), town: text('Town'), telephone: text('Telephone'), note: text('Note'), email: text('Email'), booking: text('Booking') } },
  },
  presentations: { offices: { label: 'Offices' } },
};
const office = (data) => `---\n${Object.entries(data).map(([name, value]) => `${name}: ${JSON.stringify(value)}`).join('\n')}\n---\n`;
const files = {
  'site-description.json': JSON.stringify(site),
  'astro.config.mjs': `import konzilo from ${from('index.js')};\n\nexport default { cacheDir: './${CACHE_DIR}', vite: { cacheDir: './${CACHE_DIR}/vite' }, integrations: [konzilo({ presentations: { offices: './src/components/Offices.astro' } })] };\n`,
  'src/content.config.mjs': `import { collections as konziloCollections } from ${from('index.js')};\n\nexport const collections = konziloCollections();\n`,
  'src/components/Offices.astro': `---
import { getEntry } from 'astro:content';
import Card from ${from('page-parts/Card.astro')};
import CardGrid from ${from('page-parts/CardGrid.astro')};
import { linkAddress } from ${from('helpers.js')};

const { posts, place, 'data-konzilo-block': block } = Astro.props;
const guide = { entry: await getEntry('articles', 'visit'), url: '/visit/' };
---
<CardGrid place={place} data-konzilo-block={block}>
  {posts.map(({ entry: { data } }) => (
    <Card
      heading={data.title}
      contacts={[{ address: [data.street, data.town] }, data.telephone && { telephone: data.telephone, note: data.note }, { email: data.email }]}
      actions={[{ label: 'Book a visit to ' + data.title, href: data.booking }]}
    >{data.booking && <p><a href={linkAddress(data.booking)}>Our calendar</a></p>}</Card>
  ))}
  <Card post={guide} />
</CardGrid>
`,
  'src/pages/[...slug].astro': `---
import { getCollection, render } from 'astro:content';
import { postPages } from ${from('post-lists.js')};
import { designPage } from ${from('design-page.js')};
import Body from ${from('Body.astro')};
import PageBody from ${from('page-parts/PageBody.astro')};
export async function getStaticPaths() {
  return (await postPages(await getCollection('pages'))).map(({ entry, page, param }) => ({ params: { slug: param }, props: { entry, page } }));
}
const { entry, page } = Astro.props;
const { Content } = await render(entry);
await designPage(Astro, { entry });
---
<html><body><main><PageBody><Body post={entry} page={page}><Content /></Body></PageBody></main></body></html>
`,
  'content/offices/leeds.md': office({ title: 'Leeds', street: '12 Canal Street', town: 'Leeds LS1 4AP', telephone: '+44 113 496 0000', email: 'leeds@gardens.example' }),
  'content/offices/rotterdam.md': office({ title: 'Rotterdam', street: 'Havenstraat 4', town: '3011 AB Rotterdam', telephone: '+31 10 123 45 67', note: 'By way of our switchboard', email: 'rotterdam@gardens.example' }),
  'content/offices/york.md': office({ title: 'York', email: 'york@gardens.example', booking: 'javascript:alert(1)' }),
  'content/articles/visit.md': '---\ntitle: "Plan your visit"\ndate: 2026-01-01T08:00:00Z\nmodified: 2026-01-01T08:00:00Z\nheadline: "Plan your visit"\nauthors: []\ncategory: []\ntopics: []\n---\n\nWords.\n',
  'content/pages/contact.md': '---\ntitle: "Contact"\ndate: 2026-01-01T08:00:00Z\nmodified: 2026-01-01T08:00:00Z\n---\n\n::post-list{type="office" order="title" presentation="offices"}\n',
};

test('a site\'s own fields and a post stand as cards in one grid, drawn by the core\'s parts in a presentation of the site\'s, and no field an editor fills in or leaves empty stops the build', () => {
  mkdirSync(join(repository, 'node_modules'));
  for (const entry of readdirSync(join(core, 'node_modules'))) if (!entry.startsWith('.')) symlinkSync(join(core, 'node_modules', entry), join(repository, 'node_modules', entry));
  for (const [path, contents] of Object.entries(files)) {
    mkdirSync(dirname(join(repository, path)), { recursive: true });
    writeFileSync(join(repository, path), contents);
  }
  const built = nodeSync([join(core, 'node_modules/astro/bin/astro.mjs'), 'build'], { cwd: repository, encoding: 'utf8', env: astroEnvironment });
  assert.equal(built.status, 0, `${built.stdout}\n${built.stderr}`);
  const html = unprinted(readFileSync(join(repository, 'dist/contact/index.html'), 'utf8')).replace(/<svg.*?<\/svg>/gs, '').replace(/>\s+</g, '><');
  const grid = /<div class="kz-card-grid kz-cards"[^>]*>(.*?<\/article>)<\/div>/s.exec(html)?.[1];
  assert.ok(grid, html);
  const contacts = (address, telephone, email) => `<ul class="kz-card-contacts" data-konzilo-type="small"><li><span class="kz-card-contact"><span>${address}</span></span></li><li>${telephone}</li><li>${email}</li></ul>`;
  assert.deepEqual(grid.split(/(?<=<\/article>)/), [
    `<article class="kz-card"><h3 class="kz-card-heading" data-konzilo-type="heading-5">Leeds</h3>${contacts('12 Canal Street<br>Leeds LS1 4AP', '<a href="tel:+441134960000">+44 113 496 0000</a>', '<a href="mailto:leeds@gardens.example">leeds@<wbr>gardens<wbr>.example</a>')}</article>`,
    `<article class="kz-card"><h3 class="kz-card-heading" data-konzilo-type="heading-5">Rotterdam</h3>${contacts('Havenstraat 4<br>3011 AB Rotterdam', '<a href="tel:+31101234567">+31 10 123 45 67</a><span class="kz-card-contact-note">By way of our switchboard</span>', '<a href="mailto:rotterdam@gardens.example">rotterdam@<wbr>gardens<wbr>.example</a>')}</article>`,
    '<article class="kz-card"><h3 class="kz-card-heading" data-konzilo-type="heading-5">York</h3><p class="kz-card-text" data-konzilo-type="small"><a>Our calendar</a></p><ul class="kz-card-contacts" data-konzilo-type="small"><li><a href="mailto:york@gardens.example">york@<wbr>gardens<wbr>.example</a></li></ul></article>',
    '<article class="kz-card" data-konzilo-surface="raised"><h3 class="kz-card-heading" data-konzilo-type="heading-5"><a class="kz-card-link" href="/visit/">Plan your visit</a></h3></article>',
  ]);
  assert.match(`${built.stdout}\n${built.stderr}`, /Konzilo: on the page \/contact\/, the action "Book a visit to York" has the address "javascript:alert\(1\)"/);
});
