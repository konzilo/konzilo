// Cards and post lists, as the stylesheets lay out the markup in fixtures/cards.html: how many columns a series has, what
// a person's card, a card that leads on and one with its picture behind look like, and a list's pills and search.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { designStyles } from '../../src/design/draw.js';
import { testDesign } from '../lib/design.js';
import { inEngines } from './lib/engines.js';

const PICTURE = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 480"><rect width="640" height="480" fill="#888"/></svg>';
const browsers = inEngines();
let styles, fixture;
before(async () => {
  styles = designStyles(testDesign());
  fixture = await readFile(new URL('./fixtures/cards.html', import.meta.url), 'utf8');
}, { timeout: 120000 });

async function page(browser, { width = 1440, text = 16 } = {}) {
  const tab = await browser.newPage({ viewport: { width, height: 900 } });
  // The fixture names its pictures, and an origin of its own serves them.
  await tab.route('https://fixture.test/**', (route) => route.request().url().endsWith('.svg')
    ? route.fulfill({ body: PICTURE, contentType: 'image/svg+xml' })
    : route.fulfill({ body: '<!doctype html><title>Fixture</title>', contentType: 'text/html' }));
  await tab.goto('https://fixture.test/');
  await tab.setContent(`<!doctype html><html lang="en" style="font-size: ${text}px"><head><base href="https://fixture.test/"><style>${styles}</style></head><body data-konzilo-surface="page"><div class="kz-page">${fixture}</div></body></html>`, { waitUntil: 'load' });
  return tab;
}

// How many columns a series of n takes where `fit` columns of the minimum width fit: the rule at four, and
// the same choice between three and two where four do not fit.
function columns(n, fit) {
  if (fit === 1) return 1;
  if (n === 2) return 2;
  if (fit === 2) return 2;
  if (n === 1 || n === 3 || [5, 6, 9].includes(n % 12)) return 3;
  if (fit === 4) return 4;
  return n % 6 === 4 ? 2 : 3;
}
const expectedRows = (n, c) => [...Array(Math.floor(n / c)).fill(c), ...(n % c ? [n % c] : [])].join('+');

test('three or four columns, whichever leaves the last row fuller', () => {
  assert.deepEqual(Array.from({ length: 13 }, (_, i) => columns(i + 1, 4)), [3, 2, 3, 4, 3, 3, 4, 4, 3, 4, 4, 4, 4]);
  for (let n = 4; n <= 40; n++) {
    const last = (c) => n % c || c;
    const best = last(3) > last(4) ? 3 : 4;
    assert.equal(columns(n, 4), best, `${n} cards`);
  }
  // Where four do not fit: never three and one, and two only where it leaves the last row fuller than three.
  assert.deepEqual([4, 7, 8, 10, 11, 12, 13].map((n) => columns(n, 3)), [2, 3, 3, 2, 3, 3, 3]);
});

// Each series, its items' rows ("4+4+1"), its own width, its gap and the minimum card width, all in pixels.
const measure = (tab) => tab.evaluate(() => {
  const probe = document.body.appendChild(document.createElement('div'));
  probe.style.inlineSize = '15rem';
  const minimum = probe.getBoundingClientRect().width;
  probe.remove();
  return [...document.querySelectorAll('.kz-cards, .kz-timeline, .kz-reasons')].map((grid) => {
    const counts = new Map();
    const shown = [...grid.children].filter((item) => !item.hidden);
    for (const item of shown) { const top = Math.round(item.getBoundingClientRect().top); counts.set(top, (counts.get(top) ?? 0) + 1); }
    const style = getComputedStyle(grid);
    return { id: grid.closest('section').id, n: shown.length, rows: [...counts.values()].join('+'), width: grid.clientWidth - parseFloat(style.paddingInlineStart) - parseFloat(style.paddingInlineEnd), gap: parseFloat(style.columnGap), minimum, first: shown[0]?.getBoundingClientRect().width };
  });
});

