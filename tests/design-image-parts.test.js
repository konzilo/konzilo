// What each part of a page writes on its pictures: the sizes and the widths of where the design draws it, by the section,
// the series, the list or the opening it stands in. How wide that is, is held by design-image-widths.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { htmlToHast } from 'satteri';
import { WIDEST } from '../src/astro/image-versions.js';
import { PORTRAIT, cornerToCorner, heroPictureOf, imageContexts, masterWidths, pictureSizes, seriesPicture, teaserPictures } from '../src/design/images.js';
import { articleBody, articleOpening, looseSection, openingPicture, pageBody, portraitPicture, recommendedReadingPicture, section, titleBand } from '../src/design/render/parts.js';
import { renderDirective, withRoom } from '../src/design/render/render.js';
import { presentationHtml } from '../src/design/render/teasers.js';
import { DESIGNS, measured, PHOTO, photos, sizesAt } from './design/lib/image-widths.js';
import { BODY_SIZES, cardsMd, contextFor, figure, imageOf, imagesIn, lastPage, master, pic, svgMaster, withVersions } from './design/lib/pictures.js';
import { bodyHtml, renderBody, treeOf } from './lib/design.js';

const css = (file) => readFileSync(new URL(`../src/design/css/${file}`, import.meta.url), 'utf8');

const cardsOf = (count, pictures = (i) => figure(master(`card-${i}`))) => Array.from({ length: count }, (_, i) => `<h3>Card ${i}</h3>${pictures(i)}<p>Its words.</p>`).join('');

test('a card\'s picture in :::cards says the widest an item of its series is drawn, by the number of cards, in every series layout', () => {
  const ctx = contextFor();
  const r = ctx.design;
  for (const count of [1, 2, 3, 4, 7]) {
    for (const attributes of [{}, { picture: 'behind' }, { type: 'navigation' }]) {
      const html = renderDirective('cards', attributes, htmlToHast(cardsOf(count), { fragment: true }), ctx);
      const pictures = imagesIn(html).filter((image) => image.class === 'kz-card-picture');
      assert.equal(pictures.length, count);
      // A picture of 3:2 in a crop of 16:9 is drawn as wide as its card; behind the text it covers a card at least 20rem
      // high, as wide as its proportions make that.
      const expected = seriesPicture(r, count, { ratio: 1.5, behind: attributes.picture === 'behind' }).sizes;
      for (const picture of pictures) assert.equal(picture.sizes, expected, `${count} cards ${JSON.stringify(attributes)}`);
      assert.match(pictures[0].srcset, /_360\.webp 360w/, 'the core\'s versions stay');
    }
  }
  assert.equal(seriesPicture(r, 3, { ratio: 1.5 }).sizes, seriesPicture(r, 3, { ratio: 16 / 9 }).sizes);
  assert.equal(sizesAt(seriesPicture(r, 3, { ratio: 1.5, behind: true }).sizes, 1440), 30 * 16);
  // A panorama is drawn wider than its card's 16:9.
  const wide = renderDirective('cards', {}, htmlToHast(cardsOf(3, (i) => figure(master(`wide-${i}`, { width: 2800, height: 1000 }))), { fragment: true }), ctx);
  assert.equal(imageOf(wide, 'kz-card-picture').sizes, seriesPicture(r, 3, { ratio: 2.8 }).sizes);
  assert.notEqual(seriesPicture(r, 3, { ratio: 2.8 }).sizes, seriesPicture(r, 3, { ratio: 16 / 9 }).sizes);
  // Every card counts, with a picture or not, as the grid counts its items.
  const some = renderDirective('cards', {}, htmlToHast(cardsOf(4, (i) => (i === 0 ? figure(master('only')) : '')), { fragment: true }), ctx);
  assert.equal(imageOf(some, 'kz-card-picture').sizes, seriesPicture(r, 4, { ratio: 1.5 }).sizes);
  // A symbol is drawn in its box by its proportions; an SVG keeps what the core wrote.
  for (const symbol of ['item', 'heading']) {
    const html = renderDirective('cards', { symbol }, htmlToHast(cardsOf(3, (i) => (i === 0 ? figure(svgMaster('mark')) : figure(master(`mark-${i}`, { width: 1600, height: 800 })))), { fragment: true }), ctx);
    const symbols = imagesIn(html);
    assert.equal(symbols[0].sizes, undefined, 'an SVG has no versions');
    assert.equal(symbols[1].sizes, pictureSizes(r, 'symbol', { layout: symbol, ratio: 2 }), symbol);
  }
});

test('a figure a part passes through, and a series deeper than the places counted, say the widest the parts they stand in let them be drawn', () => {
  const ctx = contextFor();
  const r = ctx.design;
  const tree = (html) => htmlToHast(html, { fragment: true });
  const nested = (html) => `<div data-directive="cards">${html}</div>`;
  // In an answer, 1.5em narrower than the room the accordion stands in, the content area at most; in a tab, a choice's
  // panel and a fact box, the content area; with a display width, no wider; an SVG as the core wrote it.
  const answer = renderDirective('accordion', {}, tree(`<h3>Which plan?</h3><p>Words.</p>${figure(master('answer'))}${figure(master('small', { display: 300 }))}${figure(svgMaster('seal'))}`), ctx);
  assert.deepEqual(imagesIn(answer).map((image) => image.sizes), [pictureSizes(r, 'figure', { within: ['accordion'] }), pictureSizes(r, 'figure', { within: ['accordion'], display: 300 }), undefined]);
  const tab = renderDirective('tabs', {}, tree(`<h3>One</h3>${figure(master('tab'))}`), ctx);
  assert.equal(imagesIn(tab)[0].sizes, pictureSizes(r, 'figure', { within: ['tabs'] }));
  const fact = renderDirective('aside', {}, tree(`<h3>Note</h3>${figure(master('fact'))}`), ctx);
  assert.equal(imagesIn(fact)[0].sizes, pictureSizes(r, 'figure', { within: ['aside'] }));
  // A card's words stand in an item of its series; a second picture in them is passed through so.
  const card = renderDirective('cards', {}, tree(`<h3>One</h3>${figure(master('lead'))}<p>Words.</p>${figure(master('inner'))}<h3>Two</h3><p>Words.</p>`), ctx);
  assert.deepEqual(imagesIn(card).map((image) => image.sizes), [seriesPicture(r, 2, { ratio: 1.5 }).sizes, pictureSizes(r, 'figure', { within: [{ series: 2 }] })]);
  // A series in an accordion at the top is counted; in a tab, or in an accordion in a tab, it says its room's widest.
  const counted = renderDirective('accordion', {}, tree(`<h3>Plans</h3>${nested(cardsOf(3))}`), ctx);
  assert.equal(imageOf(counted, 'kz-card-picture').sizes, seriesPicture(r, 3, { ratio: 1.5 }).sizes);
  const deep = renderDirective('tabs', {}, tree(`<h3>Plans</h3>${nested(cardsOf(3))}`), ctx);
  assert.equal(imageOf(deep, 'kz-card-picture').sizes, seriesPicture(r, 3, { ratio: 1.5, within: ['tabs'] }).sizes);
  const deeper = renderDirective('tabs', {}, tree(`<h3>Plans</h3><div data-directive="accordion"><h4>Which?</h4>${nested(cardsOf(4))}${figure(master('deep'))}</div>`), ctx);
  assert.equal(imageOf(deeper, 'kz-card-picture').sizes, seriesPicture(r, 4, { ratio: 1.5, within: ['tabs', 'accordion'] }).sizes);
  assert.equal(imagesIn(deeper).at(-1).sizes, pictureSizes(r, 'figure', { within: ['tabs', 'accordion'] }));
  assert.notEqual(seriesPicture(r, 3, { within: ['tabs'], ratio: 1.5 }).sizes, seriesPicture(r, 3, { ratio: 1.5 }).sizes);
  // A figure at the top of a section's body keeps the section's own (withBodySizes()).
  const top = renderDirective('section', {}, tree(`<h2>Plans</h2><p>Words.</p>${figure(master('top'))}`), ctx);
  assert.equal(imagesIn(top)[0].sizes, pictureSizes(r, 'section-body', { layout: 'across' }));
});

