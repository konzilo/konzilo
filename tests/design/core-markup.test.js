// What Konzilo writes on every site, a consent's banner and dialog, forms, embeds, the search, galleries and lightboxes,
// measured as the browser draws them: fixtures/built-page.html, fragments of a built site with made-up content, in the
// default design's stylesheet and the core's own for a lightbox.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { designStyles } from '../../src/design/draw.js';
import { footerFromDesign } from '../../src/design/frame/footer.js';
import { footerHtml } from '../../src/design/frame/footer-html.js';
import { testDesign } from '../lib/design.js';
import { openBrowser } from './lib/engines.js';
import { contrast } from './lib/ink.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const fixture = read('fixtures/built-page.html');
// The build may put the two in either order.
const SHEETS = [designStyles(testDesign()), read('../../src/astro/modal.css')];

const rgb = (text) => text.match(/[\d.]+/g).map(Number);
// sRGB colour over another, for words on a see-through overlay.
const over = ([r, g, b, a = 1], [under0, under1, under2]) => [r * a + under0 * (1 - a), g * a + under1 * (1 - a), b * a + under2 * (1 - a)];

const ORIGIN = 'http://drawn.test';
async function pageFor(browser, { mode = 'light', sheets = SHEETS, body = fixture, viewport = { width: 1280, height: 800 }, hash = '', javaScriptEnabled = true } = {}) {
  const context = await browser.newContext({ viewport, javaScriptEnabled });
  const document = `<!doctype html><html lang="en" data-konzilo-mode="${mode}"><head><meta charset="utf-8"><title>What the core writes</title><style>${sheets.join('\n')}</style></head><body data-konzilo-surface="page">${body}</body></html>`;
  await context.route(`${ORIGIN}/**`, (route) => (new URL(route.request().url()).pathname === '/' ? route.fulfill({ contentType: 'text/html', body: document }) : route.fulfill({ status: 404 })));
  const page = await context.newPage();
  await page.goto(`${ORIGIN}/${hash}`);
  return page;
}
const close = (page) => page.context().close();

// What the core's scripts do to what the build wrote: the consent's, the cookie declaration's and the forms'.
const showConsent = (page) => page.evaluate(() => {
  document.querySelector('.kz-consent-banner').hidden = false;
  for (const button of document.querySelectorAll('button[data-konzilo-consent-action][hidden]')) button.hidden = false;
});
const showDeclaration = (page) => page.evaluate(() => {
  const root = document.querySelector('.kz-declaration');
  root.querySelector('.kz-declaration-no-script').hidden = true;
  root.querySelector('.kz-declaration-choice').hidden = false;
  root.querySelector('[data-konzilo-declaration-id]').textContent = '00000000-0000-4000-8000-000000000000';
  root.querySelector('[data-konzilo-declaration-time]').textContent = '5 November 2026';
});
const markInvalid = (page) => page.evaluate(() => {
  const form = document.getElementById('konzilo-form-contact');
  document.getElementById('konzilo-form-contact-invalid').hidden = false;
  for (const name of ['name', 'email', 'terms']) {
    document.getElementById(`konzilo-form-contact-${name}`).setAttribute('aria-invalid', 'true');
    const problem = document.getElementById(`konzilo-form-contact-${name}-problem`);
    problem.textContent = 'Fill in this field.';
    problem.hidden = false;
  }
  const group = document.getElementById('konzilo-form-contact-time');
  group.setAttribute('aria-invalid', 'true');
  const problem = document.getElementById('konzilo-form-contact-time-problem');
  problem.textContent = 'Choose an option.';
  problem.hidden = false;
  return form.id;
});