test('every series, of one to thirteen cards, steps and reasons, takes its columns from its number at every width and text size', { timeout: 300000 }, async () => {
  for (const [name, browser] of browsers) for (const text of [16, 24]) for (const width of [1440, 1024, 768, 390]) {
    const tab = await page(browser, { width, text });
    const series = await measure(tab);
    assert.ok(series.filter(({ id }) => id.startsWith('count-')).length === 13, 'the fixture holds thirteen counts');
    for (const { id, n, rows, width: inner, gap, minimum, first } of series) {
      const needs = (c) => c * minimum + (c - 1) * gap;
      // A width within a pixel of a switch may round either way, as the 0.99 in the rule allows.
      if ([4, 3, 2].some((c) => Math.abs(inner - needs(c)) < 1)) continue;
      const fit = inner >= needs(4) ? 4 : inner >= needs(3) ? 3 : inner >= needs(2) ? 2 : 1;
      const c = columns(n, fit);
      assert.equal(rows, expectedRows(n, c), `${id} in ${name} at ${text}px text and ${width}`);
      // Every item, a lone one too, has its column's share.
      const share = (inner - (c - 1) * gap) / c;
      assert.ok(Math.abs(first - share) < 2, `${id}: ${first} against ${share} in ${name} at ${text}px text and ${width}`);
    }
    assert.ok(await tab.evaluate(() => document.scrollingElement.scrollWidth <= innerWidth), `no horizontal scroll in ${name} at ${text}px text and ${width}`);
    await tab.close();
  }
});

test('a filtered series counts only the cards that show', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) {
    const tab = await page(browser);
    const rows = async () => (await measure(tab)).find(({ id }) => id === 'posts-filtered').rows;
    assert.equal(await rows(), '4+3', name);
    await tab.evaluate(() => [...document.querySelectorAll('#posts-1 > .kz-card')].slice(0, 2).forEach((card) => { card.hidden = true; }));
    assert.equal(await rows(), '3+2', `${name}: five show, so three and two`);
    await tab.evaluate(() => [...document.querySelectorAll('#posts-1 > .kz-card')].slice(0, 3).forEach((card) => { card.hidden = true; }));
    assert.equal(await rows(), '4', `${name}: four show, so four`);
    assert.equal(await tab.$eval('#posts-1 > .kz-card[hidden]', (card) => getComputedStyle(card).display), 'none');
    await tab.close();
  }
});

test('featured posts: the latest large over two columns and two rows, the next two beside it, the rest after', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) for (const [width, shape] of [[1440, 'three'], [768, 'two'], [390, 'one']]) {
    const tab = await page(browser, { width });
    const boxes = await tab.$$eval('#posts-featured .kz-featured > .kz-card', (cards) => cards.map((card) => { const box = card.getBoundingClientRect(); return { x: Math.round(box.x), y: Math.round(box.y), w: Math.round(box.width), h: Math.round(box.height), bottom: Math.round(box.bottom) }; }));
    const [first, second, third, fourth] = boxes;
    if (shape === 'three') {
      assert.ok(first.w > 1.9 * second.w, `${name}: the latest is two columns wide`);
      assert.equal(second.x, third.x, `${name}: the next two stand in one column`);
      assert.ok(second.x > first.x + first.w && second.y === first.y && third.bottom === first.bottom, `${name}: beside it, as tall together`);
      assert.ok(fourth.y > first.bottom && fourth.w === second.w, `${name}: the rest after it, as the small ones`);
    } else if (shape === 'two') {
      assert.ok(first.w > 1.9 * second.w && second.y === third.y && second.y > first.bottom, `${name}: the latest across both columns, the next two under it`);
    } else {
      assert.ok(boxes.every((box) => box.x === first.x && box.w === first.w), `${name}: one column`);
    }
    await tab.close();
  }
});