test('a picture an item takes through its slot says the room of every part around it, as one drawn from its tree, and a card\'s picture keeps its own', () => {
  const ctx = contextFor();
  const r = ctx.design;
  // The sizes of each picture of a body drawn as the core draws it, through the slots, and of the same directive drawn
  // from its tree, by the pictures' ids; the lightbox's copies left out.
  const unboxed = (html) => html.replace(/<dialog[\s\S]*?<\/dialog>/g, '');
  const slotted = (markdown) => imagesIn(unboxed(rendered(markdown, ctx))).filter((image) => image.id).map((image) => [image.id, image.sizes]);
  const fromTree = (markdown) => {
    const { attributes, body } = treeOf(markdown);
    return imagesIn(renderDirective(treeOf(markdown).name, attributes, htmlToHast(withVersions(body), { fragment: true }), ctx)).filter((image) => image.id).map((image) => [image.id, image.sizes]);
  };
  for (const [markdown, expected] of [
    // A picture alone in an answer, the answer's room; in a fact box in a tab, the room of both.
    [`::::accordion\n\n### A bed\n\n${pic('answer')}\n\n::::`, [['answer', pictureSizes(r, 'figure', { within: ['accordion'] })]]],
    [`:::::tabs\n\n### Facts\n\n::::aside\n\n${pic('fact')}\n\n::::\n\n:::::`, [['fact', pictureSizes(r, 'figure', { within: ['tabs', 'aside'] })]]],
    // A series in an accordion in a tab, and a picture after it, in the room of both.
    [`::::::tabs\n\n### Plans\n\n:::::accordion\n\n#### Which?\n\n${cardsMd('s', 4, 4)}\n\n${pic('deep')}\n\n:::::\n\n::::::`, [
      ...Array.from({ length: 4 }, (_, i) => [`s-${i}`, seriesPicture(r, 4, { ratio: 16 / 9, within: ['tabs', 'accordion'] }).sizes]),
      ['deep', pictureSizes(r, 'figure', { within: ['tabs', 'accordion'] })],
    ]],
    // A picture under the label of tabs, of cards that lead on and of a list of logos, in an answer: the answer's room
    //.
    [`:::::accordion\n\n### Which?\n\n::::tabs\n\nOur plans\n\n${pic('tabs')}\n\n#### One\n\nWords.\n\n::::\n\n:::::`, [['tabs', pictureSizes(r, 'figure', { within: ['accordion'] })]]],
    [`:::::accordion\n\n### Which?\n\n::::cards{type="navigation"}\n\nWhere next\n\n${pic('cards')}\n\nMore words.\n\n#### [A page](/a/)\n\n::::\n\n:::::`, [['cards', pictureSizes(r, 'figure', { within: ['accordion'] })]]],
    [`:::::accordion\n\n### Which?\n\n::::list{type="logos"}\n\nTrusted by\n\n${pic('logos')}\n\n- A name\n\n::::\n\n:::::`, [['logos', pictureSizes(r, 'figure', { within: ['accordion'] })]]],
    // A card's own picture is drawn from the tree, at its series' width, and a second one in its words through its slot,
    // in the room an item of its series leaves.
    [`::::cards\n\n### One\n\n${pic('lead')}\n\nWords.\n\n${pic('inner')}\n\n### Two\n\nWords.\n\n::::`, [
      ['lead', seriesPicture(r, 2, { ratio: 1.5 }).sizes], ['inner', pictureSizes(r, 'figure', { within: [{ series: 2 }] })],
    ]],
  ]) {
    const why = markdown.replace(/\n+/g, ' ');
    assert.deepEqual(slotted(markdown), expected, why);
    assert.deepEqual(fromTree(markdown), expected, `${why}, from its tree`);
  }
  // Through its slot a picture has its lightbox; a card's own has none.
  const card = rendered(`::::cards\n\n### One\n\n${pic('lead')}\n\nWords.\n\n${pic('inner')}\n\n::::`, ctx);
  assert.match(card, /<img class="kz-card-picture"[^>]* id="lead"[^>]*><h3/);
  assert.match(card, /<figure><button class="kz-lightbox-open"[^>]*><img id="inner"[^>]*><\/button><\/figure><dialog class="kz-modal kz-lightbox"/);
  assert.equal((card.match(/<dialog/g) ?? []).length, 1);
});

