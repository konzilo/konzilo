// Lists, markers and actions, as the stylesheets lay out the markup in fixtures/lists.html, at 16 and 24 px text.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { designStyles } from '../../src/design/draw.js';
import { inEngines } from './lib/engines.js';
import { renderMarkdown, testDesign } from '../lib/design.js';

const logo = (w, h) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#999"/></svg>`;
const LOGOS = { 'logo-wide.svg': logo(400, 100), 'logo-square.svg': logo(100, 100), 'logo-tall.svg': logo(100, 160) };
let styles;
const browsers = inEngines();
let fixture;
before(async () => {
  styles = designStyles(testDesign());
  fixture = await readFile(new URL('./fixtures/lists.html', import.meta.url), 'utf8');
}, { timeout: 120000 });

async function open(browser, { width = 1024, text = 16, surface } = {}) {
  const tab = await browser.newPage({ viewport: { width, height: 900 } });
  const body = surface ? fixture.replaceAll('<section class="kz-band kz-section"', `<section class="kz-band kz-section" data-konzilo-surface="${surface}"`) : fixture;
  const html = `<!doctype html><html lang="en" style="font-size: ${text}px"><head><meta charset="utf-8"><style>${styles}</style></head><body data-konzilo-surface="page"><div class="kz-page">${body}</div></body></html>`;
  await tab.route('**/*', (route) => {
    const file = new URL(route.request().url()).pathname.slice(1);
    if (LOGOS[file]) return route.fulfill({ contentType: 'image/svg+xml', body: LOGOS[file] });
    return file ? route.fulfill({ status: 404, body: '' }) : route.fulfill({ contentType: 'text/html', body: html });
  });
  await tab.goto('http://lists.test/');
  await tab.waitForFunction(() => [...document.images].every((image) => image.complete));
  return tab;
}

test('numbered levels stay real lists, numbered by counter styles, each list counting from its start', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) {
    const tab = await open(browser);
    const read = await tab.evaluate(() => {
      const style = (selector) => getComputedStyle(document.querySelector(selector));
      return {
        nested: style('.probe-nested').listStyleType,
        sub: style('.probe-nested ol').listStyleType,
        roman: style('.probe-roman').listStyleType,
        latin: style('.probe-latin').listStyleType,
        dotted: style('.probe-dotted ol').listStyleType,
        // Each list resets the browser's own count, which its counters would otherwise take the place of.
        reset: style('.probe-nested').counterReset,
        start: style('.probe-mixed').counterReset,
        plain: style('.probe-plain').listStyleType,
        tags: [...document.querySelectorAll('[data-konzilo-numbering]')].every((list) => list.tagName === 'OL'),
      };
    });
    assert.equal(read.nested, 'kz-decimal-period', name);
    assert.equal(read.sub, 'kz-lower-latin-parenthesis', name);
    assert.equal(read.roman, 'kz-lower-roman-brackets', name);
    assert.equal(read.latin, 'kz-lower-latin', name);
    assert.equal(read.dotted, 'none', `${name}: a dotted level draws its numbers itself`);
    assert.match(read.reset, /list-item 0\b/, name);
    assert.match(read.start, /list-item 2\b/, `${name}: start="3"`);
    assert.equal(read.plain, 'disc', `${name}: a plain list keeps the design's bullets`);
    assert.ok(read.tags, name);
    await tab.close();
  }
});

test('a dotted level hangs its numbers where a marker would, and they grow with the depth', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) for (const text of [16, 24]) {
    const tab = await open(browser, { width: 390, text });
    const read = await tab.evaluate(() => {
      const before = (li) => getComputedStyle(li, '::before');
      const items = [...document.querySelectorAll('.probe-dotted [data-konzilo-dotted] > li')];
      return items.map((li) => ({ position: before(li).position, width: parseFloat(before(li).width), left: li.getBoundingClientRect().left }));
    });
    assert.ok(read.length === 5 && read.every((item) => item.position === 'absolute' && item.width > 0), `${name} at ${text}px`);
    assert.ok(read.every((item) => item.left - item.width >= 0), `${name} at ${text}px: within the window`);
    await tab.close();
  }
});