test('a card whose heading\'s link is its only link is a link as a whole; an open card is not', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) {
    const tab = await page(browser);
    const hits = await tab.evaluate(() => [...document.querySelectorAll('#cards-kinds .kz-card')].map((card) => {
      const text = card.querySelector('.kz-card-text').getBoundingClientRect();
      return document.elementFromPoint(text.left + 2, text.top + text.height / 2)?.closest('a')?.className ?? null;
    }));
    assert.deepEqual(hits, ['kz-card-link', null, null], name);
    const link = await tab.$eval('#cards-kinds .kz-card-link', (element) => ({ color: getComputedStyle(element).color, decoration: getComputedStyle(element).textDecorationLine, heading: getComputedStyle(element.parentElement).color }));
    assert.deepEqual([link.color, link.decoration], [link.heading, 'none'], `${name}: body text does not draw the card's link as a link`);
    await tab.close();
  }
});

test('a number or an address alone in its paragraph is drawn as one, and "Call us" stays an ordinary link', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) {
    const tab = await page(browser);
    const [phone, email, call] = await tab.$$eval('#cards-kinds .kz-card-text a', (links) => links.map((link) => ({ size: parseFloat(getComputedStyle(link).fontSize), weight: getComputedStyle(link).fontWeight, numbers: getComputedStyle(link).fontVariantNumeric })));
    assert.ok(phone.size > call.size && email.size > call.size, `${name}: larger than the paragraph's small type`);
    assert.ok(Number(phone.weight) > Number(call.weight), `${name}: heavier than a plain link`);
    assert.equal(phone.numbers, 'tabular-nums', name);
    await tab.close();
  }
});

test('people\'s cards: a square portrait, a name that is no link, and contacts as ordinary links with their icons, each a tab stop', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) for (const width of [1440, 390]) {
    const tab = await page(browser, { width });
    const cards = await tab.$$eval('#people .kz-card', (all) => all.map((card) => {
      const picture = card.querySelector('.kz-card-picture')?.getBoundingClientRect();
      const list = card.querySelector('.kz-card-contacts');
      return {
        square: picture ? Math.abs(picture.width - picture.height) < 1 && Math.abs(picture.width - card.getBoundingClientRect().width) < 1 : null,
        heading: !!card.querySelector('.kz-card-heading a'),
        list: list && { padding: getComputedStyle(list).paddingInlineStart, marker: getComputedStyle(list).listStyleType, muted: getComputedStyle(list).color === getComputedStyle(card.querySelector('.kz-card-text')).color },
        links: [...card.querySelectorAll('.kz-card-contacts a')].map((link) => {
          const icon = link.querySelector('svg.kz-icon').getBoundingClientRect();
          const words = document.createRange();
          words.selectNodeContents(link);
          words.setStartAfter(link.querySelector('svg'));
          return { color: getComputedStyle(link).color, gap: words.getBoundingClientRect().left - icon.right, em: parseFloat(getComputedStyle(link).fontSize) / 2 };
        }),
      };
    }));
    const where = `${name} at ${width}`;
    assert.deepEqual(cards.map(({ square }) => square), [true, true, null], `${where}: each portrait a square as wide as its card`);
    assert.ok(cards.every(({ heading }) => !heading), `${where}: no name is a link`);
    for (const { list } of cards.slice(0, 2)) assert.deepEqual(list, { padding: '0px', marker: 'none', muted: true }, `${where}: the contacts a list without bullets`);
    const link = await tab.evaluate(() => getComputedStyle(document.body).getPropertyValue('--kz-link').trim());
    for (const one of cards.flatMap(({ links }) => links)) {
      assert.ok(Math.abs(one.gap - one.em) < 1, `${where}: the icon 0.5em before the words, ${one.gap} against ${one.em}`);
      assert.equal(one.color, await tab.evaluate((value) => { const probe = document.body.appendChild(document.createElement('i')); probe.style.color = value; const color = getComputedStyle(probe).color; probe.remove(); return color; }, link), `${where}: in link`);
    }
    // Tab steps through each contact in turn, and through no name and no card.
    await tab.evaluate(() => { const intro = document.querySelector('#people p'); intro.tabIndex = -1; intro.focus(); });
    const stops = [];
    for (let i = 0; i < 3; i++) {
      await tab.keyboard.press(name === 'webkit' ? 'Alt+Tab' : 'Tab');
      stops.push(await tab.evaluate(() => document.activeElement.getAttribute('href')));
    }
    assert.deepEqual(stops, ['mailto:anna@example.com', 'tel:+442079460000', 'mailto:erik@example.com'], where);
    await tab.close();
  }
});

