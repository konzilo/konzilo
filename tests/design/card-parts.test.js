// The cards a site's templates draw of its own fields (src/astro/page-parts/CardGrid.astro and Card.astro), in the
// browsers: every setting a design has of cards reaches them as it reaches the core's own beside them, with no stylesheet
// but the design's, and a card's contacts, among them a postal address of several lines, stand in line and within it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { designStyles } from '../../src/design/draw.js';
import { designPage, pageContext } from '../../src/design/render/context.js';
import { presentationHtml, teaserCard } from '../../src/design/render/teasers.js';
import { render } from '../lib/astro-component.js';
import { renderMarkdown } from '../lib/design.js';
import { designWith, picture } from './lib/designs.js';
import { inEngines } from './lib/engines.js';

const browsers = inEngines();

// A site's offices, as its own type holds them: one with a note beside its number, and one with long words.
const OFFICES = [
  { eyebrow: 'Head office', heading: 'Leeds', contacts: [{ address: ['12 Canal Street', 'Leeds LS1 4AP, United Kingdom'] }, { telephone: '+44 113 496 0000' }, { email: 'leeds@gardens.example' }] },
  { heading: 'Rotterdam', contacts: [{ address: ['Havenstraat 4', '3011 AB Rotterdam, Netherlands'] }, { telephone: '+31 10 123 45 67', note: 'Calls go through our switchboard in Gothenburg' }, { email: 'the.whole.rotterdam.office@gardens-and-harbours.example' }, { telephone: '+31 10 123 45 68', href: 'https://chat.example/rotterdam' }] },
];
const LEADS = { eyebrow: 'Guides', heading: 'Know your soil', href: '/soil/', text: 'Clay, sand or silt.' };
const PICTURE = { src: picture(1600, 900), alt: '' };

async function pageIn(design, { dir = 'ltr' } = {}) {
  const locals = {};
  designPage({ locals }, { design, title: 'Contact', warn: () => {} });
  const draw = async (name, props, slot) => (await render(`page-parts/${name}`, props, slot ? { default: slot } : undefined, { locals })).trim();
  const own = [await draw('Card', LEADS), await draw('Card', { ...LEADS, image: PICTURE })];
  const core = [null, { ...PICTURE }].map((image) => teaserCard({ href: LEADS.href, label: LEADS.eyebrow, headline: LEADS.heading, text: LEADS.text, picture: image, terms: {} }));
  const people = renderMarkdown(':::cards{type="people"}\n\n### Ada\n\n[+44 113 496 0000](tel:+441134960000)\n\n[leeds@gardens.example](mailto:leeds@gardens.example)\n\n:::');
  const facts = renderMarkdown(':::cards\n\n### Call us\n\n[+44 113 496 0000](tel:+441134960000)\n\n### Write to us\n\n[leeds@gardens.example](mailto:leeds@gardens.example)\n\n:::');
  const main = [
    `<div id="leads">${await draw('CardGrid', {}, own.concat(core).join(''))}</div>`,
    `<div id="offices">${await draw('CardGrid', {}, (await Promise.all(OFFICES.map((office) => draw('Card', office)))).join(''))}</div>`,
    `<div id="people">${people}</div>`,
    `<div id="facts">${facts}</div>`,
  ].join('');
  return `<!doctype html><html lang="en" dir="${dir}" data-konzilo-mode="light"><head><meta charset="utf-8"><style>${designStyles(design)}</style></head><body data-konzilo-surface="page"><div class="kz-page"><main><div class="kz-band"><div class="kz-band-content"><div class="kz-body-text">${main}</div></div></div></main></div></body></html>`;
}
const open = async (browser, design, { width = 1440, ...options } = {}) => {
  const tab = await browser.newPage({ viewport: { width, height: 900 } });
  await tab.setContent(await pageIn(design, options));
  return tab;
};