test('a sign stands before each item, inside the list\'s room, with the item\'s words lined up', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) {
    const tab = await open(browser);
    const read = await tab.evaluate(() => ['.probe-check', '.probe-cross'].map((selector) => {
      const list = document.querySelector(selector);
      const li = list.querySelector('li');
      const text = document.createRange();
      text.selectNodeContents(li);
      const mark = getComputedStyle(li, '::before');
      return { list: list.getBoundingClientRect().left, text: text.getClientRects()[0].left, style: getComputedStyle(list).listStyleType, mark: mark.content, size: parseFloat(mark.height), colour: mark.borderInlineStartColor || mark.borderRightColor };
    }));
    for (const sign of read) {
      assert.equal(sign.style, 'none', name);
      assert.equal(sign.mark, '""', name);
      assert.ok(sign.size > 0, name);
      assert.ok(sign.text - sign.list >= 16, `${name}: room for the mark`);
    }
    await tab.close();
  }
});

test('a task box stands in place of the bullet, item by item, on the first line', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) for (const text of [16, 24]) {
    const tab = await open(browser, { width: 390, text });
    const read = await tab.evaluate(() => {
      const list = document.querySelector('.probe-tasks');
      return [...list.children].map((li) => {
        const box = li.querySelector('input')?.getBoundingClientRect();
        const first = li.getBoundingClientRect();
        return { task: !!box, marker: getComputedStyle(li).listStyleType, box: box && { left: box.left, right: box.right, middle: (box.top + box.bottom) / 2 }, li: { left: first.left, top: first.top, line: parseFloat(getComputedStyle(li).lineHeight) } };
      });
    });
    const [question, done, plain] = read;
    for (const item of [question, done]) {
      assert.equal(item.marker, 'none', name);
      assert.ok(item.box.right <= item.li.left && item.box.left >= 0, `${name} at ${text}px: the box hangs before the words`);
      assert.ok(Math.abs(item.box.middle - (item.li.top + item.li.line / 2)) < 2, `${name} at ${text}px: centred on the first line`);
    }
    assert.equal(plain.task, false);
    assert.equal(plain.marker, 'disc', `${name}: an item that is no task keeps its bullet`);
    assert.equal(plain.li.left, question.li.left, `${name}: the words line up`);
    await tab.close();
  }
});

test('terms stand beside their descriptions and above them when narrow; values side by side; logos under their label', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) for (const width of [1024, 390]) {
    const tab = await open(browser, { width });
    const read = await tab.evaluate(() => {
      const box = (element) => element.getBoundingClientRect();
      const item = document.querySelector('.kz-description-list-item');
      const [dt, dd] = [box(item.querySelector('dt')), box(item.querySelector('dd'))];
      const values = [...document.querySelectorAll('.kz-value-list-item')].map((element) => Math.round(box(element).top));
      const label = box(document.querySelector('.kz-logos-label'));
      const logos = [...document.querySelectorAll('.kz-logos-list img')].map(box);
      return { beside: dd.left >= dt.right && Math.abs(dd.top - dt.top) < 12, above: dd.top >= dt.bottom, values, label, heights: logos.map((logo) => Math.round(logo.height)), logoTop: Math.min(...logos.map((logo) => logo.top)), centre: (Math.min(...logos.map((logo) => logo.left)) + Math.max(...logos.map((logo) => logo.right))) / 2, labelCentre: (label.left + label.right) / 2 };
    });
    if (width === 1024) {
      assert.ok(read.beside, `${name}: the term beside`);
      assert.equal(new Set(read.values).size, 1, `${name}: the values side by side`);
    } else {
      assert.ok(read.above, `${name}: the term above`);
    }
    assert.equal(new Set(read.heights).size, 1, `${name}: logos of one height`);
    assert.ok(read.logoTop > read.label.bottom, `${name}: under their label`);
    assert.ok(Math.abs(read.centre - read.labelCentre) < 2, `${name}: centred under it at ${width}`);
    await tab.close();
  }
});

test('logos are 2.5rem high in the narrowest window and almost twice that on a wide screen', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) for (const [width, height] of [[320, 40], [1440, 72]]) {
    const tab = await open(browser, { width });
    const heights = await tab.$$eval('.kz-logos-list img', (images) => images.map((image) => Math.round(image.getBoundingClientRect().height)));
    assert.deepEqual([...new Set(heights)], [height], `${name} at ${width}`);
    await tab.close();
  }
});