test('the picture fills a card behind its text, under the picture Surface\'s checked scrim; a card without one is ordinary', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) for (const width of [1440, 390]) {
    const tab = await page(browser, { width });
    const cards = await tab.$$eval('#behind .kz-card', (all) => all.map((card) => {
      const box = card.getBoundingClientRect();
      const picture = card.querySelector('.kz-card-picture')?.getBoundingClientRect();
      const scrim = getComputedStyle(card, '::after');
      const words = [...card.querySelectorAll('h3, p')].map((element) => element.getBoundingClientRect());
      return {
        covered: !!picture && picture.width >= box.width - 8 && picture.height >= box.height - 8,
        scrim: scrim.content !== 'none' && getComputedStyle(card).getPropertyValue('--kz-scrim').trim() !== '' && !/rgba\(0, 0, 0, 0\)|transparent/.test(scrim.backgroundColor),
        inside: words.every((word) => word.top >= box.top && word.bottom <= box.bottom),
      };
    }));
    assert.deepEqual(cards.map(({ covered, scrim, inside }) => [covered, scrim, inside]), [[true, true, true], [true, true, true], [true, true, true], [false, false, true]], `${name} at ${width}`);
    await tab.close();
  }
});

test('a symbol keeps its proportions in a box the same on every card for its place', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) {
    const tab = await page(browser);
    for (const place of ['item', 'heading']) {
      const boxes = await tab.$$eval(`#symbol-${place} .kz-card-symbol`, (symbols) => symbols.map((symbol) => { const box = symbol.getBoundingClientRect(); return `${Math.round(box.width)}x${Math.round(box.height)}`; }));
      assert.equal(new Set(boxes).size, 1, `${name}, ${place}: ${boxes}`);
      const fits = await tab.$$eval(`#symbol-${place} .kz-card-symbol > *`, (images) => images.map((image) => getComputedStyle(image).objectFit));
      assert.deepEqual([...new Set(fits)], ['contain'], `${name}, ${place}`);
    }
    await tab.close();
  }
});

