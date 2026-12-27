// Cards in the browser: the links of a list of posts in body text, which keep their own look as a card's do, an eyebrow
// that stands closer to its heading than the heading to what follows it, and one behaviour under the pointer for every
// card that leads somewhere.
import test from 'node:test';
import assert from 'node:assert/strict';
import { iconHtml } from '../../src/design/directives/icons.js';
import { designStyles } from '../../src/design/draw.js';
import { pageContext } from '../../src/design/render/context.js';
import { titleBand } from '../../src/design/render/parts.js';
import { rowsHtml, teaserCard } from '../../src/design/render/teasers.js';
import { testDesign } from '../lib/design.js';
import { designWith, NO_SHADOWS } from './lib/designs.js';
import { inEngines } from './lib/engines.js';

const browsers = inEngines();
const SHADOWED = designStyles(designWith());
const FLAT = designStyles(designWith({ values: NO_SHADOWS }));

const teaser = (headline, href, rest = {}) => ({ headline, href, text: '', terms: {}, documents: [], ...rest });
const posts = [teaser('A note on the river', '#a', { label: 'Walks', text: 'Where the path meets the water.' }), teaser('Tools for the bench', '#b')];
const cards = (...given) => `<div class="kz-card-grid kz-cards">${given.join('')}</div>`;
const card = (id, html) => html.replace('<article ', `<article id="${id}" `);
const markup = `<section class="kz-band kz-section"><div class="kz-band-content"><div class="kz-section-body kz-body-text">
    <p>A paragraph with <a id="body-link" href="#c">a link of its own</a>.</p><div id="loop-rows">${rowsHtml(posts, { dates: [null, null] })}</div><div id="loop-cards">${cards(...posts.map((post) => teaserCard(post)))}</div></div></div></section>
    <div id="grouped">${titleBand(pageContext({ design: testDesign(), title: 'A walk by the river' }), { eyebrow: 'Field notes', deck: 'Where the path meets the water.', breadcrumbs: false })}</div>
    <section class="kz-band"><div class="kz-band-content">${cards(
      card('eyebrowed', teaserCard(teaser('A walk by the river', '#d', { label: 'Field notes', text: 'Where the path meets the water.' }))),
      card('linked', teaserCard(teaser('Plans', '#e', { text: 'Where this page leads.' }))),
      '<article class="kz-card" id="open"><h3 class="kz-card-heading" data-konzilo-type="heading-5"><a class="kz-card-link" href="#f">Plans</a></h3><p class="kz-card-text" data-konzilo-type="small">Where this page leads.</p></article>',
    )}</div></section>`;

async function page(browser, css = FLAT, options = {}) {
  const tab = await browser.newPage({ viewport: { width: 1440, height: 900 }, ...options });
  await tab.setContent(`<!doctype html><html lang="en" data-konzilo-mode="light"><head><style>${css}</style></head><body data-konzilo-surface="page"><div class="kz-page">${markup}</div></body></html>`);
  return tab;
}
const looks = (tab, selector) => tab.$eval(selector, (element) => ({ color: getComputedStyle(element).color, line: getComputedStyle(element).textDecorationLine, text: getComputedStyle(element.closest('.kz-band')).color }));

test('a list of posts in body text keeps its own links: its titles are not drawn as body links', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) {
    const tab = await page(browser);
    const body = await looks(tab, '#body-link');
    assert.equal(body.line, 'underline', `${name}: a body link is underlined`);
    for (const [loop, link] of [['loop-rows', '#loop-rows .kz-content-link'], ['loop-cards', '#loop-cards .kz-card-link']]) {
      const title = await looks(tab, link);
      assert.deepEqual([title.color, title.line], [title.text, 'none'], `${name}: ${loop}'s title is in the text colour, not underlined`);
      await tab.hover(link);
      const hovered = await looks(tab, link);
      assert.deepEqual([hovered.color, hovered.line], [body.color, 'underline'], `${name}: ${loop}'s title turns link and underlined under the pointer`);
      await tab.mouse.move(0, 0);
    }
    await tab.close();
  }
});

test('an eyebrow stands closer to its heading than the heading to what follows it, in a heading group and in a card', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) {
    const tab = await page(browser);
    for (const [scope, eyebrow, heading, next] of [['#grouped', '.kz-heading-group-eyebrow', '.kz-heading-group-heading', '.kz-heading-group-deck'], ['#eyebrowed', '.kz-card-eyebrow', '.kz-card-heading', '.kz-card-text']]) {
      const [above, below] = await tab.$eval(scope, (root, [a, b, c]) => {
        const box = (selector) => root.querySelector(selector).getBoundingClientRect();
        return [box(b).top - box(a).bottom, box(c).top - box(b).bottom];
      }, [eyebrow, heading, next]);
      assert.ok(above >= 0 && above < below / 1.5, `${name}: ${scope} has ${above}px above its heading and ${below}px below it`);
    }
    await tab.close();
  }
});