test('a band of logos alone stands as far from the band before it as from the band after it, however their colours fall', { timeout: 120000 }, async () => {
  const band = (surface, inner) => `<section class="kz-band kz-section"${surface ? ` data-konzilo-surface="${surface}"` : ''}><div class="kz-band-content">${inner}</div></section>`;
  const head = (words) => `<header class="kz-section-head"><hgroup class="kz-heading-group"><h2 class="kz-heading-group-heading" data-konzilo-type="heading-2">${words}</h2></hgroup></header>`;
  const cards = band(undefined, `${head('Before')}<div class="kz-section-body kz-body-text"><div class="kz-card-grid kz-cards"><article class="kz-card" data-konzilo-surface="raised"><h3 class="kz-card-heading" data-konzilo-type="heading-5">A card</h3></article></div></div>`);
  const logos = band(undefined, '<div class="kz-section-body kz-body-text"><div class="kz-logos"><p class="kz-logos-label" data-konzilo-type="label">Trusted by</p><ul class="kz-logos-list" role="list"><li><img src="logo-wide.svg" alt="A name"></li></ul></div></div>');
  const after = (surface) => band(surface, `${head('After')}<div class="kz-section-body kz-body-text"><p>Words.</p></div>`);
  for (const [name, browser] of browsers) for (const [title, page] of [['joined above', `${cards}${logos}${after('tint')}`], ['joined below', `${after('tint')}${logos}${after()}`], ['joined on both sides', `${cards}${logos}${after()}`]]) {
    const tab = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await tab.route('**/*', (route) => {
      const file = new URL(route.request().url()).pathname.slice(1);
      return LOGOS[file] ? route.fulfill({ contentType: 'image/svg+xml', body: LOGOS[file] }) : route.fulfill({ contentType: 'text/html', body: `<!doctype html><html lang="en" data-konzilo-mode="light"><head><style>${styles}</style></head><body data-konzilo-surface="page"><div class="kz-page"><main>${page}</main></div></body></html>` });
    });
    await tab.goto('http://lists.test/');
    const [above, below] = await tab.evaluate(() => {
      const [before, logos, next] = document.querySelectorAll('main > .kz-band');
      const content = (band) => band.querySelector('.kz-band-content').getBoundingClientRect();
      // From the content before to the logos, and from the logos to the band after or its content where it joins.
      const end = next.hasAttribute('data-konzilo-surface') === logos.hasAttribute('data-konzilo-surface') ? content(next).top : next.getBoundingClientRect().top;
      const start = before.hasAttribute('data-konzilo-surface') === logos.hasAttribute('data-konzilo-surface') ? content(before).bottom : before.getBoundingClientRect().bottom;
      return [content(logos).top - start, end - content(logos).bottom];
    });
    assert.ok(above > 40 && Math.abs(above - below) < 1, `${name}, ${title}: ${above}px above the logos and ${below}px below them`);
    await tab.close();
  }
});

test('actions: the main one filled, the others outlined, a service as its icon, and a lone main one after a series as more of it', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) for (const surface of [undefined, 'accent']) {
    const tab = await open(browser, { surface });
    const read = await tab.evaluate(() => {
      const style = (element) => getComputedStyle(element);
      const [main, other, service] = document.querySelectorAll('.probe-actions .kz-action');
      const label = service.querySelector('.kz-action-label');
      const icons = [...document.querySelectorAll('.probe-icons .kz-action')];
      const more = document.querySelector('.probe-more');
      const link = more.querySelector('.kz-action');
      const box = (element) => element.getBoundingClientRect();
      return {
        main: { background: style(main).backgroundColor, decoration: style(main).textDecorationLine, fill: style(main).getPropertyValue('--kz-button-background') },
        other: { background: style(other).backgroundColor, ring: style(other).boxShadow },
        heights: [main, other, service].map((element) => Math.round(box(element).height)),
        service: { width: box(service).width, labelHidden: style(label).clipPath, labelText: label.textContent, icon: !!service.querySelector('svg.kz-icon') },
        icons: icons.map((element) => ({ ring: style(element).boxShadow, background: style(element).backgroundColor, target: Math.min(box(element).width, box(element).height) })),
        more: { background: style(link).backgroundColor, colour: style(link).color, linkColour: style(link).getPropertyValue('--kz-link').trim(), centred: Math.abs((box(link).left + box(link).right) / 2 - (box(more).left + box(more).right) / 2) < 1, arrow: getComputedStyle(link, '::after').content, ring: style(link).boxShadow },
      };
    });
    const where = `${name}${surface ? ` on ${surface}` : ''}`;
    assert.notEqual(read.main.background, 'rgba(0, 0, 0, 0)', `${where}: the main action is filled`);
    assert.equal(read.main.decoration, 'none', where);
    assert.equal(read.other.background, 'rgba(0, 0, 0, 0)', `${where}: the others are outlined`);
    assert.match(read.other.ring, /inset/, where);
    assert.ok(Math.max(...read.heights) - Math.min(...read.heights) <= 1, `${where}: one height in a row, ${read.heights}`);
    assert.equal(read.service.labelHidden, 'inset(50%)', `${where}: the words kept for a screen reader`);
    assert.equal(read.service.labelText, 'LinkedIn');
    assert.ok(read.service.icon && read.service.width < 60, where);
    for (const icon of read.icons) {
      assert.equal(icon.ring, 'none', `${where}: a row of icons has no box`);
      assert.equal(icon.background, 'rgba(0, 0, 0, 0)', where);
      assert.ok(icon.target >= 44 - 0.5, `${where}: a target a finger can find`);
    }
    assert.equal(read.more.background, 'rgba(0, 0, 0, 0)', `${where}: more of the series is no filled button`);
    assert.equal(read.more.ring, 'none', where);
    assert.ok(read.more.centred, `${where}: under the series, in the middle`);
    assert.equal(read.more.arrow, '""', where);
    await tab.close();
  }
});