test('marks and numbers: a check or a cross before each heading, and steps numbered as written', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) {
    const tab = await page(browser);
    const marks = await tab.evaluate(() => ['#reasons-check .kz-reason-heading', '#reasons-cross .kz-reason-heading', '#cards-signed .kz-card-heading'].map((selector) => {
      const heading = document.querySelector(selector);
      const mark = getComputedStyle(heading, '::before');
      const probe = heading.appendChild(document.createElement('i'));
      probe.style.color = 'var(--kz-accent)';
      const accent = getComputedStyle(probe).color;
      probe.style.color = 'var(--kz-text-muted)';
      const muted = getComputedStyle(probe).color;
      probe.remove();
      return { shown: parseFloat(mark.width) > 0 && mark.clipPath !== 'none', colour: mark.backgroundColor === accent ? 'accent' : mark.backgroundColor === muted ? 'muted' : mark.backgroundColor };
    }));
    assert.deepEqual(marks, [{ shown: true, colour: 'accent' }, { shown: true, colour: 'muted' }, { shown: true, colour: 'accent' }], name);
    // The mark hangs: a reason's heading and its text share one edge.
    const edges = await tab.$eval('#reasons-check .kz-reason', (reason) => {
      const range = document.createRange();
      range.selectNodeContents(reason.querySelector('h3'));
      return [Math.round(range.getClientRects()[0].left), Math.round(reason.querySelector('p').getBoundingClientRect().left)];
    });
    assert.ok(Math.abs(edges[0] - edges[1]) <= 1, `${name}: ${edges}`);
    const numbers = await tab.evaluate(() => ['steps-decimal', 'steps-latin', 'steps-roman', 'steps-double'].map((id) => getComputedStyle(document.querySelector(`#${id} .kz-timeline-item`), '::before').content.replace(/(^|\s)""(?=\s|$)/g, '').trim()));
    for (const [content, style, before, after] of [[numbers[0], 'kz-decimal', '', ''], [numbers[1], 'kz-upper-latin', '', '.'], [numbers[2], 'kz-lower-roman', '(', ')'], [numbers[3], 'kz-double-latin', '', '']]) {
      assert.match(content, new RegExp(`counter\\(kz-timeline, ${style}\\)`), `${name}: ${content}`);
      assert.ok(content.startsWith(before ? `"${before}"` : 'counter') && content.endsWith(after ? `"${after}"` : ')'), `${name}: ${content}`);
    }
    await tab.close();
  }
});

test('a timeline marked by its headings: each heading stands as its step\'s mark, on the mark\'s plate, with the line beside it and the step under it', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) for (const width of [1440, 390]) {
    const tab = await page(browser, { width });
    const read = await tab.evaluate(() => {
      const round = (box) => ({ left: Math.round(box.left), right: Math.round(box.right), top: Math.round(box.top), bottom: Math.round(box.bottom) });
      const numbered = document.querySelector('#steps-decimal .kz-timeline-item');
      const plate = getComputedStyle(numbered, '::before');
      return [...document.querySelectorAll('#steps-years .kz-timeline-item')].map((item) => {
        const heading = item.querySelector('.kz-timeline-heading');
        const look = getComputedStyle(heading);
        const box = heading.getBoundingClientRect();
        const text = item.querySelector('p').getBoundingClientRect();
        const line = getComputedStyle(item, '::after');
        return {
          number: getComputedStyle(item, '::before').content,
          plate: look.backgroundColor === plate.backgroundColor && look.color === plate.color && look.borderRadius === plate.borderRadius,
          font: look.fontSize === plate.fontSize && look.fontFamily === plate.fontFamily && look.fontWeight === plate.fontWeight,
          // The mark is as wide as its words, at the item's start, and the step's words start under it.
          start: Math.abs(box.left - item.getBoundingClientRect().left) <= 1 && Math.abs(text.left - box.left) <= 1,
          under: text.top >= box.bottom,
          narrow: box.width < item.getBoundingClientRect().width,
          line: line.content === '""' && line.borderBlockStartStyle === 'solid',
          heading: round(box),
        };
      });
    });
    for (const [at, one] of read.entries()) {
      const { heading, ...rest } = one;
      assert.deepEqual(rest, { number: 'none', plate: true, font: true, start: true, under: true, narrow: true, line: true }, `${name} at ${width}, step ${at + 1}`);
    }
    assert.ok(await tab.evaluate(() => document.scrollingElement.scrollWidth <= innerWidth), `no horizontal scroll in ${name} at ${width}`);
    await tab.close();
  }
});

test('a lone main action after cards that lead on shows more of them, as after any series', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) {
    const tab = await page(browser);
    const read = await tab.$eval('#navigation-more .kz-action', (link) => ({ background: getComputedStyle(link).backgroundColor, arrow: getComputedStyle(link, '::after').content }));
    assert.deepEqual(read, { background: 'rgba(0, 0, 0, 0)', arrow: '""' }, name);
    await tab.close();
  }
});