test('a section\'s photo, its badges and a figure in its body say the widths the section draws them at, by its layout', () => {
  const tree = (html) => htmlToHast(html, { fragment: true });
  for (const side of ['start', 'corners', 'corners-bleed']) {
    const ctx = contextFor(measured({ side }));
    const r = ctx.design;
    // A photo beside the text, cropped, with a figure after the body's words.
    const cropped = renderDirective('section', {}, tree(`${figure(master('photo'))}<h2>Plans</h2><p>Words.</p><p>More words.</p>${figure(master('after'))}`), ctx);
    assert.equal(imageOf(cropped, 'kz-section-picture').sizes, pictureSizes(r, 'section-photo', { layout: 'cropped', ratio: 1.5 }));
    const corners = r.settings.section['picture-side'].startsWith('corners');
    assert.equal(imagesIn(cropped).at(-1).sizes, pictureSizes(r, 'section-body', { layout: corners ? 'corners' : 'beside' }));
    // With badges, which the core gave display widths, the photo is not cropped to the band's corners.
    const badged = renderDirective('section', {}, tree(`${figure(master('photo'))}${figure(master('badge', { width: 1200, height: 400, display: 240 }))}${figure(svgMaster('seal'))}<h2>Plans</h2><p>Words.</p>`), ctx);
    assert.equal(imageOf(badged, 'kz-section-picture').sizes, pictureSizes(r, 'section-photo', { layout: 'badges' }));
    const [, badge, seal] = imagesIn(badged);
    assert.equal(badge.sizes, pictureSizes(r, 'badge', { ratio: 3, display: 240 }));
    assert.equal(seal.sizes, undefined);
    // Beside a form the photo is offered, shown whole.
    const offered = renderDirective('section', {}, tree(`${figure(master('product'))}<h2>Order</h2><div data-directive="form" data-name="contact"></div>`), ctx);
    assert.equal(imageOf(offered, 'kz-section-picture').sizes, pictureSizes(r, 'section-photo', { layout: 'offered' }));
  }
  const ctx = contextFor();
  const r = ctx.design;
  const bodyFigure = (html, attributes = {}, options = {}) => imagesIn(renderDirective('section', attributes, tree(html), ctx, options)).at(-1).sizes;
  const capped = (layout) => pictureSizes(r, 'section-body', { layout, display: 600 });
  const late = figure(master('late', { display: 600 }));
  assert.equal(bodyFigure(`<h2>Plans</h2><p>Words.</p>${late}`), capped('across'));
  assert.equal(bodyFigure(`<h2>Plans</h2><p>Words.</p>${late}`, { align: 'center' }), capped('narrow'));
  assert.equal(bodyFigure(`<h2>Plans</h2><p>Words.</p><div data-directive="form" data-name="contact"></div>${late}`), capped('narrow'));
  assert.equal(bodyFigure(`<h2>Plans</h2><div data-directive="form" data-name="contact"></div>${late}`), capped('form'));
  // Its body as the core drew it in its blocks' slots: the figure, and the lightbox's dialog after it, which keeps its own.
  const slot = `<figure><button class="kz-lightbox-open" type="button">${master('late', { display: 600 })}</button></figure><dialog class="kz-modal kz-lightbox"><img src="/_astro/late.webp" srcset="/_astro/late_2520.webp 2520w" sizes="100vw" alt=""></dialog>`;
  const fromSlot = renderDirective('section', {}, tree(`<h2>Plans</h2><p>Words.</p>${late}`), ctx, { slots: { 'block-1': '<p>Words.</p>', 'block-2': slot } });
  assert.deepEqual(imagesIn(fromSlot).map((image) => image.sizes), [capped('across'), '100vw']);
});

test('the page parts\' Section draws its photo, badges and the figures in its body with the sizes a section draws them at', () => {
  const ctx = contextFor();
  const r = ctx.design;
  const drawn = (html) => `${html}<dialog class="kz-modal kz-lightbox"><img src="/_astro/x.webp" sizes="100vw" alt=""></dialog>`;
  const body = [figure(master('photo')), figure(master('badge', { width: 800, height: 400 })), '<h2>Plans</h2>', '<p>Words.</p>', figure(master('after'))].map(drawn).join('');
  const html = looseSection(body, ctx);
  assert.deepEqual(imagesIn(html).filter((image) => image.sizes !== '100vw').map((image) => image.sizes), [
    pictureSizes(r, 'section-photo', { layout: 'badges' }), pictureSizes(r, 'badge', { ratio: 2 }), pictureSizes(r, 'section-body', { layout: 'beside' }),
  ]);
  const plain = section({ heading: 'Plans', body: `<p>Words.</p>${drawn(figure(master('after')))}`, align: 'center' }, ctx);
  assert.equal(imagesIn(plain)[0].sizes, pictureSizes(r, 'section-body', { layout: 'narrow' }));
  // A page's body draws its loose blocks so too.
  assert.equal(imagesIn(pageBody(body, ctx, { title: false }))[0].sizes, pictureSizes(r, 'section-photo', { layout: 'badges' }));
  // Without the page's design, as a template that never called designPage() has it, a picture keeps the core's sizes.
  assert.equal(imagesIn(section({ heading: 'Plans', body: drawn(figure(master('after'))) }))[0].sizes, BODY_SIZES);
});

// A body's Markdown as the core renders it with Konzilo's components, its post lists drawn by `lists`, each its
// presentation's HTML in the order they stand, and its pictures with versions.
const rendered = (markdown, ctx, lists = []) => renderBody(withVersions(bodyHtml(markdown)), ctx, { dialogs: 0, postList: () => lists.shift() });
const sizesOf = (html, prefix) => imagesIn(html).filter((image) => image.id?.startsWith(prefix)).map((image) => image.sizes);

