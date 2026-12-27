// Drawing in a design without a site (src/design/draw.js): a body, a post list and a page's frame, and the styles they
// need, as a gallery, a presentation or a tool that makes designs asks for them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { promisify } from 'node:util';
import { JSDOM } from 'jsdom';
import { designStyles, draw } from '../src/design/draw.js';
import { designCss } from '../src/design/index.js';
import { testDesign } from './lib/design.js';

const read = (html) => new JSDOM(html).window.document.body;
const design = testDesign();
const POST = { entry: { id: 'soil', collection: 'articles', data: { headline: 'Know your soil', date: new Date('2026-10-05T08:00:00Z') } }, url: '/soil/' };

test('a body is drawn as a site\'s page has it: in sections, its components and what the core writes, its headings with ids', async () => {
  const { html } = await draw(design, { body: `::::hero

::eyebrow[A guide]

Start small.

::::

## First steps

Words *with* a [link](/guides/).

:::list{type="description"}

- **Spade.** To dig with.

:::

## First steps

![A shed](shed.webp)` }, { title: 'Planning a garden', picture: (address) => ({ src: `/media/${address}`, width: 1200, height: 800 }) });
  const page = read(html);
  const [opening, ...sections] = page.children;
  assert.deepEqual([opening.tagName, opening.className], ['SECTION', 'kz-band kz-hero']);
  assert.equal(opening.querySelector('.kz-heading-group-eyebrow').textContent, 'A guide');
  assert.equal(page.querySelectorAll('h1').length, 1);
  assert.ok(sections.every((section) => section.matches('section.kz-band')));
  assert.deepEqual([...page.querySelectorAll('h2')].map((heading) => heading.id), ['first-steps', 'first-steps-1']);
  assert.ok(page.querySelector('.kz-description-list'));
  const picture = page.querySelector('.kz-lightbox-open img, .kz-section-picture');
  assert.deepEqual([picture.getAttribute('src'), picture.getAttribute('width')], ['/media/shed.webp', '1200']);
});

test('a page that opens without a hero has its title over it, unless it is told to leave it out', async () => {
  const h1 = async (page) => [...read((await draw(design, { body: 'Words.' }, page)).html).querySelectorAll('h1')].map((heading) => heading.textContent);
  assert.deepEqual(await h1({ title: 'About us' }), ['About us']);
  assert.deepEqual(await h1({ title: 'About us', titleBand: false }), []);
});

test('a post list in a body takes its posts from who draws it, and a component of a site\'s own its HTML', async () => {
  const asked = [];
  const { html } = await draw(design, { body: `::post-list{type="article" presentation="rows" pictures="true"}

::site-weather[In Leeds]` }, {
    title: 'News', language: 'sv-SE',
    components: { 'site-weather': { label: 'Weather', form: 'leaf', body: 'text' } },
    posts: (attributes) => { asked.push(attributes.presentation); return { posts: [POST] }; },
    other: (name, attributes, { body }) => `<p class="weather">${name}: ${body}</p>`,
  });
  const page = read(html);
  assert.deepEqual(asked, ['rows']);
  assert.equal(page.querySelector('.kz-post-list .kz-content-heading').textContent, 'Know your soil');
  assert.equal(page.querySelector('time').textContent, '5 oktober 2026');
  assert.ok(page.querySelector('.kz-content-picture'), 'the presentation\'s options are read by their types');
  assert.match(page.querySelector('.weather').textContent, /^site-weather: In Leeds$/);
});

test('a post list is drawn by itself, by the name of its presentation', async () => {
  const { html } = await draw(design, { list: { presentation: 'cards', posts: [POST], options: {} } });
  assert.equal(read(html).querySelector('.kz-post-list[data-konzilo-presentation="cards"] .kz-card-heading').textContent, 'Know your soil');
  assert.match((await draw(design, { list: { presentation: 'cards', posts: [], empty: 'Nothing yet.' } })).html, /Nothing yet\./);
});