test('a filtered list in rows: pills OR on a row and AND between rows, and a search row that sends the rows with it', { timeout: 120000 }, async () => {
  // The rows: the category, the topics and search, each a row of its own.
  for (const [name, browser] of browsers) for (const width of [1440, 390]) {
    const tab = await page(browser, { width });
    const shown = () => tab.$$eval('#posts-2 > .kz-card', (cards) => cards.map((card, i) => card.getClientRects().length ? i + 1 : 0).filter(Boolean));
    assert.deepEqual(await shown(), [1, 2, 3, 4, 5], name);
    await tab.check('#posts-rows input[value="guides"]');
    assert.deepEqual(await shown(), [1, 3, 5], `${name}: guides`);
    await tab.check('#posts-rows input[value="planning"]');
    assert.deepEqual(await shown(), [1, 5], `${name}: guides, and planning`);
    await tab.check('#posts-rows input[value="costs"]');
    assert.deepEqual(await shown(), [1, 5], `${name}: guides, and planning or costs`);
    await tab.check('#posts-rows input[value="news"]');
    assert.deepEqual(await shown(), [1, 2, 4, 5], `${name}: guides or news, and planning or costs`);
    // The search row: the field and the button that sends the form side by side, as high as each other.
    const row = await tab.$eval('#posts-rows .kz-visitor-filter-panel', (panel) => {
      const box = (selector) => panel.querySelector(selector).getBoundingClientRect();
      const [field, button] = [box('.kz-field-control'), box('.kz-visitor-filter-submit')];
      return { beside: button.left >= field.right, top: Math.round(field.top - button.top), height: Math.round(field.height - button.height), shown: button.height > 0 };
    });
    assert.deepEqual(row, { beside: true, top: 0, height: 0, shown: true }, `${name} at ${width}: the field and its button side by side`);
    // A search sends the query with every checked pill and what the list settles.
    await tab.fill('#posts-2-search', 'soil');
    const [request] = await Promise.all([tab.waitForRequest('https://fixture.test/search/**'), tab.click('#posts-rows .kz-visitor-filter-submit')]);
    const query = new URL(request.url()).searchParams;
    assert.deepEqual([query.get('q'), query.get('type'), query.getAll('category'), query.getAll('topics')], ['soil', 'article', ['guides', 'news'], ['planning', 'costs']], name);
    await tab.close();
  }
});

test('a filtered post list filters by CSS alone: no "Show", pills that widen the result, and a count that steps aside', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) {
    const tab = await page(browser);
    const shown = () => tab.$$eval('#posts-1 > .kz-card', (cards) => cards.map((card, i) => card.getClientRects().length ? i + 1 : 0).filter(Boolean));
    const visible = (selector) => tab.$eval(selector, (element) => element.getClientRects().length > 0);
    assert.equal(await tab.evaluate(() => document.scripts.length), 0, name);
    assert.equal(await visible('#posts-filtered .kz-visitor-filter-submit'), false, `${name}: pills alone need no "Show"`);
    assert.deepEqual(await shown(), [1, 2, 3, 4, 5, 6, 7], name);
    await tab.check('#posts-filtered input[value="tools"]');
    assert.deepEqual(await shown(), [3, 5], `${name}: tools`);
    await tab.check('#posts-filtered input[value="people"]');
    assert.deepEqual(await shown(), [3, 4, 5, 6], `${name}: tools or people`);
    assert.equal(await visible('#posts-filtered .kz-visitor-filter-count'), false, `${name}: "Showing 7 articles" is no longer true`);
    await tab.uncheck('#posts-filtered input[value="tools"]');
    await tab.uncheck('#posts-filtered input[value="people"]');
    assert.deepEqual(await shown(), [1, 2, 3, 4, 5, 6, 7], name);
    assert.ok(await visible('#posts-filtered .kz-visitor-filter-count'), name);
    await tab.close();
  }
});