test('a section writes on each series in its body, and in an accordion there, the sizes of the place its layout gives it, from its tree or its slot', async () => {
  for (const name of ['default', 'small', 'large']) {
    const ctx = contextFor(DESIGNS[name]);
    const r = ctx.design;
    const corners = cornerToCorner(r);
    const series = (place, count = 3, options = {}) => Array(count).fill(seriesPicture(r, count, { ratio: 16 / 9, place, ...options }).sizes);
    // Each place by the section's rules; the cards' pictures are 16:9, which a card's crop draws as wide as its card.
    for (const [markdown, place] of [
      [`::::section\n\n## Plans\n\n${cardsMd('s', 3)}\n\n::::`, 'across'],
      [`::::section\n\n${pic('photo')}\n\n## Plans\n\n${cardsMd('s', 3)}\n\n::::`, corners ? 'corners' : 'beside'],
      [`::::section\n\n${pic('photo')}\n\n${pic('badge', 800, 400)}\n\n## Plans\n\n${cardsMd('s', 3)}\n\n::::`, 'beside'],
      [`::::section{align="center"}\n\n## Plans\n\n${cardsMd('s', 3)}\n\n::::`, 'narrow'],
      [`::::section\n\n## Plans\n\nWords.\n\n::form{name="contact"}\n\n${cardsMd('s', 3)}\n\n::::`, 'narrow'],
      [`::::section\n\n## Order\n\n::form{name="contact"}\n\n${cardsMd('s', 3)}\n\n::::`, 'form'],
      [`::::section{body="columns"}\n\n## Plans\n\n${cardsMd('s', 3)}\n\n> A quotation.\n\n::::`, 'columns'],
      [`:::::section\n\n::::accordion{first="open"}\n\n### Plans\n\n${cardsMd('s', 3)}\n\n::::\n\n:::::`, { accordion: 'across' }],
      [`:::::section\n\n::::accordion{first="open"}\n\n### Which plan?\n\n${cardsMd('s', 3)}\n\n::::\n\n:::::`, { accordion: 'across', questions: true }],
      [`:::::section\n\n${pic('photo')}\n\n## Plans\n\n::::accordion{first="open"}\n\n### Plans\n\n${cardsMd('s', 3)}\n\n::::\n\n:::::`, { accordion: corners ? 'corners' : 'beside' }],
      // A head and an accordion alone stand side by side from 60rem, centred or not (rule 4); with an intro before its
      // items, the accordion is not alone, and stands across.
      [`:::::section\n\n## Plans\n\n::::accordion{first="open"}\n\n### Plans\n\n${cardsMd('s', 3)}\n\n::::\n\n:::::`, { accordion: 'head' }],
      [`:::::section{align="center"}\n\n## Plans\n\n::::accordion{first="open"}\n\n### Which plan?\n\n${cardsMd('s', 3)}\n\n::::\n\n:::::`, { accordion: 'head', questions: true }],
      [`:::::section\n\n## Plans\n\n::::accordion{first="open"}\n\nOur plans.\n\n### Plans\n\n${cardsMd('s', 3)}\n\n::::\n\n:::::`, { accordion: 'across' }],
    ]) {
      const why = `${name}: ${markdown.replace(/\n+/g, ' ')}`;
      // The section takes its body from its slot, as the core drew it, and draws it from its tree where it has none.
      assert.deepEqual(sizesOf(rendered(markdown, ctx), 's-'), series(place), why);
      const tree = treeOf(markdown);
      assert.deepEqual(sizesOf(renderDirective('section', tree.attributes, htmlToHast(withVersions(tree.body), { fragment: true }), ctx), 's-'), series(place), `${why}, from its tree`);
    }
  }
  const ctx = contextFor();
  const r = ctx.design;
  // Behind their text, and of navigation, the cards say their place's too.
  assert.deepEqual(sizesOf(rendered(`::::section\n\n## Plans\n\n${cardsMd('s', 4, 3, { attributes: '{picture="behind"}' })}\n\n::::`, ctx), 's-'), Array(4).fill(seriesPicture(r, 4, { ratio: 16 / 9, behind: true, place: 'across' }).sizes));
  assert.deepEqual(sizesOf(rendered(`::::section\n\n## Plans\n\n${cardsMd('s', 2, 3, { attributes: '{type="navigation"}' })}\n\n::::`, ctx), 's-'), Array(2).fill(seriesPicture(r, 2, { ratio: 16 / 9, place: 'across' }).sizes));
  // People's portraits say their place's, cropped to a square, from the section's slot and from its tree, and in a tab
  // its room's upper bound.
  const people = `::::section\n\n## Our team\n\n${cardsMd('s', 3, 3, { attributes: '{type="people"}' })}\n\n::::`;
  const square = Array(3).fill(seriesPicture(r, 3, { ratio: 16 / 9, person: true, place: 'across' }).sizes);
  assert.deepEqual(sizesOf(rendered(people, ctx), 's-'), square);
  const peopleTree = treeOf(people);
  assert.deepEqual(sizesOf(renderDirective('section', peopleTree.attributes, htmlToHast(withVersions(peopleTree.body), { fragment: true }), ctx), 's-'), square);
  assert.deepEqual(sizesOf(rendered(`:::::section\n\n::::tabs\n\n### Team\n\n${cardsMd('s', 3, 3, { attributes: '{type="people"}' })}\n\n### Prices\n\nWords.\n\n::::\n\n:::::`, ctx), 's-'), Array(3).fill(seriesPicture(r, 3, { ratio: 16 / 9, person: true, within: ['tabs'] }).sizes));
  // A series in a tab, deeper than the places a section knows, keeps the room's upper bound.
  assert.deepEqual(sizesOf(rendered(`:::::section\n\n::::tabs\n\n### Plans\n\n${cardsMd('s', 3)}\n\n### Prices\n\nWords.\n\n::::\n\n:::::`, ctx), 's-'), Array(3).fill(seriesPicture(r, 3, { ratio: 16 / 9, within: ['tabs'] }).sizes));
  // A post list in a section's body, which only its slot holds, says its place's, each teaser by its own proportions; an
  // SVG, which has no versions, and a teaser of no master keep what they had.
  const lists = await Promise.all([['cards', 3], ['featured', 3], ['filtered', 4], ['cards', 1]].map(([presentation, count]) => presentationHtml(presentation, { posts: postsOf(count), options: {} }, ctx, { getImage })));
  const teasers = (html) => imagesIn(html).filter((image) => image.class === 'kz-card-picture').map((image) => image.sizes);
  const across = rendered(`::::section\n\n## Journal\n\n::post-list{type="article" number="3" presentation="cards"}\n\n::::`, ctx, [lists[0]]);
  assert.deepEqual(teasers(across), teaserPictures(r, 'cards', 3, Array(3).fill(1.6), { place: 'across' }).map(({ sizes }) => sizes));
  const narrow = rendered(`:::::section\n\n## Journal\n\n::post-list{type="article" number="3" presentation="featured"}\n\n::post-list{type="article" number="4" presentation="filtered"}\n\n::form{name="contact"}\n\n:::::`, ctx, [lists[1], lists[2]]);
  assert.deepEqual(teasers(narrow), [...teaserPictures(r, 'featured', 3, Array(3).fill(1.6), { place: 'narrow' }), ...teaserPictures(r, 'filtered', 4, Array(4).fill(1.6), { place: 'narrow' })].map(({ sizes }) => sizes));
  const columns = rendered(`::::section{body="columns"}\n\n## Journal\n\n::post-list{type="article" number="1" presentation="cards"}\n\n> A quotation.\n\n::::`, ctx, [lists[3]]);
  assert.deepEqual(teasers(columns), [teaserPictures(r, 'cards', 1, [1.6], { place: 'columns' })[0].sizes]);
  assert.notEqual(teasers(columns)[0], teaserPictures(r, 'cards', 1, [1.6])[0].sizes);
  // A list that asked for one post says its place's for its teaser across its row, in cards and featured, beside a
  // quotation too, where it stacks in its column unless the column is wide enough.
  const ones = await Promise.all(['cards', 'featured', 'cards'].map((presentation) => presentationHtml(presentation, { posts: postsOf(1), options: {}, list: { number: 1, total: 4 } }, ctx, { getImage })));
  const oneAcross = rendered(`:::::section\n\n## Journal\n\n::post-list{type="article" number="1" presentation="cards"}\n\n::post-list{type="article" number="1" presentation="featured"}\n\n:::::`, ctx, [ones[0], ones[1]]);
  assert.deepEqual(teasers(oneAcross), ['cards', 'featured'].map((presentation) => teaserPictures(r, presentation, 1, [1.6], { place: 'across', number: 1 })[0].sizes));
  const oneColumn = rendered(`::::section{body="columns"}\n\n## Journal\n\n::post-list{type="article" number="1" presentation="cards"}\n\n> A quotation.\n\n::::`, ctx, [ones[2]]);
  assert.deepEqual(teasers(oneColumn), [teaserPictures(r, 'cards', 1, [1.6], { place: 'columns', number: 1 })[0].sizes]);
  // A list of rows with pictures says its place's for each row's picture, at Narrow beside a form.
  const rowsList = await presentationHtml('rows', { posts: postsOf(3), options: { pictures: true } }, ctx, { getImage });
  const rowPictures = (html) => [...html.matchAll(/<a class="kz-content-picture"[^>]*><img ([^>]*)>/g)].map(([, attributes]) => /sizes="([^"]*)"/.exec(attributes)[1]);
  assert.deepEqual(rowPictures(rowsList), Array(3).fill(teaserPictures(r, 'rows', 3, Array(3).fill(1.6))[0].sizes));
  const rowsNarrow = rendered(`:::::section\n\n## Journal\n\n::post-list{type="article" number="3" presentation="rows" pictures="true"}\n\n::form{name="contact"}\n\n:::::`, ctx, [rowsList]);
  assert.deepEqual(rowPictures(rowsNarrow), Array(3).fill(teaserPictures(r, 'rows', 3, Array(3).fill(1.6), { place: 'narrow' })[0].sizes));
  assert.notEqual(rowPictures(rowsNarrow)[0], rowPictures(rowsList)[0]);
  // A document's cover in a row, where its post has no picture of its own, says its place's as a cover.
  const reports = postsOf(2).map((post, at) => ({ ...post, entry: { ...post.entry, data: { title: `Report ${at}` } }, documents: [{ address: `/documents/r${at}.pdf`, title: 'R', type: 'PDF', sizeText: '1\u00a0MB', cover: { src: { name: `cover-${at}`, width: 1240, height: 1754 }, alt: '' } }] }));
  const coversList = await presentationHtml('rows', { posts: [postsOf(1)[0], ...reports], options: { pictures: true } }, ctx, { getImage: async (options) => ({ ...(await getImage(options)), attributes: options.src.name.startsWith('cover') ? { width: 1240, height: 1754 } : { width: 1600, height: 1000 } }) });
  const covers = rendered(`:::::section\n\n## Reports\n\n::post-list{type="report" number="3" presentation="rows" pictures="true"}\n\n::form{name="contact"}\n\n:::::`, ctx, [coversList]);
  const [narrowPhoto, narrowCover] = teaserPictures(r, 'rows', 2, [1.6, 1240 / 1754], { place: 'narrow', covers: [false, true] });
  assert.deepEqual(rowPictures(covers), [narrowPhoto.sizes, narrowCover.sizes, narrowCover.sizes]);
  assert.notEqual(narrowPhoto.sizes, narrowCover.sizes);
  assert.equal((covers.match(/data-konzilo-cover/g) ?? []).length, 2);
  const loose = await presentationHtml('cards', { posts: [{ entry: { id: 'loose', data: { title: 'Loose', image: { src: '/public/soil.webp', alt: '' } } }, url: '/loose/' }, ...postsOf(1)], options: {} }, ctx, { getImage });
  assert.deepEqual(teasers(rendered(`::::section\n\n## Journal\n\n::post-list{type="article" number="2" presentation="cards"}\n\n::::`, ctx, [loose])), [undefined, teaserPictures(r, 'cards', 2, [undefined, 1.6], { place: 'across' })[1].sizes]);
});