test('a frame of a site with no name shows its logo, named by the start page\'s word in the page\'s language', async () => {
  const { html } = await draw(testDesign({ header: { identity: 'name' } }), { frame: { site: { logo: { light: '/logo.svg' } } } }, { language: 'sv-SE' });
  const link = read(html).querySelector('.kz-header-identity');
  assert.deepEqual([link.getAttribute('aria-label'), link.querySelector('img').alt, link.textContent], ['Startsida', 'Startsida', '']);
  assert.doesNotMatch(html, /undefined/);
});

test('a frame is a whole page\'s content, by the design\'s settings and what the site gives, in the page\'s language', async () => {
  const frame = {
    site: { name: 'Example', logo: { light: '/logo.svg', placeholder: true } },
    menu: [{ title: 'Services', url: '/services/', items: [{ title: 'Planning', url: '/services/planning/', items: [] }] }],
    search: { action: '/search/' }, cta: { label: 'Write', href: '/contact/' },
    footer: { upper: { a1: { heading: 'Visit us', text: 'High Street 1' } } }, slots: { 'lower-a1': '<p class="own">Own</p>' },
    scripts: { footerFit: '/footer-fit.js', scrollTimeline: '/timeline.js', scrollState: '/state.js' },
  };
  const { html } = await draw(design, { frame, body: 'Words.' }, { title: 'Hem', language: 'sv-SE' });
  const page = read(html);
  assert.deepEqual([...page.firstElementChild.children].map((one) => one.localName), ['header', 'main', 'footer']);
  const link = page.querySelector('.kz-skip-link');
  assert.deepEqual([link.textContent, page.querySelector(link.getAttribute('href'))?.localName], ['Hoppa till innehållet', 'main']);
  assert.match(page.querySelector('.kz-header-identity').textContent, /Example/);
  assert.equal(page.querySelector('.kz-megamenu-column li a').getAttribute('href'), '/services/planning/');
  assert.equal(page.querySelector('main h1').textContent, 'Hem');
  assert.match(page.querySelector('footer').textContent, /Visit us.*High Street 1.*Own/s);
  assert.equal(page.querySelectorAll('.kz-footer-cell').length, 2);
  // Each id once, and every control's target there.
  const ids = [...page.querySelectorAll('[id]')].map((one) => one.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const control of page.querySelectorAll('[commandfor], [popovertarget]')) assert.ok(ids.includes(control.getAttribute('commandfor') ?? control.getAttribute('popovertarget')));
  // A frame alone, for a preview of it.
  assert.equal(read((await draw(design, { frame })).html).querySelector('main').textContent, '');
});

test('the design\'s settings decide what a frame shows', async () => {
  const frame = { site: { name: 'Example' }, search: { action: '/search/' }, cta: { label: 'Write', href: '/contact/' }, footer: { upper: { a1: { text: 'A' }, b1: { text: 'B' } } } };
  const cells = { a1: true, a2: false, b1: false, b2: false };
  const drawn = async (settings) => read((await draw(testDesign(settings), { frame })).html);
  const on = await drawn({ header: { search: true, cta: true } });
  assert.ok(on.querySelector('.kz-header-search-trigger') && on.querySelector('.kz-header-cta'));
  const off = await drawn({ header: { search: false, cta: false }, footer: { upper: { ...design.settings.footer.upper, cells } } });
  assert.deepEqual([off.querySelector('.kz-header-search-trigger'), off.querySelector('.kz-header-cta')], [null, null]);
  assert.deepEqual([...off.querySelectorAll('.kz-footer-cell')].map((cell) => cell.textContent), ['A']);
});