// Every computed value of an element and of all in it, but those that say only where it stands.
const looks = (locator) => locator.evaluateAll((elements) => elements.map((root) => [root, ...root.querySelectorAll('*')].map((element) => {
  const style = getComputedStyle(element);
  return Object.fromEntries([...style].filter((name) => !/^(perspective-origin|transform-origin)$/.test(name)).map((name) => [name, style.getPropertyValue(name)]));
})));
const differing = (one, two) => one.flatMap((style, at) => Object.keys(style).filter((name) => style[name] !== two[at]?.[name]).map((name) => `${at} ${name}: ${style[name]} / ${two[at]?.[name]}`));

// Another design, with every value cards read made its own.
const OTHER = designWith({ values: {
  '--kz-radius-card': '2rem', '--kz-space-plate': '2.5rem', '--kz-frame-width': '3px', '--kz-space-component-gap': '1.75rem', '--kz-space-column-gap': '3rem',
  '--kz-shadow-box-light': '0 0 4px red', '--kz-shadow-box-lifted-light': '0 0 8px red', '--kz-raised-background-light': '#fde', '--kz-raised-link-light': '#070', '--kz-page-link-light': '#707',
  '--kz-type-heading-5-size': '2rem', '--kz-type-small-size': '1.125rem', '--kz-type-label-size': '1rem',
} });

test('a template\'s cards have the look of the core\'s own beside them, in every design, and change as they do', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) {
    const seen = [];
    for (const design of [designWith(), OTHER]) {
      const tab = await open(browser, design);
      await tab.evaluate(() => Promise.all([...document.images].map((image) => image.decode())));
      const cards = tab.locator('#leads .kz-card');
      const [plain, pictured, corePlain, corePictured] = await looks(cards);
      assert.deepEqual(differing(plain, corePlain), [], name);
      assert.deepEqual(differing(pictured, corePictured), [], name);
      // The answer to the pointer, once its change is over.
      const lit = [];
      for (const at of [0, 2]) {
        await cards.nth(at).hover();
        await cards.nth(at).evaluate((card) => Promise.all(card.getAnimations({ subtree: true }).map((change) => change.finished)));
        lit.push((await looks(cards.nth(at)))[0]);
      }
      assert.deepEqual(differing(...lit), [], `${name}, under the pointer`);
      assert.notDeepEqual(differing(lit[0], plain), [], `${name}: a card that leads somewhere answers the pointer`);
      const [people] = await looks(tab.locator('#people .kz-card-contacts'));
      const [office] = await looks(tab.locator('#offices .kz-card-contacts').first());
      seen.push({ plain, pictured, office });
      // The list, and its number and its address for mail, each its item, its link and its icon, as a person's.
      const items = await tab.evaluate(() => ['#people li', '#offices .kz-card:first-child li:not(:first-child)'].map((selector) => [...document.querySelectorAll(selector)].map((item) => [item, ...item.querySelectorAll('a, svg')].map((element) => {
        const style = getComputedStyle(element);
        return ['color', 'display', 'gap', 'font-size', 'font-family', 'line-height', 'text-decoration-line', 'height', 'align-items'].map((name) => style.getPropertyValue(name)).join('; ');
      }))));
      assert.deepEqual(items[1], items[0], name);
      assert.equal(people[0]['font-size'], office[0]['font-size'], name);
      await tab.close();
    }
    const changed = (part, at) => [...new Set(differing(seen[0][part].slice(at, at + 1), seen[1][part].slice(at, at + 1)).map((line) => line.split(/ |:/)[1]))];
    for (const property of ['border-top-width', 'border-top-left-radius', 'padding-left', 'box-shadow', 'background-color', 'row-gap']) assert.ok(changed('plain', 0).includes(property), `${name}: another design changes ${property}`);
    assert.ok(changed('office', 0).includes('font-size'), `${name}: another design changes the contacts' size`);
  }
});