test('the page parts write on each series the sizes of where they put it, and a body no part wraps keeps the widest of every place', () => {
  const ctx = contextFor();
  const r = ctx.design;
  const series = (place, count = 3) => Array(count).fill(seriesPicture(r, count, { ratio: 16 / 9, place }).sizes);
  const cards = rendered(cardsMd('s', 3), ctx);
  const accordion = (heading) => rendered(`::::accordion{first="open"}\n\n### ${heading}\n\n${cardsMd('s', 3)}\n\n::::`, ctx);
  // Where nothing says where a body stands, as a template that draws <Body> alone, the widest of every place.
  assert.deepEqual(sizesOf(cards, 's-'), series(undefined));
  // A page's loose blocks stand in a section of their own, read by its rules: across a band, and a head and an accordion
  // alone side by side; a band of the body keeps its own.
  assert.deepEqual(sizesOf(pageBody(cards, ctx, { title: false }), 's-'), series('across'));
  assert.deepEqual(sizesOf(pageBody(`<h2 id="plans">Plans</h2>${accordion('Plans')}`, ctx, { title: false }), 's-'), series({ accordion: 'head' }));
  assert.deepEqual(sizesOf(pageBody(rendered(`::::section{align="center"}\n\n## Plans\n\n${cardsMd('s', 3)}\n\n::::`, ctx), ctx), 's-'), series('narrow'));
  // A template's Section by its own rules, and its title band's body as a section's; without the page's design the
  // series keeps what it has.
  assert.deepEqual(sizesOf(section({ heading: 'Plans', body: cards }, ctx), 's-'), series('across'));
  assert.deepEqual(sizesOf(section({ heading: 'Plans', body: cards, align: 'center' }, ctx), 's-'), series('narrow'));
  assert.deepEqual(sizesOf(section({ heading: 'Plans', body: cards }), 's-'), series(undefined));
  assert.deepEqual(sizesOf(titleBand(ctx, { body: cards }), 's-'), series('across'));
  assert.deepEqual(sizesOf(titleBand(ctx, { body: accordion('Which plan?') }), 's-'), series({ accordion: 'head', questions: true }));
  // An article's body, its reading column at Narrow, an accordion in it too.
  assert.deepEqual(sizesOf(articleBody(cards, ctx), 's-'), series('narrow'));
  assert.deepEqual(sizesOf(articleBody(accordion('Plans'), ctx), 's-'), series({ accordion: 'narrow' }));
  // "Read more" stands across a band: its teasers' widths and sizes are a list's of so many there, by each picture's
  // proportions.
  const image = { src: { name: 'soil', width: 1600, height: 1000 }, alt: '' };
  assert.deepEqual(recommendedReadingPicture(ctx, 3, image), seriesPicture(r, 3, { list: true, ratio: 1.6, place: 'across' }));
  assert.equal(recommendedReadingPicture(ctx, 3, { src: '/public/soil.webp', alt: '' }), null);
});