async function hovered(tab, selector, part) {
  const look = () => tab.$eval(selector, (card, part) => ({ top: card.getBoundingClientRect().top + scrollY, shadow: getComputedStyle(card).boxShadow, line: getComputedStyle(card.querySelector(part)).textDecorationLine, arrow: card.querySelector('.kz-card-arrow')?.getBoundingClientRect().left ?? null }), part);
  await tab.mouse.move(0, 0);
  await tab.waitForTimeout(300);
  const before = await look();
  await tab.hover(`${selector} ${part}`);
  await tab.waitForTimeout(300);
  return [before, await look()];
}

test('every card that leads somewhere underlines its heading and, where it casts a shadow, rises a hair with its shadow; its mark stays still', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) {
    let tab = await page(browser, SHADOWED);
    for (const [selector, part] of [['#linked', '.kz-card-link'], ['#loop-cards .kz-card', '.kz-card-link']]) {
      const [rest, under] = await hovered(tab, selector, part);
      assert.equal(under.line, 'underline', `${name}: ${selector}'s heading is underlined`);
      assert.equal(Math.round((rest.top - under.top) * 100) / 100, 2, `${name}: ${selector} rises 0.125rem`);
      assert.notEqual(under.shadow, rest.shadow, `${name}: ${selector}'s shadow lifts with it`);
      assert.equal(under.arrow === null ? null : under.arrow - (rest.arrow ?? 0), rest.arrow === null ? null : 0, `${name}: ${selector}'s mark stays still`);
    }
    // Without a Surface a card casts no shadow, and does not move.
    const [open, openUnder] = await hovered(tab, '#open', '.kz-card-link');
    assert.deepEqual([openUnder.line, openUnder.top], ['underline', open.top], `${name}: an open card is underlined and stays`);
    await tab.close();
    // A design without shadows: the heading is underlined, and nothing moves.
    tab = await page(browser);
    const [flat, flatUnder] = await hovered(tab, '#linked', '.kz-card-link');
    assert.deepEqual([flatUnder.line, flatUnder.top], ['underline', flat.top], `${name}: no shadow, no rise`);
    await tab.close();
    // Reduced motion: no rise, but the shadow still lifts.
    tab = await page(browser, SHADOWED, { reducedMotion: 'reduce' });
    const [still, stillUnder] = await hovered(tab, '#linked', '.kz-card-link');
    assert.equal(stillUnder.top, still.top, `${name}: with reduced motion the card does not move`);
    assert.notEqual(stillUnder.shadow, still.shadow, `${name}: and its shadow lifts`);
    await tab.close();
  }
});

// The two arrows outside a card stand still under the pointer and on a press, as a
// card's mark does, and their word is underlined instead.
test('a button\'s arrow and the lone action after a series keep their arrow still under the pointer and on a press, and underline their word', { timeout: 120000 }, async () => {
  const arrow = `<a class="kz-button" id="arrow" data-konzilo-variant="arrow" href="#more">See every plan${iconHtml('arrow-right', 'kz-button-arrow')}</a>`;
  const series = `<div class="kz-card-grid kz-cards"><article class="kz-card"><h3 class="kz-card-heading">One</h3></article><article class="kz-card"><h3 class="kz-card-heading">Two</h3></article></div><ul class="kz-actions" role="list"><li><a class="kz-action" id="more" href="#all" data-konzilo-main-action>All plans</a></li></ul>`;
  for (const [name, browser] of browsers) for (const dir of ['ltr', 'rtl']) {
    const tab = await browser.newPage({ viewport: { width: 1024, height: 700 } });
    await tab.setContent(`<!doctype html><html lang="en" dir="${dir}" data-konzilo-mode="light"><head><style>${FLAT}</style></head><body data-konzilo-surface="page"><section class="kz-band"><div class="kz-band-content"><p>${arrow}</p></div></section><section class="kz-band kz-section"><div class="kz-band-content"><div class="kz-section-body kz-body-text">${series}</div></div></section></body></html>`);
    const look = () => tab.evaluate(() => {
      const button = document.getElementById('arrow'), more = document.getElementById('more');
      return {
        arrow: button.querySelector('.kz-button-arrow').getBoundingClientRect().left, arrowLine: getComputedStyle(button).textDecorationLine,
        more: getComputedStyle(more, '::after').transform, moreLine: getComputedStyle(more).textDecorationLine,
        moreBox: more.getBoundingClientRect().right,
      };
    });
    const rest = await look();
    assert.deepEqual([rest.arrowLine, rest.moreLine], ['none', 'none'], `${name} ${dir}: no line at rest`);
    for (const [id, line, still] of [['#arrow', 'arrowLine', 'arrow'], ['#more', 'moreLine', 'more']]) {
      await tab.hover(id);
      await tab.waitForTimeout(400);
      const under = await look();
      assert.equal(under[line], 'underline', `${name} ${dir}: ${id}'s word is underlined under the pointer`);
      assert.equal(under[still], rest[still], `${name} ${dir}: ${id}'s arrow stands still under the pointer`);
      await tab.mouse.down();
      await tab.waitForTimeout(400);
      const pressed = await look();
      assert.equal(pressed[still], rest[still], `${name} ${dir}: ${id}'s arrow stands still on a press`);
      assert.equal(pressed[line], 'underline', `${name} ${dir}: ${id}'s word is underlined on a press`);
      await tab.mouse.up();
      await tab.mouse.move(0, 0);
    }
    await tab.close();
  }
});