test('a card\'s contacts stand in line, an address\'s icon on its first line and a note under its number, within the card in a phone and in either direction', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) {
    for (const dir of ['ltr', 'rtl']) {
      for (const width of [320, 1440]) {
        const tab = await open(browser, designWith(), { width, dir });
        const { wide, core, contacts } = await tab.evaluate(() => {
          // The rectangles of an element's words, as they stand on their lines.
          const words = (node) => {
            const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
            const rects = [];
            while (walker.nextNode()) { const range = document.createRange(); range.selectNodeContents(walker.currentNode); rects.push(...range.getClientRects()); }
            return rects.filter((rect) => rect.width > 0);
          };
          // Whether each line's signs stand next to each other in the order they are written, from the left.
          const inOrder = (node) => {
            const signs = [];
            const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
            while (walker.nextNode()) for (let at = 0; at < walker.currentNode.length; at += 1) { const range = document.createRange(); range.setStart(walker.currentNode, at); range.setEnd(walker.currentNode, at + 1); signs.push(range.getBoundingClientRect()); }
            return signs.filter((sign) => sign.width > 0).every((sign, at, drawn) => at === 0 || Math.abs(sign.top - drawn[at - 1].top) > 2 || Math.abs(sign.left - drawn[at - 1].right) < 2);
          };
          const rtl = document.documentElement.dir === 'rtl';
          const start = (rect) => (rtl ? -rect.right : rect.left);
          const card = document.querySelector('#offices .kz-card:last-child').getBoundingClientRect();
          return {
            wide: document.documentElement.scrollWidth,
            core: [...document.querySelectorAll('#people .kz-card-contacts a, #facts a[data-konzilo-contact]')].map((link) => `${link.textContent.trim()}: ${inOrder(link)}`),
            contacts: [...document.querySelectorAll('#offices .kz-card:last-child li')].map((item) => {
              const icon = item.querySelector('svg').getBoundingClientRect();
              const text = words(item.firstElementChild);
              const note = item.querySelector('.kz-card-contact-note');
              // Where each line begins, whatever pieces its words are in.
              const tops = text.map((rect) => rect.top).filter((top, at, all) => all.findIndex((other) => Math.abs(other - top) < 2) === at);
              const lines = tops.map((top) => Math.min(...text.filter((rect) => Math.abs(rect.top - top) < 2).map(start)));
              return {
                inside: words(item).every((rect) => rect.left >= card.left - 0.5 && rect.right <= card.right + 0.5),
                starts: lines.map((line) => Math.round(line - start(icon))),
                inOrder: inOrder(item.firstElementChild),
                firstLine: Math.abs((icon.top + icon.bottom) / 2 - (text[0].top + text[0].bottom) / 2),
                note: note ? { start: Math.round(start(words(note)[0]) - start(icon)), under: words(note)[0].top >= text.at(-1).bottom - 1 } : null,
              };
            }),
          };
        });
        const where = `${name}, ${dir}, ${width} px: ${JSON.stringify(contacts)}`;
        const [address, telephone] = contacts;
        assert.equal(contacts.length, 4, where);
        assert.ok(wide <= width, `${where}: the page is ${wide} px wide`);
        for (const contact of contacts) assert.ok(contact.inside, where);
        assert.ok(address.starts.length >= 2 && address.firstLine < 2 && telephone.firstLine < 2, where);
        for (const start of [...contacts.flatMap((contact) => contact.starts), telephone.note.start]) assert.ok(Math.abs(start - address.starts[0]) <= 1, where);
        assert.ok(telephone.note.under, where);
        // A number and an address for mail are read from the left in every script, as words in Latin letters are.
        for (const contact of contacts) assert.ok(contact.inOrder, where);
        assert.deepEqual(core, ['+44 113 496 0000: true', 'leeds@gardens.example: true', '+44 113 496 0000: true', 'leeds@gardens.example: true'], `${name}, ${dir}, ${width} px: the core's own`);
        await tab.close();
      }
    }
  }
});