test('a hero\'s picture beside its text and its logo, and a logo in a list of logos, say the widths they are drawn at', () => {
  for (const place of ['start', 'end', 'start-bleed', 'end-bleed', 'behind']) {
    const ctx = contextFor(measured({ hero: place }));
    const r = ctx.design;
    const html = renderDirective('hero', {}, htmlToHast(`${figure(master('logo', { width: 1000, height: 250 }))}<p>Start small.</p>${figure(master('beds'))}`, { fragment: true }), ctx);
    const beside = place !== 'behind';
    assert.equal(imageOf(html, 'kz-hero-logo').sizes, pictureSizes(r, 'hero-logo', { ratio: 4, side: beside ? place : undefined }), place);
    // Beside the text or behind it, by the hero's height, the design's or the directive's own, and the picture's
    // proportions, 3:2 here.
    const picture = imagesIn(html).at(-1);
    assert.equal(picture.sizes, beside ? pictureSizes(r, 'hero', { side: place, height: 'half', ratio: 1.5 }) : pictureSizes(r, 'band', { height: 'half', ratio: 1.5 }), place);
    const full = imagesIn(renderDirective('hero', { height: 'full' }, htmlToHast(`<p>Start small.</p>${figure(master('beds'))}`, { fragment: true }), ctx)).at(-1);
    assert.equal(full.sizes, beside ? pictureSizes(r, 'hero', { side: place, height: 'full', ratio: 1.5 }) : 'max(100vw, 150vh)', place);
  }
  const ctx = contextFor();
  const html = renderDirective('list', { type: 'logos' }, htmlToHast(`<p>Trusted by</p><ul><li>${master('grower', { width: 900, height: 300 })}</li><li><a href="/a/">${svgMaster('mark')}</a></li></ul>`, { fragment: true }), ctx);
  const [grower, mark] = imagesIn(html);
  assert.equal(grower.sizes, pictureSizes(ctx.design, 'logo', { ratio: 3 }));
  assert.equal(mark.sizes, undefined);
});

// Astro's getImage() as a presentation hands it, here a version of each width asked for, of a master 1600 × 1000, as
// Astro's import gives each post's image.
const getImage = async ({ src, widths }) => ({
  src: `/_astro/${src.name}.webp`,
  srcSet: { attribute: widths.map((width) => `/_astro/${src.name}_${width}.webp ${width}w`).join(', ') },
  attributes: { width: 1600, height: 1000 },
});
const postsOf = (count) => Array.from({ length: count }, (_, i) => ({ entry: { id: `post-${i}`, collection: 'articles', data: { title: `Post ${i}`, image: { src: { name: `post-${i}`, width: 1600, height: 1000 }, alt: '' } } }, url: `/post-${i}/` }));
// The widths a master 1600 px wide is made in: those asked for below 1440 px, a tenth below it, and the master's own in
// place of the rest (ADR 0022).
const ofMaster = (widths) => (widths.every((width) => width < 1440) ? widths : [...widths.filter((width) => width < 1440), 1600]);
const widthsIn = (srcset) => srcset.split(', ').map((candidate) => Number(candidate.split(' ')[1].slice(0, -1)));
test('each teaser\'s picture in a presentation is made in the ladder\'s widths with the sizes of where the design draws it, by the number of posts', async () => {
  for (const name of ['default', 'other', 'small']) {
    const ctx = contextFor(DESIGNS[name]);
    const r = ctx.design;
    const ladder = imageContexts(r).lightbox.widths;
    for (const presentation of ['cards', 'featured', 'filtered']) {
      for (const count of [1, 2, 3, 4, 7]) {
        const html = await presentationHtml(presentation, { posts: postsOf(count), options: {}, ...lastPage(count) }, ctx, { getImage });
        const pictures = imagesIn(html).filter((image) => image.class === 'kz-card-picture');
        const expected = teaserPictures(r, presentation, count, Array(count).fill(1.6));
        const where = `${name}, ${presentation} of ${count}`;
        assert.equal(pictures.length, count, where);
        pictures.forEach((picture, at) => {
          assert.equal(picture.sizes, expected[at].sizes, `${where}, teaser ${at}`);
          assert.deepEqual(widthsIn(picture.srcset), ofMaster(expected[at].widths), `${where}, teaser ${at}`);
          assert.ok(expected[at].widths.every((width) => ladder.includes(width)), `${where}: ${expected[at].widths} on the ladder ${ladder}`);
        });
        // A series' own, by its number of items, in the places a post list stands in, but for a lone teaser of `cards`,
        // which may fill its column.
        if (presentation !== 'featured' && !(presentation === 'cards' && count === 1)) assert.deepEqual(expected[0], seriesPicture(r, count, { list: true, ratio: 1.6 }), where);
      }
    }
  }
  // On a wide window the default design draws the latest post of `featured` wider than the others, and a lone teaser of
  // `cards` beside a quotation wider than an item of a series of one.
  const r = DESIGNS.default;
  const [first, other] = teaserPictures(r, 'featured', 3, photos(3));
  assert.ok(sizesAt(first.sizes, 1440) > 1.5 * sizesAt(other.sizes, 1440));
  assert.ok(sizesAt(teaserPictures(r, 'cards', 1, photos(1))[0].sizes, 1440) > 1.5 * sizesAt(seriesPicture(r, 1, { ratio: PHOTO }).sizes, 1440));
  // With no accordion to stand in, a list of three across a band on a 90rem window says what it draws, 22.92rem, where
  // a series of three cards says 23.57rem.
  assert.equal(sizesAt(teaserPictures(r, 'cards', 3, photos(3))[0].sizes, 1440), 22.9167 * 16);
  assert.ok(sizesAt(seriesPicture(r, 3, { ratio: PHOTO }).sizes, 1440) > 23.5 * 16);
  assert.deepEqual(teaserPictures(r, 'filtered', 0), []);
  assert.throws(() => teaserPictures(r, 'table', 2), /no post-list presentation table/);
  // A row's picture is cropped to 3:2 of its box, so a panorama of 2:1 says a third wider than a photo of 3:2, and one of
  // 3:2 or narrower, its box's width; and a list in a section's body beside its photo says its row there.
  const [row, panorama, tall] = teaserPictures(r, 'rows', 3, [1.5, 2, 1]);
  assert.ok(Math.abs(sizesAt(panorama.sizes, 1440) - sizesAt(row.sizes, 1440) * 4 / 3) < 0.01);
  assert.equal(sizesAt(tall.sizes, 1440), sizesAt(row.sizes, 1440));
  assert.equal(sizesAt(row.sizes, 1440), 14 * 16);
  assert.ok(sizesAt(teaserPictures(r, 'rows', 3, photos(3), { place: 'narrow' })[0].sizes, 1440) < 14 * 16);
  // A teaser's picture is cropped to 16:9 of its card, so a panorama, whose proportions its master gives, says as wide as
  // they make that, and one of 16:9 or narrower, its card's width.
  const ctx = contextFor();
  const posts = postsOf(3).map((post, at) => (at === 1 ? { ...post, entry: { ...post.entry, data: { ...post.entry.data, image: { src: { name: 'wide', width: 2800, height: 1000 }, alt: '' } } } } : post));
  const sizes = imagesIn(await presentationHtml('cards', { posts, options: {} }, ctx, { getImage })).map((image) => image.sizes);
  const [plain, wide] = teaserPictures(r, 'cards', 3, [1.6, 2.8, 1.6]);
  assert.deepEqual(sizes, [plain.sizes, wide.sizes, plain.sizes]);
  assert.ok(sizesAt(sizes[1], 1440) > 1.5 * sizesAt(sizes[0], 1440));
  assert.deepEqual(teaserPictures(r, 'featured', 2, [1.5, 4 / 3]), teaserPictures(r, 'featured', 2, [16 / 9, 16 / 9]));
});