for (const name of ['firefox', 'chromium']) {
  test.describe(name, () => {
    let browser;
    before(async () => { browser = await openBrowser(name); });
    after(() => browser.close());

    test('a gallery takes its columns from its number of pictures, as a series of cards does, its caption not counted', async () => {
      const figure = '<figure><button class="kz-lightbox-open" type="button"><img alt="A field" width="1600" height="1000" src="data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'1600\' height=\'1000\'/%3E"></button></figure>';
      const gallery = (n) => `<figure class="kz-gallery" data-n="${n}">${figure.repeat(n)}<figcaption>Pictures</figcaption></figure>`;
      for (const width of [72, 44, 34, 20]) {
        const body = `<div class="kz-body-text" style="inline-size: ${width}rem">${Array.from({ length: 13 }, (_, i) => gallery(i + 1)).join('')}</div>`;
        const page = await pageFor(browser, { body, viewport: { width: 1280, height: 800 } });
        const found = await page.evaluate(() => {
          const probe = document.body.appendChild(document.createElement('div'));
          probe.style.inlineSize = '12rem';
          const minimum = probe.getBoundingClientRect().width;
          return [...document.querySelectorAll('.kz-gallery')].map((grid) => {
            const counts = new Map();
            for (const item of grid.querySelectorAll(':scope > figure')) { const top = Math.round(item.getBoundingClientRect().top); counts.set(top, (counts.get(top) ?? 0) + 1); }
            const caption = grid.querySelector(':scope > figcaption').getBoundingClientRect();
            return { n: Number(grid.dataset.n), rows: [...counts.values()].join('+'), width: grid.clientWidth, gap: Number.parseFloat(getComputedStyle(grid).columnGap), minimum, captionWidth: caption.width };
          });
        });
        for (const { n, rows, width: inner, gap, minimum, captionWidth } of found) {
          const needs = (c) => c * minimum + (c - 1) * gap;
          if ([4, 3, 2].some((c) => Math.abs(inner - needs(c)) < 1)) continue;
          const fit = inner >= needs(4) ? 4 : inner >= needs(3) ? 3 : inner >= needs(2) ? 2 : 1;
          const c = fit === 1 ? 1 : n === 2 || fit === 2 ? 2 : n === 1 || n === 3 || [5, 6, 9].includes(n % 12) ? 3 : fit === 4 ? 4 : n % 6 === 4 ? 2 : 3;
          const expected = [...Array(Math.floor(n / c)).fill(c), ...(n % c ? [n % c] : [])].join('+');
          assert.equal(rows, expected, `${n} pictures in ${width}rem`);
          assert.ok(Math.abs(captionWidth - inner) < 1, 'the caption spans the gallery');
        }
        await close(page);
      }
    });

    test('the pager stands a column gap under the cards of a post list, as a section\'s body spaces its parts', async () => {
      const pager = fixture.match(/<nav class="kz-pager".*?<\/nav>/s)[0];
      const cards = '<ul class="kz-card-grid kz-cards">' + '<li><article class="kz-card" data-konzilo-surface="raised"><h3 class="kz-card-heading">A post</h3></article></li>'.repeat(3) + '</ul>';
      const body = `<section class="kz-band kz-section"><div class="kz-band-content"><div class="kz-section-body kz-body-text"><div class="kz-post-list" id="inside">${cards}${pager}</div><div class="kz-post-list" id="after">${cards}</div>${pager}<p id="next">After.</p></div></div></section>`;
      const page = await pageFor(browser, { body });
      const found = await page.evaluate(() => {
        const probe = document.querySelector('.kz-section-body').appendChild(document.createElement('div'));
        probe.style.inlineSize = 'var(--kz-space-column-gap)';
        const column = probe.getBoundingClientRect().width;
        probe.remove();
        const box = (selector) => document.querySelector(selector).getBoundingClientRect();
        return {
          column,
          inside: box('#inside > .kz-pager').top - box('#inside > .kz-cards').bottom,
          end: box('#inside').bottom - box('#inside > .kz-pager').bottom,
          after: box('#after + .kz-pager').top - box('#after').bottom,
        };
      });
      assert.ok(Math.abs(found.inside - found.column) < 1, `${found.inside} under the cards, against a column gap of ${found.column}`);
      assert.ok(Math.abs(found.end) < 1, 'the list ends with its pager');
      assert.ok(Math.abs(found.after - found.column) < 1, `${found.after} after the list`);
      await close(page);
    });

    for (const surface of ['page', 'brand']) {
      test(`a link in a field's label or a group's legend looks as a link in body text, in body text and outside it, on ${surface}`, async () => {
        const form = fixture.match(/<form class="kz-form" id="konzilo-form-contact".*?<\/form>/s)[0].replaceAll('konzilo-form-contact', 'konzilo-form-alone');
        const body = `<div data-konzilo-surface="${surface}"><div class="kz-body-text">${fixture}<p><a href="#probe" id="probe">a link</a></p></div>${form}</div>`;
        const page = await pageFor(browser, { body });
        const look = (selector) => page.$eval(selector, (link) => { const style = getComputedStyle(link); return [style.color, style.textDecorationLine, style.textDecorationThickness, style.textUnderlineOffset].join(' '); });
        const probe = await look('#probe');
        const links = ['#konzilo-form-contact-terms + label a', '#konzilo-form-contact-topics legend a', '#konzilo-form-alone-terms + label a', '#konzilo-form-alone-topics legend a'];
        for (const selector of links) assert.equal(await look(selector), probe, selector);
        await page.hover('#probe');
        const hovered = await page.$eval('#probe', (link) => getComputedStyle(link).textDecorationThickness);
        for (const selector of links) {
          await page.hover(selector);
          assert.equal(await page.$eval(selector, (link) => getComputedStyle(link).textDecorationThickness), hovered, `${selector} under the pointer`);
        }
        await close(page);
      });
    }

    for (const mode of ['light', 'dark']) {
      test(`the button that opens a lightbox takes the design's focus ring, as every other control does, ${mode}`, async () => {
        const page = await pageFor(browser, { mode });
        const found = await page.evaluate(() => {
          const button = document.querySelector('figure > button.kz-lightbox-open');
          // The design's focus colour where the button stands, as a link focused beside it shows it.
          const probe = button.parentElement.insertAdjacentElement('afterend', document.createElement('a'));
          probe.href = '#probe';
          probe.textContent = 'a link';
          button.focus();
          const style = getComputedStyle(button);
          const ring = { visible: button.matches(':focus-visible'), color: style.outlineColor, style: style.outlineStyle };
          probe.focus();
          return { ring, focus: getComputedStyle(probe).outlineColor };
        });
        assert.equal(found.ring.visible, true);
        assert.equal(found.ring.style, 'solid');
        assert.equal(found.ring.color, found.focus, 'the ring is the design\'s focus colour, not the text\'s');
      });

      test(`a lightbox keeps its own margins and sizes inside body text, and its words stay readable, ${mode}`, async () => {
        const page = await pageFor(browser, { mode });
        const measured = await page.evaluate(() => {
          const single = document.getElementById('konzilo-modal-1');
          const gallery = document.querySelector('.kz-gallery + dialog');
          const closed = getComputedStyle(gallery).display;
          const inFigure = single.previousElementSibling.matches('figure') && single.previousElementSibling.querySelector(':scope > button.kz-lightbox-open > img') !== null;
          single.showModal();
          // A link cannot be written in a caption, and a site's own markup might still hold one.
          single.querySelector('figcaption').insertAdjacentHTML('beforeend', ' <a href="#source">a link</a>');
          const style = (selector, dialog = single) => getComputedStyle(dialog.querySelector(selector));
          const box = (selector, dialog = single) => dialog.querySelector(selector).getBoundingClientRect();
          const margins = (selector, dialog = single) => { const s = style(selector, dialog); return [s.marginBlockStart, s.marginBlockEnd, s.marginInlineStart, s.marginInlineEnd]; };
          const root = getComputedStyle(document.documentElement);
          const one = {
            ul: { margins: margins('ul'), padding: style('ul').paddingInlineStart, list: style('ul').listStyleType },
            li: margins('li'),
            figure: margins('li > figure'),
            caption: { margins: margins('figcaption'), color: style('figcaption').color, align: style('figcaption').textAlign },
            link: style('figcaption a').color,
            code: { color: style('figcaption code').color, background: style('figcaption code').backgroundColor },
            strong: style('figcaption strong').color,
            image: { radius: style('img').borderTopLeftRadius, width: box('img').width, height: box('img').height },
            close: { width: box('.kz-modal-close').width, height: box('.kz-modal-close').height, color: style('.kz-modal-close').color, background: style('.kz-modal-close').backgroundColor },
            svg: { width: box('.kz-modal-close svg').width, height: box('.kz-modal-close svg').height },
            backdrop: getComputedStyle(single, '::backdrop').backgroundColor,
          };
          single.close();
          gallery.showModal();
          const many = {
            images: [...gallery.querySelectorAll('img')].map((image) => { const r = image.getBoundingClientRect(); return { radius: getComputedStyle(image).borderTopLeftRadius, aspect: getComputedStyle(image).aspectRatio, width: r.width, height: r.height }; }),
            place: { margins: margins('.kz-lightbox-place', gallery), color: style('.kz-lightbox-place', gallery).color },
            step: { width: box('.kz-lightbox-next', gallery).width, previous: style('.kz-lightbox-previous', gallery).visibility },
          };
          return { closed, inFigure, view: { width: innerWidth, height: innerHeight }, one, many, overlay: root.getPropertyValue('--kz-lightbox-overlay'), control: root.getPropertyValue('--kz-lightbox-control') };
        });
        assert.equal(measured.closed, 'none');
        assert.ok(measured.inFigure, 'the core writes an image in a button in its figure, and its dialog after that');
        const { one, many } = measured;
        assert.deepEqual(one.ul.margins, ['0px', '0px', '0px', '0px']);
        assert.equal(one.ul.padding, '0px');
        assert.equal(one.ul.list, 'none');
        assert.deepEqual(one.li, ['0px', '0px', '0px', '0px']);
        assert.deepEqual(one.figure, ['0px', '0px', '0px', '0px']);
        assert.equal(one.caption.margins[1], '0px');
        assert.equal(one.caption.align, 'center');
        assert.equal(many.place.margins[1], '0px');
        for (const color of [one.caption.color, one.link, one.code.color, one.strong, many.place.color]) assert.deepEqual(rgb(color).slice(0, 3), [255, 255, 255], 'words on the overlay, a link\'s and code\'s too, take its colour');
        assert.equal(rgb(one.code.background).at(-1), 0);
        for (const image of [one.image, ...many.images]) {
          assert.equal(image.radius, '0px');
          assert.ok(image.width <= measured.view.width && image.height <= measured.view.height);
          assert.ok(image.width > 0 && image.height > 0);
        }
        for (const image of many.images) assert.match(image.aspect, /^auto/, 'a gallery\'s crop on the page does not reach the image here');
        assert.deepEqual([one.close.width, one.close.height], [48, 48]);
        assert.deepEqual([one.svg.width, one.svg.height], [24, 24]);
        assert.equal(many.step.width, 48);
        // Readable on the overlay, at its lightest: over a white page.
        assert.deepEqual(rgb(one.backdrop), rgb(measured.overlay), 'the backdrop reads the root\'s overlay');
        const overlay = over(rgb(measured.overlay), [255, 255, 255]);
        assert.ok(Math.max(...overlay) < 40, 'a near-black overlay in both modes');
        assert.ok(contrast(rgb(one.caption.color), overlay) >= 7);
        assert.ok(contrast(rgb(one.close.color), rgb(one.close.background)) >= 7);
        await close(page);
      });

      test(`text on what the core writes passes its contrast, ${mode}`, async () => {
        const page = await pageFor(browser, { mode });
        await showConsent(page);
        await showDeclaration(page);
        await markInvalid(page);
        const found = await page.evaluate(() => {
          document.querySelector('.kz-consent-dialog').showModal();
          document.querySelectorAll('.kz-consent-services').forEach((details) => { details.open = true; });
          const solid = (element) => {
            for (let at = element; at; at = at.parentElement) {
              const channels = getComputedStyle(at).backgroundColor.match(/[\d.]+/g).map(Number);
              if (channels.length === 3 || channels[3] === 1) return getComputedStyle(at).backgroundColor;
            }
            return 'rgb(255, 255, 255)';
          };
          const selectors = ['.kz-consent-banner .kz-consent-title', '.kz-consent-text', '.kz-consent-banner a', '.kz-consent-banner .kz-consent-choice', '.kz-consent-banner .kz-consent-secondary', '.kz-consent-close', '.kz-consent-introduction', '.kz-consent-category-name', '.kz-consent-count', '.kz-consent-always', '.kz-consent-description', '.kz-consent-services summary', '.kz-consent-facts dt', '.kz-consent-facts a', '[data-fixture="asking"] .kz-embed-question', '[data-fixture="asking"] .kz-embed-storage', '[data-fixture="asking"] .kz-embed-storage a', '[data-fixture="asking"] .kz-embed-allow', '[data-fixture="asking"] > a', '.kz-embed-no-script', '.kz-form-field label', '.kz-form-required', '.kz-form-help', '.kz-form-problem:not([hidden])', '.kz-form input[type="text"]', '.kz-form select', '.kz-form-invalid', '.kz-form-preview', '.kz-form-send', '.kz-form-send:disabled', '.kz-pager a:not([aria-current])', '.kz-pager a[aria-current]', '.kz-pager-gap', '.kz-declaration-revised', '.kz-declaration dt', '.kz-search-status', '.kz-search-about', '.kz-search-snippet mark', '.kz-search form button', '.kz-search-result > a', '.kz-body-text figure:not(.kz-gallery, .kz-embed) > figcaption', 'blockquote cite', '.kz-body-text pre code', '[data-footnotes] li'];
          return selectors.map((selector) => {
            const element = document.querySelector(selector);
            return element ? { selector, color: getComputedStyle(element).color, background: solid(element) } : { selector, missing: true };
          });
        });
        for (const { selector, color, background, missing } of found) {
          assert.ok(!missing, `the fixture has no ${selector}`);
          const value = contrast(rgb(color), rgb(background));
          assert.ok(value >= 4.5, `${selector}: ${color} on ${background} is ${value.toFixed(2)}:1`);
        }
        await close(page);
      });
    }

    test('each state holds: what is hidden stays hidden, an outcome shows by its fragment, the trap is out of sight, a panel loses its padding once it holds its player', async () => {
      const page = await pageFor(browser, { hash: '#konzilo-form-contact-refused' });
      const states = await page.evaluate(() => {
        const display = (selector) => getComputedStyle(document.querySelector(selector)).display;
        const trap = document.querySelector('.kz-form-trap').getBoundingClientRect();
        const asking = document.querySelector('[data-fixture="asking"]');
        const loaded = document.querySelector('[data-fixture="loaded"]');
        const fields = document.querySelector('#konzilo-form-contact .kz-form-fields');
        fields.hidden = true;
        const sentFields = getComputedStyle(fields).display;
        fields.hidden = false;
        return {
          banner: display('.kz-consent-banner'),
          dialog: display('.kz-consent-dialog'),
          problem: display('.kz-form-problem[hidden]'),
          outcome: display('#konzilo-form-contact-sent'),
          targeted: display('#konzilo-form-contact-refused'),
          fields: sentFields,
          withdraw: display('.kz-declaration [data-konzilo-consent-action="withdraw"]'),
          choice: display('.kz-declaration-choice'),
          none: display('.kz-declaration-none'),
          pages: display('[data-fixture="static"] .kz-search-pages'),
          trap: { width: trap.width, height: trap.height },
          template: display('[data-fixture="asking"] > template'),
          asking: { padding: getComputedStyle(asking).paddingBlockStart, height: asking.getBoundingClientRect().height },
          loaded: { padding: getComputedStyle(loaded).paddingBlockStart, background: getComputedStyle(loaded).backgroundColor, player: loaded.querySelector('iframe').getBoundingClientRect().height, width: loaded.getBoundingClientRect().width },
          noScript: getComputedStyle(document.querySelector('.kz-embed-no-script')).animationName,
          current: getComputedStyle(document.querySelector('.kz-pager a[aria-current]')).backgroundColor,
          gap: getComputedStyle(document.querySelector('.kz-pager-gap')).minInlineSize,
          sendDisabled: getComputedStyle(document.querySelector('#konzilo-form-preview .kz-form-send')).cursor,
        };
      });
      for (const key of ['banner', 'dialog', 'problem', 'outcome', 'fields', 'withdraw', 'choice', 'none', 'pages', 'template']) assert.equal(states[key], 'none', key);
      assert.equal(states.targeted, 'block');
      assert.ok(states.trap.width <= 1 && states.trap.height <= 1);
      assert.notEqual(states.asking.padding, '0px');
      assert.ok(states.asking.height >= 14 * 16);
      assert.equal(states.loaded.padding, '0px');
      assert.equal(rgb(states.loaded.background).at(-1), 0);
      assert.ok(Math.abs(states.loaded.player - (states.loaded.width * 9) / 16) < 2, 'the player has the panel to itself');
      assert.equal(states.noScript, 'kz-embed-late');
      assert.notEqual(rgb(states.current).at(-1), 0, 'the current page has its fill');
      assert.equal(states.gap, '44px');
      assert.equal(states.sendDisabled, 'default');
      await close(page);
    });

    test('words outside a script show where it has not run, and a search message there is in its colour', async () => {
      const page = await pageFor(browser, { javaScriptEnabled: false });
      const shown = await page.evaluate(() => {
        const message = document.querySelector('[data-fixture="static"] .kz-search-message');
        const noScript = document.querySelector('.kz-declaration-no-script');
        return { message: message && getComputedStyle(message).display, noScript: getComputedStyle(noScript).display, buttons: getComputedStyle(document.querySelector('.kz-declaration [data-konzilo-consent-action]')).display };
      });
      assert.equal(shown.message, 'block');
      assert.equal(shown.noScript, 'block');
      assert.equal(shown.buttons, 'none');
      await close(page);
    });

    test('secondary buttons are outlined and every target is one a finger can find, in whatever order the stylesheets come', async () => {
      for (const sheets of [SHEETS, SHEETS.toReversed()]) {
        const page = await pageFor(browser, { sheets });
        await showConsent(page);
        const found = await page.evaluate(() => {
          document.querySelector('.kz-consent-dialog').showModal();
          const size = (selector) => [...document.querySelectorAll(selector)].filter((element) => element.getClientRects().length).map((element) => ({ selector, height: element.getBoundingClientRect().height }));
          return {
            targets: ['.kz-consent-choice', '.kz-consent-secondary', '.kz-consent-close', '.kz-consent-switch', '.kz-consent-services summary', '.kz-form input[type="text"]', '.kz-form select', '.kz-form-choice', '.kz-form-send', '.kz-embed-allow', '.kz-pager a', '.kz-search form button', '.kz-search-box button'].flatMap(size),
            secondary: getComputedStyle(document.querySelector('.kz-consent-banner .kz-consent-secondary')).backgroundColor,
            choice: getComputedStyle(document.querySelector('.kz-consent-banner .kz-consent-choice')).backgroundColor,
            track: getComputedStyle(document.querySelector('.kz-consent-switch:not(:checked)'), '::before').backgroundColor,
            on: getComputedStyle(document.querySelector('.kz-consent-switch:checked'), '::before').backgroundColor,
          };
        });
        for (const { selector, height } of found.targets) assert.ok(height >= 44, `${selector} is ${height}`);
        assert.equal(rgb(found.secondary).at(-1), 0);
        assert.notEqual(found.choice, found.secondary);
        assert.notEqual(found.track, found.on);
        await close(page);
      }
    });

    test('in body text what the core writes keeps its own look, whichever stylesheet came last', async () => {
      for (const sheets of [SHEETS, SHEETS.toReversed()]) {
        const page = await pageFor(browser, { sheets });
        const found = await page.evaluate(() => {
          const style = (selector) => getComputedStyle(document.querySelector(selector));
          return {
            pager: { color: style('.kz-pager a:not([aria-current])').color, line: style('.kz-pager a:not([aria-current])').textDecorationLine, item: style('.kz-pager li').marginBlockStart, list: style('.kz-pager ul').paddingInlineStart },
            results: { padding: style('.kz-search-results').paddingInlineStart, item: style('.kz-search-result').marginBlockStart, line: style('.kz-search-result > a').textDecorationLine },
            text: getComputedStyle(document.querySelector('.kz-body-text')).color,
            help: style('.kz-form-help').marginBlockEnd,
          };
        });
        assert.equal(found.pager.color, found.text);
        assert.equal(found.pager.line, 'none');
        assert.equal(found.pager.item, '0px');
        assert.equal(found.pager.list, '0px');
        assert.equal(found.results.padding, '0px');
        assert.equal(found.results.item, '0px');
        assert.equal(found.results.line, 'none');
        assert.equal(found.help, '0px');
        await close(page);
      }
    });

    for (const [size, viewport] of Object.entries({ wide: { width: 1280, height: 800 }, phone: { width: 390, height: 780 } })) {
      test(`nothing runs off the page, and a term never squeezes what it says, ${size}`, async () => {
        const page = await pageFor(browser, { viewport });
        await showDeclaration(page);
        const found = await page.evaluate(() => {
          const term = document.querySelector('.kz-declaration-service dt').getBoundingClientRect();
          const said = document.querySelector('.kz-declaration-service dd').getBoundingClientRect();
          return { over: document.documentElement.scrollWidth - document.documentElement.clientWidth, term: term.width, said: said.width, columns: getComputedStyle(document.querySelector('.kz-declaration-service dl')).gridTemplateColumns.split(' ').length };
        });
        assert.equal(found.over, 0);
        assert.equal(found.columns, size === 'phone' ? 1 : 2);
        assert.ok(found.said >= found.term, `${JSON.stringify(found)}`);
        await close(page);
      });
    }

    for (const align of ['start', 'end']) test(`a slot of the Footer takes its cell's alignment: the policies stand as the links at the start, and the buttons as the links in a second column whose text stands at the ${align}`, async () => {
      const settings = structuredClone({ ...testDesign().settings.footer, 'b-align': align });
      settings.upper.cells = { a1: false, a2: false, b1: false, b2: false };
      settings.lower.cells = { a1: true, a2: true, b1: true, b2: true };
      const links = (label) => ({ links: [{ label: `${label} one`, href: '#one' }, { label: `${label} two`, href: '#two' }] });
      const footer = footerHtml(footerFromDesign(settings, { lower: { a1: links('Start'), b1: links('End') } }), { slots: {
        // What `<ConsentControls slot="lower-a2" buttons={false} />` and `<ConsentControls slot="lower-b2" links={false} />` write.
        'lower-a2': '<div class="kz-consent-controls"><ul class="kz-consent-policies"><li><a href="/pages/privacy-policy/" data-konzilo-consent-policy="privacy-policy">Privacy policy</a></li><li><a href="/pages/cookie-policy/" data-konzilo-consent-policy="cookie-policy">Cookie policy</a></li></ul></div>',
        'lower-b2': '<div class="kz-consent-controls"><div class="kz-consent-buttons"><button type="button" class="kz-consent-secondary" data-konzilo-consent-action="change">Change privacy settings</button><button type="button" class="kz-consent-secondary" data-konzilo-consent-action="withdraw">Withdraw consent</button><button type="button" class="kz-consent-secondary" hidden>Not yet shown</button></div></div>',
      } });
      const measure = (page) => page.evaluate(() => {
        const box = (selector) => document.querySelector(selector).getBoundingClientRect();
        const last = (selector) => [...document.querySelectorAll(selector)].filter((element) => element.getClientRects().length).at(-1).getBoundingClientRect();
        // Where an item's words end, without the separator that may stand after them, past the cell's end and clipped.
        const words = (selector) => {
          const range = document.createRange();
          range.selectNodeContents([...document.querySelectorAll(selector)].filter((element) => element.getClientRects().length).at(-1));
          return range.getBoundingClientRect();
        };
        const button = getComputedStyle(document.querySelector('.kz-consent-secondary'));
        const link = getComputedStyle(document.querySelector('.kz-footer-links a'));
        return {
          aLink: box('[data-konzilo-cell="a1"] li a').left,
          aSlot: box('[data-konzilo-cell="a2"] li a').left,
          aCell: box('[data-konzilo-cell="a2"]').left,
          bLink: words('[data-konzilo-cell="b1"] li a').right,
          bSlot: words('[data-konzilo-cell="b2"] .kz-consent-secondary').right,
          bCell: box('[data-konzilo-cell="b2"]').right,
          bSlotText: box('[data-konzilo-cell="b2"] .kz-consent-secondary:first-child').left,
          button: { background: button.backgroundColor, shadow: button.boxShadow, size: button.fontSize, color: button.color, line: button.textDecorationLine },
          link: { size: link.fontSize, color: link.color, line: link.textDecorationLine },
          hidden: getComputedStyle(document.querySelector('.kz-consent-secondary[hidden]')).display,
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          oneLine: last('[data-konzilo-cell="b2"] .kz-consent-secondary').top === box('[data-konzilo-cell="b2"] .kz-consent-secondary:first-child').top,
        };
      });
      const wide = await pageFor(browser, { body: footer });
      const atWide = await measure(wide);
      assert.ok(Math.abs(atWide.aSlot - atWide.aLink) < 1 && Math.abs(atWide.aSlot - atWide.aCell) < 1, `start: ${JSON.stringify(atWide)}`);
      assert.ok(Math.abs(atWide.bSlot - atWide.bCell) < 2 && Math.abs(atWide.bSlot - atWide.bLink) < 2, `end: ${JSON.stringify(atWide)}`);
      assert.ok(atWide.oneLine);
      assert.equal(rgb(atWide.button.background).at(-1), 0);
      assert.equal(atWide.button.shadow, 'none');
      assert.deepEqual([atWide.button.size, atWide.button.color, atWide.button.line], [atWide.link.size, atWide.link.color, atWide.link.line]);
      assert.equal(atWide.hidden, 'none');
      assert.equal(atWide.overflow, 0);
      await close(wide);
      // On a narrow screen one column, with every box at the start edge.
      const narrow = await pageFor(browser, { body: footer, viewport: { width: 390, height: 800 } });
      const atNarrow = await measure(narrow);
      assert.ok(Math.abs(atNarrow.aSlot - atNarrow.aLink) < 1);
      assert.ok(Math.abs(atNarrow.bSlotText - atNarrow.aSlot) < 24, `narrow: ${JSON.stringify(atNarrow)}`);
      assert.equal(atNarrow.overflow, 0);
      await close(narrow);
    });
  });
}