// A picture of any shape is cropped to its place's ratio, so the cards of a row stand level: a card's, with a plate under
// it or none, a person's portrait, and a row's in a list.
test('a card\'s picture keeps the ratio of its place whatever its own, on a plate and off one, at every width', { timeout: 120000 }, async () => {
  const shapes = { wide: picture(2400, 600), tall: picture(600, 1500), square: picture(900, 900) };
  const locals = {};
  const design = designWith({ values: { '--kz-frame-width': '3px' } });
  designPage({ locals }, { design, title: 'Contact', warn: () => {} });
  const card = async (src, href) => (await render('page-parts/Card', { heading: 'Leeds', href, image: { src, alt: '' } }, undefined, { locals })).trim();
  const cards = await Promise.all(Object.values(shapes).flatMap((src) => [card(src), card(src, '/leeds/')]));
  const people = renderMarkdown(`:::cards{type="people"}\n\n${Object.values(shapes).map((src, at) => `### Person ${at}\n\n![A portrait](${src})\n\nWords.`).join('\n\n')}\n\n:::`, { design });
  const posts = Object.values(shapes).map((src, at) => ({ url: `/${at}/`, entry: { id: `${at}`, collection: 'articles', data: { title: `Post ${at}`, image: { src, alt: '' } } } }));
  const rows = await presentationHtml('rows', { posts, options: { pictures: true } }, pageContext({ design, title: 'Contact', warn: () => {} }), { getEntry: async () => undefined, getImage: async () => { throw new Error('An address is drawn as it is'); } });
  const grid = await render('page-parts/CardGrid', {}, { default: cards.join('') }, { locals });
  const body = `<div class="kz-band"><div class="kz-band-content"><div class="kz-body-text"><div id="cards">${grid}</div><div id="people">${people}</div><div id="rows">${rows}</div></div></div></div>`;
  for (const [name, browser] of browsers) for (const width of [390, 1440]) {
    const tab = await browser.newPage({ viewport: { width, height: 900 } });
    await tab.setContent(`<!doctype html><html lang="en" data-konzilo-mode="light"><head><style>${designStyles(design)}</style></head><body data-konzilo-surface="page"><div class="kz-page"><main>${body}</main></div></body></html>`);
    await tab.evaluate(() => Promise.all([...document.images].map((image) => { image.loading = 'eager'; return image.decode(); })));
    const drawn = await tab.evaluate(() => Object.fromEntries([['cards', '.kz-card-picture'], ['people', '.kz-card-picture'], ['rows', '.kz-content-picture']].map(([id, selector]) => [id, [...document.querySelectorAll(`#${id} ${selector}`)].map((element) => { const box = element.getBoundingClientRect(); return box.width / box.height; })])));
    for (const [id, ratio, count] of [['cards', 16 / 9, 6], ['people', 1, 3], ['rows', 3 / 2, 3]]) {
      assert.equal(drawn[id].length, count, `${name}, ${id}`);
      for (const found of drawn[id]) assert.ok(Math.abs(found / ratio - 1) < 0.01, `${name}, ${width} px, ${id}: ${drawn[id]}, not ${ratio}`);
    }
    await tab.close();
  }
});

// A link over the whole card would take every press on it.
test('a button, a field and a text that opens in a card that leads somewhere can be pressed, and its heading leads on', { timeout: 120000 }, async () => {
  const locals = {};
  const design = designWith();
  designPage({ locals }, { design, title: 'Contact', warn: () => {} });
  const held = '<p><button type="button" onclick="this.textContent = \'Copied\'">Copy the address</button></p><p><input aria-label="Your town"></p><details><summary>Hours</summary><p>9 to 5</p></details>';
  const grid = await render('page-parts/CardGrid', {}, { default: await render('page-parts/Card', { heading: 'Leeds', href: '#leeds' }, { default: held }, { locals }) }, { locals });
  for (const [name, browser] of browsers) {
    const tab = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await tab.setContent(`<!doctype html><html lang="en" data-konzilo-mode="light"><head><style>${designStyles(design)}</style></head><body data-konzilo-surface="page"><div class="kz-page"><main><div class="kz-band"><div class="kz-band-content"><div class="kz-body-text">${grid}</div></div></div></main></div></body></html>`);
    // A press where each stands, as a visitor's, whatever lies over it.
    const press = async (selector) => {
      const box = await tab.locator(selector).boundingBox();
      await tab.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    };
    await press('button');
    await press('summary');
    await press('input');
    await tab.keyboard.type('York');
    assert.deepEqual(await tab.evaluate(() => [document.querySelector('button').textContent, document.querySelector('details').open, document.querySelector('input').value, location.hash]), ['Copied', true, 'York', ''], name);
    await press('h3 a');
    assert.equal(await tab.evaluate(() => location.hash), '#leeds', name);
    await tab.close();
  }
});