test('a post list a part takes through its slot keeps the sizes its presentation made its teasers in for the place it was told', async () => {
  const ctx = contextFor();
  const teasers = (html) => imagesIn(html).filter((image) => image.class === 'kz-card-picture').map((image) => image.sizes);
  const body = (markdown, place, postList) => renderBody(withVersions(bodyHtml(markdown)), ctx, { dialogs: 0, postList }, place);
  for (const [presentation, count] of [['cards', 3], ['featured', 3], ['filtered', 4], ['cards', 1]]) {
    const list = `::post-list{type="article" number="${count}" presentation="${presentation}"}`;
    for (const [markdown, place] of [
      [`::::cards\n\n### Journal\n\n${list}\n\n### Two\n\nWords.\n\n::::`],
      [`::::tabs\n\n### Journal\n\n${list}\n\n### Prices\n\nWords.\n\n::::`],
      [`:::::tabs\n\n### Journal\n\n::::accordion\n\n#### Latest\n\n${list}\n\n::::\n\n### Prices\n\nWords.\n\n:::::`],
      [`:::::section\n\n## Journal\n\n::::accordion{first="open"}\n\n### Latest\n\n${list}\n\n::::\n\n:::::`],
      // An accordion told the row it stands in, as a section's slot tells it, tells its answer's list the same, and the
      // presentation draws its teasers exactly as wide as there, where an accordion's room alone would say the widest of
      // every place.
      [`::::accordion{first="open"}\n\n### Latest\n\n${list}\n\n::::`, 'across'],
      [`::::accordion{first="open"}\n\n### Which is new?\n\n${list}\n\n::::`, 'beside'],
    ]) {
      // The place the part asks for the list's slot with, as the core hands it the presentation, and the list drawn there.
      const told = [];
      body(markdown, place, (attributes, at) => told.push(at) && '');
      assert.equal(told.length, 1);
      const drawn = await presentationHtml(presentation, { posts: postsOf(count), options: {}, place: told[0] }, ctx, { getImage });
      const why = `${presentation} of ${count}${place ? ` told ${place}` : ''}: ${markdown.replace(/\n+/g, ' ')}`;
      assert.equal(teasers(drawn).length, count, why);
      assert.deepEqual(teasers(body(markdown, place, () => drawn)), teasers(drawn), why);
    }
  }
  // Called on its own, withRoom() writes no teaser's sizes, whatever the parts.
  const html = '<div class="kz-post-list" data-konzilo-presentation="cards"><div class="kz-card-grid kz-cards"><article class="kz-card"><img class="kz-card-picture" src="/a.webp" srcset="/a-400.webp 400w, /a-800.webp 800w" width="1600" height="1000" sizes="ORIGINAL"><h3 class="kz-card-heading">A</h3></article></div></div>';
  assert.equal(withRoom(html, { ...ctx, parts: [{ series: 2 }] }), html);
  assert.equal(withRoom(html, { ...ctx, parts: ['tabs', 'accordion'] }), html);
});

test('a picture whose proportions are not known is written as given, in no versions', async () => {
  const r = DESIGNS.default;
  // A teaser of a picture given by its address, or of a master without its size, is written as given; the others are made.
  const ctx = contextFor();
  const posts = postsOf(3).map((post, at) => ({ ...post, entry: { ...post.entry, data: { ...post.entry.data, image: [{ src: { name: 'soil', width: 1600, height: 1000 }, alt: '' }, { src: '/public/soil.webp', alt: '' }, { src: { name: 'loose', src: '/_astro/loose.webp' }, alt: '' }][at] } } }));
  const pictures = imagesIn(await presentationHtml('cards', { posts, options: {} }, ctx, { getImage })).filter((image) => image.class === 'kz-card-picture');
  assert.deepEqual(pictures.map((picture) => [picture.src, picture.sizes]), [['/_astro/soil.webp', teaserPictures(r, 'cards', 3, [1.6, 1.6, 1.6])[0].sizes], ['/public/soil.webp', undefined], ['/_astro/loose.webp', undefined]]);
});

test('an article\'s opening makes its main image in the widths and sizes of a hero\'s picture, by the design\'s hero height and the picture\'s proportions', async () => {
  // The master's proportions, 3:2, as Astro's image import gives them.
  const image = { src: { name: 'soil', width: 2400, height: 1600 }, alt: 'A spade in soil' };
  for (const place of ['behind', 'start', 'end', 'start-bleed', 'end-bleed', 'none']) {
    const ctx = contextFor(measured({ hero: place }));
    const r = ctx.design;
    const expected = heroPictureOf(r, { ratio: 1.5 });
    const picture = await openingPicture(image, ctx, getImage);
    assert.equal(picture.sizes, expected.sizes, place);
    assert.equal(picture.sizes, place === 'behind' ? pictureSizes(r, 'band', { height: 'half', ratio: 1.5 }) : pictureSizes(r, 'hero', { side: place === 'none' ? 'end' : place, height: 'half', ratio: 1.5 }), place);
    // Its box grows with the window's height, so it is made in every step up to the cap, which its master's 2400 px takes
    // the place of.
    assert.equal(expected.widths.at(-1), WIDEST, place);
    assert.deepEqual(widthsIn(picture.srcset), [...expected.widths.slice(0, -1), 2400], place);
    const html = articleOpening(ctx, { data: { headline: 'Know your soil' }, picture });
    const drawn = imagesIn(html).at(-1);
    assert.equal(drawn.class, place === 'behind' ? 'kz-band-picture' : undefined, place);
    assert.deepEqual([drawn.sizes, drawn.srcset], [expected.sizes, picture.srcset], place);
  }
  // Behind the text it covers the band, the window's width, or as wide as half the window's height makes it, by a
  // picture's proportions, here 16:9.
  const behind = await openingPicture({ src: { name: 'soil', width: 1600, height: 900 }, alt: '' }, contextFor(measured({ hero: 'behind' })), getImage);
  assert.equal(behind.sizes, 'max(100vw, 88.8889vh)');
  // A picture of its own address, as a site's public folder holds it, is written as given.
  assert.deepEqual(await openingPicture({ src: '/public/soil.webp', alt: '' }, contextFor(), getImage), { src: '/public/soil.webp', alt: '' });
});