test('the styles are the design\'s and every fixed one, with nothing left to import, and hold each class that is drawn', async () => {
  const { css, html } = await draw(design, { body: ':::section\n\n## One\n\nWords.\n\n:::', frame: { site: { name: 'Example' }, menu: [{ title: 'One', url: '/' }] } }, { title: 'T' });
  assert.equal(css, designStyles(design));
  assert.ok(css.startsWith(designCss(design)));
  assert.doesNotMatch(css, /@import/);
  const classes = new Set([...css.matchAll(/\.(kz-[\w-]+)/g)].map(([, name]) => name));
  for (const one of new Set([...read(html).querySelectorAll('[class]')].flatMap((node) => [...node.classList]))) assert.ok(classes.has(one), one);
  const folder = new URL('../src/design/css/', import.meta.url);
  assert.ok(readdirSync(folder).includes('surfaces.css') && css.includes('kz-design.surfaces'));
});

test('the styles lead to the design\'s files below the folder they are served from, where it is given', async () => {
  const typeface = { ...design.assets.typefaces[0], family: 'Own', upright: 'fonts/own.woff2' };
  const own = { ...design, values: { ...design.values, '--kz-link-line': 'url("pictures/line.svg")' }, assets: { ...design.assets, typefaces: [typeface] } };
  const led = (css) => [...css.matchAll(/url\("(?!data:)([^"]+)"\)/g)].map(([, address]) => address);
  assert.deepEqual(new Set(led(designStyles(own, '/look/'))), new Set(['/look/fonts/own.woff2', '/look/pictures/line.svg', ...(typeface.italic ? [`/look/${typeface.italic}`] : [])]));
  const { css } = await draw(own, { body: 'Words.' }, { title: 'T', folder: 'https://tool.example/look/' });
  assert.equal(css, designStyles(own, 'https://tool.example/look/'));
  assert.ok(led(designStyles(own)).includes('pictures/line.svg'), 'as the design has them where no folder is given');
  assert.equal(designStyles(own, '/look'), designStyles(own, '/look/'), 'a folder is one with no slash at its end too');
});

test('what cannot be drawn is refused in words that say what to give', async () => {
  await assert.rejects(draw(design, {}), /draws a body, a list or a frame, and was given none/);
  await assert.rejects(draw(undefined, { body: 'Words.' }, { title: 'T' }), /needs the site's design as `design`/);
  await assert.rejects(draw(design, { body: 'Words.\n\n:::section{surface="loud"}\n\nWords.\n\n:::' }, { title: 'T' }), /line 3 of the body: .*loud/);
  await assert.rejects(draw(design, { body: 'Words.' }, { title: 'T', components: { 'Not a name': {} } }), /the components a body is drawn with/);
  await assert.rejects(draw(design, { list: { presentation: 'carousel', posts: [] } }), /no presentation/);
});

test('a picture in a body comes with the styles of the lightbox it is drawn in', async () => {
  const { html, css } = await draw(design, { body: 'Words.\n\n![A quay](/media/quay.jpg)\n\nMore.' }, { title: 'A page' });
  const names = [...new Set([...read(html).querySelectorAll('[class*="kz-lightbox"], [class*="kz-modal"]')].flatMap((element) => [...element.classList]))];
  assert.ok(names.includes('kz-lightbox-open') && names.includes('kz-modal'), names.join());
  assert.match(css, /^button\.kz-lightbox-open \{/m);
  assert.match(css, /dialog\.kz-modal/);
});

// Whatever shows a design with no site, as a tool that makes one, has none of Astro, a site's builder.
test('a body is drawn where there is no Astro', async () => {
  const without = `import { registerHooks } from 'node:module';
registerHooks({ resolve(name, context, next) { if (/^astro(?:[/:]|$)/.test(name)) throw new Error(name + ' is not here'); return next(name, context); } });`;
  const drawing = `import { draw } from ${JSON.stringify(new URL('../src/design/draw.js', import.meta.url).href)};
import { wholeDesign } from ${JSON.stringify(new URL('../src/design/whole.js', import.meta.url).href)};
process.stdout.write((await draw(wholeDesign({}), { body: '## A *heading*' }, { title: 'A page' })).html);`;
  const { stdout } = await promisify(execFile)(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(without)}`, '--input-type=module', '-e', drawing]);
  assert.equal(read(stdout).querySelector('#a-heading').textContent, 'A heading');
});