test('a long address breaks after its @ and before a full stop, where the renderer lets it, and not in a word', { timeout: 120000 }, async () => {
  // As the renderer writes an address alone in a value or a card: <wbr> after the @ and before each full stop.
  const address = 'enquiries@<wbr>greenfieldallotments<wbr>.example';
  const markup = `<section class="kz-band kz-section"><div class="kz-band-content"><div class="kz-section-body kz-body-text">
    <dl class="kz-value-list"><div class="kz-value-list-item"><dt>Phone</dt><dd class="kz-value-list-value"><a href="tel:+15550100">+1 555 0100</a></dd></div><div class="kz-value-list-item"><dt>E-mail</dt><dd class="kz-value-list-value"><a href="mailto:enquiries@greenfieldallotments.example">${address}</a></dd></div><div class="kz-value-list-item"><dt>Hours</dt><dd class="kz-value-list-value">8–17</dd></div><div class="kz-value-list-item"><dt>Post</dt><dd class="kz-value-list-value">Box 12</dd></div></dl>
    <ul class="kz-card-grid kz-cards"><li><article class="kz-card" data-konzilo-surface="raised"><h3 class="kz-card-heading" data-konzilo-type="heading-5">Write to us</h3><p class="kz-card-text" data-konzilo-type="small"><a href="mailto:enquiries@greenfieldallotments.example" data-konzilo-contact="email">${address}</a></p></article></li><li><article class="kz-card" data-konzilo-surface="raised"><h3 class="kz-card-heading" data-konzilo-type="heading-5">Call us</h3></article></li><li><article class="kz-card" data-konzilo-surface="raised"><h3 class="kz-card-heading" data-konzilo-type="heading-5">Visit us</h3></article></li></ul>
  </div></div></section>`;
  for (const [name, browser] of browsers) for (const width of [1440, 1024, 390]) {
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    const tab = await context.newPage();
    await tab.setContent(`<!doctype html><html lang="en" data-konzilo-mode="light"><head><style>${styles}</style></head><body data-konzilo-surface="page">${markup}</body></html>`);
    const lines = await tab.evaluate(() => [...document.querySelectorAll('a[href^="mailto:"]')].map((link) => {
      const range = document.createRange();
      const found = [];
      let top = null;
      for (const node of [...link.childNodes].filter((one) => one.nodeType === Node.TEXT_NODE)) for (let i = 0; i < node.length; i++) {
        range.setStart(node, i);
        range.setEnd(node, i + 1);
        const at = Math.round(range.getBoundingClientRect().top);
        if (top === null || at > top + 2) found.push('');
        top = at;
        found[found.length - 1] += node.data[i];
      }
      return found;
    }));
    await context.close();
    for (const found of lines) {
      for (const line of found) assert.ok(['enquiries@', 'greenfieldallotments', '.example', 'enquiries@greenfieldallotments', 'greenfieldallotments.example', 'enquiries@greenfieldallotments.example'].includes(line), `${name} at ${width}: a line "${line}" of ${found.join(' | ')}`);
    }
  }
});