// A term's image, such as an author's portrait, is drawn round in a square box: 6rem on its term's page and
// 1.5rem in an article's byline, cropped to cover it, so a picture wider than it is high is drawn as wide as its
// proportions make the box's height.
test('a term\'s portrait is made in the widths and sizes of its square box, on its page and in a byline, cropped round its focal point', async () => {
  const ctx = contextFor();
  const portrait = { src: { name: 'ada', width: 800, height: 1200 }, alt: 'Ada Lind on the quay', focalPoint: { x: 0.24, y: 0.3 } };
  for (const [place, rem] of [['term', 6], ['byline', 1.5]]) {
    const picture = await portraitPicture(portrait, ctx, place, getImage);
    assert.equal(picture.sizes, `${rem}rem`, place);
    // From the version that covers the box at density 1 to the one that covers it at density 2.
    const widths = widthsIn(picture.srcset);
    assert.ok(widths[0] >= rem * 16 && widths.at(-1) >= rem * 32 && widths.slice(0, -1).every((width) => width < rem * 32), `${place}: ${widths}`);
    assert.deepEqual([picture.alt, picture.loading, picture['data-konzilo-focal-x'], picture['data-konzilo-focal-y']], ['Ada Lind on the quay', 'eager', '20', '30'], place);
  }
  // A picture of 3:2 covers the square at its height, half as wide again; one with its focal point in the middle, or none,
  // writes none.
  const wide = await portraitPicture({ src: { name: 'ben', width: 1500, height: 1000 }, alt: 'Ben Holm', focalPoint: { x: 0.5, y: 0.5 } }, ctx, 'byline', getImage);
  assert.equal(wide.sizes, '2.25rem');
  assert.ok(!('data-konzilo-focal-x' in wide && wide['data-konzilo-focal-x'] !== undefined) && wide['data-konzilo-focal-y'] === undefined);
  // A picture of its own address is written as given; a term without an image has no portrait.
  assert.deepEqual(await portraitPicture({ src: '/public/ada.webp', alt: 'Ada' }, ctx, 'term', getImage), { src: '/public/ada.webp', alt: 'Ada', loading: 'eager', decoding: 'async', 'data-konzilo-focal-x': undefined, 'data-konzilo-focal-y': undefined });
  assert.equal(await portraitPicture(undefined, ctx, 'term', getImage), null);
  // The CSS draws each in the box its sizes say, round and cropped to cover it, round its focal point by the steps the
  // markup writes, the middle where it writes none.
  const portraitCss = css('portrait.css');
  assert.ok(portraitCss.includes(`.kz-portrait { display: block; inline-size: ${PORTRAIT.term}rem; block-size: ${PORTRAIT.term}rem; max-inline-size: none; border-radius: 50%; object-fit: cover; object-position: var(--kz-focal-x, 50%) var(--kz-focal-y, 50%); }`));
  assert.ok(portraitCss.includes(`.kz-portrait[data-konzilo-portrait="byline"] { display: inline-block; inline-size: ${PORTRAIT.byline}rem; block-size: ${PORTRAIT.byline}rem;`));
  for (const step of [0, 10, 20, 30, 40, 60, 70, 80, 90, 100]) {
    for (const axis of ['x', 'y']) assert.ok(portraitCss.includes(`.kz-portrait[data-konzilo-focal-${axis}="${step}"] { --kz-focal-${axis}: ${step}%; }`), `${axis} ${step}`);
  }
  assert.ok(css('index.css').includes('@import "./portrait.css";'));
});

// The core makes a body's image in the body's and the lightbox's widths, which reach past any master, so it makes the
// master's own width in place of those wider and of one within a tenth below it (its versionWidths(), ADR 0022). A
// teaser or an opening made through getImage() asks for its widths by the same rule against its master, whether or not
// one is wider, so it makes no near duplicate and shares the body's files.
test('a picture made through getImage() asks for no width within a tenth below its master, the master\'s own in its place, as a body\'s image is made', async () => {
  // Three teasers of a master 1600 px wide, and of one 1000 px wide.
  assert.deepEqual(masterWidths([360, 509, 720, 1018, 1440], 1600), [360, 509, 720, 1018, 1600]);
  assert.deepEqual(masterWidths([360, 509, 720, 1018, 1440], 1000), [360, 509, 720, 1000]);
  // An opening, whose widths reach the cap, as the core makes it: a master wider than the cap is made at the cap.
  assert.deepEqual(masterWidths([360, 509, 720, 1018, 1440, 2036, 2520], 1600), [360, 509, 720, 1018, 1600]);
  assert.deepEqual(masterWidths([360, 509, 720, 1018, 1440, 2036, 2520], 4000), [360, 509, 720, 1018, 1440, 2036, 2520]);
  assert.deepEqual(masterWidths([360, 509, 720, 1018, 1440, 2036], 2200), [360, 509, 720, 1018, 1440, 2200]);
  // None within a tenth below it: as asked; a master narrower than every width, at its own.
  assert.deepEqual(masterWidths([360, 509, 720], 1600), [360, 509, 720]);
  assert.deepEqual(masterWidths([360, 509], 300), [300]);
  // A presentation's teasers and an article's opening ask Astro's getImage() for those widths.
  const ctx = contextFor();
  const asked = [];
  const made = async (options) => {
    asked.push(options.widths);
    return getImage(options);
  };
  const masters = (count, width, height) => postsOf(count).map((post) => ({ ...post, entry: { ...post.entry, data: { ...post.entry.data, image: { src: { ...post.entry.data.image.src, width, height }, alt: '' } } } }));
  for (const [width, widths] of [[1600, [360, 509, 720, 1018, 1600]], [1000, [360, 509, 720, 1000]]]) {
    const pictures = imagesIn(await presentationHtml('cards', { posts: masters(3, width, width * 5 / 8), options: {} }, ctx, { getImage: made })).filter((image) => image.class === 'kz-card-picture');
    assert.equal(pictures.length, 3);
    for (const picture of pictures) assert.deepEqual(widthsIn(picture.srcset), widths, `a master ${width} px wide`);
  }
  assert.deepEqual(asked.at(-1), [360, 509, 720, 1000]);
  const opening = await openingPicture({ src: { name: 'soil', width: 1600, height: 1000 }, alt: '' }, ctx, made);
  assert.deepEqual(widthsIn(opening.srcset), [360, 509, 720, 1018, 1600]);
});