// A list under a value or under a description, as the renderer writes it: inside the value's or the
// description's element, after its own words. It looks as a list in body text does, in a section's body and where no
// body text stands round it, and stands nearer the words it belongs to than to what comes after it.
test('a list under a value or a description is set in under its words, in body text, with the design\'s bullets and numbers', { timeout: 240000 }, async () => {
  const md = String.raw;
  const values = renderMarkdown(md`:::list{type="values"}

- Opening hours
  - 8–17
    - Weekdays, with words enough to run onto a second line where the column is narrow
      - Closed for lunch
    - Saturdays
- Telephone
  - [+44 20 7946 0000](tel:+442079460000)
    1. Ask for the garden
    2. Or leave a message
- Address
  - 12 Example Street

:::`);
  const descriptions = renderMarkdown(md`:::list{type="description"}

- A term
  - What it means.
    - One case, with words enough to run onto a second line where the column is narrow
      - A case within it
    - Another case
  - What else it means.
    1. First
    2. Second

:::`);
  assert.match(values, /<dd class="kz-value-list-value">8–17<ul>/);
  assert.match(descriptions, /<dd>What it means\.<ul>/);
  const markup = `<section class="kz-band kz-section"><div class="kz-band-content"><div class="kz-section-body kz-body-text">
    <p class="probe-text">Body text.</p><ul class="probe-bullets"><li>A bullet</li></ul><ol class="probe-numbers"><li>A number</li></ol>
    <div class="probe-in">${values}${descriptions}</div>
    <aside class="kz-fact-box probe-box"><ul><li>A fact</li></ul>${values}</aside>
  </div></div></section><div class="probe-bare">${values}${descriptions}</div>`;
  for (const [name, browser] of browsers) for (const text of [16, 24]) for (const width of [320, 1440]) {
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    const tab = await context.newPage();
    await tab.setContent(`<!doctype html><html lang="en" style="font-size: ${text}px"><head><style>${styles}</style></head><body data-konzilo-surface="page">${markup}</body></html>`);
    const read = await tab.evaluate(() => {
      const box = (element) => element.getBoundingClientRect();
      const type = (element) => { const style = getComputedStyle(element); return [style.fontFamily, style.fontSize, style.fontWeight, style.lineHeight, style.letterSpacing, style.color].join(' | '); };
      const marker = (element) => getComputedStyle(element, '::marker').color;
      // The words an element begins with, before any element in it, as the lines they are drawn on.
      const words = (element) => { const range = document.createRange(); range.selectNode([...element.childNodes].find((node) => node.nodeType === Node.TEXT_NODE || node.nodeName === 'A')); return range.getBoundingClientRect(); };
      const under = (holder) => {
        const list = holder.querySelector(':scope > ul, :scope > ol');
        const [item] = list.children;
        const deeper = item.querySelector('li');
        const own = words(holder);
        return {
          below: box(list).top >= own.bottom - 1,
          gap: words(item).top - own.bottom,
          setIn: box(item).left - box(holder).left,
          deeper: deeper ? box(deeper).left - box(item).left : null,
          room: parseFloat(getComputedStyle(item).fontSize) * 1.5,
          type: type(item),
          deeperType: deeper ? type(deeper) : null,
          marker: marker(item),
          inside: box(list).left >= box(holder).left - 0.5 && box(list).right <= box(holder).right + 0.5 && box(list).bottom <= box(holder).bottom + 0.5,
          bottom: box(list).bottom,
        };
      };
      const scope = (selector) => {
        const root = document.querySelector(selector);
        const pairs = [...root.querySelectorAll('.kz-value-list-item')];
        const [hours, telephone] = pairs.slice(0, 2).map((pair) => under(pair.querySelector('dd')));
        const term = root.querySelector('.kz-description-list-item');
        const [first, second] = [...term.querySelectorAll(':scope > dd')];
        return {
          hours, telephone,
          // Where the pairs stand one above another, the room between a value's list and the next pair's label.
          stacked: box(pairs[1]).top >= box(pairs[0]).bottom - 0.5,
          after: box(pairs[1].querySelector('dt')).top - hours.bottom,
          inPair: box(pairs[0].querySelector('dd > ul')).right <= box(pairs[0]).right + 0.5 && box(pairs[0].querySelector('dd > ul')).bottom <= box(pairs[0]).bottom + 0.5,
          means: under(first), else: under(second),
          descriptionType: type(first),
          beside: box(first.querySelector('ul')).left >= box(term.querySelector('dt')).right,
          nextAfter: box(second).top >= box(first.querySelector('ul')).bottom - 0.5,
        };
      };
      return {
        text: type(document.querySelector('.probe-text')),
        line: parseFloat(getComputedStyle(document.querySelector('.probe-text')).lineHeight),
        bullet: marker(document.querySelector('.probe-bullets > li')),
        number: marker(document.querySelector('.probe-numbers > li')),
        scroll: document.documentElement.scrollWidth > innerWidth + 0.5,
        in: scope('.probe-in'), bare: scope('.probe-bare'),
        // A fact box sets its lists small, and a list under a value in it too.
        box: ['.probe-box > ul > li', '.probe-box .kz-value-list-value > ul > li', '.probe-box .kz-value-list-value > ul ul > li'].map((selector) => getComputedStyle(document.querySelector(selector)).fontSize),
      };
    });
    await context.close();
    assert.equal(read.scroll, false, `${name} at ${text}px and ${width}`);
    assert.deepEqual(read.box.slice(1), [read.box[0], read.box[0]], `${name} at ${text}px and ${width}: in a fact box, small as its lists are`);
    assert.notEqual(read.box[0], read.text.split(' | ')[1], `${name}: a fact box's lists are smaller than body text`);
    for (const where of ['in', 'bare']) {
      const at = `${name}, ${where === 'in' ? 'in body text' : 'with no body text round it'}, at ${text}px and ${width}`;
      const found = read[where];
      for (const [what, list] of [['a value\'s bullets', found.hours], ['a value\'s numbers', found.telephone], ['a description\'s bullets', found.means], ['a description\'s numbers', found.else]]) {
        assert.ok(list.below, `${at}: ${what} under its own words`);
        assert.ok(Math.abs(list.setIn - list.room) < 0.6, `${at}: ${what} set in by 1.5em, as a list in body text, and ${list.setIn} of ${list.room}`);
        if (list.deeper !== null) assert.ok(Math.abs(list.deeper - list.room) < 0.6, `${at}: ${what}, a level under it set in again`);
        assert.equal(list.type, read.text, `${at}: ${what} in the body's text style and colour`);
        if (list.deeperType !== null) assert.equal(list.deeperType, read.text, `${at}: ${what}, a level under it too`);
        assert.ok(list.inside, `${at}: ${what} within its element`);
        assert.ok(list.gap >= 0 && list.gap < read.line, `${at}: ${what} under its words by less than a line of body text, ${list.gap}`);
      }
      for (const list of [found.hours, found.means]) assert.equal(list.marker, read.bullet, `${at}: the design's bullets`);
      for (const list of [found.telephone, found.else]) assert.equal(list.marker, read.number, `${at}: the design's numbers`);
      assert.ok(found.inPair, `${at}: a value's list within its pair`);
      if (found.stacked) assert.ok(found.after > 2 * found.hours.gap, `${at}: a value's list nearer its value than the next pair, ${found.hours.gap} against ${found.after}`);
      assert.equal(found.descriptionType, read.text, `${at}: a description is body text`);
      assert.ok(found.nextAfter, `${at}: the next description after the list`);
      if (width === 1440 && where === 'in') assert.ok(found.beside, `${at}: a description's list in the descriptions' column, beside the term`);
    }
  }
});

test('no list leaves the window or scrolls it sideways, at a phone\'s width and larger text', { timeout: 240000 }, async () => {
  for (const [name, browser] of browsers) for (const text of [16, 24]) for (const width of [390, 768, 1440]) {
    const tab = await open(browser, { width, text });
    const read = await tab.evaluate(() => ({
      scroll: document.documentElement.scrollWidth > innerWidth + 0.5,
      out: [...document.querySelectorAll('.kz-section-body *')].filter((element) => { const box = element.getBoundingClientRect(); return box.width && (box.right > innerWidth + 0.5 || box.left < -0.5); }).map((element) => element.tagName),
    }));
    assert.deepEqual(read, { scroll: false, out: [] }, `${name} at ${text}px and ${width}`);
    await tab.close();
  }
});
